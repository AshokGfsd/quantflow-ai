import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {CoreModelStore, verifyExport, checkSummary, judgeCheck, realizedReturn, PAPER_CHECK} from './core-model.mjs';

const text = readFileSync(new URL('./fixtures/model.txt', import.meta.url), 'utf8');
const expected = JSON.parse(readFileSync(new URL('./fixtures/expected.json', import.meta.url), 'utf8'));
const series = {provider: 'upstox', instrument: 'NSE_EQ|INE002A01018', interval: '1m'};
const exported = (over = {}) => ({modelId: '6f1c0a52-3d5e-4b8a-9a5e-0d7c4b2b9f11', modelSha256: expected.modelSha256, modelText: text, features: expected.features, calibration: expected.calibration, series, trainingDatasetEndTimestamp: expected.candles[40].timestamp, reviewedAt: '2026-12-12T00:00:00+00:00', scope: 'APPROVED_RESEARCH_ONLY', eligibleForLive: false, executionAllowed: false, ...over});

function memoryPool() {
  let row = null;
  // Only the installed model is simulated; registry bookkeeping is covered by the MySQL test.
  const run = async (sql, args) => {
    if (/core_ml_model_registry/.test(sql)) return [/^SELECT/.test(sql) ? [] : {}];
    if (/^SELECT/.test(sql)) return [row ? [row] : []];
    if (/^INSERT/.test(sql)) { row = {model_id: args[0], model_sha256: args[1], model_text: args[2], metadata: args[3], installed_at: new Date(0)}; return [{}]; }
    if (/^DELETE/.test(sql)) { row = null; return [{}]; }
    throw Error(sql);
  };
  const connection = {execute: run, query: run, beginTransaction: async () => {}, commit: async () => {}, rollback: async () => {}, release: () => {}};
  return {query: run, execute: run, getConnection: async () => connection, tamper: () => { row.model_text += ' '; }};
}

test('export verification: hash, features, scope and model format', () => {
  assert.equal(verifyExport(exported()).modelSha256, expected.modelSha256);
  assert.throws(() => verifyExport(exported({modelText: text + '\n'})), /integrity failed/);
  assert.throws(() => verifyExport(exported({eligibleForLive: true})), /Invalid model export/);
  assert.throws(() => verifyExport(exported({features: ['x']})), /incompatible model features/);
  const bad = text.replace('objective=binary sigmoid:1', 'objective=regression');
  assert.throws(() => verifyExport(exported({modelText: bad, modelSha256: createHash('sha256').update(bad).digest('hex')})), /Invalid operation: Unsupported LightGBM objective/);
});

test('installed model scores locally, matching LightGBM, with the AI server down', async () => {
  const pool = memoryPool();
  let aiUp = true;
  const ai = {mlExport: async () => { if (!aiUp) throw Error('down'); return exported(); }};
  const broker = {access: async (provider, op, input) => ({candles: expected.candles.slice(0, input.to === 'late' ? 80 : 30)})};
  const store = new CoreModelStore({pool, ai, broker});
  assert.equal((await store.status()).installed, false);
  await assert.rejects(store.sync('YES'), /confirmation/);
  assert.equal((await store.sync('INSTALL_APPROVED_RESEARCH_MODEL_ON_CORE')).installed, false, 'a synced model waits for its paper check');
  await store.install(verifyExport(exported()));
  const s = await store.status();
  assert.deepEqual([s.installed, s.trees, s.runsOn], [true, 6, 'TRADING_CORE']);
  aiUp = false;
  const r = await store.predict({...series, from: '2026-12-01', to: 'late'});
  const c = expected.cases.find(x => x.index === 79);
  assert.ok(Math.abs(r.rawProbability - c.raw) < 1e-12 && Math.abs(r.calibratedProbability - c.calibrated) < 1e-12);
  assert.equal(r.executionAllowed, false);
  await assert.rejects(store.predict({...series, from: '2026-12-01', to: 'early'}), /newer than the training data/);
  await assert.rejects(store.predict({...series, instrument: 'NSE_EQ|INE848E01016', from: '2026-12-01', to: 'late'}), /scoped to/);
  pool.tamper(); store.cache = null;
  await assert.rejects(store.status(), /stored model integrity failed/);
  assert.equal((await store.remove()).installed, false);
  await assert.rejects(store.predict({...series, from: 'a', to: 'late'}), /no model installed/);
});

test('paper check: label, summary and pass rules', () => {
  const c = [{open: 100}, {open: 100}, {open: 101}, {open: 100.5}];
  assert.ok(Math.abs(realizedReturn(c, 0) - 0.01) < 1e-12);
  assert.ok(Math.abs(realizedReturn(c, 0, 20) - 0.008) < 1e-12);
  assert.equal(realizedReturn(c, 2), null, 'needs two later candles');
  const rows = [{probability: 0.8, realized: 0.01, day: 'a'}, {probability: 0.3, realized: -0.01, day: 'a'}, {probability: 0.6, realized: -0.002, day: 'b'}, {probability: 0.4, realized: 0.003, day: 'b'}];
  assert.deepEqual(checkSummary(rows), {resolved: 4, days: 2, brier: 0.2125, accuracy: 0.5, signals: 2, meanSignalReturn: 0.004});
  assert.deepEqual(checkSummary([]).resolved, 0);
  const few = judgeCheck(checkSummary(rows));
  assert.equal(few.passed, false);
  assert.match(few.reasons.join(), /needs 100 resolved predictions \(has 4\)/);
  const enough = {resolved: PAPER_CHECK.minResolved, days: 2, brier: 0.24};
  assert.deepEqual(judgeCheck(enough), {passed: true, reasons: []});
  assert.match(judgeCheck({...enough, brier: 0.26}).reasons[0], /worse than a constant 0.5/);
  assert.match(judgeCheck(enough, {shared: 80, candidateBrier: 0.24, activeBrier: 0.2}).reasons[0], /worse than the active model/);
  assert.equal(judgeCheck(enough, {shared: 10, candidateBrier: 0.24, activeBrier: 0.2}).passed, true, 'too few shared candles to compare');
});
