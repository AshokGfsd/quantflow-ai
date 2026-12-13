// Security events (sign-ins and rejected requests) and a general audit log of changes made through the API.
// Values that could be secrets are never stored: the audit log keeps field names, and only numbers and booleans
// from fields whose names do not suggest a secret.
import {isIP} from 'node:net';

export const SECURITY_KINDS = Object.freeze(['LOGIN_SUCCEEDED', 'LOGIN_FAILED', 'LOGIN_LIMITED', 'LOGOUT', 'ORIGIN_REJECTED', 'SESSION_REJECTED', 'WEBHOOK_REJECTED', 'AI_PAIRED', 'AI_DISCONNECTED', 'AI_KEY_ROTATED', 'AI_KEY_ROTATION_PENDING']);
const SECRETISH = /token|secret|password|passphrase|key|code|totp|confirmation|cookie|auth|credential|signature|file/i;
// POSTs that only read, run research or chat are not configuration changes.
export const NOT_AUDITED = /^\/api\/(market\/(search|depth|option-chain)|brokers\/[a-z]+\/history$|ai\/(chat|chat-stream|context-chat|strategy|ml\/(predict|monitor))$|research\/(backtest|portfolio-backtest)|cluster\/heartbeat$|ml\/core-predict$|paper\/pending\/[^/]+\/evaluate$|login$|logout$)/;

// The first X-Forwarded-For address set by the reverse proxy in front of Core (Core listens on loopback only), else the socket address.
export function clientOf(req) {
  const forwarded = String(req.headers?.['x-forwarded-for'] ?? '').split(',')[0].trim();
  const ip = isIP(forwarded) ? forwarded : req.socket?.remoteAddress ?? null;
  return ip ? ip.slice(0, 64) : null;
}

export function auditDetail(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return null;
  const fields = Object.keys(body).slice(0, 40), values = {};
  for (const k of fields) {
    const v = body[k];
    if (!SECRETISH.test(k) && (typeof v === 'boolean' || (typeof v === 'number' && Number.isFinite(v)))) values[k] = v;
  }
  return {fields, ...(Object.keys(values).length ? {values} : {})};
}

export class AuditLog {
  constructor({pool, clock = Date.now, perMinute = 30}) { Object.assign(this, {pool, clock, perMinute}); this.window = new Map(); }
  // Throttled per kind so a flood of rejected requests cannot fill the table.
  allow(kind) {
    const minute = Math.floor(this.clock() / 60000), w = this.window.get(kind);
    if (!w || w.minute !== minute) { this.window.set(kind, {minute, n: 1}); return true; }
    return ++w.n <= this.perMinute;
  }
  async security(kind, req, detail = null) {
    if (!SECURITY_KINDS.includes(kind) || !this.allow(kind)) return;
    await this.pool.execute('INSERT INTO security_events (kind, client, user_agent, detail) VALUES (?,?,?,?)', [kind, req ? clientOf(req) : null, req ? String(req.headers?.['user-agent'] ?? '').slice(0, 160) || null : null, detail ? String(detail).slice(0, 200) : null]).catch(() => {});
  }
  async record({actor = 'OWNER', action, target = null, detail = null}) {
    await this.pool.execute('INSERT INTO audit_log (actor, action, target, detail) VALUES (?,?,?,?)', [actor, String(action).slice(0, 96), target ? String(target).slice(0, 160) : null, detail ? JSON.stringify(detail) : null]).catch(() => {});
  }
  async securityEvents(limit = 200) {
    const [rows] = await this.pool.query('SELECT id, kind, client, user_agent, detail, created_at FROM security_events ORDER BY id DESC LIMIT ?', [Math.min(500, Math.max(1, limit))]);
    return rows.map(r => ({id: Number(r.id), kind: r.kind, client: r.client, userAgent: r.user_agent, detail: r.detail, at: new Date(r.created_at).getTime()}));
  }
  async entries(limit = 200) {
    const [rows] = await this.pool.query('SELECT id, actor, action, target, detail, created_at FROM audit_log ORDER BY id DESC LIMIT ?', [Math.min(500, Math.max(1, limit))]);
    return rows.map(r => ({id: Number(r.id), actor: r.actor, action: r.action, target: r.target, detail: typeof r.detail === 'string' ? JSON.parse(r.detail) : r.detail, at: new Date(r.created_at).getTime()}));
  }
  // Keeps one year of both logs.
  async prune(days = 365) {
    const cutoff = new Date(this.clock() - days * 86_400_000);
    await this.pool.execute('DELETE FROM security_events WHERE created_at < ?', [cutoff]);
    await this.pool.execute('DELETE FROM audit_log WHERE created_at < ?', [cutoff]);
  }
}

// Express middleware: after a successful POST that is not excluded, record the route, its parameters and safe details.
export function auditMiddleware(audit) {
  return (req, res, next) => {
    if (req.method !== 'POST' || NOT_AUDITED.test(req.originalUrl.split('?')[0])) return next();
    res.on('finish', () => {
      if (res.statusCode >= 400) return;
      // App-level routes carry their full path; otherwise fall back to the requested path.
      const route = req.route?.path ?? req.originalUrl.split('?')[0];
      const params = req.params && Object.keys(req.params).length ? Object.entries(req.params).map(([k, v]) => `${k}=${v}`).join(' ') : null;
      void audit.record({action: 'POST ' + route, target: params, detail: auditDetail(req.body)});
    });
    next();
  };
}
