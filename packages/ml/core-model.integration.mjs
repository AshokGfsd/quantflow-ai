import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createPaperPool} from '../paper-store/pool.mjs';
import {migratePaper} from '../paper-store/migrate.mjs';
import {CoreModelStore} from './core-model.mjs';

const pool = createPaperPool();
before(async () => { await migratePaper(pool); await pool.query('DELETE FROM core_ml_models'); await pool.query('DELETE FROM core_ml_model_registry'); });
after(async () => pool.end());
const text = readFileSync(new URL('./fixtures/model.txt', import.meta.url), 'utf8');
const expected = JSON.parse(readFileSync(new URL('./fixtures/expected.json', import.meta.url), 'utf8'));

test('approved model persists in MySQL byte for byte and scores after a restart', async () => {
  const ai = {mlExport: async () => ({modelId: '6f1c0a52-3d5e-4b8a-9a5e-0d7c4b2b9f11', modelSha256: expected.modelSha256, modelText: text, features: expected.features, calibration: expected.calibration, series: {provider: 'upstox', instrument: 'NSE_EQ|INE002A01018', interval: '1m'}, trainingDatasetEndTimestamp: expected.candles[40].timestamp, reviewedAt: '2026-12-12T00:00:00+00:00', scope: 'APPROVED_RESEARCH_ONLY', eligibleForLive: false, executionAllowed: false})};
  await new CoreModelStore({pool, ai}).sync('INSTALL_APPROVED_RESEARCH_MODEL_ON_CORE');
  await new CoreModelStore({pool, ai}).sync('INSTALL_APPROVED_RESEARCH_MODEL_ON_CORE');
  const staged = new CoreModelStore({pool, ai: null});
  assert.equal((await staged.status()).installed, false, 'a synced model is not active before its paper check');
  const [entry] = await staged.registry();
  assert.deepEqual([entry.status, entry.everActive, entry.paperCheck.passed, entry.paperCheck.resolved], ['PAPER_CHECK', false, false, 0]);
  await assert.rejects(staged.activate(entry.id, 'INSTALL_APPROVED_RESEARCH_MODEL_ON_CORE'), /paper check not passed: needs 100 resolved predictions \(has 0\)/);
  // Shadow scoring on candles after the training data: each call scores the newest candle and
  // resolves earlier ones once their two outcome candles exist.
  for (let k = 45; k <= 80; k++) await staged.observe('NSE_EQ|INE002A01018', expected.candles.slice(0, k));
  assert.equal(await staged.observe('NSE_EQ|INE848E01016', expected.candles), 0, 'other series are not scored');
  const check = await staged.paperCheck(entry.id);
  assert.deepEqual([check.resolved, check.pending, check.passed], [34, 2, false]);
  const [[p]] = await pool.query('SELECT probability FROM core_ml_paper_predictions WHERE registry_id=? AND candle_ms=?', [entry.id, expected.candles[79].timestamp]);
  assert.ok(Math.abs(p.probability - expected.cases.find(x => x.index === 79).calibrated) < 1e-12, 'the calibrated probability is recorded');
  // Fill the rest of the evidence over a second trading day, then the model can be made active.
  const day2 = Date.UTC(2026, 11, 15, 4, 0);
  for (let i = 0; i < 70; i++) await pool.execute('INSERT INTO core_ml_paper_predictions (registry_id, candle_ms, probability, ist_date, realized) VALUES (?,?,?,?,?)', [entry.id, day2 + i * 60000, i % 2 ? 0.6 : 0.4, '2026-12-15', i % 2 ? 0.001 : -0.001]);
  const passed = await staged.paperCheck(entry.id);
  assert.deepEqual([passed.resolved, passed.days, passed.passed], [104, 2, passed.brier <= 0.25]);
  if (!passed.passed) await pool.execute('UPDATE core_ml_paper_predictions SET probability=IF(realized>0,0.7,0.3) WHERE registry_id=?', [entry.id]);
  await staged.activate(entry.id, 'INSTALL_APPROVED_RESEARCH_MODEL_ON_CORE');
  const [[n]] = await pool.query('SELECT COUNT(*) AS n FROM core_ml_models');
  assert.equal(Number(n.n), 1);
  const restarted = new CoreModelStore({pool, ai: null, broker: {access: async () => ({candles: expected.candles})}});
  assert.equal((await restarted.status()).modelSha256, expected.modelSha256);
  const r = await restarted.predict({provider: 'upstox', instrument: 'NSE_EQ|INE002A01018', interval: '1m', from: '2026-12-01', to: '2026-12-02'});
  assert.ok(Math.abs(r.rawProbability - expected.cases.at(-1).raw) < 1e-12);
});

test('the Core model registry keeps installed models and can make one active again', async () => {
  const store = new CoreModelStore({pool, ai: null});
  let reg = await store.registry();
  assert.deepEqual(reg.map(m => [m.modelSha256, m.status]), [[expected.modelSha256, 'ACTIVE']], 'the two syncs of the same model are one entry');
  assert.equal(reg[0].series.instrument, 'NSE_EQ|INE002A01018');
  await store.remove();
  assert.equal((await store.status()).installed, false);
  assert.equal((await store.registry())[0].status, 'REMOVED');
  await assert.rejects(store.activate(reg[0].id, 'yes'), /confirmation/);
  await store.activate(reg[0].id, 'INSTALL_APPROVED_RESEARCH_MODEL_ON_CORE');
  assert.equal((await store.status()).modelSha256, expected.modelSha256);
  assert.equal((await store.registry())[0].status, 'ACTIVE');
  await pool.query("UPDATE core_ml_model_registry SET model_text=CONCAT(model_text,' ') WHERE id=?", [reg[0].id]);
  await assert.rejects(store.activate(reg[0].id, 'INSTALL_APPROVED_RESEARCH_MODEL_ON_CORE'), /integrity failed/);
  await assert.rejects(store.activate(999999, 'INSTALL_APPROVED_RESEARCH_MODEL_ON_CORE'), /Invalid model registry entry/);
});
