import {test} from 'node:test';
import assert from 'node:assert/strict';
import {backtest} from './index.mjs';
import {highLowSpread, validateAssumptions} from './assumptions.mjs';

const T0 = Date.parse('2026-12-14T03:45:00Z'), MIN = 60000;
const candle = (i, o, h, l, c, v = 1000) => ({timestamp: T0 + i * MIN, open: o, high: h, low: l, close: c, volume: v});
// Enter when close > 100 (candle 1), never exit by rule.
const s = {entry: {left: {kind: 'close'}, op: 'gt', right: {kind: 'constant', value: 100}}, exit: {left: {kind: 'close'}, op: 'lt', right: {kind: 'constant', value: 0}}, quantity: 10, maxOrderValue: 1e9, feeBps: 0, slippageBps: 0};

test('assumptions are validated', () => {
  assert.deepEqual(validateAssumptions({}), {spread: {mode: 'NONE'}, participation: null, maxFillCandles: 1, latencyCandles: 0, protection: null});
  for (const bad of [{spread: {mode: 'FIXED'}}, {spread: {mode: 'WIDE'}}, {participation: 2}, {maxFillCandles: 3}, {latencyCandles: 9}, {protection: {}}, {protection: {stopLossBps: 0}}, {other: 1}])
    assert.throws(() => validateAssumptions(bad), /Invalid/, JSON.stringify(bad));
});

test('a fixed spread adds half on each side, and latency delays the fill', () => {
  const rows = [candle(0, 100, 100, 100, 100), candle(1, 100, 101, 100, 101), candle(2, 200, 200, 200, 200), candle(3, 300, 300, 300, 300)];
  const plain = backtest(s, rows, 1e6);
  assert.deepEqual([plain.trades[0].timestamp, plain.trades[0].price], [rows[2].timestamp, '200']);
  const spread = backtest(s, rows, 1e6, null, {assumptions: {spread: {mode: 'FIXED', bps: 100}}});
  assert.equal(spread.trades[0].price, '201', 'half of 100 bps on 200 paise');
  const late = backtest(s, rows, 1e6, null, {assumptions: {latencyCandles: 1}});
  assert.equal(late.trades[0].timestamp, rows[3].timestamp, 'one candle later');
  assert.match(late.assumptions, /2 candles after the signal/);
});

test('the high-low spread estimate uses earlier candles only', () => {
  const rows = [candle(0, 100, 102, 98, 100), candle(1, 100, 102, 98, 101)];
  assert.equal(highLowSpread(rows, 0), null);
  assert.ok(highLowSpread(rows, 1) >= 0);
});

test('partial fills take a share of the previous volume over the fill window', () => {
  const rows = [candle(0, 100, 100, 100, 100), candle(1, 100, 101, 100, 101, 40), candle(2, 110, 110, 110, 110, 40), candle(3, 120, 120, 120, 120, 40), candle(4, 130, 130, 130, 130, 40)];
  const r = backtest({...s, quantity: 10}, rows, 1e6, null, {assumptions: {participation: 0.1, maxFillCandles: 3}});
  assert.deepEqual(r.trades.map(t => [t.quantity, t.reason]), [['4', 'PARTIAL'], ['4', 'PARTIAL'], ['2', 'PARTIAL']]);
  assert.equal(r.openQuantity, '10');
  const short = backtest({...s, quantity: 10}, rows, 1e6, null, {assumptions: {participation: 0.1, maxFillCandles: 2}});
  assert.equal(short.openQuantity, '8');
  assert.match(short.rejections[0].reason, /Filled 8 of 10; the rest expired after 2 candle/);
  const whole = backtest({...s, quantity: 50}, rows, 1e6);
  assert.equal(whole.trades.length, 0);
  assert.equal(whole.rejections[0].reason, 'Order larger than the previous candle volume');
});

test('stops and targets are checked inside the candle, stop first when both are touched', () => {
  const both = [candle(0, 100, 100, 100, 100), candle(1, 100, 101, 100, 101), candle(2, 1000, 1000, 1000, 1000), candle(3, 1000, 1200, 900, 1000), candle(4, 1000, 1000, 1000, 1000)];
  const r = backtest(s, both, 1e6, null, {assumptions: {protection: {stopLossBps: 500, targetProfitBps: 1000}}});
  assert.deepEqual(r.trades.slice(0, 2).map(t => [t.side, t.price, t.reason ?? null]), [['BUY', '1000', null], ['SELL', '950', 'STOP_LOSS']]);
  assert.equal(r.losses, 1);
  const gap = [candle(0, 100, 100, 100, 100), candle(1, 100, 101, 100, 101), candle(2, 1000, 1000, 1000, 1000), candle(3, 800, 820, 790, 800)];
  assert.equal(backtest(s, gap, 1e6, null, {assumptions: {protection: {stopLossBps: 500}}}).trades[1].price, '800', 'a gap below the stop fills at the open');
  const entryCandle = [candle(0, 100, 100, 100, 100), candle(1, 100, 101, 100, 101), candle(2, 1000, 1200, 1000, 1100), candle(3, 1050, 1090, 1050, 1080)];
  assert.equal(backtest(s, entryCandle, 1e6, null, {assumptions: {protection: {targetProfitBps: 1000}}}).trades.length, 1, 'no target on the entry candle');
  const target = [...entryCandle.slice(0, 3), candle(3, 1050, 1150, 1040, 1100)];
  assert.deepEqual(backtest(s, target, 1e6, null, {assumptions: {protection: {targetProfitBps: 1000}}}).trades[1].reason, 'TARGET');
});

test('a benchmark over the same period is compared without implying future returns', () => {
  const rows = [candle(0, 100, 100, 100, 100), candle(1, 100, 101, 100, 101), candle(2, 110, 110, 110, 110), candle(3, 121, 121, 121, 121)];
  const index = [candle(-1, 50, 50, 50, 50), candle(0, 100, 100, 100, 100), candle(3, 105, 105, 105, 105)];
  const r = backtest(s, rows, 1e6, null, {benchmark: index});
  assert.deepEqual([r.benchmark.candles, r.benchmark.return], [2, 0.05]);
  assert.equal(r.benchmark.excessReturn, r.metrics.totalReturn - 0.05);
  assert.throws(() => backtest(s, rows, 1e6, null, {benchmark: [candle(10, 1, 1, 1, 1), candle(11, 1, 1, 1, 1)]}), /does not cover/);
});
