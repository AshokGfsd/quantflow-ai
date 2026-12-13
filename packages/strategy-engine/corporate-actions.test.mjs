import {test} from 'node:test';
import assert from 'node:assert/strict';
import {suspectedActions, actionWarnings} from './corporate-actions.mjs';
import {backtest} from './index.mjs';

const MIN = 60000, D1 = Date.parse('2026-12-10T09:15:00+05:30'), DAY = 86400000;
const day = (n, open, close) => [0, 1, 2].map(i => ({timestamp: D1 + n * DAY + i * MIN, open: i === 0 ? open : close, high: Math.max(open, close) + 1, low: Math.min(open, close) - 1, close: i === 2 ? close : (open + close) / 2 | 0, volume: 100}));
const series = (...pairs) => pairs.flatMap(([o, c], n) => day(n, o, c));

test('a normal gap or a small move is not flagged', () => {
  assert.deepEqual(suspectedActions(series([1000, 1010], [1015, 1020], [1050, 1060], [1000, 990])), [], '5% and 6% gaps are ordinary');
  assert.deepEqual(suspectedActions(series([1000, 1010], [1210, 1220])), [], 'a 20% circuit-sized gap is not flagged');
});

test('an overnight halving looks like a bonus or split and names the date', () => {
  const f = suspectedActions(series([1000, 1000], [500, 505], [506, 510]));
  assert.deepEqual(f, [{date: '2026-12-11', ratio: 0.5, likely: 'a 1:1 bonus or a 2-for-1 split'}]);
});

test('other common ratios are recognised, and an unmatched large jump is still flagged without a guess', () => {
  assert.equal(suspectedActions(series([900, 900], [300, 301]))[0].likely, 'a 2:1 bonus or a 3-for-1 split');
  assert.equal(suspectedActions(series([100, 100], [1000, 1001]))[0].likely, 'a 1-for-10 reverse split');
  const odd = suspectedActions(series([1000, 1000], [610, 611]));
  assert.equal(odd.length, 1);
  assert.equal(odd[0].likely, null);
});

test('one session of candles has nothing to compare, and the list is capped', () => {
  assert.deepEqual(suspectedActions(series([1000, 1000])), []);
  const many = suspectedActions(Array.from({length: 12}, (_, i) => day(i, i % 2 ? 1000 : 400, i % 2 ? 1000 : 400)).flat(), {max: 5});
  assert.equal(many.length, 5);
});

test('a backtest on such candles carries the warning and leaves prices alone', () => {
  const rows = series([1000, 1000], [500, 505], [506, 510]);
  const s = {quantity: 1, maxOrderValue: 1e9, feeBps: 0, slippageBps: 0, entry: {left: {kind: 'close'}, op: 'gt', right: {kind: 'constant', value: 0}}, exit: {left: {kind: 'close'}, op: 'lt', right: {kind: 'constant', value: 1}}};
  const report = backtest(s, rows, 1000000);
  assert.ok(report.warnings.some(w => /Possible unadjusted corporate action on 2026-12-11/.test(w)));
  assert.equal(actionWarnings(rows).length, 1);
  assert.equal(rows[3].open, 500, 'the candles were not modified');
});
