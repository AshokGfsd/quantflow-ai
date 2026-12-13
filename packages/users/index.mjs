// Users and user settings (master plan §31). QuantFlow has one owner account; this records it
// (created, last sign-in) and keeps its interface settings on the Core so they follow the owner
// across browsers. Credentials stay in config.env and are never stored here.
export const SETTINGS = Object.freeze({
  theme: v => ['midnight', 'graphite', 'light'].includes(v),
  saveConversations: v => typeof v === 'boolean',
  rememberChat: v => typeof v === 'boolean',
  defaultModel: v => v === null || (typeof v === 'string' && v.length >= 1 && v.length <= 128 && /^[A-Za-z0-9._:\/-]+$/.test(v)),
  startTab: v => ['Portfolio', 'Market Watch', 'Trading Terminal', 'Strategies', 'Automation', 'AI Workspace'].includes(v),
});

export function validateSettings(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input) || !Object.keys(input).length) throw Error('Invalid user settings');
  for (const [k, v] of Object.entries(input)) if (!Object.hasOwn(SETTINGS, k) || !SETTINGS[k](v)) throw Error('Invalid user setting: ' + String(k).slice(0, 40));
  return input;
}

export class UserStore {
  constructor(pool, {clock = Date.now} = {}) { this.pool = pool; this.clock = clock; }
  async ensureOwner() { await this.pool.execute("INSERT IGNORE INTO users (id, role, created_at_ms) VALUES ('owner', 'OWNER', ?)", [String(this.clock())]); }
  async signedIn() { await this.ensureOwner(); await this.pool.execute("UPDATE users SET last_login_at_ms=? WHERE id='owner'", [String(this.clock())]); }
  async profile() {
    await this.ensureOwner();
    const [[u]] = await this.pool.execute("SELECT id, role, created_at_ms, last_login_at_ms FROM users WHERE id='owner'");
    return {id: u.id, role: u.role, createdAt: Number(u.created_at_ms), lastLoginAt: u.last_login_at_ms === null ? null : Number(u.last_login_at_ms)};
  }
  async settings() {
    const [rows] = await this.pool.execute("SELECT setting_key, setting_value FROM user_settings WHERE user_id='owner'");
    // mysql2 already parses JSON columns, including JSON strings such as "light".
    return Object.fromEntries(rows.filter(r => Object.hasOwn(SETTINGS, r.setting_key)).map(r => [r.setting_key, r.setting_value]));
  }
  async update(input) {
    const values = validateSettings(input);
    await this.ensureOwner();
    for (const [k, v] of Object.entries(values))
      await this.pool.execute("INSERT INTO user_settings (user_id, setting_key, setting_value) VALUES ('owner', ?, ?) ON DUPLICATE KEY UPDATE setting_value=?", [k, JSON.stringify(v), JSON.stringify(v)]);
    return this.settings();
  }
}
