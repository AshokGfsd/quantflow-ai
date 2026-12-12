// Daily automation schedule (master plan §29). Times are Asia/Kolkata. Jobs run only on regular
// NSE trading days from the verified calendar; on other days each enabled job records why it
// was skipped. Jobs verify, notify, prepare and summarise: none of them places an order.
import {nseCalendar, istDate} from '../market-data/calendar.mjs';
import {istStamp, reason} from './control-center.mjs';

const TIME = /^([01][0-9]|2[0-3]):[0-5][0-9]$/;
const DAY = 86_400_000;
export const RUN_HISTORY_DAYS = 90;

// time: suggested default. earliest/latest: the times the owner may choose. until: a job whose
// time has passed still runs up to this time, for example after a restart.
export const JOBS = Object.freeze([
  {key: 'SYSTEM_HEALTH', label: 'System health verification', defaultTime: '08:30', earliest: '05:00', latest: '09:14', until: '15:30'},
  {key: 'BROKER_CHECK', label: 'Broker authorization verification', defaultTime: '08:35', earliest: '05:00', latest: '09:14', until: '15:30'},
  {key: 'MARKET_PREPARATION', label: 'Market and strategy preparation', defaultTime: '09:00', earliest: '05:00', latest: '09:14', until: '15:15'},
  {key: 'MARKET_CLOSE', label: 'Market-close workflow', defaultTime: '15:30', earliest: '15:30', latest: '23:00', until: '23:59'},
  {key: 'RESEARCH', label: 'Model evaluation and research jobs', defaultTime: '20:00', earliest: '15:30', latest: '23:00', until: '23:59'},
]);
const JOB = Object.fromEntries(JOBS.map(j => [j.key, j]));

export const istClock = ms => new Date(ms + 19_800_000).toISOString().slice(11, 16);

export function skipReason(day) {
  if (day.status === 'HOLIDAY') return `NSE holiday: ${day.description}.`;
  if (day.status === 'SPECIAL_SESSION') return `Special session (${day.description}); the regular schedule does not run.`;
  if (day.status === 'WEEKEND') return 'Weekend.';
  return `${day.description}. Sync the holiday calendar on Market Watch.`;
}

export function validateJobSettings(list) {
  if (!Array.isArray(list) || list.length < 1 || list.length > JOBS.length) throw Error('Invalid schedule settings');
  const seen = new Set();
  return list.map(v => {
    if (!v || typeof v !== 'object' || Array.isArray(v) || Object.keys(v).sort().join(',') !== 'enabled,key,time') throw Error('Invalid schedule settings');
    const job = JOB[v.key];
    if (!job || seen.has(v.key)) throw Error('Invalid scheduled job');
    seen.add(v.key);
    if (typeof v.enabled !== 'boolean' || typeof v.time !== 'string' || !TIME.test(v.time) || v.time < job.earliest || v.time > job.latest)
      throw Error(`Invalid time for ${job.label}: choose ${job.earliest}–${job.latest} IST`);
    return {key: v.key, time: v.time, enabled: v.enabled};
  });
}

export class DailySchedule {
  constructor({pool, handlers, linked = async () => [], calendar = nseCalendar, clock = Date.now}) {
    Object.assign(this, {pool, handlers, linked, calendar, clock});
    this.timer = null; this.ticking = false; this.running = new Set(); this.prunedDay = null;
  }

  // Jobs are off until the owner turns them on.
  async settings() {
    const [rows] = await this.pool.execute('SELECT job_key, run_time, enabled FROM scheduled_jobs');
    const saved = new Map(rows.map(r => [r.job_key, r]));
    return JOBS.map(j => ({...j, time: saved.get(j.key)?.run_time ?? j.defaultTime, enabled: Boolean(saved.get(j.key)?.enabled)}));
  }

  async configure(list) {
    const rows = validateJobSettings(list);
    const c = await this.pool.getConnection();
    try {
      await c.beginTransaction();
      for (const r of rows) await c.execute('INSERT INTO scheduled_jobs (job_key, run_time, enabled) VALUES (?,?,?) ON DUPLICATE KEY UPDATE run_time=?, enabled=?', [r.key, r.time, r.enabled, r.time, r.enabled]);
      await c.commit();
    } catch (e) { await c.rollback(); throw e; } finally { c.release(); }
    return this.status();
  }

  async runs() {
    const [rows] = await this.pool.execute("SELECT job_key, DATE_FORMAT(run_day,'%Y-%m-%d') AS day, run_trigger, state, detail, started_at_ms, finished_at_ms FROM scheduled_job_runs ORDER BY started_at_ms DESC, job_key LIMIT 60");
    return rows.map(r => ({key: r.job_key, label: JOB[r.job_key]?.label ?? r.job_key, day: r.day, trigger: r.run_trigger, state: r.state, detail: r.detail,
      startedAt: Number(r.started_at_ms), finishedAt: r.finished_at_ms == null ? null : Number(r.finished_at_ms)}));
  }

  async status() {
    const now = this.clock(), today = istDate(now), day = this.calendar.day(today);
    const [jobs, runs, linked] = await Promise.all([this.settings(), this.runs(), this.linked().catch(() => [])]);
    const last = new Map();
    for (const r of runs) if (!last.has(r.key)) last.set(r.key, r);
    return {
      timezone: 'Asia/Kolkata', today: {date: today, status: day.status, description: day.description}, available: Boolean(this.timer),
      jobs: jobs.map(j => ({key: j.key, label: j.label, time: j.time, enabled: j.enabled, defaultTime: j.defaultTime, earliest: j.earliest, latest: j.latest, running: this.running.has(j.key), lastRun: last.get(j.key) ?? null})),
      linked, runs, executionAllowed: false,
    };
  }

  // A scheduled run happens at most once per job and day (the table's primary key); a run
  // from the dashboard is recorded separately and can be repeated.
  async execute(job, trigger) {
    if (this.running.has(job.key)) throw Error('Invalid operation: this job is already running');
    const now = this.clock(), today = istDate(now), runTrigger = trigger === 'manual' ? 'MANUAL' : 'SCHEDULED';
    if (runTrigger === 'SCHEDULED') {
      const [r] = await this.pool.execute("INSERT IGNORE INTO scheduled_job_runs (job_key, run_day, run_trigger, state, started_at_ms) VALUES (?,?,'SCHEDULED','RUNNING',?)", [job.key, today, String(now)]);
      if (!r.affectedRows) return null;
    } else {
      await this.pool.execute("INSERT INTO scheduled_job_runs (job_key, run_day, run_trigger, state, started_at_ms) VALUES (?,?,'MANUAL','RUNNING',?) ON DUPLICATE KEY UPDATE state='RUNNING', detail=NULL, started_at_ms=?, finished_at_ms=NULL", [job.key, today, String(now), String(now)]);
    }
    this.running.add(job.key);
    let state, detail;
    try {
      ({state, detail} = await this.handlers[job.key]({jobs: await this.settings()}));
      if (!['SUCCEEDED', 'WARNING', 'SKIPPED'].includes(state)) throw Error('Invalid job result');
    } catch (e) { state = 'FAILED'; detail = reason(e); }
    finally { this.running.delete(job.key); }
    await this.pool.execute('UPDATE scheduled_job_runs SET state=?, detail=?, finished_at_ms=? WHERE job_key=? AND run_day=? AND run_trigger=?',
      [state, String(detail ?? '').slice(0, 1000), String(this.clock()), job.key, today, runTrigger]);
    return {key: job.key, label: job.label, state, detail};
  }

  async runNow(key) {
    const job = JOB[key];
    if (!job) throw Error('Invalid scheduled job');
    const result = await this.execute(job, 'manual');
    return {...await this.status(), result};
  }

  async tick() {
    if (this.ticking) return;
    this.ticking = true;
    try {
      const now = this.clock(), today = istDate(now), time = istClock(now), day = this.calendar.day(today);
      for (const job of await this.settings()) {
        if (!job.enabled || time < job.time || time > job.until) continue;
        if (day.status !== 'TRADING') {
          await this.pool.execute("INSERT IGNORE INTO scheduled_job_runs (job_key, run_day, run_trigger, state, detail, started_at_ms, finished_at_ms) VALUES (?,?,'SCHEDULED','SKIPPED',?,?,?)", [job.key, today, skipReason(day), String(now), String(now)]);
          continue;
        }
        await this.execute(job, 'scheduled');
      }
      if (this.prunedDay !== today) {
        this.prunedDay = today;
        await this.pool.execute('DELETE FROM scheduled_job_runs WHERE run_day < ?', [istDate(now - RUN_HISTORY_DAYS * DAY)]);
      }
    } catch { /* the next tick tries again; each job records its own failure */ } finally { this.ticking = false; }
  }

  async start() {
    if (this.timer) return;
    this.timer = setInterval(() => void this.tick(), 30_000);
    this.timer.unref?.();
    // Only one Core runs the schedule, so a run still marked RUNNING was cut short by a restart.
    await this.pool.execute("UPDATE scheduled_job_runs SET state='FAILED', detail='Interrupted by a restart.', finished_at_ms=? WHERE state='RUNNING'", [String(this.clock())]).catch(() => {});
    await this.tick();
  }
  stop() { clearInterval(this.timer); this.timer = null; }
}

const OPEN_PENDING = ['OPEN', 'TRIGGERED', 'PARTIALLY_FILLED'];

// What each job does. Dependencies may be missing on a Core without a broker or AI server.
export function scheduleHandlers({center, broker = null, store, runner = null, market = null, pendingMatcher = null, candidateRunner = null, ai = null, event = null, clock = Date.now}) {
  const note = async (kind, message, id) => { await event?.(kind, message, id).catch(() => {}); };
  return {
    async SYSTEM_HEALTH() {
      const checks = await center.checks();
      const failed = checks.filter(c => c.status === 'FAIL'), warned = checks.filter(c => c.status === 'WARN');
      const summary = `${checks.filter(c => c.status === 'PASS').length} passed, ${warned.length} warning(s), ${failed.length} failed.`;
      if (!failed.length) return {state: 'SUCCEEDED', detail: summary};
      await note('AUTOMATION_CHECKS_FAILED', `Morning checks: ${failed.map(c => c.label).join(', ')} failed. Open Automation for details.`, 'checks-failed:' + istDate(clock()));
      return {state: 'WARNING', detail: summary + ' ' + failed.map(c => `${c.label}: ${c.detail}`).join(' ')};
    },

    async BROKER_CHECK() {
      if (!broker) return {state: 'SKIPPED', detail: 'Broker connections are unavailable on this Core.'};
      const upstox = (await broker.status()).find(b => b.provider === 'upstox');
      if (!upstox?.configured) return {state: 'SKIPPED', detail: 'Upstox is not set up in Connections.'};
      if (upstox.authorized) return {state: 'SUCCEEDED', detail: `Upstox authorized until ${upstox.expiresAt ? istStamp(Date.parse(upstox.expiresAt)) : 'the daily cutoff'}.`};
      if (upstox.dataAuthorized) return {state: 'WARNING', detail: 'Daily Upstox login not done yet. Market data and paper automation keep working through the analytics token.'};
      await note('BROKER_AUTH_REQUIRED', "Upstox login required for today's session. Authorize it in Connections.", 'broker-auth:upstox:' + istDate(clock()));
      return {state: 'WARNING', detail: 'Upstox login required for today. A reminder was added to notifications; the automatic token request, if set up in Connections, runs at its own time.'};
    },

    async MARKET_PREPARATION() {
      const notes = [];
      let warning = false;
      const paper = runner ? await runner.status().catch(() => null) : null;
      if (paper?.assignments.length) {
        const [status, detail] = await center.strategyCheck(paper);
        notes.push('Strategies: ' + detail);
        if (status === 'FAIL') warning = true;
      } else notes.push('No saved paper assignments.');
      if (center.active) {
        const selected = new Set(['paper', ...(pendingMatcher?.status().enabled ? ['pending'] : [])]);
        try { notes.push('Price feed: ' + await center.startFeed(selected)); }
        catch (e) { warning = true; notes.push('Price feed: ' + reason(e)); }
      } else notes.push('Automation is not started, so the price feed was left as it is.');
      return {state: warning ? 'WARNING' : 'SUCCEEDED', detail: notes.join(' ')};
    },

    async MARKET_CLOSE({jobs}) {
      const notes = [];
      let warning = false;
      try { await store.accounting('owner'); notes.push('Paper ledger reconciled.'); }
      catch (e) {
        const message = e?.message ?? '';
        if (/Unknown paper account/.test(message)) return {state: 'SKIPPED', detail: 'No virtual account yet.'};
        if (!/reconciliation/.test(message)) throw e;
        warning = true;
        notes.push('Paper ledger reconciliation failed; new entries stay blocked until it is resolved.');
        await note('RECONCILIATION_FAILURE', 'Paper ledger reconciliation failed; new entries stay blocked until it is resolved.', 'reconcile:' + istDate(clock()));
      }
      const account = await store.snapshot('owner');
      const open = (await store.listPending('owner')).filter(o => OPEN_PENDING.includes(o.state)).length;
      notes.push(`${account.positions.length} open position(s) and ${open} open pending order(s) carried to the next session.`);
      // Stop the feed only when the morning preparation will start it again.
      const preparing = jobs.find(j => j.key === 'MARKET_PREPARATION')?.enabled;
      if (market && center.feedOwned && preparing) {
        market.stop();
        center.feedOwned = false;
        notes.push('Price feed stopped for the night; the morning preparation starts it again while automation is on.');
      }
      return {state: warning ? 'WARNING' : 'SUCCEEDED', detail: notes.join(' ')};
    },

    async RESEARCH() {
      if (!ai) return {state: 'SKIPPED', detail: 'AI server not configured on Core.'};
      const s = await ai.status().catch(() => ({paired: true, reachable: false}));
      if (!s.paired) return {state: 'SKIPPED', detail: 'AI server not paired.'};
      if (!s.reachable) return {state: 'WARNING', detail: 'AI server unreachable; research jobs did not run.'};
      const notes = [];
      if (candidateRunner?.status().enabled) {
        await candidateRunner.tick();
        notes.push(`Candidate research check: ${candidateRunner.status().last?.state ?? 'no result'}.`);
      } else notes.push('Continuous candidate research is not armed (ML Research).');
      const ml = await ai.ml('status').catch(() => null), now = clock();
      const finished = (Array.isArray(ml?.jobs) ? ml.jobs : []).filter(j => ['SUCCEEDED', 'FAILED'].includes(j?.state) && now - Date.parse(j.finishedAt) <= DAY);
      notes.push(`${finished.length} training job(s) finished in the last 24 hours${finished.length ? `, ${finished.filter(j => j.state === 'FAILED').length} failed` : ''}.`);
      return {state: 'SUCCEEDED', detail: notes.join(' ')};
    },
  };
}
