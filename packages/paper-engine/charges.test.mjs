import {test} from 'node:test';
import assert from 'node:assert/strict';
import {equityCharges, validateCostModel, brokerageFor, NSE_EQ_CHARGE_SCHEDULE} from './charges.mjs';
import {backtest} from '../strategy-engine/index.mjs';
import {portfolioBacktest} from '../strategy-engine/portfolio.mjs';

const model = (product = 'DELIVERY', brokerage = {bps: 0, minPaise: 0, maxPaise: 0}, dpSellPaise = 0) => ({kind: 'NSE_EQ_STATUTORY', product, brokerage, dpSellPaise});

test('delivery buy of Rs 1 lakh: STT 0.1%, Rs 307/crore exchange, Rs 10/crore SEBI, 0.015% stamp, GST on brokerage+exchange+SEBI', () => {
  const c = equityCharges({side: 'BUY', valuePaise: 10000000n, model: model()});
  assert.deepEqual(c, {brokerage: 0n, stt: 10000n, exchange: 307n, sebi: 10n, stamp: 1500n, dp: 0n, gst: 58n, total: 11875n});
});

test('delivery sell pays STT and DP but no stamp duty; GST includes the DP charge', () => {
  const c = equityCharges({side: 'SELL', valuePaise: 10000000n, model: model('DELIVERY', {bps: 0, minPaise: 2000, maxPaise: 2000}, 2000)});
  assert.equal(c.stt, 10000n);
  assert.equal(c.stamp, 0n);
  assert.equal(c.dp, 2000n);
  assert.equal(c.gst, (2000n + 307n + 10n + 2000n) * 18n / 100n + 1n, 'GST rounds up to the paise');
});

test('intraday: STT only on the sell (0.025%), stamp only on the buy (0.003%), no DP charge', () => {
  const m = model('INTRADAY', {bps: 0, minPaise: 0, maxPaise: 0}, 2000);
  const buy = equityCharges({side: 'BUY', valuePaise: 10000000n, model: m});
  const sell = equityCharges({side: 'SELL', valuePaise: 10000000n, model: m});
  assert.deepEqual([buy.stt, buy.stamp, buy.dp], [0n, 300n, 0n]);
  assert.deepEqual([sell.stt, sell.stamp, sell.dp], [2500n, 0n, 0n]);
});

test('every component rounds up, so small fills never round a charge to zero', () => {
  const c = equityCharges({side: 'BUY', valuePaise: 1000n, model: model()});
  assert.deepEqual([c.stt, c.exchange, c.sebi, c.stamp], [1n, 1n, 1n, 1n]);
});

test('brokerage plans: flat Rs 20, Rs 20 or 0.05% whichever lower, and zero', () => {
  assert.equal(brokerageFor(10000000n, {bps: 0, minPaise: 2000, maxPaise: 2000}), 2000n);
  assert.equal(brokerageFor(1000000n, {bps: 5, minPaise: 0, maxPaise: 2000}), 500n);
  assert.equal(brokerageFor(100000000n, {bps: 5, minPaise: 0, maxPaise: 2000}), 2000n);
  assert.equal(brokerageFor(100000000n, {bps: 0, minPaise: 0, maxPaise: 0}), 0n);
});

test('cost model validation is strict', () => {
  assert.throws(() => validateCostModel({kind: 'NSE_EQ_STATUTORY', product: 'DELIVERY', brokerage: {bps: 0, minPaise: 0, maxPaise: 0}}), /Invalid cost model/);
  assert.throws(() => validateCostModel(model('MARGIN')), /Invalid cost model/);
  assert.throws(() => validateCostModel(model('DELIVERY', {bps: 0, minPaise: 3000, maxPaise: 2000})), /Invalid brokerage plan/);
  assert.throws(() => validateCostModel(model('DELIVERY', {bps: 1.5, minPaise: 0, maxPaise: 0})), /Invalid brokerage plan/);
  assert.throws(() => equityCharges({side: 'BUY', valuePaise: 0n, model: model()}), /Invalid charge input/);
});

test('the schedule cites its sources and the date its rates were verified from', () => {
  assert.equal(NSE_EQ_CHARGE_SCHEDULE.verifiedFrom, '2026-03-01');
  assert.ok(NSE_EQ_CHARGE_SCHEDULE.sources.some(s => s.ref === 'NSE/FA/73061'));
  assert.ok(NSE_EQ_CHARGE_SCHEDULE.sources.some(s => s.ref === 'NSE/FATAX/73524'));
});

const day = Date.parse('2026-12-01T09:15:00+05:30');
const candles = [100, 110, 120, 115, 130, 125].map((p, i) => ({timestamp: day + i * 86400000, open: p * 100, high: p * 100, low: p * 100, close: p * 100, volume: 1000}));
const strategy = {entry: {left: {kind: 'close'}, op: 'gt', right: {kind: 'constant', value: 10500}}, exit: {left: {kind: 'close'}, op: 'lt', right: {kind: 'constant', value: 11800}}, quantity: 10, maxOrderValue: 10000000, feeBps: 5, slippageBps: 0};

test('backtest with the statutory model charges every fill, totals the breakdown and ignores feeBps', () => {
  const m = model('DELIVERY', {bps: 0, minPaise: 2000, maxPaise: 2000}, 2000);
  const r = backtest(strategy, candles, 1000000, m);
  assert.equal(r.trades.length, 3);
  assert.deepEqual(r.trades[0].charges, {brokerage: '2000', stt: '120', exchange: '4', sebi: '1', stamp: '18', dp: '0', gst: '361', total: '2504'});
  assert.equal(r.fees, r.charges.total);
  assert.equal(BigInt(r.charges.total), r.trades.reduce((a, t) => a + BigInt(t.fee), 0n));
  assert.match(r.assumptions, /feeBps is not used/);
  const flat = backtest(strategy, candles, 1000000);
  assert.equal(flat.costModel, null);
  assert.equal(flat.charges, undefined);
  assert.notEqual(flat.fees, r.fees);
});

test('a buy that cannot cover its statutory charges is rejected, not filled', () => {
  const m = model('DELIVERY', {bps: 0, minPaise: 2000, maxPaise: 2000}, 0);
  const short = backtest(strategy, candles, 10 * 12000 + 2503, m);
  assert.deepEqual(short.rejections[0], {timestamp: candles[2].timestamp, side: 'BUY', reason: 'Capital, order value, price or volume constraint'});
  assert.notEqual(short.trades[0]?.timestamp, candles[2].timestamp, 'the unaffordable fill never happens');
  const exact = backtest(strategy, candles, 10 * 12000 + 2504, m);
  assert.equal(exact.trades[0].timestamp, candles[2].timestamp, 'one paise more covers price plus charges');
});

test('portfolio backtest applies the same model per fill', () => {
  const protection = {stopLossBps: null, targetProfitBps: null, trailingStopBps: null, cooldownBars: 0};
  const limits = {maxDailyOrders: 10, maxOpenPositions: 5, maxGrossCost: '100000000', maxDailyBuyValue: '100000000'};
  const series = ['NSE_EQ|INE002A01018', 'NSE_EQ|INE848E01016'].map(instrument => ({instrument, strategy, candles, protection}));
  const r = portfolioBacktest({series, initialCapital: 10000000, limits, costModel: model()});
  assert.ok(r.trades.length > 0);
  assert.ok(r.trades.every(t => t.charges && t.fee === t.charges.total));
  assert.equal(r.fees, r.charges.total);
  assert.throws(() => portfolioBacktest({series, initialCapital: 10000000, limits, costModel: {kind: 'FLAT'}}), /Invalid cost model/);
});
