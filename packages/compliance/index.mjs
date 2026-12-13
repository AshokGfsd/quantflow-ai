// Compliance settings for API order flow under the SEBI retail algo framework (effective 1 April 2026):
// registered static IPs, an order-rate cap below the exchange threshold, limit orders only, and an order tag.
// Stored in the database (so Core backups include it) and exported or imported as compliance.json.
import {isIP} from 'node:net';

export const EXCHANGE_OPS_THRESHOLD = 10;
export const DEFAULT_COMPLIANCE = Object.freeze({version: 1, staticIps: {primary: null, backup: null}, ipCheckUrl: 'https://api.ipify.org?format=json', maxOrdersPerSecond: 5, orderTypes: ['LIMIT'], orderTag: null, segments: ['NSE_EQ'], notes: ''});
const KEYS = Object.keys(DEFAULT_COMPLIANCE);
const SEGMENTS = ['NSE_EQ'];
const STATIC_IP_MAX_AGE_MS = 24 * 3_600_000;

// Validates and normalizes; collects every problem so the owner can fix them in one go.
export function validateCompliance(raw) {
  const errors = [], s = raw;
  if (!s || typeof s !== 'object' || Array.isArray(s)) throw Error('Invalid compliance settings: expected an object');
  for (const k of Object.keys(s)) if (!KEYS.includes(k)) errors.push(`unknown field ${k}`);
  for (const k of KEYS) if (!Object.hasOwn(s, k)) errors.push(`missing field ${k}`);
  if (s.version !== 1) errors.push('version must be 1');
  const ips = s.staticIps;
  if (!ips || typeof ips !== 'object' || Array.isArray(ips) || Object.keys(ips).sort().join() !== 'backup,primary') errors.push('staticIps must have primary and backup');
  else {
    for (const k of ['primary', 'backup']) if (ips[k] !== null && !(typeof ips[k] === 'string' && isIP(ips[k]))) errors.push(`staticIps.${k} must be an IP address or null`);
    if (ips.primary === null && ips.backup !== null) errors.push('set staticIps.primary before a backup');
    if (ips.primary !== null && ips.primary === ips.backup) errors.push('backup must differ from primary');
  }
  try { const u = new URL(s.ipCheckUrl); if (u.protocol !== 'https:' || u.username || u.password) errors.push('ipCheckUrl must be https without credentials'); } catch { errors.push('ipCheckUrl must be a URL'); }
  if (!Number.isInteger(s.maxOrdersPerSecond) || s.maxOrdersPerSecond < 1 || s.maxOrdersPerSecond > EXCHANGE_OPS_THRESHOLD) errors.push(`maxOrdersPerSecond must be 1–${EXCHANGE_OPS_THRESHOLD} (the exchange threshold for unregistered algos)`);
  if (!Array.isArray(s.orderTypes) || s.orderTypes.length !== 1 || s.orderTypes[0] !== 'LIMIT') errors.push('orderTypes must be ["LIMIT"]: market orders are not permitted for algo orders');
  if (s.orderTag !== null && !(typeof s.orderTag === 'string' && /^[A-Za-z0-9_-]{1,20}$/.test(s.orderTag))) errors.push('orderTag must be 1–20 letters, digits, - or _, or null');
  if (!Array.isArray(s.segments) || !s.segments.length || s.segments.some(x => !SEGMENTS.includes(x)) || new Set(s.segments).size !== s.segments.length) errors.push('segments must be ["NSE_EQ"]');
  if (typeof s.notes !== 'string' || s.notes.length > 500) errors.push('notes must be text up to 500 characters');
  if (errors.length) throw Error('Invalid compliance settings: ' + errors.join('; '));
  return {version: 1, staticIps: {primary: ips.primary, backup: ips.backup}, ipCheckUrl: s.ipCheckUrl, maxOrdersPerSecond: s.maxOrdersPerSecond, orderTypes: ['LIMIT'], orderTag: s.orderTag, segments: [...s.segments], notes: s.notes};
}

// Learns this server's public egress address from the configured HTTPS service and compares it with the registered IPs.
export async function checkStaticIp(settings, {fetcher = fetch, clock = Date.now} = {}) {
  const checkedAt = clock(), expected = [settings.staticIps.primary, settings.staticIps.backup].filter(Boolean);
  try {
    const r = await fetcher(settings.ipCheckUrl, {redirect: 'error', signal: AbortSignal.timeout(8000)});
    if (!r.ok) throw Error('IP check service answered ' + r.status);
    const text = (await r.text()).slice(0, 512).trim();
    let ip = text;
    try { const j = JSON.parse(text); if (j && typeof j.ip === 'string') ip = j.ip.trim(); } catch { /* plain-text answer */ }
    if (!isIP(ip)) throw Error('IP check service returned something that is not an IP address');
    return {observedIp: ip, expected, matches: expected.includes(ip), checkedAt, error: null};
  } catch (e) {
    return {observedIp: null, expected, matches: false, checkedAt, error: String(e.message ?? e).slice(0, 160)};
  }
}

// Reasons API order flow would not be allowed under these settings. Empty means the compliance side is ready;
// live order placement itself still does not exist.
export function complianceGate({settings, reviewed, staticIp, now = Date.now()}) {
  const reasons = [];
  if (!reviewed) reasons.push('Compliance settings have not been reviewed by the owner since they last changed.');
  if (!settings.staticIps.primary) reasons.push('No static IP registered in the settings.');
  else if (!staticIp) reasons.push('Static IP not checked yet.');
  else if (staticIp.error) reasons.push('Static IP check failed: ' + staticIp.error);
  else if (!staticIp.matches) reasons.push(`This server's public IP ${staticIp.observedIp} is not a registered static IP.`);
  else if (now - staticIp.checkedAt > STATIC_IP_MAX_AGE_MS) reasons.push('Static IP check is older than 24 hours.');
  return reasons;
}

// Counts order actions (place, modify and cancel all count) in a rolling one-second window.
export class OrderRateLimiter {
  constructor({maxPerSecond, clock = Date.now}) { this.max = maxPerSecond; this.clock = clock; this.times = []; }
  setMax(maxPerSecond) { this.max = maxPerSecond; }
  take() {
    const now = this.clock();
    while (this.times.length && now - this.times[0] >= 1000) this.times.shift();
    if (this.times.length >= this.max) throw Error(`Invalid operation: order rate limit of ${this.max} per second reached`);
    this.times.push(now);
  }
}

export class ComplianceStore {
  constructor({pool, clock = Date.now, fetcher = fetch}) { Object.assign(this, {pool, clock, fetcher}); this.staticIp = null; this.limiter = new OrderRateLimiter({maxPerSecond: DEFAULT_COMPLIANCE.maxOrdersPerSecond, clock}); }
  async row() {
    const [[r]] = await this.pool.query('SELECT settings, revision, reviewed_at, reviewed_note, updated_at FROM compliance_settings WHERE id=1');
    if (!r) return {settings: structuredClone(DEFAULT_COMPLIANCE), revision: 0, reviewedAt: null, reviewedNote: null, updatedAt: null, source: 'DEFAULT'};
    const settings = validateCompliance(typeof r.settings === 'string' ? JSON.parse(r.settings) : r.settings);
    this.limiter.setMax(settings.maxOrdersPerSecond);
    return {settings, revision: Number(r.revision), reviewedAt: r.reviewed_at ? new Date(r.reviewed_at).getTime() : null, reviewedNote: r.reviewed_note, updatedAt: r.updated_at ? new Date(r.updated_at).getTime() : null, source: 'DATABASE'};
  }
  async status() {
    const r = await this.row();
    return {...r, reviewed: r.reviewedAt !== null, staticIp: this.staticIp, gate: complianceGate({settings: r.settings, reviewed: r.reviewedAt !== null, staticIp: this.staticIp, now: this.clock()}), exchangeOpsThreshold: EXCHANGE_OPS_THRESHOLD, executionAllowed: false};
  }
  // Optimistic update: the caller sends the revision it edited. Any change clears the owner's review.
  async save(raw, revision) {
    const settings = validateCompliance(raw);
    if (!Number.isInteger(revision) || revision < 0) throw Error('Invalid compliance revision');
    const [result] = revision === 0
      ? await this.pool.execute('INSERT IGNORE INTO compliance_settings (id, settings, revision) VALUES (1, ?, 1)', [JSON.stringify(settings)])
      : await this.pool.execute('UPDATE compliance_settings SET settings=?, revision=revision+1, reviewed_at=NULL, reviewed_note=NULL WHERE id=1 AND revision=?', [JSON.stringify(settings), revision]);
    if (result.affectedRows !== 1) throw Error('Invalid operation: compliance settings changed elsewhere; reload and try again');
    this.staticIp = null;
    return this.status();
  }
  async review(revision, confirmation, note) {
    if (confirmation !== 'REVIEWED_COMPLIANCE_SETTINGS') throw Error('Invalid compliance review confirmation');
    if (typeof note !== 'string' || note.length > 200) throw Error('Invalid compliance review note');
    const [result] = await this.pool.execute('UPDATE compliance_settings SET reviewed_at=CURRENT_TIMESTAMP(3), reviewed_note=? WHERE id=1 AND revision=?', [note.trim() || null, revision]);
    if (result.affectedRows !== 1) throw Error('Invalid operation: save the settings first, or reload: they changed since you opened them');
    return this.status();
  }
  async checkStaticIp() { const {settings} = await this.row(); this.staticIp = await checkStaticIp(settings, {fetcher: this.fetcher, clock: this.clock}); return this.status(); }
  async exportFile() { const r = await this.row(); return {file: 'compliance.json', revision: r.revision, reviewedAt: r.reviewedAt, settings: r.settings}; }
  // Checked before each sandbox (and any future) order action.
  async takeOrderSlot() { await this.row(); this.limiter.take(); }
  async orderTag() { return (await this.row()).settings.orderTag; }
}
