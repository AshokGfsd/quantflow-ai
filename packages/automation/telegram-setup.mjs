// Telegram setup from the dashboard (master plan §30): secure bot token entry, chat
// verification with a one-time code, a test message, status and disconnect.
// The bot token is sealed with the Core broker key and never returned to the browser.
// Settings in config.env (QF_TELEGRAM_TOKEN / QF_TELEGRAM_CHAT_ID) take precedence.
import {createHash, randomInt, randomUUID} from 'node:crypto';
import {seal, unseal} from '../broker-adapters/service.mjs';
import {TelegramNotifier, notifierFromEnv} from './telegram.mjs';

export const TOKEN = /^[0-9]{5,20}:[A-Za-z0-9_-]{20,100}$/;
const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const LINK_TTL_MS = 10 * 60_000;
export const TEST_MESSAGE = 'QuantFlow: test notification. Alerts will arrive in this chat.';
const API = 'https://api.telegram.org/bot';

const digest = code => createHash('sha256').update('telegram-link\n' + code).digest('hex');
// Names come from Telegram users; keep them short and printable.
export const cleanName = v => typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f-\u009f​-‏‪-‮]/g, '').trim().slice(0, 64) : '';
export function newCode() { let s = ''; for (let i = 0; i < 8; i++) s += CODE_ALPHABET[randomInt(CODE_ALPHABET.length)]; return s; }

// Matches "/start CODE" (from the t.me link), "/start@bot CODE" (groups) or the bare code.
export function findLink(updates, code) {
  const pattern = new RegExp(`^(?:/start(?:@[A-Za-z0-9_]{5,32})?\\s+)?${code}$`);
  for (const u of Array.isArray(updates) ? updates : []) {
    const m = u?.message;
    if (!m || typeof m.text !== 'string' || !pattern.test(m.text.trim())) continue;
    const chat = m.chat;
    if (!chat || !Number.isSafeInteger(chat.id) || !['private', 'group', 'supergroup'].includes(chat.type)) continue;
    const title = chat.type === 'private' ? cleanName(chat.username ? '@' + chat.username : [chat.first_name, chat.last_name].filter(Boolean).join(' ')) : cleanName(chat.title);
    return {chatId: String(chat.id), type: chat.type, title: title || chat.type};
  }
  return null;
}

export async function telegramCall(fetcher, token, method, body, {maxBytes = 65_536} = {}) {
  let r;
  try {
    r = await fetcher(API + token + '/' + method, {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body ?? {}), redirect: 'error', signal: AbortSignal.timeout(10_000)});
  } catch { throw Error('Invalid operation: Telegram could not be reached'); }
  let size = 0; const parts = [];
  try { for await (const chunk of r.body ?? []) { size += chunk.length; if (size > maxBytes) throw Error('oversized'); parts.push(Buffer.from(chunk)); } }
  catch { throw Error('Invalid operation: Telegram sent an unexpected reply'); }
  let data = null;
  try { data = JSON.parse(Buffer.concat(parts).toString('utf8')); } catch { /* handled below */ }
  if (r.status === 401 || r.status === 404) throw Error('Invalid Telegram bot token: Telegram did not accept it');
  if (r.status === 409) throw Error('Invalid operation: this bot has a webhook set; remove it with deleteWebhook or use another bot');
  if (r.status === 429) throw Error('Invalid operation: Telegram is rate limiting this bot; try again in a minute');
  if (!r.ok || data?.ok !== true) throw Error('Invalid operation: Telegram refused the request (' + r.status + ')');
  return data.result;
}

export class TelegramService {
  constructor({pool, key = null, env = process.env, fetcher = fetch, clock = Date.now}) {
    Object.assign(this, {pool, key, fetcher, clock});
    this.envNotifier = notifierFromEnv(pool, env);
    if (this.envNotifier) this.envNotifier.fetcher = fetcher;
    this.cache = null; this.lastTest = null;
  }

  async row() { const [[r]] = await this.pool.execute('SELECT * FROM telegram_settings WHERE id=1'); return r ?? null; }
  token(r) { return unseal(r.encrypted_token, this.key, 'telegram:token:' + r.token_id); }
  editable() {
    if (this.envNotifier) throw Error('Invalid operation: Telegram is set in config.env; remove QF_TELEGRAM_TOKEN and QF_TELEGRAM_CHAT_ID there and restart Core to manage it here');
    if (!this.key) throw Error('Invalid operation: QF_BROKER_ENCRYPTION_KEY is required to store a bot token');
  }

  // The notifier that delivers events: config.env first, then a verified dashboard setup.
  async active() {
    if (this.envNotifier) return this.envNotifier;
    if (!this.key) return null;
    const r = await this.row();
    if (!r?.chat_id) { this.cache = null; return null; }
    const id = r.token_id + ':' + r.chat_id;
    if (this.cache?.id !== id) this.cache = {id, notifier: new TelegramNotifier({pool: this.pool, token: this.token(r), chatId: r.chat_id, fetcher: this.fetcher})};
    return this.cache.notifier;
  }
  async tick() { await (await this.active())?.tick(); }

  async status() {
    const [counts] = await this.pool.query('SELECT state, COUNT(*) AS count FROM telegram_delivery GROUP BY state');
    const delivery = Object.fromEntries(counts.map(c => [c.state, Number(c.count)]));
    const base = {counts: delivery, automaticRetry: false, lastTest: this.lastTest};
    if (this.envNotifier) return {...base, source: 'config.env', configured: true, verified: true, bot: null, chat: null, linkPending: null, failedUpdateAlerts: true};
    const r = this.key ? await this.row() : null;
    return {
      ...base, source: r ? 'dashboard' : null, configured: Boolean(r?.chat_id), verified: Boolean(r?.chat_id), editable: Boolean(this.key),
      bot: r ? {username: r.bot_username} : null,
      chat: r?.chat_id ? {type: r.chat_type, title: r.chat_title, verifiedAt: Number(r.verified_at_ms)} : null,
      linkPending: r?.link_expires_ms && Number(r.link_expires_ms) > this.clock() ? {expiresAt: Number(r.link_expires_ms)} : null,
      failedUpdateAlerts: false,
    };
  }

  // 1. Secure bot token entry: checked with getMe, then sealed. Replacing the bot clears the chat.
  async setToken(token) {
    this.editable();
    if (typeof token !== 'string' || !TOKEN.test(token.trim())) throw Error('Invalid Telegram bot token: paste the token BotFather gave you');
    token = token.trim();
    const me = await telegramCall(this.fetcher, token, 'getMe', {});
    if (me?.is_bot !== true || typeof me.username !== 'string' || !/^[A-Za-z0-9_]{5,32}$/.test(me.username)) throw Error('Invalid Telegram bot token: it does not belong to a bot');
    const id = randomUUID(), sealed = seal(token, this.key, 'telegram:token:' + id);
    await this.pool.execute('INSERT INTO telegram_settings (id, token_id, encrypted_token, bot_username) VALUES (1,?,?,?) ON DUPLICATE KEY UPDATE token_id=?, encrypted_token=?, bot_username=?, chat_id=NULL, chat_type=NULL, chat_title=NULL, verified_at_ms=NULL, link_code_hash=NULL, link_expires_ms=NULL',
      [id, sealed, me.username, id, sealed, me.username]);
    this.cache = null; this.lastTest = null;
    return this.status();
  }

  // 2. Chat verification: a one-time code the owner sends to the bot from the chosen chat.
  async startLink() {
    this.editable();
    const r = await this.row();
    if (!r) throw Error('Invalid operation: add the bot token first');
    const code = newCode(), expiresAt = this.clock() + LINK_TTL_MS;
    await this.pool.execute('UPDATE telegram_settings SET link_code_hash=?, link_expires_ms=? WHERE id=1', [digest(code), String(expiresAt)]);
    return {...await this.status(), link: {code, expiresAt, privateUrl: `https://t.me/${r.bot_username}?start=${code}`, groupUrl: `https://t.me/${r.bot_username}?startgroup=${code}`}};
  }

  async checkLink(code) {
    this.editable();
    if (typeof code !== 'string' || !/^[A-Z2-9]{8}$/.test(code)) throw Error('Invalid verification code');
    const r = await this.row();
    if (!r?.link_code_hash || Number(r.link_expires_ms) <= this.clock() || r.link_code_hash !== digest(code)) throw Error('Invalid operation: the verification code expired or does not match; start again');
    const token = this.token(r);
    const updates = await telegramCall(this.fetcher, token, 'getUpdates', {timeout: 0, limit: 100, allowed_updates: ['message']}, {maxBytes: 1_048_576});
    const found = findLink(updates, code);
    if (!found) throw Error('Invalid operation: the code has not reached the bot yet; send it from the chat, then check again');
    await this.pool.execute('UPDATE telegram_settings SET chat_id=?, chat_type=?, chat_title=?, verified_at_ms=?, link_code_hash=NULL, link_expires_ms=NULL WHERE id=1 AND token_id=?',
      [found.chatId, found.type, found.title, String(this.clock()), r.token_id]);
    // Acknowledge what was read so old messages are not looked at again.
    const last = Math.max(...updates.map(u => Number(u?.update_id)).filter(Number.isSafeInteger));
    if (Number.isSafeInteger(last)) await telegramCall(this.fetcher, token, 'getUpdates', {offset: last + 1, timeout: 0, limit: 1}).catch(() => {});
    this.cache = null;
    return this.status();
  }

  // 3. Test notification to the verified chat (or the config.env chat).
  async test() {
    const notifier = await this.active();
    if (!notifier) throw Error('Invalid operation: verify a chat first');
    let result = 'SENT';
    try { await telegramCall(this.fetcher, notifier.token, 'sendMessage', {chat_id: notifier.chatId, text: TEST_MESSAGE, protect_content: true}); }
    catch (e) { result = String(e.message).replace(/^Invalid (operation: )?/, ''); }
    this.lastTest = {at: this.clock(), result};
    if (result !== 'SENT') throw Error('Invalid operation: the test message was not delivered: ' + result);
    return this.status();
  }

  // 5. Disconnect: the sealed token and chat are deleted; delivery history is kept.
  async disconnect() {
    this.editable();
    await this.pool.execute('DELETE FROM telegram_settings WHERE id=1');
    this.cache = null; this.lastTest = null;
    return this.status();
  }
}
