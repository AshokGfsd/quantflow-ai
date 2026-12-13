import {test} from 'node:test';
import assert from 'node:assert/strict';
import {rangeLevels, rangemapSignals, RM} from './rangemap.mjs';
import {indicatorSeries, validateOperand} from './indicators.mjs';
import {compileStrategy, validateStrategy} from './index.mjs';
import {templates} from '../../apps/web/src/strategy-templates.mjs';

const DAY = Date.parse('2026-12-14T09:15:00+05:30'), MIN = 60000;
// Prices in paise. Opening range (first 15 candles): high 11000, low 10000. Every candle spans about 100 paise,
// so the 14-period ATR is about 100 and the level bands are about 50 paise thick.
const candle = (i, open, close, high = Math.max(open, close) + 30, low = Math.min(open, close) - 30) => ({timestamp: DAY + i * MIN, open, high, low, close, volume: 1000});
function openingRange() {
  const rows = [];
  for (let i = 0; i < 15; i++) {
    const c = candle(i, 10500, 10500 + (i % 2 ? 20 : -20), 10560, 10440);
    if (i === 4) c.high = 11000;
    if (i === 7) c.low = 10000;
    rows.push(c);
  }
  return rows;
}
const longs = rows => indicatorSeries({kind: 'rangemapLong', minutes: 15}, rows);
const shorts = rows => indicatorSeries({kind: 'rangemapShort', minutes: 15}, rows);

test('levels follow the range: edges, two extensions each way, bands around each', () => {
  const lv = rangeLevels(11000, 10000, 100);
  assert.deepEqual(lv.map(l => l.name), ['Resistance', 'Support', 'Upper target 1', 'Upper target 2', 'Downside target 1', 'Downside target 2']);
  assert.deepEqual(lv.map(l => Math.round(l.price)), [11000, 10000, 11618, 12618, 9382, 8382]);
  // thickness = max(min(0.5 x ATR, 2000), 2 ticks) = 50, so each band is +-25
  assert.deepEqual([lv[0].upper, lv[0].lower], [11025, 10975]);
  const wide = rangeLevels(11000, 10000, 100000);
  assert.equal(wide[0].upper - wide[0].price, 154.5, 'a huge ATR is capped at 25% of the gap to the nearest level (618 to Upper target 1)');
  const tiny = rangeLevels(11000, 10000, 1);
  assert.equal(tiny[0].upper - tiny[0].price, 5, 'never thinner than half of 2 ticks of 5 paise');
});

test('a breakout, a retest and a bullish close gives one long signal on the confirming candle', () => {
  const rows = openingRange();
  rows.push(candle(15, 10990, 11080));          // closes above resistance (11025) plus buffer: breakout, state waiting
  rows.push(candle(16, 11060, 11085, 11100, 11035)); // low touches the band, closes bullish above its edge: confirmed
  rows.push(candle(17, 11085, 11120));
  const l = longs(rows), s = shorts(rows);
  assert.ok(l.slice(0, 15).every(v => v === null), 'nothing inside the opening range');
  assert.deepEqual(l.slice(15), [0, 1, 0]);
  assert.deepEqual(s.slice(15), [0, 0, 0]);
});

test('no retest, no signal: price that never comes back to the band is not a signal', () => {
  const rows = openingRange();
  rows.push(candle(15, 10990, 11080));
  for (let i = 16; i < 24; i++) rows.push(candle(i, 11080 + (i - 16) * 40, 11120 + (i - 16) * 40, 11160 + (i - 16) * 40, 11100 + (i - 16) * 40));
  assert.ok(longs(rows).slice(15).every(v => v === 0));
});

test('a breakout that closes back through the far edge is cancelled', () => {
  const rows = openingRange();
  rows.push(candle(15, 10990, 11080));
  rows.push(candle(16, 11060, 10900, 11060, 10890)); // closes below the lower edge minus the buffer: cancelled
  rows.push(candle(17, 10950, 11090, 11100, 11030)); // would have been a retest candle, but nothing is waiting
  assert.deepEqual(longs(rows).slice(15), [0, 0, 0]);
});

test('a breakout that waits longer than 15 bars is dropped', () => {
  const rows = openingRange();
  rows.push(candle(15, 10990, 11080));
  for (let i = 16; i <= 32; i++) rows.push(candle(i, 11300, 11310, 11340, 11270)); // stays far above, never touches
  rows.push(candle(33, 11060, 11090, 11100, 11030)); // touches now, but the wait has expired
  assert.equal(longs(rows).at(-1), 0);
});

test('a breakdown, retest and bearish close gives a short signal at the support level', () => {
  const rows = openingRange();
  rows.push(candle(15, 10010, 9920));
  rows.push(candle(16, 9940, 9915, 9970, 9900));
  const s = shorts(rows), l = longs(rows);
  assert.deepEqual([s[15], s[16]], [0, 1]);
  assert.deepEqual([l[15], l[16]], [0, 0]);
});

test('a candle with a small body does not confirm', () => {
  const rows = openingRange();
  rows.push(candle(15, 10990, 11080));
  rows.push(candle(16, 11060, 11063, 11200, 11035)); // bullish but the body is about 2% of the range
  assert.equal(longs(rows).at(-1), 0);
});

test('a new session starts a new range and nothing carries over', () => {
  const rows = openingRange();
  rows.push(candle(15, 10990, 11080));
  rows.push({...candle(0, 11080, 11090), timestamp: DAY + 86400000});
  const l = longs(rows);
  assert.equal(l.at(-1), null);
});

test('the series is causal: a prefix of the candles gives the same answers', () => {
  const rows = openingRange();
  rows.push(candle(15, 10990, 11080), candle(16, 11060, 11085, 11100, 11035), candle(17, 11085, 11120), candle(18, 11100, 11050));
  const full = longs(rows);
  for (const n of [16, 17, 18]) assert.deepEqual(longs(rows.slice(0, n)), full.slice(0, n));
});

test('operand validation', () => {
  assert.doesNotThrow(() => validateOperand({kind: 'rangemapLong', minutes: 15}));
  assert.throws(() => validateOperand({kind: 'rangemapLong', minutes: 3}), /RangeMap/);
  assert.throws(() => validateOperand({kind: 'rangemapShort', minutes: 15, extra: 1}), /RangeMap/);
  assert.equal(RM.tick, 5);
});

test('the module is exported for direct use', () => {
  assert.equal(rangemapSignals(openingRange(), 15).every(v => v === null), true);
});

test('the RangeMap template is a valid strategy that enters on the confirming candle and exits at 15:15', () => {
  const rows = openingRange();
  rows.push(candle(15, 10990, 11080), candle(16, 11060, 11085, 11100, 11035), candle(17, 11085, 11120));
  const s = {quantity: 1, maxOrderValue: 1e9, feeBps: 0, slippageBps: 0, ...templates['RangeMap breakout retest']};
  assert.doesNotThrow(() => validateStrategy(s));
  const compiled = compileStrategy(s, rows);
  assert.deepEqual([15, 16, 17].map(i => Boolean(compiled.entry(i))), [false, true, false]);
  const late = [{timestamp: Date.parse('2026-12-14T15:15:00+05:30'), open: 11100, high: 11110, low: 11090, close: 11100, volume: 10}];
  assert.equal(compileStrategy(s, [...rows, ...late]).exit(rows.length), true);
});
