import {createHash} from 'node:crypto';
import {parseLightGBM, predictRaw, calibrate, researchFeatures, RESEARCH_FEATURES} from './lightgbm.mjs';
import {validateCandles} from '../strategy-engine/index.mjs';

const UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const parse = v => typeof v === 'string' ? JSON.parse(v) : v;

// Checks an exported approved model and returns what Core stores. Nothing is trusted from the
// export that the model text and its SHA-256 do not confirm.
export function verifyExport(e) {
  if (!e || e.executionAllowed !== false || e.eligibleForLive !== false || e.scope !== 'APPROVED_RESEARCH_ONLY' || typeof e.modelId !== 'string' || !UUID.test(e.modelId)) throw Error('Invalid model export');
  if (typeof e.modelText !== 'string' || Buffer.byteLength(e.modelText) > 1500000 || createHash('sha256').update(e.modelText).digest('hex') !== e.modelSha256) throw Error('Invalid operation: model artifact integrity failed');
  if (!Array.isArray(e.features) || e.features.join() !== RESEARCH_FEATURES.join()) throw Error('Invalid operation: incompatible model features');
  try { parseLightGBM(e.modelText, RESEARCH_FEATURES); if (e.calibration !== null && e.calibration !== undefined) calibrate(0.5, e.calibration); }
  catch (err) { throw Error('Invalid operation: ' + err.message); }
  const s = e.series;
  if (!s || s.provider !== 'upstox' && s.provider !== 'zerodha' || typeof s.instrument !== 'string' || !['1m', '5m', '1d'].includes(s.interval) || !Number.isSafeInteger(e.trainingDatasetEndTimestamp)) throw Error('Invalid model scope');
  return {modelId: e.modelId, modelSha256: e.modelSha256, modelText: e.modelText, metadata: {series: {provider: s.provider, instrument: s.instrument, interval: s.interval}, calibration: e.calibration ?? null, trainingDatasetEndTimestamp: e.trainingDatasetEndTimestamp, reviewedAt: typeof e.reviewedAt === 'string' ? e.reviewedAt : null, libraryVersion: typeof e.libraryVersion === 'string' ? e.libraryVersion : null}};
}

// Approved LightGBM model kept on Trading Core, so scoring works when the AI server is down.
export class CoreModelStore {
  constructor({pool, ai, broker, clock = Date.now}) {
    Object.assign(this, {pool, ai, broker, clock});
    this.cache = null;
  }

  async load() {
    const [[r]] = await this.pool.query('SELECT model_id, model_sha256, model_text, metadata, installed_at FROM core_ml_models WHERE id=1');
    if (!r) { this.cache = null; return null; }
    if (createHash('sha256').update(r.model_text).digest('hex') !== r.model_sha256) throw Error('Invalid operation: stored model integrity failed; sync again');
    if (this.cache?.modelSha256 !== r.model_sha256) this.cache = {modelId: r.model_id, modelSha256: r.model_sha256, model: parseLightGBM(r.model_text, RESEARCH_FEATURES), metadata: parse(r.metadata), installedAt: new Date(r.installed_at).toISOString()};
    return this.cache;
  }

  async status() {
    const m = await this.load();
    return m ? {installed: true, modelId: m.modelId, modelSha256: m.modelSha256, ...m.metadata, installedAt: m.installedAt, trees: m.model.trees.length, runsOn: 'TRADING_CORE', executionAllowed: false} : {installed: false, runsOn: 'TRADING_CORE', executionAllowed: false};
  }

  async sync(confirmation) {
    if (confirmation !== 'INSTALL_APPROVED_RESEARCH_MODEL_ON_CORE') throw Error('Invalid model install confirmation');
    if (!this.ai) throw Error('Invalid operation: AI server not configured');
    const v = verifyExport(await this.ai.mlExport());
    await this.install(v);
    return this.status();
  }

  // Installs a verified model as the active one and records it in the registry. Earlier models
  // stay in the registry (the newest 10) so one can be made active again without the AI server.
  async install(v) {
    const c = await this.pool.getConnection();
    try {
      await c.beginTransaction();
      await c.execute('INSERT INTO core_ml_models(id, model_id, model_sha256, model_text, metadata) VALUES (1,?,?,?,?) ON DUPLICATE KEY UPDATE model_id=VALUES(model_id), model_sha256=VALUES(model_sha256), model_text=VALUES(model_text), metadata=VALUES(metadata), installed_at=CURRENT_TIMESTAMP(3)', [v.modelId, v.modelSha256, v.modelText, JSON.stringify(v.metadata)]);
      await c.execute("UPDATE core_ml_model_registry SET status='REPLACED' WHERE status='ACTIVE' AND model_sha256<>?", [v.modelSha256]);
      await c.execute("INSERT INTO core_ml_model_registry (model_id, model_sha256, model_text, metadata, status) VALUES (?,?,?,?,'ACTIVE') ON DUPLICATE KEY UPDATE status='ACTIVE'", [v.modelId, v.modelSha256, v.modelText, JSON.stringify(v.metadata)]);
      await c.execute("DELETE FROM core_ml_model_registry WHERE status<>'ACTIVE' AND id NOT IN (SELECT id FROM (SELECT id FROM core_ml_model_registry WHERE status<>'ACTIVE' ORDER BY id DESC LIMIT 10) keep)");
      await c.commit();
    } catch (e) { await c.rollback(); throw e; } finally { c.release(); }
    this.cache = null;
  }

  async registry() {
    const [rows] = await this.pool.query('SELECT id, model_id, model_sha256, metadata, status, installed_at, changed_at FROM core_ml_model_registry ORDER BY id DESC');
    return rows.map(r => {
      const m = parse(r.metadata);
      return {id: Number(r.id), modelId: r.model_id, modelSha256: r.model_sha256, status: r.status, installedAt: new Date(r.installed_at).toISOString(), changedAt: new Date(r.changed_at).toISOString(),
        series: m.series ?? null, trainingDatasetEndTimestamp: m.trainingDatasetEndTimestamp ?? null, metrics: m.metrics ?? m.test ?? null};
    });
  }

  // Makes an earlier registry entry active again, after checking its hash and that it parses.
  async activate(id, confirmation) {
    if (confirmation !== 'INSTALL_APPROVED_RESEARCH_MODEL_ON_CORE') throw Error('Invalid model install confirmation');
    if (!Number.isSafeInteger(id) || id < 1) throw Error('Invalid model registry entry');
    const [[r]] = await this.pool.query('SELECT model_id, model_sha256, model_text, metadata FROM core_ml_model_registry WHERE id=?', [id]);
    if (!r) throw Error('Invalid model registry entry');
    if (createHash('sha256').update(r.model_text).digest('hex') !== r.model_sha256) throw Error('Invalid operation: stored model integrity failed');
    parseLightGBM(r.model_text, RESEARCH_FEATURES);
    await this.install({modelId: r.model_id, modelSha256: r.model_sha256, modelText: r.model_text, metadata: parse(r.metadata)});
    return this.status();
  }

  async remove() {
    await this.pool.execute('DELETE FROM core_ml_models WHERE id=1');
    await this.pool.execute("UPDATE core_ml_model_registry SET status='REMOVED' WHERE status='ACTIVE'");
    this.cache = null;
    return this.status();
  }

  // Scores the latest candle of supplied candles. Only the model's own series, and only candles
  // newer than its training data, so a score is never computed on data it was trained on.
  score(m, candles, series) {
    const s = m.metadata.series;
    if (series && (series.provider !== s.provider || series.instrument !== s.instrument || series.interval !== s.interval)) throw Error('Invalid operation: model is scoped to ' + [s.provider, s.instrument, s.interval].join(' '));
    validateCandles(candles);
    const last = candles.at(-1);
    if (last.timestamp <= m.metadata.trainingDatasetEndTimestamp) throw Error('Invalid operation: scoring needs candles newer than the training data');
    const raw = predictRaw(m.model, researchFeatures(candles, candles.length - 1));
    return {modelId: m.modelId, timestamp: last.timestamp, rawProbability: raw, calibratedProbability: m.metadata.calibration ? calibrate(raw, m.metadata.calibration) : null, series: s, runsOn: 'TRADING_CORE', scope: 'APPROVED_RESEARCH_ONLY', executionAllowed: false};
  }

  async predict({provider, instrument, interval, from, to}) {
    const m = await this.load();
    if (!m) throw Error('Invalid operation: no model installed on Trading Core');
    if (!this.broker) throw Error('Invalid operation: broker connection unavailable');
    const batch = await this.broker.access(provider, 'historical', {instrument, interval, from, to});
    if (batch.candles.length < 21) throw Error('Invalid operation: need at least 21 candles to score');
    return {...this.score(m, batch.candles, {provider, instrument, interval}), dataSource: 'AUTHORIZED_HISTORICAL'};
  }
}
