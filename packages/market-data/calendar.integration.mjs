import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {createPaperPool} from '../paper-store/pool.mjs';
import {migratePaper} from '../paper-store/migrate.mjs';
import {CalendarStore} from './calendar-store.mjs';
import {TradingCalendar} from './calendar.mjs';

const pool = createPaperPool();
before(async () => { await migratePaper(pool); await pool.query("DELETE FROM exchange_calendar_days WHERE exchange='NSE_EQ'"); await pool.query("DELETE FROM exchange_calendar_syncs WHERE exchange='NSE_EQ'"); });
after(async () => pool.end());

const clock = () => Date.parse('2027-01-04T08:00:00+05:30');
const entries = [
  {date: '2027-01-26', kind: 'HOLIDAY', description: 'Republic Day'},
  {date: '2027-10-31', kind: 'SPECIAL_SESSION', description: 'Muhurat trading'}
];

test('broker holiday sync persists in MySQL and survives a restart', async () => {
  const broker = {access: async (provider, operation) => { assert.deepEqual([provider, operation], ['upstox', 'holidays']); return entries; }};
  const first = new CalendarStore({pool, broker, calendar: new TradingCalendar(), clock});
  const status = await first.sync();
  assert.equal(status.today.status, 'TRADING');
  assert.ok(status.coverage.some(c => c.year === 2027 && c.sources.some(s => s.kind === 'BROKER_API' && s.ref === 'UPSTOX')));

  await first.sync();
  const [[count]] = await pool.query("SELECT COUNT(*) AS n FROM exchange_calendar_days WHERE exchange='NSE_EQ' AND source='UPSTOX'");
  assert.equal(Number(count.n), 2, 'a repeated sync replaces the year');

  const restarted = new TradingCalendar();
  await new CalendarStore({pool, broker: null, calendar: restarted, clock}).load();
  assert.equal(restarted.day('2027-01-26').status, 'HOLIDAY');
  assert.equal(restarted.day('2027-10-31').status, 'SPECIAL_SESSION');
  assert.equal(restarted.day('2027-01-04').status, 'TRADING');
});

test('a failed sync leaves the stored calendar untouched', async () => {
  const broker = {access: async () => { throw Error('Invalid operation: broker request limited'); }};
  const store = new CalendarStore({pool, broker, calendar: new TradingCalendar(), clock});
  await store.load();
  await assert.rejects(store.sync(), /broker request limited/);
  assert.equal(store.status().today.status, 'TRADING');
  const [[count]] = await pool.query("SELECT COUNT(*) AS n FROM exchange_calendar_days WHERE exchange='NSE_EQ'");
  assert.equal(Number(count.n), 2);
});
