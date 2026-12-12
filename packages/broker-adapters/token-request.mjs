// Upstox "access token request": Core asks Upstox for today's token, the owner approves it on their phone,
// and Upstox posts the token to a notifier webhook on Core. The webhook is not signed by Upstox, so a delivery
// is accepted only when it arrives on the secret URL, while a request Core made is outstanding, for the
// configured app, and with a token that works and belongs to the same Upstox user as before.
import {randomBytes, randomUUID, timingSafeEqual} from 'node:crypto';
import {BrokerAdapter, expiryCutoff} from './adapters.mjs';
import {seal, unseal} from './service.mjs';
import {nseCalendar, istDate} from '../market-data/calendar.mjs';

const IST = 19_800_000;
const TIME = /^(0[5-9]|1[0-4]):[0-5]\d$/;
const istClock = now => new Date(now + IST).toISOString().slice(11, 16);

export function validateTokenPayload(p) {
  if (!p || typeof p !== 'object' || Array.isArray(p)) throw Error('Invalid token payload');
  const text = (v, max) => typeof v === 'string' && v.length > 0 && v.length <= max && !/[\u0000- ]/.test(v);
  if (p.message_type !== 'access_token' || !text(p.client_id, 128) || !text(p.user_id, 64) || !text(p.access_token, 4096) || (p.token_type !== undefined && p.token_type !== 'Bearer')) throw Error('Invalid token payload');
  return p;
}

export class UpstoxTokenAutomation {
  constructor({pool, key, origin, clock = Date.now, adapterFactory = p => new BrokerAdapter(p), calendar = nseCalendar, event = null, isAuthorized = async () => false}) {
    Object.assign(this, {pool, key, origin, clock, adapterFactory, calendar, event, isAuthorized});
    this.timer = null; this.ticking = false;
  }
  url(secret) { return this.origin + '/api/brokers/upstox/token-webhook/' + secret; }
  async row() { const [[r]] = await this.pool.execute("SELECT * FROM broker_token_automation WHERE provider='upstox'"); return r ?? null; }
  async config() {
    const [[r]] = await this.pool.execute("SELECT config_id, encrypted_config FROM broker_connections WHERE provider='upstox'");
    if (!r) throw Error('Invalid operation: configure the Upstox app in Connections first');
    return {configId: r.config_id, config: unseal(r.encrypted_config, this.key, 'upstox:config:' + r.config_id)};
  }
  secretOf(r) { return unseal(r.encrypted_secret, this.key, 'upstox:webhook:' + r.secret_id); }

  async status() {
    const r = await this.row(), now = this.clock();
    if (!r) return {configured: false, enabled: false, requestTime: '08:30', notifierUrl: null, userId: null, pending: false, lastResult: null};
    return {configured: true, enabled: Boolean(r.enabled), requestTime: r.request_time, notifierUrl: this.url(this.secretOf(r)), userId: r.user_id,
      lastRequestAt: r.requested_at_ms == null ? null : Number(r.requested_at_ms), requestExpiresAt: r.request_expires_ms == null ? null : Number(r.request_expires_ms),
      pending: r.request_expires_ms != null && Number(r.request_expires_ms) > now, lastResult: r.last_result};
  }

  // Creates the secret webhook URL on first use. rotate=true replaces it (the old URL stops working).
  async configure({enabled, requestTime, rotate = false}) {
    if (typeof enabled !== 'boolean' || typeof requestTime !== 'string' || !TIME.test(requestTime) || typeof rotate !== 'boolean') throw Error('Invalid token request settings: time must be between 05:00 and 14:59 IST');
    await this.config();
    const r = await this.row();
    if (!r || rotate) {
      const id = randomUUID(), sealed = seal(randomBytes(32).toString('hex'), this.key, 'upstox:webhook:' + id);
      await this.pool.execute("INSERT INTO broker_token_automation (provider, secret_id, encrypted_secret, enabled, request_time) VALUES ('upstox', ?, ?, ?, ?) ON DUPLICATE KEY UPDATE secret_id=VALUES(secret_id), encrypted_secret=VALUES(encrypted_secret), enabled=VALUES(enabled), request_time=VALUES(request_time), request_expires_ms=NULL", [id, sealed, enabled, requestTime]);
    } else await this.pool.execute("UPDATE broker_token_automation SET enabled=?, request_time=? WHERE provider='upstox'", [enabled, requestTime]);
    return this.status();
  }

  async request(reason = 'manual') {
    const r = await this.row();
    if (!r) throw Error('Invalid operation: set up the notifier webhook first');
    const {config} = await this.config(), now = this.clock();
    const adapter = this.adapterFactory('upstox');
    let result;
    try {
      result = await adapter.request('/v3/login/auth/token/request/' + encodeURIComponent(config.apiKey), {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({client_secret: config.apiSecret})});
    } catch (e) {
      await this.pool.execute("UPDATE broker_token_automation SET last_result=? WHERE provider='upstox'", ['Request refused by Upstox (' + (e.brokerStatus ?? 'network') + ')']);
      throw Error('Invalid operation: Upstox refused the token request; check the app and notifier URL in Upstox My Apps');
    }
    const expiry = Number(result?.data?.authorization_expiry), notifier = result?.data?.notifier_url, ours = this.url(this.secretOf(r));
    const expires = Number.isSafeInteger(expiry) && expiry > now ? expiry : expiryCutoff('upstox', now);
    const note = notifier === ours ? `Requested (${reason}); approve it in the Upstox app or WhatsApp.` : 'Requested, but Upstox has a different notifier URL configured: set it to the one shown on Connections, or the token will not reach Core.';
    await this.pool.execute("UPDATE broker_token_automation SET requested_at_ms=?, request_expires_ms=?, requested_day=?, last_result=? WHERE provider='upstox'", [String(now), String(expires), istDate(now), note]);
    return {...await this.status(), notifierMatches: notifier === ours};
  }

  // Called by the webhook route. Throws on anything unexpected; the route answers every failure the same way.
  async acceptWebhook(secret, payload) {
    if (typeof secret !== 'string' || !/^[a-f0-9]{64}$/.test(secret)) throw Error('Invalid webhook');
    const r = await this.row();
    if (!r || !timingSafeEqual(Buffer.from(secret), Buffer.from(this.secretOf(r)))) throw Error('Invalid webhook');
    const now = this.clock();
    if (r.request_expires_ms == null || Number(r.request_expires_ms) <= now) throw Error('Invalid webhook: no outstanding token request');
    const p = validateTokenPayload(payload), {configId, config} = await this.config();
    if (p.client_id !== config.apiKey) throw Error('Invalid webhook: different app');
    const profile = await this.adapterFactory('upstox').read(config, p.access_token, 'profile');
    if (profile.userId !== p.user_id || (r.user_id && r.user_id !== p.user_id)) throw Error('Invalid webhook: different Upstox user');
    const stated = Number(p.expires_at), cutoff = expiryCutoff('upstox', now);
    const expiry = Number.isSafeInteger(stated) && stated > now && stated <= cutoff ? stated : cutoff;
    const [u] = await this.pool.execute("UPDATE broker_connections SET encrypted_token=?, token_expiry_ms=?, flow_hash=NULL WHERE provider='upstox' AND config_id=?", [seal(p.access_token, this.key, 'upstox:token:' + configId), String(expiry), configId]);
    if (u.affectedRows !== 1) throw Error('Invalid webhook: app changed');
    await this.pool.execute("UPDATE broker_token_automation SET user_id=?, request_expires_ms=NULL, last_result=? WHERE provider='upstox'", [p.user_id, 'Token received ' + new Date(now).toISOString()]);
    await this.event?.('BROKER_AUTHORIZED', 'Upstox authorized for today through the approved login request.', 'broker-authorized:upstox:' + istDate(now)).catch(() => {});
  }

  async recordUser(userId) { if (typeof userId === 'string' && userId.length <= 64) await this.pool.execute("UPDATE broker_token_automation SET user_id=? WHERE provider='upstox' AND user_id IS NULL", [userId]); }

  // On NSE trading days at the configured IST time, request a token once if Upstox is not authorized.
  async tick() {
    if (this.ticking) return; this.ticking = true;
    try {
      const r = await this.row(), now = this.clock(), today = istDate(now);
      if (!r?.enabled || r.requested_day === today || !this.calendar.isTradingDay(today) || istClock(now) < r.request_time || istClock(now) >= '15:30') return;
      if (await this.isAuthorized()) return;
      // Mark the day first, so a failed request is not retried every minute.
      await this.pool.execute("UPDATE broker_token_automation SET requested_day=? WHERE provider='upstox'", [today]);
      await this.request('scheduled');
      await this.event?.('BROKER_TOKEN_REQUESTED', 'Upstox login requested: approve it in the Upstox app or WhatsApp.', 'broker-token-request:' + today).catch(() => {});
    } catch { /* recorded in last_result; retried tomorrow or on demand */ } finally { this.ticking = false; }
  }
  start() { if (!this.timer) { this.timer = setInterval(() => void this.tick(), 60_000); this.timer.unref?.(); } }
  stop() { clearInterval(this.timer); this.timer = null; }
}
