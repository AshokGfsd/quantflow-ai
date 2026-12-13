import {test} from 'node:test';
import assert from 'node:assert/strict';
import {TradingCalendar, NSE_EQ_BASELINE, normalizeUpstoxHolidays, istDate, calendarSnapshot} from './calendar.mjs';
import {CalendarStore} from './calendar-store.mjs';
import {sessionGuard} from '../automation/paper-runner.mjs';
import {observedQuote} from '../paper-store/pending.mjs';

const at = s => Date.parse(s + '+05:30');

test('2026 baseline matches the NSE circulars: 15 weekday holidays plus the 15 January election holiday', () => {
  const holidays = Object.keys(NSE_EQ_BASELINE[2026].holidays);
  assert.equal(holidays.length, 16);
  assert.ok(holidays.every(d => ![0, 6].includes(new Date(d + 'T12:00:00Z').getUTCDay())), 'every listed holiday is a weekday');
  assert.deepEqual(NSE_EQ_BASELINE[2026].sources.map(s => s.ref), ['NSE/FAOP/71777', 'NSE/CMTR/72260']);
});

test('day status: trading, weekend, holiday, special session and unverified year', () => {
  const c = new TradingCalendar();
  assert.equal(c.day('2026-12-09').status, 'TRADING');
  assert.equal(c.day('2026-12-12').status, 'WEEKEND');
  assert.deepEqual([c.day('2026-12-25').status, c.day('2026-12-25').description], ['HOLIDAY', 'Christmas']);
  assert.equal(c.day('2026-01-15').status, 'HOLIDAY');
  assert.equal(c.day('2026-11-08').status, 'SPECIAL_SESSION');
  assert.equal(c.day('2027-01-04').status, 'UNVERIFIED');
  assert.equal(c.day('2027-01-02').status, 'WEEKEND');
  assert.equal(c.isTradingDay('2027-01-04'), false, 'an unverified year is never a trading day');
  assert.throws(() => c.day('2026-02-30'), /Invalid calendar date/);
});

test('next trading day skips holidays and weekends and stops at an unverified year', () => {
  const c = new TradingCalendar();
  assert.equal(c.nextTradingDay('2026-12-24'), '2026-12-28');
  assert.equal(c.nextTradingDay('2026-11-06'), '2026-11-09');
  assert.equal(c.nextTradingDay('2026-11-09'), '2026-11-11');
  assert.equal(c.nextTradingDay('2026-12-31'), null);
  assert.deepEqual(c.upcoming('2026-12-12').map(d => [d.date, d.status]), [['2026-12-25', 'HOLIDAY'], ['2027-01-01', 'UNVERIFIED']]);
});

test('IST date boundary follows Asia/Kolkata midnight', () => {
  assert.equal(istDate(Date.parse('2026-12-24T18:29:59Z')), '2026-12-24');
  assert.equal(istDate(Date.parse('2026-12-24T18:30:00Z')), '2026-12-25');
});

const upstox = {
  status: 'success',
  data: [
    {date: '2027-01-26', description: 'Republic Day', holiday_type: 'TRADING_HOLIDAY', closed_exchanges: ['NSE', 'NFO', 'BSE'], open_exchanges: []},
    {date: '2027-02-17', description: 'Settlement holiday', holiday_type: 'SETTLEMENT_HOLIDAY', closed_exchanges: [], open_exchanges: [{exchange: 'NSE', start_time: 1, end_time: 2}]},
    {date: '2027-03-22', description: 'Commodity only', holiday_type: 'TRADING_HOLIDAY', closed_exchanges: ['MCX'], open_exchanges: [{exchange: 'NSE', start_time: 1, end_time: 2}]},
    {date: '2027-10-31', description: 'Muhurat\u0007 trading', holiday_type: 'SPECIAL_TIMING', closed_exchanges: [], open_exchanges: [{exchange: 'NSE', start_time: 1, end_time: 2}]}
  ]
};

test('Upstox holiday response keeps only NSE closures and special sessions', () => {
  assert.deepEqual(normalizeUpstoxHolidays(upstox, 2027), [
    {date: '2027-01-26', kind: 'HOLIDAY', description: 'Republic Day'},
    {date: '2027-10-31', kind: 'SPECIAL_SESSION', description: 'Muhurat  trading'}
  ]);
  assert.throws(() => normalizeUpstoxHolidays(upstox, 2026), /Invalid holiday date/, 'a response for another year is refused');
  assert.throws(() => normalizeUpstoxHolidays({status: 'success', data: []}, 2027), /no NSE trading holiday/, 'an empty list never verifies a year');
  assert.throws(() => normalizeUpstoxHolidays({status: 'error'}, 2027), /Invalid holiday response/);
  assert.throws(() => normalizeUpstoxHolidays({status: 'success', data: [{date: '2027-13-01', closed_exchanges: ['NSE']}]}, 2027), /Invalid holiday date/);
});

test('a broker sync covers a new year; a holiday from either source closes the day; disagreements are listed', () => {
  const c = new TradingCalendar();
  c.setSynced([{source: 'UPSTOX', year: 2027, entries: normalizeUpstoxHolidays(upstox, 2027)}]);
  assert.equal(c.day('2027-01-04').status, 'TRADING');
  assert.equal(c.day('2027-01-26').status, 'HOLIDAY');
  c.setSynced([{source: 'UPSTOX', year: 2026, entries: [{date: '2026-12-25', kind: 'HOLIDAY', description: 'Christmas'}, {date: '2026-12-09', kind: 'HOLIDAY', description: 'Extra closure'}]}]);
  assert.equal(c.day('2026-12-09').status, 'HOLIDAY', 'a broker-announced closure is honored');
  assert.equal(c.day('2026-01-26').status, 'HOLIDAY', 'a broker sync cannot reopen a circular holiday');
  assert.ok(c.discrepancies().some(d => d.date === '2026-12-09' && d.baseline === null && d.UPSTOX === 'HOLIDAY'));
  assert.ok(c.discrepancies().some(d => d.date === '2026-01-26' && d.baseline === 'HOLIDAY' && d.UPSTOX === null));
});

test('paper session and pending quotes refuse holidays and unverified years', () => {
  const c = new TradingCalendar();
  const timing = day => ({start: at(day + 'T09:15:00'), end: at(day + 'T15:30:00')});
  assert.deepEqual(sessionGuard(timing('2026-12-09'), at('2026-12-09T10:00:00'), c), {start: at('2026-12-09T09:15:00'), end: at('2026-12-09T15:00:00')});
  assert.throws(() => sessionGuard(timing('2026-12-25'), at('2026-12-25T10:00:00'), c), /regular continuous paper session unavailable/);
  assert.throws(() => sessionGuard(timing('2027-01-04'), at('2027-01-04T10:00:00'), c), /regular continuous paper session unavailable/);
  const instrument = 'NSE_EQ|INE002A01018';
  const feed = now => ({state: 'CONNECTED', marketStatus: 'NORMAL_OPEN', quotes: [{instrument, pricePaise: '100', lastTradeAt: now - 100, receivedAt: now, stale: false}]});
  assert.notEqual(observedQuote(feed(at('2026-12-09T10:00:00')), instrument, at('2026-12-09T10:00:00'), c), null);
  assert.equal(observedQuote(feed(at('2026-12-25T10:00:00')), instrument, at('2026-12-25T10:00:00'), c), null);
  assert.equal(observedQuote(feed(at('2027-01-04T10:00:00')), instrument, at('2027-01-04T10:00:00'), c), null);
});

test('snapshot reports today, next trading day, coverage with sources and no execution permission', () => {
  const s = calendarSnapshot(new TradingCalendar(), at('2026-12-25T11:00:00'));
  assert.equal(s.today.status, 'HOLIDAY');
  assert.equal(s.nextTradingDay, '2026-12-28');
  assert.deepEqual(s.coverage.map(c => c.year), [2026]);
  assert.equal(s.coverage[0].sources[0].kind, 'EXCHANGE_CIRCULAR');
  assert.equal(s.executionAllowed, false);
});

function fakePool() {
  const days = [], syncs = [];
  const run = async (sql, args = []) => {
    if (/^DELETE FROM exchange_calendar_days/.test(sql)) { for (let i = days.length - 1; i >= 0; i--) if (days[i].day >= args[0] && days[i].day <= args[1]) days.splice(i, 1); return [{}]; }
    if (/^INSERT INTO exchange_calendar_days/.test(sql)) { days.push({source: 'UPSTOX', day: args[0], kind: args[1], description: args[2]}); return [{}]; }
    if (/^INSERT INTO exchange_calendar_syncs/.test(sql)) { const i = syncs.findIndex(s => s.calendar_year === args[0]); const row = {source: 'UPSTOX', calendar_year: args[0], retrieved_at: new Date(0)}; if (i >= 0) syncs[i] = row; else syncs.push(row); return [{}]; }
    if (/FROM exchange_calendar_syncs/.test(sql)) return [syncs];
    if (/FROM exchange_calendar_days/.test(sql)) return [days.slice().sort((a, b) => a.day.localeCompare(b.day))];
    throw Error('Unexpected SQL ' + sql);
  };
  const connection = {beginTransaction: async () => {}, commit: async () => {}, rollback: async () => {}, release() {}, destroy() {}, execute: run, query: run};
  return {query: run, execute: run, getConnection: async () => connection, days, syncs};
}

test('calendar store syncs the current year from the broker and feeds the shared calendar', async () => {
  const pool = fakePool(), calendar = new TradingCalendar();
  let calls = 0;
  const broker = {status: async () => [{provider: 'upstox', authorized: true}], access: async (provider, operation, input) => { calls++; assert.deepEqual([provider, operation, input], ['upstox', 'holidays', {year: 2027}]); return normalizeUpstoxHolidays(upstox, 2027); }};
  const store = new CalendarStore({pool, broker, calendar, clock: () => at('2027-01-04T08:00:00')});
  assert.equal(store.status().today.status, 'UNVERIFIED');
  await store.tick();
  assert.equal(calls, 1);
  assert.equal(store.status().today.status, 'TRADING');
  assert.equal(calendar.day('2027-01-26').status, 'HOLIDAY');
  await store.tick();
  assert.equal(calls, 1, 'a successful sync is not repeated within the day');
  await store.sync();
  assert.equal(pool.days.length, 2, 'a re-sync replaces the year instead of duplicating it');
});

test('a failed sync keeps the baseline and reports why', async () => {
  const calendar = new TradingCalendar();
  const store = new CalendarStore({pool: fakePool(), broker: {access: async () => { throw Error('Invalid operation: broker authorization required'); }}, calendar, clock: () => at('2026-12-24T09:00:00')});
  await assert.rejects(store.sync(), /broker authorization required/);
  assert.equal(store.status().lastSyncError, 'broker authorization required');
  assert.equal(store.status().today.status, 'TRADING');
});
