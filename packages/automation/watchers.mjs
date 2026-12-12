import {statfs} from 'node:fs/promises';
import {nseCalendar, istDate} from '../market-data/calendar.mjs';

const MIN = 60000;
const istMinutes = now => Math.floor(((now + 19800000) % 86400000) / MIN);
const minuteStamp = now => new Date(Math.floor(now / MIN) * MIN).toISOString().slice(0, 16);

export const STORAGE_MIN_FREE_BYTES = 2 * 1024 ** 3;
export const STORAGE_MIN_FREE_RATIO = 0.1;

// Watches Core's dependencies and records an automation event when something needs the owner.
// Each event id is deterministic, so a repeat of the same condition is stored and sent once.
export class HealthWatcher {
  constructor({broker, ai, market, store, event, calendar = nseCalendar, clock = Date.now, disk = path => statfs(path), diskPath = '/'}) {
    Object.assign(this, {broker, ai, market, store, event, calendar, clock, disk, diskPath});
    this.timer = null;
    this.busy = false;
    this.aiFailures = 0;
    this.aiDown = false;
    this.feedFailed = false;
    this.feedBad = 0;
    this.lastSlow = 0;
  }

  sessionDay(now) {
    return this.calendar.isTradingDay(istDate(now));
  }

  async broker_(now) {
    const minutes = istMinutes(now);
    if (!this.broker || !this.sessionDay(now) || minutes < 8 * 60 + 30 || minutes >= 15 * 60 + 30) return;
    const brokers = await this.broker.status();
    for (const b of brokers) {
      // An analytics token keeps market data and paper automation working; warn before it expires.
      const days = b.analytics?.valid ? (Date.parse(b.analytics.expiresAt) - now) / 86400000 : null;
      if (days !== null && days <= 14) await this.event('ANALYTICS_TOKEN_EXPIRING', `Upstox analytics token expires in ${Math.max(0, Math.floor(days))} day(s). Generate a new one and add it in Connections.`, `analytics-expiring:${istDate(now)}`);
      if (b.configured && !(b.dataAuthorized ?? b.authorized)) await this.event('BROKER_AUTH_REQUIRED', `${b.provider === 'upstox' ? 'Upstox' : 'Zerodha'} login required for today's session. Authorize it in Connections.`, `broker-auth:${b.provider}:${istDate(now)}`);
    }
  }

  async ai_(now) {
    if (!this.ai) return;
    const s = await this.ai.status().catch(() => ({paired: true, reachable: false}));
    if (!s.paired) { this.aiFailures = 0; this.aiDown = false; return; }
    if (s.reachable) {
      this.aiFailures = 0;
      if (this.aiDown) { this.aiDown = false; await this.event('AI_SERVER_RESTORED', 'AI server reachable again.', `ai-up:${minuteStamp(now)}`); }
      return;
    }
    // Two failed checks in a row, a minute apart, before declaring it down.
    if (++this.aiFailures >= 2 && !this.aiDown) {
      this.aiDown = true;
      await this.event('AI_SERVER_DOWN', 'AI server unreachable. AI features are paused; paper risk controls continue on Core.', `ai-down:${minuteStamp(now)}`);
    }
  }

  async feed_(now) {
    const s = this.market?.snapshot();
    const minutes = istMinutes(now);
    const watching = s && s.instruments?.length > 0 && this.sessionDay(now) && minutes >= 9 * 60 + 15 && minutes < 15 * 60 + 30;
    const bad = watching && (s.state === 'ERROR' || s.state === 'AUTH_REQUIRED' || s.state === 'RECONNECTING');
    this.feedBad = bad ? this.feedBad + 1 : 0;
    if (!bad) { if (s?.state === 'CONNECTED') this.feedFailed = false; return; }
    // Reconnecting gets one extra minute to recover before it counts as a failure.
    if (this.feedFailed || (s.state === 'RECONNECTING' && this.feedBad < 2)) return;
    this.feedFailed = true;
    const reason = s.state === 'AUTH_REQUIRED' ? 'broker authorization required' : s.state === 'ERROR' ? 'reconnect limit reached' : 'still reconnecting';
    await this.event('MARKET_FEED_FAILURE', `Market price feed stopped during the session (${reason}).`, `feed:${minuteStamp(now)}`);
  }

  async ledger_(now) {
    if (!this.store) return;
    try { await this.store.accounting('owner'); }
    catch (e) {
      if (/paper ledger reconciliation required|ledger exceeds reconciliation limit/.test(e?.message ?? '')) await this.event('RECONCILIATION_FAILURE', 'Paper ledger reconciliation failed; new entries stay blocked until it is resolved.', `reconcile:${istDate(now)}`);
    }
  }

  async training_(now) {
    if (!this.ai || this.aiDown) return;
    const s = await this.ai.ml('status').catch(() => null);
    for (const job of Array.isArray(s?.jobs) ? s.jobs : []) {
      const finished = Date.parse(job?.finishedAt);
      if (!['SUCCEEDED', 'FAILED'].includes(job?.state) || typeof job.id !== 'string' || !/^[A-Za-z0-9_-]{1,64}$/.test(job.id) || !Number.isFinite(finished) || now - finished > 24 * 60 * MIN) continue;
      await this.event('TRAINING_FINISHED', job.state === 'SUCCEEDED' ? `Model training job ${job.id} succeeded; review it before any promotion.` : `Model training job ${job.id} failed; see ML Research for the reason.`, `training:${job.id}`);
    }
  }

  async storage_(now) {
    const s = await this.disk(this.diskPath);
    const free = Number(s.bavail) * Number(s.bsize), total = Number(s.blocks) * Number(s.bsize);
    if (!Number.isFinite(free) || !Number.isFinite(total) || total <= 0) return;
    if (free < STORAGE_MIN_FREE_BYTES || free / total < STORAGE_MIN_FREE_RATIO) {
      await this.event('STORAGE_LOW', `Free disk space on the Trading Core is low: ${(free / 1024 ** 3).toFixed(1)} GiB (${Math.round(100 * free / total)}%).`, `storage:${istDate(now)}`);
    }
  }

  // Fast checks each minute; ledger, training and disk every five minutes.
  async tick() {
    if (this.busy) return;
    this.busy = true;
    const now = this.clock();
    const checks = [() => this.broker_(now), () => this.ai_(now), () => this.feed_(now)];
    if (now - this.lastSlow >= 5 * MIN) { this.lastSlow = now; checks.push(() => this.ledger_(now), () => this.training_(now), () => this.storage_(now)); }
    try { for (const check of checks) await check().catch(() => {}); }
    finally { this.busy = false; }
  }

  start() {
    if (this.timer) return;
    this.timer = setInterval(() => void this.tick(), MIN);
    this.timer.unref?.();
  }

  stop() { clearInterval(this.timer); this.timer = null; }
}
