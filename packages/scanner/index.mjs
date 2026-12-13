// Live market scanner: ranks a basket of NSE equities by a transparent, long-only attention score.
// Uses only closed 5-minute candles from authorized Upstox history. Never places or proposes orders.
import {compileStrategy, validateCandles} from '../strategy-engine/index.mjs';
import {indicatorSeries} from '../strategy-engine/indicators.mjs';
import {regimeSeries} from '../strategy-engine/regime.mjs';
import {nseCalendar} from '../market-data/calendar.mjs';

const MIN = 60_000, IST = 19_800_000, DAY = 86_400_000, BUCKET = 5 * MIN;
export const MAX_INSTRUMENTS = 25, MIN_CANDLES = 60, KEEP_CANDLES = 400;
const INSTRUMENT = /^NSE_EQ\|[A-Z0-9]{12}$/;

export const istDate = t => new Date(t + IST).toISOString().slice(0, 10);

export function validateScannerConfig(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw Error('Invalid scanner settings');
  const {instruments, intervalMinutes, enabled} = raw;
  if (Object.keys(raw).some(k => !['instruments', 'intervalMinutes', 'enabled'].includes(k))) throw Error('Invalid scanner settings');
  if (!Array.isArray(instruments) || instruments.length > MAX_INSTRUMENTS || instruments.some(i => typeof i !== 'string' || !INSTRUMENT.test(i)) || new Set(instruments).size !== instruments.length)
    throw Error(`Invalid scanner instruments: use up to ${MAX_INSTRUMENTS} distinct NSE equity keys`);
  if (!Number.isSafeInteger(intervalMinutes) || intervalMinutes < 5 || intervalMinutes > 60) throw Error('Invalid scan interval: use 5–60 minutes');
  if (typeof enabled !== 'boolean' || (enabled && !instruments.length)) throw Error('Invalid operation: add instruments before enabling the scanner');
  return {instruments: [...instruments], intervalMinutes, enabled};
}

// 1-minute candles into IST-aligned 5-minute candles. Only buckets that have closed by `now` are kept.
export function toFiveMinute(rows, now) {
  const out = new Map();
  for (const c of rows) {
    const start = Math.floor((c.timestamp + IST) / BUCKET) * BUCKET - IST;
    if (start + BUCKET > now) continue;
    const b = out.get(start);
    if (!b) { out.set(start, {timestamp: start, open: c.open, high: c.high, low: c.low, close: c.close, volume: c.volume, first: c.timestamp, last: c.timestamp}); continue; }
    b.high = Math.max(b.high, c.high); b.low = Math.min(b.low, c.low); b.volume += c.volume;
    if (c.timestamp > b.last) { b.close = c.close; b.last = c.timestamp; }
    if (c.timestamp < b.first) { b.open = c.open; b.first = c.timestamp; }
  }
  return [...out.values()].sort((a, b) => a.timestamp - b.timestamp).map(({first, last, ...c}) => c);
}

export function mergeCandles(history, today) {
  const byTime = new Map();
  for (const c of [...history, ...today]) byTime.set(c.timestamp, c);
  return [...byTime.values()].sort((a, b) => a.timestamp - b.timestamp).slice(-KEEP_CANDLES);
}

const clamp = (x, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, x));
const last = a => a.findLast(v => v !== null && v !== undefined);

// Score components (total 0–100), each with the value that produced it, so the ranking can be explained.
export function scoreInstrument(candles, strategies = []) {
  validateCandles(candles);
  if (candles.length < MIN_CANDLES) throw Error(`Needs at least ${MIN_CANDLES} closed candles`);
  const n = candles.length, c = candles.at(-1);
  const regime = regimeSeries(candles).at(-1), rsi = last(indicatorSeries({kind: 'rsi', period: 14}, candles));
  const r20 = c.close / candles[n - 21].close - 1, atr = regime?.atrFraction ?? null;
  const avgVolume = candles.slice(n - 21, n - 1).reduce((s, x) => s + x.volume, 0) / 20, relVolume = avgVolume > 0 ? c.volume / avgVolume : null;
  const dayStart = Math.floor((c.timestamp + IST) / DAY) * DAY - IST, prior = candles.findLast(x => x.timestamp < dayStart);
  const signals = [];
  for (const s of strategies) {
    try { const compiled = compileStrategy(s.config, candles); if (compiled.entry(n - 1)) signals.push({id: s.id, name: s.name, version: s.version}); } catch { /* a strategy that cannot evaluate this data gives no signal */ }
  }
  const z = atr ? r20 / (atr * Math.sqrt(20)) : 0;
  const components = [
    {name: 'Trend', max: 30, value: regime ? `${regime.trend}, ADX ${regime.adx.toFixed(1)}` : 'warming up',
      points: !regime ? 0 : regime.trend === 'TREND_UP' ? 15 + 15 * clamp((regime.adx - 25) / 25) : regime.trend === 'TREND_DOWN' ? 0 : 5},
    {name: 'Momentum', max: 25, value: `${(r20 * 100).toFixed(2)}% over 20 candles`, points: 25 * clamp((z + 1) / 3)},
    {name: 'RSI', max: 15, value: rsi === undefined ? '—' : rsi.toFixed(1), points: rsi === undefined ? 0 : rsi >= 50 && rsi <= 70 ? 15 : (rsi >= 40 && rsi < 50) || (rsi > 70 && rsi <= 80) ? 8 : 0},
    {name: 'Relative volume', max: 15, value: relVolume === null ? '—' : relVolume.toFixed(2) + '×', points: relVolume === null ? 0 : 15 * clamp((relVolume - 0.5) / 1.5)},
    {name: 'Strategy signals', max: 15, value: `${signals.length} of ${strategies.length}`, points: signals.length ? 15 : 0},
  ].map(x => ({...x, points: Math.round(x.points * 10) / 10}));
  return {
    candleTimestamp: c.timestamp, close: c.close, candles: n,
    changeFromPriorClose: prior ? c.close / prior.close - 1 : null,
    regime: regime ? {trend: regime.trend, volatility: regime.volatility, adx: regime.adx} : null,
    rsi: rsi ?? null, return20: r20, relativeVolume: relVolume, signals,
    score: Math.round(components.reduce((s, x) => s + x.points, 0) * 10) / 10, components,
  };
}

const sleep = ms => new Promise(r => setTimeout(r, ms));

export class Scanner {
  constructor({broker, strategies, market = null, clock = Date.now, wait = sleep, onRanked = null, calendar = nseCalendar}) {
    Object.assign(this, {broker, strategies, market, clock, wait, onRanked, calendar});
    this.config = {instruments: [], intervalMinutes: 15, enabled: false};
    this.running = false; this.lastStartedAt = null; this.lastFinishedAt = null; this.progress = null;
    this.results = []; this.errors = []; this.timer = null; this.lastError = null;
  }
  configure(raw) { this.config = validateScannerConfig(raw); return this.snapshot(); }

  // Broker reads are serialized and limited to one a second. The paper runner reads a few seconds into each minute,
  // so the scanner only calls between seconds 25 and 55, and waits and retries when the broker is busy.
  async read(operation, input) {
    for (let attempt = 0; attempt < 4; attempt++) {
      const second = Math.floor(this.clock() / 1000) % 60;
      if (second < 25 || second >= 55) await this.wait(((second < 25 ? 25 : 85) - second) * 1000);
      try { return await this.broker.access('upstox', operation, input); } catch (e) {
        if (!/request limited/.test(e.message) || attempt === 3) throw e;
        await this.wait(1200);
      }
    }
  }

  async candles(instrument, now) {
    const today = istDate(now), from = istDate(now - 7 * DAY), yesterday = istDate(now - DAY);
    const history = (await this.read('historical', {instrument, from, to: yesterday, interval: '5m'})).candles;
    let intraday = [];
    try { intraday = toFiveMinute((await this.read('paperContext', {instrument, date: today})).candles, this.clock()); } catch (e) { if (/authorization/.test(e.message)) throw e; }
    return mergeCandles(history, intraday);
  }

  async run() {
    if (this.running) throw Error('Invalid operation: a scan is already running');
    if (!this.config.instruments.length) throw Error('Invalid operation: add instruments to the scanner first');
    this.running = true; this.lastStartedAt = this.clock(); this.progress = {done: 0, total: this.config.instruments.length};
    try {
      const all = await this.strategies.list();
      const published = [];
      for (const s of all.filter(s => s.state === 'PUBLISHED_PAPER' && !s.archived).slice(0, 20)) {
        try { const full = await this.strategies.get(s.id, s.version); published.push({id: full.id, name: full.name, version: full.version, config: full.config}); } catch { /* skip unreadable revision */ }
      }
      const results = [], errors = [];
      for (const instrument of this.config.instruments) {
        try {
          const scored = scoreInstrument(await this.candles(instrument, this.clock()), published);
          const quote = this.market?.snapshot?.().quotes?.find(q => q.instrument === instrument && !q.stale);
          results.push({instrument, ...scored, livePricePaise: quote?.pricePaise ?? null});
        } catch (e) {
          errors.push({instrument, error: /authorization/.test(e.message) ? 'Upstox authorization required' : e.message.replace(/^Invalid operation: /, '').slice(0, 160)});
          if (/authorization/.test(e.message)) break;
        }
        this.progress.done++;
      }
      results.sort((a, b) => b.score - a.score || a.instrument.localeCompare(b.instrument));
      results.forEach((r, i) => { r.rank = i + 1; });
      this.results = results; this.errors = errors; this.lastError = null;
      this.onRanked?.(results);
    } catch (e) { this.lastError = e.message; throw e; } finally { this.running = false; this.lastFinishedAt = this.clock(); this.progress = null; }
    return this.snapshot();
  }

  // Scheduled scans run on NSE trading days (per the exchange calendar) during the regular session, 09:20–15:30 IST.
  due(now) {
    if (!this.config.enabled || this.running) return false;
    const local = new Date(now + IST), minutes = local.getUTCHours() * 60 + local.getUTCMinutes(), weekday = local.getUTCDay();
    if (weekday === 0 || weekday === 6 || minutes < 9 * 60 + 20 || minutes > 15 * 60 + 30) return false;
    if (!this.calendar.isTradingDay(istDate(now))) return false;
    return this.lastStartedAt === null || now - this.lastStartedAt >= this.config.intervalMinutes * MIN;
  }
  async tick() { if (this.due(this.clock())) { try { await this.run(); } catch { /* recorded in lastError */ } } }
  start() { if (!this.timer) { this.timer = setInterval(() => void this.tick(), 30_000); this.timer.unref?.(); } }
  stop() { clearInterval(this.timer); this.timer = null; }

  snapshot() {
    return {config: this.config, running: this.running, progress: this.progress, lastStartedAt: this.lastStartedAt, lastFinishedAt: this.lastFinishedAt,
      lastError: this.lastError, results: this.results, errors: this.errors, executionAllowed: false,
      method: 'Score 0–100 from closed 5-minute candles: trend (ADX regime) 30, 20-candle momentum against volatility 25, RSI between 50 and 70 scores 15, relative volume 15, any published paper strategy entry signal 15. A long-only attention ranking, not a prediction or an order.'};
  }
}
