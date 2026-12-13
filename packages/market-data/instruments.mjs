// Instruments table (master plan §31): every NSE equity seen in an authorized broker search is
// kept with its symbol and name, so names resolve and search still works from the local copy
// when the broker is unavailable. It is a cache of search results, not a full instrument master.
const KEY = /^NSE_EQ\|[A-Z0-9]{12}$/;
export class InstrumentStore {
  constructor(pool, {clock = Date.now} = {}) { this.pool = pool; this.clock = clock; }
  async remember(items) {
    const now = String(this.clock());
    for (const i of Array.isArray(items) ? items.slice(0, 30) : []) {
      if (!i || !KEY.test(i.instrument) || typeof i.symbol !== 'string' || !i.symbol || i.symbol.length > 100) continue;
      const name = typeof i.name === 'string' ? i.name.slice(0, 200) : i.symbol;
      await this.pool.execute(`INSERT INTO instruments (instrument, exchange, segment, symbol, name, source, first_seen_ms, last_seen_ms) VALUES (?, 'NSE', 'NSE_EQ', ?, ?, 'UPSTOX_SEARCH', ?, ?)
        ON DUPLICATE KEY UPDATE symbol=VALUES(symbol), name=VALUES(name), last_seen_ms=VALUES(last_seen_ms)`, [i.instrument, i.symbol, name, now, now]);
    }
  }
  async search(query) {
    if (typeof query !== 'string' || query.trim().length < 2 || query.length > 50 || /[\u0000-\u001f]/.test(query)) throw Error('Invalid instrument search');
    const like = query.trim().toUpperCase().replace(/[\\%_]/g, c => '\\' + c) + '%';
    const [rows] = await this.pool.execute("SELECT instrument, symbol, name, last_seen_ms FROM instruments WHERE UPPER(symbol) LIKE ? OR UPPER(name) LIKE ? OR UPPER(name) LIKE ? ORDER BY symbol LIMIT 20", [like, like, '% ' + like]);
    return rows.map(r => ({instrument: r.instrument, symbol: r.symbol, name: r.name, lastSeenAt: Number(r.last_seen_ms)}));
  }
  async names(keys) {
    const list = (Array.isArray(keys) ? keys : []).filter(k => KEY.test(k)).slice(0, 200);
    if (!list.length) return {};
    const [rows] = await this.pool.query('SELECT instrument, symbol, name FROM instruments WHERE instrument IN (?)', [list]);
    return Object.fromEntries(rows.map(r => [r.instrument, {symbol: r.symbol, name: r.name}]));
  }
  async count() { const [[r]] = await this.pool.execute('SELECT COUNT(*) AS n FROM instruments'); return Number(r.n); }
}
