// Cluster view: this Trading Core's own health plus a heartbeat to the paired AI server.
import os from 'node:os';
import {statfs, readFile} from 'node:fs/promises';

export const HEARTBEAT_MS = 30_000, STALE_MS = 90_000, HISTORY = 30;
const COMMIT = /^[0-9a-f]{40}$/;
export const buildCommit = (v = process.env.QF_BUILD_COMMIT) => COMMIT.test(v ?? '') ? v : 'unknown';

async function cgroupNumber(path) { try { const v = (await readFile(path, 'utf8')).trim(); return /^\d+$/.test(v) ? Number(v) : null; } catch { return null; } }

export async function coreNode({clock = Date.now, disk = '/'} = {}) {
  let space = {path: disk, totalBytes: null, freeBytes: null};
  try { const s = await statfs(disk); space = {path: disk, totalBytes: s.blocks * s.bsize, freeBytes: s.bavail * s.bsize}; } catch { /* unknown */ }
  const [limit, current] = await Promise.all([cgroupNumber('/sys/fs/cgroup/memory.max'), cgroupNumber('/sys/fs/cgroup/memory.current')]);
  return {
    node: 'core', version: {coreCommit: buildCommit(), node: process.version},
    uptime: {hostSeconds: Math.floor(os.uptime()), processSeconds: Math.floor(process.uptime())},
    cpu: {cpus: os.availableParallelism(), load: os.loadavg().map(x => Math.round(x * 100) / 100)},
    memory: {availableBytes: os.freemem(), totalBytes: os.totalmem(), processRssBytes: process.memoryUsage().rss, containerLimitBytes: limit, containerUsedBytes: current},
    disk: space, reportedAt: clock(),
  };
}

export class ClusterMonitor {
  // Alerts for an unreachable AI server come from the health watcher; this only measures and records.
  constructor({ai, clock = Date.now, store = null}) {
    Object.assign(this, {ai, clock, store});
    this.last = null; this.lastHeartbeatAt = null; this.lastError = null; this.failures = 0; this.history = []; this.timer = null; this.checking = null;
  }
  // One heartbeat: fetch the AI server's status over the signed link and time it.
  async beat() {
    if (this.store) await this.store.record('core', {at: this.clock(), ok: true, state: 'HEALTHY', status: await coreNode({clock: this.clock})}).catch(() => {});
    if (!this.ai) return null;
    if (this.checking) return this.checking;
    const started = this.clock();
    this.checking = (async () => {
      try {
        const status = await this.ai.nodeStatus();
        const latencyMs = this.clock() - started;
        this.last = status; this.lastHeartbeatAt = this.clock(); this.lastError = null;
        this.failures = 0;
        this.record({at: started, ok: true, latencyMs});
        await this.store?.record('ai', {at: started, ok: true, latencyMs, state: this.state(), status}).catch(() => {});
      } catch (e) {
        this.failures++; this.lastError = String(e.message ?? e).replace(/^Invalid operation: /, '').slice(0, 160);
        this.record({at: started, ok: false, latencyMs: null});
        await this.store?.record('ai', {at: started, ok: false, state: this.state(), detail: this.lastError}).catch(() => {});
      } finally { this.checking = null; }
    })();
    return this.checking;
  }
  async recorded() {
    try { return {core: await this.store.availability('core'), ai: this.ai ? await this.store.availability('ai') : null, backups: await this.store.backups()}; }
    catch { return null; }
  }
  record(entry) { this.history.push(entry); if (this.history.length > HISTORY) this.history.shift(); }
  state(now = this.clock()) {
    if (!this.ai) return 'NOT_CONFIGURED';
    if (this.lastHeartbeatAt === null) return this.failures ? 'UNREACHABLE' : 'WAITING';
    if (now - this.lastHeartbeatAt > STALE_MS) return this.failures ? 'UNREACHABLE' : 'STALE';
    return this.failures ? 'DEGRADED' : 'HEALTHY';
  }
  start() { if (!this.timer && (this.ai || this.store)) { void this.beat(); this.timer = setInterval(() => void this.beat(), HEARTBEAT_MS); this.timer.unref?.(); } }
  stop() { clearInterval(this.timer); this.timer = null; }
  async snapshot() {
    const core = await coreNode({clock: this.clock}), now = this.clock();
    const ok = this.history.filter(h => h.ok);
    return {
      core,
      ai: {state: this.state(now), status: this.last, lastHeartbeatAt: this.lastHeartbeatAt, heartbeatAgeMs: this.lastHeartbeatAt === null ? null : now - this.lastHeartbeatAt,
        consecutiveFailures: this.failures, lastError: this.lastError, history: this.history,
        averageLatencyMs: ok.length ? Math.round(ok.reduce((s, h) => s + h.latencyMs, 0) / ok.length) : null},
      versionsMatch: Boolean(this.last && core.version.coreCommit !== 'unknown' && this.last.version?.gatewayCommit === core.version.coreCommit),
      heartbeatIntervalMs: HEARTBEAT_MS, staleAfterMs: STALE_MS, executionAllowed: false,
      ...(this.store ? {recorded: await this.recorded()} : {}),
    };
  }
}
