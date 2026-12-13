import test from 'node:test';
import assert from 'node:assert/strict';
import {adxSeries, regimeSeries, regimeReport, validateRegimeOptions} from './regime.mjs';
import {backtest} from './index.mjs';
import {indicatorSeries} from './indicators.mjs';

const candle = (i, close, spread = 20) => ({timestamp: 1_700_000_000_000 + i * 60_000, open: close, high: close + spread, low: close - spread, close, volume: 1000});
const trend = (n, step, start = 10_000) => Array.from({length: n}, (_, i) => candle(i, start + i * step));
const chop = n => Array.from({length: n}, (_, i) => candle(i, 10_000 + (i % 2 ? 30 : -30)));
// Deterministic random walk.
function walk(n, seed = 7) {
  let x = seed, p = 10_000; const rows = [];
  for (let i = 0; i < n; i++) { x = (x * 1103515245 + 12345) % 2147483648; const o = p; p = Math.max(1000, p + (x % 201) - 100); rows.push({timestamp: 1_700_000_000_000 + i * 60_000, open: o, high: Math.max(o, p) + 10 + (x % 40), low: Math.min(o, p) - 10 - (x % 30), close: p, volume: 500 + (x % 500)}); }
  return rows;
}

test('ADX warms up after 2 × period − 1 candles and stays within 0–100', () => {
  const {adx, plusDi, minusDi} = adxSeries(walk(300), 14);
  assert.equal(adx[26], null); assert.notEqual(adx[27], null);
  assert.equal(plusDi[13], null); assert.notEqual(plusDi[14], null);
  for (const v of [...adx, ...plusDi, ...minusDi].filter(v => v !== null)) assert.ok(v >= 0 && v <= 100);
});

test('steady rises, steady falls and back-and-forth chop get the expected trend label', () => {
  const up = regimeSeries(trend(120, 25)).at(-1), down = regimeSeries(trend(120, -25, 20_000)).at(-1), flat = regimeSeries(chop(120)).at(-1);
  assert.equal(up.trend, 'TREND_UP'); assert.ok(up.adx > 50 && up.plusDi > up.minusDi);
  assert.equal(down.trend, 'TREND_DOWN'); assert.ok(down.minusDi > down.plusDi);
  assert.equal(flat.trend, 'RANGE'); assert.ok(flat.adx < 20);
});

test('labels never depend on later candles', () => {
  const rows = walk(400), full = regimeSeries(rows);
  for (const cut of [30, 120, 250]) assert.deepEqual(regimeSeries(rows.slice(0, cut)), full.slice(0, cut));
  const changed = rows.map((c, i) => i > 200 ? {...c, high: c.high + 500, close: c.close} : c);
  assert.deepEqual(regimeSeries(changed).slice(0, 201), full.slice(0, 201));
});

test('volatility rank marks sudden wide ranges high and a calm stretch low', () => {
  const calm = Array.from({length: 150}, (_, i) => candle(i, 10_000 + (i % 3) * 5, 10));
  const wild = [...calm, ...Array.from({length: 5}, (_, i) => candle(150 + i, 10_000, 400))];
  assert.equal(regimeSeries(wild).at(-1).volatility, 'HIGH');
  const quiet = [...Array.from({length: 150}, (_, i) => candle(i, 10_000 + (i % 3) * 5, 300)), ...Array.from({length: 40}, (_, i) => candle(150 + i, 10_000, 5))];
  assert.equal(regimeSeries(quiet).at(-1).volatility, 'LOW');
  assert.equal(regimeSeries(trend(60, 10)).at(-1).volatility, null, 'not enough history for a volatility rank');
});

test('options are validated', () => {
  assert.deepEqual(validateRegimeOptions({}), validateRegimeOptions());
  for (const bad of [{adxPeriod: 1}, {trendAdx: 15, rangeAdx: 20}, {lowVolatility: .9, highVolatility: .5}, {volatilityLookback: 5}, {other: 1}, [], null])
    assert.throws(() => validateRegimeOptions(bad));
});

test('report attributes each round trip to the regime of its entry signal', () => {
  const rows = trend(120, 25), ts = i => rows[i].timestamp;
  const trades = [
    {side: 'BUY', signalTimestamp: ts(5), timestamp: ts(6), price: '10000', quantity: '2', fee: '10'},
    {side: 'SELL', signalTimestamp: ts(8), timestamp: ts(9), price: '10100', quantity: '2', fee: '10'},
    {side: 'BUY', signalTimestamp: ts(100), timestamp: ts(101), price: '12500', quantity: '1', fee: '0'},
    {side: 'SELL', signalTimestamp: ts(110), timestamp: ts(111), price: '12400', quantity: '1', fee: '0'},
    {side: 'BUY', signalTimestamp: ts(112), timestamp: ts(113), price: '12800', quantity: '1', fee: '0'},
  ];
  const r = regimeReport(rows, trades);
  assert.deepEqual(r.trades.map(t => [t.regime, t.trades, t.wins, t.netPnl]), [['WARM_UP', 1, 1, '180'], ['TREND_UP', 1, 0, '-100']], 'candle 100 has a trend but not yet 100 candles of volatility history');
  assert.equal(r.warmUpCandles, 27); assert.equal(r.labelledCandles, 93);
  assert.equal(r.distribution.reduce((s, d) => s + d.candles, 0), 93);
  assert.equal(r.current.label, 'TREND_UP · LOW');
});

test('backtests report regimes and per-regime P&L adds up to realized P&L', () => {
  const rows = walk(600);
  const s = {entry: {left: {kind: 'close'}, op: 'crossAbove', right: {kind: 'sma', period: 10}}, exit: {left: {kind: 'close'}, op: 'crossBelow', right: {kind: 'sma', period: 10}}, quantity: 1, maxOrderValue: 1_000_000, feeBps: 5, slippageBps: 2};
  const r = backtest(s, rows, 10_000_000);
  assert.ok(r.regimes.trades.length > 0);
  assert.equal(r.regimes.trades.reduce((t, x) => t + BigInt(x.netPnl), 0n), BigInt(r.realizedPnl));
  assert.equal(r.regimes.trades.reduce((t, x) => t + x.wins, 0), r.wins);
});

test('strategies can use ADX and directional indicators', () => {
  const rows = trend(80, 25);
  assert.deepEqual(indicatorSeries({kind: 'adx', period: 14}, rows), adxSeries(rows, 14).adx);
  const s = {entry: {all: [{left: {kind: 'adx', period: 14}, op: 'gt', right: {kind: 'constant', value: 25}}, {left: {kind: 'plusDi', period: 14}, op: 'gt', right: {kind: 'minusDi', period: 14}}]}, exit: {left: {kind: 'close'}, op: 'lt', right: {kind: 'constant', value: 1}}, quantity: 1, maxOrderValue: 1_000_000, feeBps: 0, slippageBps: 0};
  const r = backtest(s, rows, 10_000_000);
  assert.equal(r.trades[0].side, 'BUY');
  assert.equal(r.trades[0].signalTimestamp, rows[27].timestamp, 'first signal once ADX has warmed up');
});

test('per-regime P&L also adds up when statutory charges are applied', () => {
  const rows = walk(600).map((c, i) => ({...c, timestamp: 1_765_251_900_000 + i * 86_400_000, volume: 100_000}));
  const s = {entry: {left: {kind: 'close'}, op: 'crossAbove', right: {kind: 'sma', period: 10}}, exit: {left: {kind: 'close'}, op: 'crossBelow', right: {kind: 'sma', period: 10}}, quantity: 10, maxOrderValue: 10_000_000, feeBps: 5, slippageBps: 2};
  const r = backtest(s, rows, 100_000_000, {kind: 'NSE_EQ_STATUTORY', product: 'DELIVERY', brokerage: {bps: 0, minPaise: 0, maxPaise: 0}, dpSellPaise: 1500});
  assert.ok(r.regimes.trades.length > 0);
  assert.equal(r.regimes.trades.reduce((t, x) => t + BigInt(x.netPnl), 0n), BigInt(r.realizedPnl));
});
