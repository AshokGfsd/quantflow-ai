// Persisted node and service health (master plan §31): the latest state of each server in
// server_nodes, and every heartbeat in service_health for availability over time (7 days kept).
export const HEALTH_DAYS = 7;
const DAY = 86_400_000;

const summary = s => s ? JSON.stringify({version: s.version ?? null, cpu: s.cpu ?? null, memory: s.memory ?? null, disk: s.disk ?? null, uptime: s.uptime ?? null}).slice(0, 4000) : null;

export class ClusterStore {
  constructor(pool, {clock = Date.now} = {}) { this.pool = pool; this.clock = clock; this.prunedAt = 0; }

  async record(node, {at, ok, latencyMs = null, state, detail = null, status = null}) {
    await this.pool.execute('INSERT INTO service_health (node, checked_at_ms, ok, latency_ms, state, detail) VALUES (?,?,?,?,?,?)',
      [node, String(at), ok, latencyMs, state, detail ? String(detail).slice(0, 200) : null]);
    await this.pool.execute(`INSERT INTO server_nodes (node, state, last_seen_ms, info, updated_at_ms) VALUES (?,?,?,?,?)
      ON DUPLICATE KEY UPDATE state=VALUES(state), last_seen_ms=IF(?, GREATEST(COALESCE(last_seen_ms,0), VALUES(last_seen_ms)), last_seen_ms), info=COALESCE(VALUES(info), info), updated_at_ms=VALUES(updated_at_ms)`,
      [node, state, ok ? String(at) : null, summary(status), String(at), ok]);
    if (this.clock() - this.prunedAt > 3_600_000) {
      this.prunedAt = this.clock();
      await this.pool.execute('DELETE FROM service_health WHERE checked_at_ms < ?', [String(this.clock() - HEALTH_DAYS * DAY)]);
    }
  }

  // Share of successful heartbeats and latency percentiles over the last day and week.
  async availability(node) {
    const now = this.clock(), out = {};
    for (const [key, span] of [['day', DAY], ['week', HEALTH_DAYS * DAY]]) {
      const [[r]] = await this.pool.execute('SELECT COUNT(*) AS n, SUM(ok) AS good FROM service_health WHERE node=? AND checked_at_ms>=?', [node, String(now - span)]);
      const [lat] = await this.pool.execute('SELECT latency_ms FROM service_health WHERE node=? AND ok=TRUE AND latency_ms IS NOT NULL AND checked_at_ms>=? ORDER BY latency_ms', [node, String(now - span)]);
      const pick = q => lat.length ? Number(lat[Math.min(lat.length - 1, Math.floor(q * lat.length))].latency_ms) : null;
      out[key] = {checks: Number(r.n), availability: Number(r.n) ? Number(r.good) / Number(r.n) : null, p50LatencyMs: pick(0.5), p95LatencyMs: pick(0.95)};
    }
    return out;
  }

  async nodes() {
    const [rows] = await this.pool.execute('SELECT node, state, last_seen_ms, info, updated_at_ms FROM server_nodes ORDER BY node');
    return rows.map(r => ({node: r.node, state: r.state, lastSeenAt: r.last_seen_ms === null ? null : Number(r.last_seen_ms), updatedAt: Number(r.updated_at_ms), info: typeof r.info === 'string' ? JSON.parse(r.info) : r.info}));
  }

  // Backups are written by scripts/backup-core.sh, which records each one here.
  async backups() {
    const [rows] = await this.pool.execute('SELECT id, kind, file_name, size_bytes, sha256, action, created_at FROM backup_records ORDER BY id DESC LIMIT 50');
    const list = rows.map(r => ({id: Number(r.id), kind: r.kind, fileName: r.file_name, sizeBytes: Number(r.size_bytes), sha256: r.sha256, action: r.action, createdAt: new Date(r.created_at).getTime()}));
    const last = list.find(b => b.action === 'BACKUP') ?? null;
    return {records: list, lastBackupAt: last?.createdAt ?? null, overdue: !last || this.clock() - last.createdAt > 7 * DAY};
  }
}
