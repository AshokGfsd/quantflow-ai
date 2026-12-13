import test from 'node:test';
import assert from 'node:assert/strict';
import {decisionColumns, riskOutcome} from './record.mjs';
import {riskLimitFrom} from '../automation/events.mjs';
import {PaperRunner} from '../automation/paper-runner.mjs';

test('decision columns come from the report and reject out-of-range values', () => {
  assert.deepEqual(decisionColumns({model: {status: 'SCORED', modelId: 'm-1', rawProbability: .61, calibratedProbability: .57}, risk: {result: 'PASSED'}, timing: {processingMs: 840}}), ['m-1', .57, 'PASSED', 840]);
  assert.deepEqual(decisionColumns({model: {status: 'SCORED', modelId: 'm-1', rawProbability: .61, calibratedProbability: null}, risk: {result: 'BLOCKED'}, timing: {processingMs: 5}}), ['m-1', .61, 'BLOCKED', 5]);
  assert.deepEqual(decisionColumns({model: {status: 'OTHER_SERIES', modelId: 'm-1'}, risk: {result: 'NOT_EVALUATED'}}), ['m-1', null, 'NOT_EVALUATED', null], 'a model that did not score has no probability');
  assert.deepEqual(decisionColumns({model: {status: 'SCORED', modelId: 'm', calibratedProbability: 1.5}, risk: {result: 'MAYBE'}, timing: {processingMs: -1}}), ['m', null, null, null]);
  assert.deepEqual(decisionColumns({}), [null, null, null, null], 'older reports without these fields');
});

test('risk outcome names the limit that blocked an order', () => {
  assert.equal(riskOutcome({order: null}).result, 'NOT_EVALUATED');
  assert.equal(riskOutcome({order: {}}).result, 'PASSED');
  const e = Error('Invalid operation: risk per trade limit reached');
  const blocked = riskOutcome({order: {}, error: e, limit: riskLimitFrom(e)});
  assert.equal(blocked.result, 'BLOCKED'); assert.ok(blocked.limit); assert.match(blocked.reason, /reached$/);
  assert.deepEqual(riskOutcome({order: {}, error: Error('Insufficient virtual funds')}), {result: 'BLOCKED', limit: 'funds', reason: 'Insufficient virtual funds'});
  assert.equal(riskOutcome({order: {}, error: Error('Invalid operation: observed trade changed; wait for new signal')}).result, 'UNCONFIRMED');
});

test('the Core model scores only its own 1-minute series and never fails the decision', async () => {
  const key = 'NSE_EQ|INE002A01018', candles = Array.from({length: 30}, (_, i) => ({timestamp: i}));
  const model = series => ({load: async () => series === null ? null : {modelId: 'm-7', metadata: {series}}, score: (m, c, s) => ({modelId: m.modelId, rawProbability: .64, calibratedProbability: .6, used: [c.length, s]})});
  const runner = m => new PaperRunner({pool: {}, store: {}, strategies: {}, broker: {}, market: {}, model: m});
  assert.deepEqual(await runner(null).modelScore(key, candles), {status: 'NOT_CONFIGURED', modelId: null});
  assert.deepEqual(await runner(model(null)).modelScore(key, candles), {status: 'NO_MODEL', modelId: null});
  assert.equal((await runner(model({provider: 'upstox', instrument: key, interval: '5m'})).modelScore(key, candles)).status, 'OTHER_SERIES');
  assert.equal((await runner(model({provider: 'upstox', instrument: 'NSE_EQ|INE467B01029', interval: '1m'})).modelScore(key, candles)).status, 'OTHER_SERIES');
  assert.equal((await runner(model({provider: 'upstox', instrument: key, interval: '1m'})).modelScore(key, candles.slice(0, 20))).status, 'NOT_ENOUGH_CANDLES');
  assert.deepEqual(await runner(model({provider: 'upstox', instrument: key, interval: '1m'})).modelScore(key, candles), {status: 'SCORED', modelId: 'm-7', rawProbability: .64, calibratedProbability: .6, advisory: true});
  const broken = {load: async () => ({modelId: 'm-7', metadata: {series: {provider: 'upstox', instrument: key, interval: '1m'}}}), score: () => { throw Error('Invalid operation: scoring needs candles newer than the training data'); }};
  assert.deepEqual(await runner(broken).modelScore(key, candles), {status: 'ERROR', modelId: 'm-7', error: 'scoring needs candles newer than the training data'});
});
