// Configurable retention and database storage monitoring (master plan §12, §31). Only
// operational records are pruned. The paper ledger, strategy revisions and their audit trail,
// saved backtests and filled or risk-blocked decisions are never deleted here.
export const RETENTION = Object.freeze([
  {key: 'automation_events', label: 'Notifications', defaultDays: 180, min: 30,
    sql: ["DELETE d FROM telegram_delivery d JOIN automation_events e ON e.event_id=d.event_id WHERE e.created_at < CURRENT_TIMESTAMP(3) - INTERVAL ? DAY", 'DELETE FROM automation_events WHERE created_at < CURRENT_TIMESTAMP(3) - INTERVAL ? DAY']},
  {key: 'news', label: 'News articles and their sentiment', defaultDays: 90, min: 7, ms: true,
    sql: ['DELETE FROM news_articles WHERE published_ms < ?']},
  {key: 'decisions', label: 'Paper decisions with no order (hold, skip)', defaultDays: 180, min: 30,
    sql: ["DELETE FROM paper_auto_decisions WHERE state='RECORDED' AND decision IN ('HOLD','SKIP') AND created_at < CURRENT_TIMESTAMP(3) - INTERVAL ? DAY"]},
  {key: 'scans', label: 'Saved research scans', defaultDays: 180, min: 30, sql: ['DELETE FROM research_scans WHERE created_at < CURRENT_TIMESTAMP(3) - INTERVAL ? DAY']},
  {key: 'archive_runs', label: 'Archive sync run history', defaultDays: 180, min: 30, sql: ['DELETE FROM archive_sync_runs WHERE started_at < CURRENT_TIMESTAMP(3) - INTERVAL ? DAY']},
  {key: 'sandbox', label: 'Broker sandbox command history', defaultDays: 180, min: 30, ms: true, sql: ['DELETE FROM sandbox_commands WHERE updated_ms < ?']},
  {key: 'reports', label: 'Daily activity reports', defaultDays: 730, min: 90, sql: ['DELETE FROM automation_reports WHERE created_at < CURRENT_TIMESTAMP(3) - INTERVAL ? DAY']},
]);
const BY_KEY = Object.fromEntries(RETENTION.map(r => [r.key, r]));
export const MAX_DAYS = 3650;
export const NEVER_PRUNED = ['Paper fills, positions, pending orders and account resets', 'Strategy revisions and their audit trail', 'Saved backtests (100-run limit)', 'Filled and risk-blocked paper decisions', 'Audit log and security events (kept 365 days)', 'Saved AI conversations (deleted by you)'];
const GIB = 1024 ** 3;

export function validateRetention(list) {
  if (!Array.isArray(list) || !list.length || list.length > RETENTION.length) throw Error('Invalid retention settings');
  const seen = new Set();
  return list.map(v => {
    if (!v || typeof v !== 'object' || Object.keys(v).sort().join() !== 'days,key') throw Error('Invalid retention settings');
    const r = BY_KEY[v.key];
    if (!r || seen.has(v.key)) throw Error('Invalid retention setting');
    seen.add(v.key);
    if (!Number.isSafeInteger(v.days) || v.days < r.min || v.days > MAX_DAYS) throw Error(`Invalid retention for ${r.label}: ${r.min} to ${MAX_DAYS} days`);
    return {key: v.key, days: v.days};
  });
}

export function validateQuota(v) {
  if (v === null) return null;
  if (!Number.isSafeInteger(v) || v < 1 || v > 10_000) throw Error('Invalid database quota: 1 to 10000 GiB, or none');
  return v;
}

export class Retention {
  constructor({pool, clock = Date.now, event = null}) { this.pool = pool; this.clock = clock; this.event = event; this.timer = null; this.last = null; }

  async settings() {
    const [rows] = await this.pool.execute('SELECT setting_key, days FROM data_retention');
    const saved = new Map(rows.map(r => [r.setting_key, Number(r.days)]));
    const [[quota]] = await this.pool.execute("SELECT days AS gib FROM data_retention WHERE setting_key='quota_gib'");
    return {rules: RETENTION.map(r => ({key: r.key, label: r.label, days: saved.get(r.key) ?? r.defaultDays, defaultDays: r.defaultDays, min: r.min})), quotaGiB: quota ? Number(quota.gib) : null};
  }

  async configure({rules, quotaGiB}) {
    const list = validateRetention(rules), quota = validateQuota(quotaGiB);
    const c = await this.pool.getConnection();
    try {
      await c.beginTransaction();
      for (const r of list) await c.execute('INSERT INTO data_retention (setting_key, days) VALUES (?,?) ON DUPLICATE KEY UPDATE days=?', [r.key, r.days, r.days]);
      if (quota === null) await c.execute("DELETE FROM data_retention WHERE setting_key='quota_gib'");
      else await c.execute("INSERT INTO data_retention (setting_key, days) VALUES ('quota_gib',?) ON DUPLICATE KEY UPDATE days=?", [quota, quota]);
      await c.commit();
    } catch (e) { await c.rollback(); throw e; } finally { c.release(); }
    return this.status();
  }

  // Table sizes from MySQL's statistics (approximate; refreshed by MySQL, not on every write).
  async usage() {
    const [rows] = await this.pool.execute('SELECT TABLE_NAME AS name, TABLE_ROWS AS row_estimate, DATA_LENGTH + INDEX_LENGTH AS bytes FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() ORDER BY bytes DESC');
    const tables = rows.map(r => ({table: r.name, rows: Number(r.row_estimate ?? 0), bytes: Number(r.bytes ?? 0)}));
    return {totalBytes: tables.reduce((a, t) => a + t.bytes, 0), tables: tables.slice(0, 25)};
  }

  async prune() {
    const {rules, quotaGiB} = await this.settings(), now = this.clock(), removed = {};
    for (const rule of rules) {
      const def = BY_KEY[rule.key], cutoff = now - rule.days * 86_400_000;
      // Timestamp columns are compared in the database's own clock; millisecond columns use Core's.
      const param = def.ms ? String(cutoff) : rule.days;
      let n = 0;
      for (const sql of def.sql) { const [r] = await this.pool.execute(sql, [param]); n = r.affectedRows; }
      removed[rule.key] = n;
    }
    const usage = await this.usage();
    if (quotaGiB !== null && usage.totalBytes >= 0.8 * quotaGiB * GIB)
      await this.event?.('DATABASE_QUOTA_NEAR', `Database uses ${(usage.totalBytes / GIB).toFixed(2)} GiB of the ${quotaGiB} GiB quota.`, 'db-quota:' + new Date(now + 19_800_000).toISOString().slice(0, 10)).catch(() => {});
    this.last = {at: now, removed, totalBytes: usage.totalBytes};
    return this.last;
  }

  async status() {
    const [settings, usage] = await Promise.all([this.settings(), this.usage()]);
    const quotaBytes = settings.quotaGiB === null ? null : settings.quotaGiB * GIB;
    return {...settings, usage, quotaUsed: quotaBytes ? usage.totalBytes / quotaBytes : null, lastPrune: this.last, neverPruned: NEVER_PRUNED,
      compression: 'Historical candles live in the AI server archive as compressed Parquet. MySQL keeps transactional records only.'};
  }

  start() {
    if (this.timer) return;
    void this.prune().catch(() => {});
    this.timer = setInterval(() => void this.prune().catch(() => {}), 86_400_000);
    this.timer.unref?.();
  }
  stop() { clearInterval(this.timer); this.timer = null; }
}
