import {test} from 'node:test';
import assert from 'node:assert/strict';
import {aggregateCandles, candleSpacing, closesBucket, entryQuantity, validateProfile} from './profile.mjs';
import {backtest, validateStrategy} from './index.mjs';
import {decidePaper} from '../automation/paper-runner.mjs';

const DAY = Date.parse('2026-12-14T09:15:00+05:30'), MIN = 60000;
const minutes = (n, price = i => 100 + i) => Array.from({length: n}, (_, i) => ({timestamp: DAY + i * MIN, open: price(i), high: price(i) + 1, low: price(i) - 1, close: price(i), volume: 100}));
const base = {quantity: 1, maxOrderValue: 1e9, feeBps: 0, slippageBps: 0, entry: {left: {kind: 'close'}, op: 'gt', right: {kind: 'constant', value: 0}}, exit: {left: {kind: 'close'}, op: 'lt', right: {kind: 'constant', value: 0}}};

test('profiles are validated', () => {
  validateProfile({segment: 'NSE_EQ', timeframe: '5m', sizing: {mode: 'FIXED_VALUE', valuePaise: 500000}, maxTradesPerDay: 3, entryWindow: {start: '09:30', end: '15:00'}, eligibility: 'PAPER_AND_LIVE'});
  for (const bad of [{}, {segment: 'NSE_FO'}, {timeframe: '2m'}, {sizing: {mode: 'RISK'}}, {sizing: {mode: 'FIXED_VALUE', valuePaise: 50}}, {sizing: {mode: 'FIXED_QUANTITY', valuePaise: 5}},
    {maxTradesPerDay: 0}, {entryWindow: {start: '09:00', end: '10:00'}}, {entryWindow: {start: '11:00', end: '10:00'}}, {entryWindow: {start: '10:00', end: '15:45'}}, {eligibility: 'LIVE'}, {other: 1}])
    assert.throws(() => validateProfile(bad), /Invalid/, JSON.stringify(bad));
  assert.throws(() => validateStrategy({...base, profile: {timeframe: '4m'}}), /Invalid timeframe/);
});

test('1-minute candles group into session-aligned candles', () => {
  const five = aggregateCandles(minutes(12), 5);
  assert.equal(five.length, 2, 'the third group has not closed yet');
  assert.deepEqual(five[0], {timestamp: DAY, open: 100, high: 105, low: 99, close: 104, volume: 500});
  assert.equal(five[1].timestamp, DAY + 5 * MIN);
  assert.equal(aggregateCandles(minutes(12), 5, {complete: false}).length, 3);
  assert.deepEqual([closesBucket(DAY + 4 * MIN, 5), closesBucket(DAY + 5 * MIN, 5), closesBucket(DAY + 59 * MIN, 60)], [true, false, true]);
  assert.equal(candleSpacing(minutes(10)), 1);
  assert.equal(candleSpacing(five), 5);
});

test('fixed-value sizing buys whole shares only', () => {
  const s = {...base, profile: {sizing: {mode: 'FIXED_VALUE', valuePaise: 1050}}};
  assert.equal(entryQuantity(s, 100n), 10n);
  assert.equal(entryQuantity(s, 2000n), 0n);
  assert.equal(entryQuantity(base, 100n), 1n);
});

test('backtests group 1-minute candles, cap daily entries and respect the entry window', () => {
  const alternating = i => 100 + (i % 2 ? -50 : 50);
  const s = {...base, exit: {left: {kind: 'close'}, op: 'lt', right: {kind: 'constant', value: 100}}, entry: {left: {kind: 'close'}, op: 'gt', right: {kind: 'constant', value: 100}}};
  const uncapped = backtest(s, minutes(60, alternating), 1e7);
  const capped = backtest({...s, profile: {maxTradesPerDay: 2}}, minutes(60, alternating), 1e7);
  assert.ok(uncapped.trades.filter(t => t.side === 'BUY').length > 2);
  assert.equal(capped.trades.filter(t => t.side === 'BUY').length, 2);
  assert.ok(capped.filters.examples.some(e => e.reasons.includes('maximum 2 entries per day reached')));
  const windowed = backtest({...s, profile: {entryWindow: {start: '09:40', end: '09:50'}}}, minutes(60, alternating), 1e7);
  assert.ok(windowed.trades.filter(t => t.side === 'BUY').every(t => t.signalTimestamp >= DAY + 25 * MIN && t.signalTimestamp < DAY + 35 * MIN));
  const grouped = backtest({...base, profile: {timeframe: '15m'}}, minutes(60), 1e7);
  assert.deepEqual([grouped.profile.aggregatedFrom, grouped.profile.candles], ['1m', 4]);
  const mismatch = backtest({...base, profile: {timeframe: '15m'}}, aggregateCandles(minutes(60), 5), 1e7);
  assert.match(mismatch.warnings[0], /5 minutes apart but the strategy timeframe is 15 minutes/);
  const sized = backtest({...base, profile: {sizing: {mode: 'FIXED_VALUE', valuePaise: 1000}}}, minutes(5), 1e7);
  assert.equal(sized.trades[0].quantity, '9', '₹10 buys 9 shares at 101 paise');
});

test('paper decisions wait for the timeframe candle, cap entries and size by value', () => {
  const quote = {pricePaise: '100', lastTradeAt: 0};
  const at = n => ({candles: minutes(n), now: DAY + n * MIN + 5000});
  const s = {...base, profile: {timeframe: '5m', maxTradesPerDay: 1, sizing: {mode: 'FIXED_VALUE', valuePaise: 1000}}};
  const waiting = decidePaper({strategy: s, ...at(7), held: 0n, quote});
  assert.deepEqual([waiting.decision, waiting.reason], ['HOLD', 'Waiting for the 5m candle to close']);
  const ready = decidePaper({strategy: s, ...at(10), held: 0n, quote});
  assert.deepEqual([ready.decision, String(ready.order.quantity)], ['BUY', '10']);
  const capped = decidePaper({strategy: s, ...at(10), held: 0n, quote, entriesToday: 1});
  assert.deepEqual([capped.decision, capped.reason], ['SKIP', 'Maximum 1 entries today reached']);
  const protective = decidePaper({strategy: s, ...at(7), held: 5n, quote, protection: {exitReason: 'Stop loss reached', entryBlocked: false}});
  assert.equal(protective.decision, 'EXIT', 'protective exits do not wait for the timeframe');
  const tooSmall = decidePaper({strategy: {...s, profile: {sizing: {mode: 'FIXED_VALUE', valuePaise: 100}}}, ...at(10), held: 0n, quote: {pricePaise: '500', lastTradeAt: 0}});
  assert.equal(tooSmall.decision, 'REJECT');
});
