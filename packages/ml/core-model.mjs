import {createHash} from 'node:crypto';
import {parseLightGBM, predictRaw, calibrate, researchFeatures, RESEARCH_FEATURES} from './lightgbm.mjs';
import {validateCandles} from '../strategy-engine/index.mjs';

const UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const parse = v => typeof v === 'string' ? JSON.parse(v) : v;
const istDate = ms => new Date(ms + 19800000).toISOString().slice(0, 10);

// A synced model is first scored in the shadow of paper trading. It can be made active only after
// this check passes on candles it never saw in training. The check never changes a paper decision.
export const PAPER_CHECK = Object.freeze({minResolved: 100, minDays: 2, maxBrier: 0.25, activeMargin: 0.005, minShared: 50});

// The research label: after candle i closes, enter at the next open and exit at the open after
// that; positive when the return beats the round-trip cost.
export function realizedReturn(candles, i, costBps = 0) {
  if (i + 2 >= candles.length) return null;
  return candles[i + 2].open / candles[i + 1].open - 1 - costBps / 10000;
}

// Summary of resolved shadow predictions: [{probability, realized, day}].
export function checkSummary(rows) {
  const n = rows.length;
  if (!n) return {resolved: 0, days: 0, brier: null, accuracy: null, signals: 0, meanSignalReturn: null};
  let brier = 0, correct = 0, signals = 0, signalReturn = 0;
  for (const r of rows) {
    const y = r.realized > 0 ? 1 : 0;
    brier += (r.probability - y) ** 2;
    if ((r.probability >= 0.5 ? 1 : 0) === y) correct++;
    if (r.probability >= 0.5) { signals++; signalReturn += r.realized; }
  }
  const round = v => Math.round(v * 1e6) / 1e6;
  return {resolved: n, days: new Set(rows.map(r => r.day)).size, brier: round(brier / n), accuracy: round(correct / n), signals, meanSignalReturn: signals ? round(signalReturn / signals) : null};
}

// Pass or fail with every reason, so the owner sees what is missing.
export function judgeCheck(candidate, active = null) {
  const reasons = [];
  if (candidate.resolved < PAPER_CHECK.minResolved) reasons.push(`needs ${PAPER_CHECK.minResolved} resolved predictions (has ${candidate.resolved})`);
  if (candidate.days < PAPER_CHECK.minDays) reasons.push(`needs ${PAPER_CHECK.minDays} trading days (has ${candidate.days})`);
  if (candidate.brier !== null && candidate.brier > PAPER_CHECK.maxBrier) reasons.push(`Brier score ${candidate.brier} is worse than a constant 0.5 forecast (${PAPER_CHECK.maxBrier})`);
  if (active && active.shared >= PAPER_CHECK.minShared && active.candidateBrier > active.activeBrier + PAPER_CHECK.activeMargin) reasons.push(`Brier score ${active.candidateBrier} is worse than the active model's ${active.activeBrier} on the same ${active.shared} candles`);
  return {passed: reasons.length === 0, reasons};
}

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
  return {modelId: e.modelId, modelSha256: e.modelSha256, modelText: e.modelText, metadata: {series: {provider: s.provider, instrument: s.instrument, interval: s.interval}, calibration: e.calibration ?? null, trainingDatasetEndTimestamp: e.trainingDatasetEndTimestamp, reviewedAt: typeof e.reviewedAt === 'string' ? e.reviewedAt : null, libraryVersion: typeof e.libraryVersion === 'string' ? e.libraryVersion : null, costBps: Number.isInteger(e.costBps) && e.costBps >= 0 && e.costBps <= 1000 ? e.costBps : null}};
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
    await this.stage(v);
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
      await c.execute("INSERT INTO core_ml_model_registry (model_id, model_sha256, model_text, metadata, status, ever_active) VALUES (?,?,?,?,'ACTIVE',TRUE) ON DUPLICATE KEY UPDATE status='ACTIVE', ever_active=TRUE", [v.modelId, v.modelSha256, v.modelText, JSON.stringify(v.metadata)]);
      await c.execute("DELETE FROM core_ml_model_registry WHERE status NOT IN ('ACTIVE','PAPER_CHECK') AND id NOT IN (SELECT id FROM (SELECT id FROM core_ml_model_registry WHERE status NOT IN ('ACTIVE','PAPER_CHECK') ORDER BY id DESC LIMIT 10) keep)");
      await c.commit();
    } catch (e) { await c.rollback(); throw e; } finally { c.release(); }
    this.cache = null;
  }

  // Adds a verified model to the registry for its paper check. The active model is unchanged.
  async stage(v) {
    await this.pool.execute("INSERT INTO core_ml_model_registry (model_id, model_sha256, model_text, metadata, status) VALUES (?,?,?,?,'PAPER_CHECK') ON DUPLICATE KEY UPDATE status=IF(status='REJECTED','PAPER_CHECK',status)", [v.modelId, v.modelSha256, v.modelText, JSON.stringify(v.metadata)]);
  }

  // Called by the paper runner with the 1-minute candles it already has. Scores the active model and
  // every model under paper check for this series, then resolves earlier predictions whose outcome
  // candles have now closed. Results only feed the check; they never reach a decision.
  async observe(instrument, candles) {
    if (!Array.isArray(candles) || candles.length < 23) return 0;
    const [entries] = await this.pool.query("SELECT id, model_sha256, model_text, metadata FROM core_ml_model_registry WHERE status IN ('ACTIVE','PAPER_CHECK')");
    this.parsed ??= new Map();
    let stored = 0;
    for (const e of entries) {
      const meta = parse(e.metadata), sr = meta.series;
      if (sr.provider !== 'upstox' || sr.instrument !== instrument || sr.interval !== '1m') continue;
      let model = this.parsed.get(e.model_sha256);
      if (!model) {
        if (createHash('sha256').update(e.model_text).digest('hex') !== e.model_sha256) continue;
        model = parseLightGBM(e.model_text, RESEARCH_FEATURES); this.parsed.set(e.model_sha256, model);
      }
      const last = candles.at(-1);
      if (last.timestamp > meta.trainingDatasetEndTimestamp) {
        const raw = predictRaw(model, researchFeatures(candles, candles.length - 1));
        const p = meta.calibration ? calibrate(raw, meta.calibration) : raw;
        const [r] = await this.pool.execute('INSERT IGNORE INTO core_ml_paper_predictions (registry_id, candle_ms, probability, ist_date) VALUES (?,?,?,?)', [e.id, String(last.timestamp), p, istDate(last.timestamp)]);
        stored += r.affectedRows ?? 0;
      }
      const [open] = await this.pool.execute('SELECT candle_ms FROM core_ml_paper_predictions WHERE registry_id=? AND realized IS NULL AND candle_ms>=?', [e.id, String(candles[0].timestamp)]);
      for (const o of open) {
        const i = candles.findIndex(c => c.timestamp === Number(o.candle_ms));
        const realized = i < 0 ? null : realizedReturn(candles, i, meta.costBps ?? 0);
        if (realized !== null) await this.pool.execute('UPDATE core_ml_paper_predictions SET realized=?, resolved_at=CURRENT_TIMESTAMP(3) WHERE registry_id=? AND candle_ms=? AND realized IS NULL', [realized, e.id, o.candle_ms]);
      }
    }
    if (this.parsed.size > 20) this.parsed.clear();
    return stored;
  }

  async paperCheck(id) {
    const [rows] = await this.pool.execute('SELECT candle_ms, probability, realized, ist_date FROM core_ml_paper_predictions WHERE registry_id=? AND realized IS NOT NULL', [id]);
    const candidate = checkSummary(rows.map(r => ({probability: Number(r.probability), realized: Number(r.realized), day: String(r.ist_date)})));
    const [[active]] = await this.pool.query("SELECT id FROM core_ml_model_registry WHERE status='ACTIVE' AND id<>? LIMIT 1", [id]);
    let comparison = null;
    if (active) {
      const [shared] = await this.pool.execute('SELECT c.probability cp, a.probability ap, c.realized FROM core_ml_paper_predictions c JOIN core_ml_paper_predictions a ON a.candle_ms=c.candle_ms AND a.registry_id=? WHERE c.registry_id=? AND c.realized IS NOT NULL', [active.id, id]);
      const brier = k => shared.length ? Math.round(shared.reduce((t, r) => t + (Number(r[k]) - (Number(r.realized) > 0 ? 1 : 0)) ** 2, 0) / shared.length * 1e6) / 1e6 : null;
      comparison = {activeId: Number(active.id), shared: shared.length, candidateBrier: brier('cp'), activeBrier: brier('ap')};
    }
    const [[pending]] = await this.pool.execute('SELECT COUNT(*) n FROM core_ml_paper_predictions WHERE registry_id=? AND realized IS NULL', [id]);
    return {...candidate, pending: Number(pending.n), comparison, ...judgeCheck(candidate, comparison), rules: PAPER_CHECK, executionAllowed: false};
  }

  // Drops a model under paper check; its predictions stay until the entry is pruned.
  async reject(id) {
    if (!Number.isSafeInteger(id) || id < 1) throw Error('Invalid model registry entry');
    const [r] = await this.pool.execute("UPDATE core_ml_model_registry SET status='REJECTED' WHERE id=? AND status='PAPER_CHECK'", [id]);
    if (!r.affectedRows) throw Error('Invalid model registry entry: not under paper check');
    return this.registry();
  }

  async registry() {
    const [rows] = await this.pool.query('SELECT id, model_id, model_sha256, metadata, status, ever_active, installed_at, changed_at FROM core_ml_model_registry ORDER BY id DESC');
    const out = [];
    for (const r of rows) {
      const m = parse(r.metadata);
      out.push({id: Number(r.id), modelId: r.model_id, modelSha256: r.model_sha256, status: r.status, everActive: Boolean(r.ever_active), installedAt: new Date(r.installed_at).toISOString(), changedAt: new Date(r.changed_at).toISOString(),
        series: m.series ?? null, trainingDatasetEndTimestamp: m.trainingDatasetEndTimestamp ?? null, metrics: m.metrics ?? m.test ?? null,
        paperCheck: r.status === 'PAPER_CHECK' ? await this.paperCheck(Number(r.id)) : null});
    }
    return out;
  }

  // Makes an earlier registry entry active again, after checking its hash and that it parses.
  async activate(id, confirmation) {
    if (confirmation !== 'INSTALL_APPROVED_RESEARCH_MODEL_ON_CORE') throw Error('Invalid model install confirmation');
    if (!Number.isSafeInteger(id) || id < 1) throw Error('Invalid model registry entry');
    const [[r]] = await this.pool.query('SELECT model_id, model_sha256, model_text, metadata, status, ever_active FROM core_ml_model_registry WHERE id=?', [id]);
    if (!r || r.status === 'REJECTED') throw Error('Invalid model registry entry');
    // A model that was never active must pass its paper check first. One that was active before
    // can be restored without it.
    if (!r.ever_active) {
      const check = await this.paperCheck(id);
      if (!check.passed) throw Error('Invalid operation: paper check not passed: ' + check.reasons.join('; '));
    }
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
