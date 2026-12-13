import {test} from 'node:test';
import assert from 'node:assert/strict';
import {validateEntryControls, checkEntryControls, checkPriceBand, controlsView, controlsRow} from './portfolio-risk.mjs';
import {reconcilePaper} from './accounting.mjs';

const controls = {max_risk_per_trade: '1000', max_orders_per_minute: 3, max_price_deviation_bps: 50, max_consecutive_losses: 2};

test('validation accepts undefined, null and bounded values only', () => {
  assert.deepEqual(validateEntryControls({maxRiskPerTrade: '500', maxOrdersPerMinute: null}), {maxRiskPerTrade: '500', maxOrdersPerMinute: null, maxPriceDeviationBps: undefined, maxConsecutiveLosses: undefined});
  assert.throws(() => validateEntryControls({maxOrdersPerMinute: 0}), /maxOrdersPerMinute/);
  assert.throws(() => validateEntryControls({maxPriceDeviationBps: 5001}), /maxPriceDeviationBps/);
  assert.throws(() => validateEntryControls({maxConsecutiveLosses: 1.5}), /maxConsecutiveLosses/);
  assert.throws(() => validateEntryControls({maxRiskPerTrade: 500}), /Invalid portfolio risk amount/);
});

test('risk per trade uses the stop-loss when there is one, the whole order otherwise', () => {
  const base = {controls, fee: 10n, recentOrders: 0, consecutiveLosses: 0};
  assert.doesNotThrow(() => checkEntryControls({...base, value: 20000n, stopLossBps: 495}));
  assert.throws(() => checkEntryControls({...base, value: 20000n, stopLossBps: 500}), /risk per trade/);
  assert.throws(() => checkEntryControls({...base, value: 1000n, stopLossBps: null}), /risk per trade/);
  assert.doesNotThrow(() => checkEntryControls({...base, value: 990n, stopLossBps: null}));
});

test('order rate and losing streak', () => {
  const base = {controls: {...controls, max_risk_per_trade: null}, value: 1n, fee: 0n, stopLossBps: null};
  assert.doesNotThrow(() => checkEntryControls({...base, recentOrders: 2, consecutiveLosses: 1}));
  assert.throws(() => checkEntryControls({...base, recentOrders: 3, consecutiveLosses: 0}), /order rate limit reached/);
  assert.throws(() => checkEntryControls({...base, recentOrders: 0, consecutiveLosses: 2}), /circuit breaker tripped after 2/);
  assert.doesNotThrow(() => checkEntryControls({controls: null}));
});

test('price band needs a fresh quote and compares in basis points', () => {
  const now = 1_000_000, feed = ltp => ({state: 'CONNECTED', quotes: [{instrument: 'X', pricePaise: ltp, lastTradeAt: now - 1000, stale: false}]});
  assert.doesNotThrow(() => checkPriceBand({controls, instrument: 'X', price: 10050n, feed: feed('10000'), now}));
  assert.throws(() => checkPriceBand({controls, instrument: 'X', price: 10051n, feed: feed('10000'), now}), /price deviation limit reached/);
  assert.throws(() => checkPriceBand({controls, instrument: 'X', price: 9949n, feed: feed('10000'), now}), /price deviation limit reached/);
  assert.throws(() => checkPriceBand({controls, instrument: 'Y', price: 10000n, feed: feed('10000'), now}), /fresh observed quote/);
  assert.throws(() => checkPriceBand({controls, instrument: 'X', price: 10000n, feed: {state: 'CONNECTED', quotes: [{instrument: 'X', pricePaise: '10000', lastTradeAt: now - 60000, stale: false}]}, now}), /fresh observed quote/);
  assert.doesNotThrow(() => checkPriceBand({controls: {...controls, max_price_deviation_bps: null}, instrument: 'Y', price: 1n, feed: null, now}));
});

test('view and row round-trip, keeping unspecified values', () => {
  const row = controlsRow({max_risk_per_trade: '900', max_orders_per_minute: 5, max_price_deviation_bps: null, max_consecutive_losses: 3}, {maxOrdersPerMinute: null, maxConsecutiveLosses: undefined, maxRiskPerTrade: undefined, maxPriceDeviationBps: 25});
  assert.deepEqual(row, {max_risk_per_trade: '900', max_orders_per_minute: null, max_price_deviation_bps: 25, max_consecutive_losses: 3});
  assert.deepEqual(controlsView(row), {maxRiskPerTrade: '900', maxOrdersPerMinute: null, maxPriceDeviationBps: 25, maxConsecutiveLosses: 3});
});

test('losing streak counts today\'s closed trades and resets on a win', () => {
  const ist = s => String(Date.parse(s + '+05:30'));
  let cash = 10000n, pos = 0n, seq = 0;
  const fill = (time, side, qty, price) => { const v = BigInt(qty) * BigInt(price); cash += side === 'BUY' ? -v : v; pos += side === 'BUY' ? BigInt(qty) : -BigInt(qty); return {instrument: 'X', side, quantity: String(qty), price: String(price), fee_paise: '0', executed_at_ms: ist(time), seq: ++seq, cash_after: String(cash), position_after: String(pos)}; };
  const fills = [fill('2026-12-08T10:00:00', 'BUY', 4, 100), fill('2026-12-08T11:00:00', 'SELL', 1, 90), fill('2026-12-09T10:00:00', 'SELL', 1, 90), fill('2026-12-09T10:05:00', 'SELL', 1, 110), fill('2026-12-09T10:10:00', 'SELL', 1, 95)];
  const r = reconcilePaper({initialCash: '10000', expectedCash: String(cash), positions: [], fills, now: Date.parse('2026-12-09T11:00:00+05:30')});
  assert.equal(r.consecutiveLossesToday, 1, 'yesterday\'s loss does not count and today\'s win reset the streak');
});
