import test from 'node:test';
import assert from 'node:assert/strict';
import {closedLots, financialYear, fyBounds, taxCsv, taxReport} from './tax-export.mjs';

const at = s => String(Date.parse(s));
const fill = (orderId, side, quantity, price, feePaise, when, instrument = 'NSE_EQ|INE002A01018', charges) => ({orderId, side, quantity: String(quantity), price: String(price), feePaise: String(feePaise), executedAtMs: at(when), instrument, ...(charges ? {charges} : {})});

test('FIFO lots split charges by quantity and the parts add up exactly', () => {
  const {lots, open} = closedLots([
    fill('s1', 'SELL', 12, 12000, 25, '2026-12-14T10:00:00+05:30'),
    fill('b1', 'BUY', 10, 10000, 31, '2026-12-11T10:00:00+05:30'),
    fill('b2', 'BUY', 5, 11000, 10, '2026-12-11T11:00:00+05:30'),
  ]);
  assert.deepEqual(lots.map(l => [l.buyOrderId, String(l.quantity), String(l.buyChargesPaise), String(l.sellChargesPaise), String(l.netPaise), l.category, l.holdingDays]), [
    ['b1', '10', '31', '20', String(120000 - 100000 - 31 - 20), 'SHORT_TERM', 3],
    ['b2', '2', '4', '5', String(24000 - 22000 - 4 - 5), 'SHORT_TERM', 3],
  ]);
  assert.equal(lots.reduce((a, l) => a + l.sellChargesPaise, 0n), 25n);
  assert.deepEqual(open.map(o => [o.orderId, String(o.quantity)]), [['b2', '3']]);
});

test('intraday, short term and long term follow IST dates and the first anniversary', () => {
  const lot = (buy, sell) => closedLots([fill('b', 'BUY', 1, 100, 0, buy), fill('s', 'SELL', 1, 100, 0, sell)]).lots[0].category;
  assert.equal(lot('2026-12-11T09:20:00+05:30', '2026-12-11T15:20:00+05:30'), 'INTRADAY');
  assert.equal(lot('2026-12-10T23:30:00+05:30', '2026-12-11T00:30:00+05:30'), 'SHORT_TERM', 'different IST dates');
  assert.equal(lot('2025-12-12T10:00:00+05:30', '2026-12-12T10:00:00+05:30'), 'SHORT_TERM', 'exactly 12 months is not more than 12');
  assert.equal(lot('2025-12-12T10:00:00+05:30', '2026-12-13T10:00:00+05:30'), 'LONG_TERM');
});

test('financial years run 1 April to 31 March in IST', () => {
  assert.equal(financialYear(Date.parse('2027-03-31T23:59:00+05:30')), '2026-27');
  assert.equal(financialYear(Date.parse('2027-04-01T00:00:00+05:30')), '2027-28');
  assert.deepEqual(fyBounds('2026-27'), [Date.parse('2026-04-01T00:00:00+05:30'), Date.parse('2027-04-01T00:00:00+05:30')]);
  assert.equal(fyBounds('1999-00')[0], Date.parse('1999-04-01T00:00:00+05:30'));
  for (const bad of ['2026', '2026-28', '26-27', null]) assert.throws(() => fyBounds(bad), /financial year/);
});

test('report counts lots in the year of the sell, keeps STT and flags unmatched sells', () => {
  const c = stt => ({stt: String(stt), total: '0'});
  const fills = [
    fill('b1', 'BUY', 2, 10000, 30, '2026-03-30T10:00:00+05:30', undefined, c(20)),
    fill('s1', 'SELL', 1, 11000, 15, '2026-03-31T10:00:00+05:30', undefined, c(11)),
    fill('s2', 'SELL', 1, 12000, 15, '2026-04-02T10:00:00+05:30', undefined, c(12)),
    fill('x', 'SELL', 4, 5000, 0, '2026-05-01T10:00:00+05:30', 'NSE_EQ|INE467B01029'),
  ];
  const r = taxReport(fills, '2026-27');
  assert.deepEqual(r.lots.map(l => [l.sellOrderId, l.buyChargesPaise, l.sttPaise, l.netPaise]), [['s2', '15', '22', String(12000 - 10000 - 15 - 15)]]);
  assert.deepEqual(r.summary.find(s => s.category === 'SHORT_TERM'), {category: 'SHORT_TERM', label: 'Short term (held 12 months or less)', lots: 1, buyValuePaise: '10000', sellValuePaise: '12000', chargesPaise: '30', netPaise: '1970'});
  assert.deepEqual(r.unmatchedSells.map(u => [u.orderId, u.quantity]), [['x', '4']]);
  assert.equal(taxReport(fills, '2025-26').lots[0].sellOrderId, 's1');
});

test('CSV escapes text and neutralises spreadsheet formulas', () => {
  const r = taxReport([fill('=HYPERLINK("x")', 'BUY', 1, 100, 0, '2026-06-01T10:00:00+05:30', '=cmd'), fill('s,1', 'SELL', 1, 90, 0, '2026-06-02T10:00:00+05:30', '=cmd')], '2026-27');
  const csv = taxCsv(r), line = csv.split('\n').find(l => l.startsWith('2026-27,SHORT_TERM,'));
  assert.ok(line.includes(`'=cmd`));
  assert.ok(line.endsWith(`"'=HYPERLINK(""x"")","s,1"`), line);
  assert.ok(line.includes('"s,1"'));
  assert.ok(line.includes(',-0.10,'), 'negative amounts stay numbers');
  assert.ok(csv.startsWith('# Simulated paper trades.'));
});
