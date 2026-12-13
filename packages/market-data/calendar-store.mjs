import {nseCalendar, istDate, calendarSnapshot} from './calendar.mjs';

const SYNC_INTERVAL_MS = 20 * 60 * 60 * 1000;
const RETRY_MS = 60 * 60 * 1000;

async function tx(pool, fn) {
  const c = await pool.getConnection();
  try { await c.beginTransaction(); const r = await fn(c); await c.commit(); return r; }
  catch (e) { try { await c.rollback(); } catch { c.destroy(); } throw e; }
  finally { c.release(); }
}

// Keeps the broker-synced part of the NSE calendar in MySQL and in the shared calendar.
export class CalendarStore {
  constructor({pool, broker, calendar = nseCalendar, clock = Date.now}) {
    Object.assign(this, {pool, broker, calendar, clock});
    this.timer = null;
    this.syncing = null;
    this.lastAttempt = 0;
    this.lastSuccess = 0;
    this.lastError = null;
  }

  async load() {
    const [syncs] = await this.pool.query("SELECT source, calendar_year, retrieved_at FROM exchange_calendar_syncs WHERE exchange='NSE_EQ'");
    const [days] = await this.pool.query("SELECT source, DATE_FORMAT(calendar_day,'%Y-%m-%d') AS day, kind, description FROM exchange_calendar_days WHERE exchange='NSE_EQ' ORDER BY calendar_day");
    this.calendar.setSynced(syncs.map(s => ({
      source: s.source,
      year: Number(s.calendar_year),
      retrievedAt: new Date(s.retrieved_at).toISOString(),
      entries: days.filter(d => d.source === s.source && Number(d.day.slice(0, 4)) === Number(s.calendar_year)).map(d => ({date: d.day, kind: d.kind, description: d.description}))
    })));
    return this.calendar;
  }

  // Fetch the current year's holidays from Upstox and replace that year's stored copy.
  async sync() {
    if (this.syncing) return this.syncing;
    this.syncing = (async () => {
      this.lastAttempt = this.clock();
      try {
        if (!this.broker) throw Error('Invalid operation: broker connection unavailable');
        const year = Number(istDate(this.clock()).slice(0, 4));
        const entries = await this.broker.access('upstox', 'holidays', {year});
        await tx(this.pool, async c => {
          await c.execute("DELETE FROM exchange_calendar_days WHERE exchange='NSE_EQ' AND source='UPSTOX' AND calendar_day BETWEEN ? AND ?", [year + '-01-01', year + '-12-31']);
          for (const e of entries) await c.execute("INSERT INTO exchange_calendar_days (exchange, source, calendar_day, kind, description) VALUES ('NSE_EQ','UPSTOX',?,?,?)", [e.date, e.kind, e.description]);
          await c.execute("INSERT INTO exchange_calendar_syncs (exchange, source, calendar_year, day_count) VALUES ('NSE_EQ','UPSTOX',?,?) ON DUPLICATE KEY UPDATE day_count=VALUES(day_count), retrieved_at=CURRENT_TIMESTAMP(3)", [year, entries.length]);
        });
        await this.load();
        this.lastSuccess = this.clock();
        this.lastError = null;
        return this.status();
      } catch (e) {
        this.lastError = /^Invalid operation: /.test(e.message) ? e.message.slice(19) : 'Holiday calendar sync failed; the verified baseline stays in force';
        throw e;
      } finally { this.syncing = null; }
    })();
    return this.syncing;
  }

  async tick() {
    const now = this.clock();
    if (now - this.lastSuccess < SYNC_INTERVAL_MS || now - this.lastAttempt < RETRY_MS) return;
    const brokers = await this.broker?.status().catch(() => []);
    if (!brokers?.some(b => b.provider === 'upstox' && (b.dataAuthorized ?? b.authorized))) return;
    await this.sync().catch(() => {});
  }

  status() {
    return {...calendarSnapshot(this.calendar, this.clock()), lastSyncError: this.lastError};
  }

  start() {
    if (this.timer) return;
    this.timer = setInterval(() => void this.tick().catch(() => {}), 15 * 60 * 1000);
    this.timer.unref?.();
    void this.load().then(() => this.tick()).catch(() => { this.lastError = 'Stored holiday calendar unavailable; the verified baseline stays in force'; });
  }

  stop() { clearInterval(this.timer); this.timer = null; }
}
