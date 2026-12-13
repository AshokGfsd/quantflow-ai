import {test} from 'node:test';
import assert from 'node:assert/strict';
import {backtest, compileStrategy, validateStrategy} from './index.mjs';
import {indicatorSeries} from './indicators.mjs';
import {decidePaper} from '../automation/paper-runner.mjs';
import {templates} from '../../apps/web/src/strategy-templates.mjs';

const base = {quantity: 1, maxOrderValue: 1e9, feeBps: 0, slippageBps: 0};
const close = {kind: 'close'}, constant = value => ({kind: 'constant', value});
const DAY = Date.parse('2026-12-14T09:15:00+05:30'), MIN = 60000;
// One trading day of 1-minute candles from 09:15: the first 15 minutes trade between 100 and 110.
function session(after = i => 105 + i) {
  const rows = [];
  for (let i = 0; i < 60; i++) {
    const c = i < 15 ? 105 + (i % 3) : after(i - 15);
    rows.push({timestamp: DAY + i * MIN, open: c, high: i === 4 ? 110 : c + 1, low: i === 7 ? 100 : c - 1, close: c, volume: 1000});
  }
  return rows;
}

test('opening range values appear only once the range has closed', () => {
  const rows = session(), high = indicatorSeries({kind: 'openingRangeHigh', minutes: 15}, rows), low = indicatorSeries({kind: 'openingRangeLow', minutes: 15}, rows);
  assert.ok(high.slice(0, 15).every(v => v === null) && low.slice(0, 15).every(v => v === null), 'no value inside the range');
  assert.deepEqual([high[15], low[15], high[59]], [110, 100, 110]);
  const nextDay = [...rows, {timestamp: DAY + 86400000, open: 200, high: 201, low: 199, close: 200, volume: 1}];
  assert.equal(indicatorSeries({kind: 'openingRangeHigh', minutes: 15}, nextDay).at(-1), null, 'a new session starts a new range');
  assert.deepEqual(indicatorSeries({kind: 'minuteOfDay'}, rows).slice(0, 2), [555, 556]);
  assert.throws(() => validateStrategy({...base, entry: {left: close, op: 'gt', right: {kind: 'openingRangeHigh', minutes: 3}}, exit: {left: close, op: 'lt', right: constant(1)}}), /5 to 120 minutes/);
});

test('the opening range breakout template enters above the range and exits by 15:15', () => {
  const t = templates['Opening range breakout'], rows = session(i => 108 + i * 0.5 | 0);
  const s = {...base, ...t}, compiled = compileStrategy(s, rows);
  const firstEntry = rows.findIndex((_, i) => compiled.entry(i));
  assert.ok(firstEntry >= 15, 'no entry before the range closes');
  assert.ok(rows[firstEntry].close > 110);
  const late = [{timestamp: Date.parse('2026-12-14T15:15:00+05:30'), open: 120, high: 121, low: 119, close: 120, volume: 10}];
  assert.equal(compileStrategy(s, [...rows, ...late]).exit(rows.length), true, 'time exit at 15:15 IST');
});

test('filters are validated and can only block entries', () => {
  const entry = {left: close, op: 'gt', right: constant(0)}, exit = {left: close, op: 'lt', right: constant(0)};
  for (const filters of [{}, {regime: {}}, {regime: {trends: ['SIDEWAYS']}}, {liquidity: {period: 1, minAverageVolume: 5}}, {model: {minProbability: 0.4}}, {model: {minProbability: 1}}, {extra: 1}])
    assert.throws(() => validateStrategy({...base, entry, exit, filters}), /Invalid/, JSON.stringify(filters));
  const rows = session();
  const liquid = compileStrategy({...base, entry, exit, filters: {liquidity: {period: 5, minAverageVolume: 2000}}}, rows);
  assert.equal(rows.some((_, i) => liquid.entry(i)), false);
  assert.match(liquid.blocked(30).join(), /average volume 1000 below 2000/);
  assert.equal(liquid.exit(30), false, 'exits are not filtered');
  const model = compileStrategy({...base, entry, exit, filters: {model: {minProbability: 0.6}}}, rows, {modelProbability: i => i === 30 ? 0.7 : i === 31 ? 0.5 : null});
  assert.deepEqual([model.entry(30), model.entry(31), model.entry(32)], [true, false, false]);
  assert.match(model.blocked(32).join(), /model probability not available/);
  const regime = compileStrategy({...base, entry, exit, filters: {regime: {trends: ['TREND_UP']}}}, rows);
  assert.match(regime.blocked(3).join(), /regime not known yet/);
});

test('backtests count filtered entries and say when the model filter could not be evaluated', () => {
  const s = {...base, entry: {left: close, op: 'gt', right: constant(0)}, exit: {left: close, op: 'lt', right: constant(0)}, filters: {model: {minProbability: 0.55}}};
  const r = backtest(s, session(), 1e6);
  assert.equal(r.trades.length, 0);
  assert.equal(r.filters.blockedEntries, 59);
  assert.match(r.filters.model, /^NOT_EVALUATED/);
  const scored = backtest(s, session(), 1e6, null, {modelProbability: () => 0.9});
  assert.equal(scored.trades.length, 1);
  assert.equal(scored.filters.model, undefined);
  assert.equal(backtest({...s, filters: undefined}, session(), 1e6).filters, undefined);
});

test('paper decisions skip an entry the model filter blocks and record why', () => {
  const rows = session().slice(0, 30), now = rows.at(-1).timestamp + MIN + 5000;
  const strategy = {...base, entry: {left: close, op: 'gt', right: constant(0)}, exit: {left: close, op: 'lt', right: constant(0)}, filters: {model: {minProbability: 0.6}}};
  const quote = {pricePaise: 120n, lastTradeAt: now - 1000};
  const low = decidePaper({strategy, candles: rows, held: 0n, quote, now, modelProbability: 0.52});
  assert.deepEqual([low.decision, low.reason], ['SKIP', 'Entry filter: model probability 0.520 below 0.6']);
  assert.equal(decidePaper({strategy, candles: rows, held: 0n, quote, now, modelProbability: null}).decision, 'SKIP');
  assert.equal(decidePaper({strategy, candles: rows, held: 0n, quote, now, modelProbability: 0.61}).decision, 'BUY');
});
