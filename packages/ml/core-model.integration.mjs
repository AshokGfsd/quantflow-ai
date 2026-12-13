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
