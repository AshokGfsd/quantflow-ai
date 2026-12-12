import {test} from 'node:test';
import assert from 'node:assert/strict';
import {reconcilePaper} from './accounting.mjs';
import {markDay} from './valuation.mjs';

const ist = s => Date.parse(s + '+05:30');
const A = 'NSE_EQ|INE002A01018', B = 'NSE_EQ|INE848E01016';
const now = ist('2026-12-09T11:00:00');

// Builds fills with running cash and positions, as the ledger records them.
function ledger(initial, trades) {
  let cash = BigInt(initial); const pos = new Map();
  return trades.map(([time, instrument, side, qty, price, fee = 0], i) => {
    const value = BigInt(qty) * BigInt(price);
    cash += side === 'BUY' ? -(value + BigInt(fee)) : value - BigInt(fee);
    pos.set(instrument, (pos.get(instrument) ?? 0n) + (side === 'BUY' ? 1n : -1n) * BigInt(qty));
    return {instrument, side, quantity: String(qty), price: String(price), fee_paise: String(fee), executed_at_ms: String(ist(time)), seq: i + 1, cash_after: String(cash), position_after: String(pos.get(instrument))};
  });
}
function book(initial, trades) {
  const fills = ledger(initial, trades);
  const last = fills.at(-1), positions = new Map();
  for (const f of fills) positions.set(f.instrument, f.position_after);
  return reconcilePaper({initialCash: String(initial), expectedCash: last?.cash_after ?? String(initial), positions: [...positions].filter(([, q]) => q !== '0').map(([instrument, quantity]) => ({instrument, quantity})), fills, now});
}
const feed = quotes => ({state: 'CONNECTED', quotes: quotes.map(([instrument, ltp, close]) => ({instrument, pricePaise: String(ltp), previousClosePaise: close === null ? null : String(close), lastTradeAt: now - 1000, receivedAt: now - 500, stale: false}))});

test('start of day captures cash and positions before the first fill dated today', () => {
  const b = book(100000, [['2026-12-08T10:00:00', A, 'BUY', 10, 1000, 5], ['2026-12-09T09:30:00', B, 'BUY', 5, 2000]]);
  assert.deepEqual(b.startOfDay, {cashPaise: String(100000 - 10005), positions: [{instrument: A, quantity: '10'}], reliable: true});
  const quiet = book(100000, [['2026-12-08T10:00:00', A, 'BUY', 10, 1000]]);
  assert.deepEqual(quiet.startOfDay.positions, [{instrument: A, quantity: '10'}], 'with no fill today the final state is the start of day');
});

test('day P&L values overnight positions at the previous close, not their old cost', () => {
  const b = book(100000, [['2026-12-08T10:00:00', A, 'BUY', 10, 1000], ['2026-12-09T09:30:00', B, 'BUY', 5, 2000, 10]]);
  // A: previous close 1100, now 1050 => -500 today. B bought today at 2000 + 10 fee, now 1980 => -110.
  const d = markDay(b, feed([[A, 1050, 1100], [B, 1980, 1950]]), now);
  assert.equal(d.available, true);
  assert.equal(d.dayPnlPaise, String(-500 - 110));
  assert.equal(d.startOfDayEquityPaise, String(90000 + 10 * 1100));
});

test('a position sold today still counts its move from the previous close', () => {
  const b = book(100000, [['2026-12-08T10:00:00', A, 'BUY', 10, 1000], ['2026-12-09T10:00:00', A, 'SELL', 10, 900]]);
  const d = markDay(b, feed([[A, 950, 1000]]), now);
  assert.equal(d.dayPnlPaise, String(10 * (900 - 1000)));
});

test('missing previous close or stale mark makes day P&L unavailable, never zero', () => {
  const b = book(100000, [['2026-12-08T10:00:00', A, 'BUY', 10, 1000]]);
  const noClose = markDay(b, feed([[A, 1050, null]]), now);
  assert.deepEqual([noClose.available, noClose.missing], [false, [A]]);
  const stale = markDay(b, {state: 'CONNECTED', quotes: [{instrument: A, pricePaise: '1050', previousClosePaise: '1100', lastTradeAt: now - 60000, receivedAt: now - 60000, stale: true}]}, now);
  assert.equal(stale.available, false);
  assert.equal(markDay(b, null, now).available, false);
});

test('cash-only account has a day P&L of zero without any quotes', () => {
  const d = markDay(book(100000, []), null, now);
  assert.deepEqual([d.available, d.dayPnlPaise], [true, '0']);
});
