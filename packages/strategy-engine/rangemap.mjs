// RangeMap: opening-range levels with breakout and retest signals.
// A port of the level logic of the owner's "Buy/sell with RangeMap" TradingView indicator,
// with its default settings: current-session opening range, "Close beyond edge" confirmation,
// manual-clamp band sizing, all six levels tracked, no volume filter.
//
// Not ported (the engine is long-only and has no chart): supply/demand zones, previous-day
// range source, "High / low break" confirmation, volume filter, STRONG-level colouring,
// drawings and alerts. Prices are integer paise, the NSE tick is 5 paise.
export const RM = Object.freeze({
  tick: 5, atrLength: 14,
  ext1: 1.618, ext2: 2.618,
  minBandTicks: 2, minThickness: 0, maxThickness: 2000, thicknessAtr: 0.5, narrowNeighbours: true,
  breakoutBuffer: 0.05, retestTouch: 0.15, invalidationBuffer: 0.1,
  maxWaitBars: 15, minBody: 0.2, maxDistanceAtr: 1.0, minBarsBetween: 3, requireDirectionalCandle: true,
});
export const LEVELS = ['Resistance', 'Support', 'Upper target 1', 'Upper target 2', 'Downside target 1', 'Downside target 2'];
const IST_MS = 19800000, DAY_MS = 86400000, MIN_MS = 60000, SESSION_OPEN = 555;
const minuteOf = ts => Math.floor(((ts + IST_MS) % DAY_MS) / MIN_MS);
const dayOf = ts => Math.floor((ts + IST_MS) / DAY_MS);

function atrSeries(rows, p) {
  const out = Array(rows.length).fill(null); let a = 0;
  for (let i = 0; i < rows.length; i++) {
    const c = rows[i], tr = i === 0 ? c.high - c.low : Math.max(c.high - c.low, Math.abs(c.high - rows[i - 1].close), Math.abs(c.low - rows[i - 1].close));
    if (i < p) a += tr / p; else a = (a * (p - 1) + tr) / p;
    if (i >= p - 1) out[i] = a;
  }
  return out;
}
const thickness = atr => Math.max(Math.min(Math.max((atr ?? 0) * RM.thicknessAtr, RM.minThickness), RM.maxThickness), RM.minBandTicks * RM.tick);

// One level's breakout / retest state machine. state: 0 idle, 1 waiting long retest, 2 long retest
// touched, -1 and -2 the same for shorts. Returns 1 (long), -1 (short) or 0.
function step(t, i, c, prevClose, atr) {
  if (atr === null) return 0;
  const buffer = RM.breakoutBuffer * atr, touch = RM.retestTouch * atr, inval = RM.invalidationBuffer * atr;
  const range = c.high - c.low, body = Math.abs(c.close - c.open);
  const bodyOk = range > 0 && body / range >= RM.minBody;
  const expired = i - (t.breakoutBar ?? i) > RM.maxWaitBars;
  let signal = 0;
  if (t.state > 0) { if (c.close < t.lower - inval || expired) t.state = 0; }
  else if (t.state < 0) { if (c.close > t.upper + inval || expired) t.state = 0; }
  if (t.state > 0 && i > t.breakoutBar) {
    if (t.state === 1 && c.low <= t.upper + touch) t.state = 2;
    if (t.state === 2) {
      const candleOk = !RM.requireDirectionalCandle || c.close > c.open;
      const near = RM.maxDistanceAtr === 0 || c.close - t.upper <= RM.maxDistanceAtr * atr;
      if (c.close > t.upper && candleOk && bodyOk && near) signal = 1;
    }
  }
  if (t.state < 0 && i > t.breakoutBar) {
    if (t.state === -1 && c.high >= t.lower - touch) t.state = -2;
    if (t.state === -2) {
      const candleOk = !RM.requireDirectionalCandle || c.close < c.open;
      const near = RM.maxDistanceAtr === 0 || t.lower - c.close <= RM.maxDistanceAtr * atr;
      if (c.close < t.lower && candleOk && bodyOk && near) signal = -1;
    }
  }
  if (t.state === 0 && signal === 0) {
    const up = t.upper + buffer, dn = t.lower - buffer;
    if (c.close > up && prevClose <= up) { t.state = 1; t.breakoutBar = i; }
    else if (c.close < dn && prevClose >= dn) { t.state = -1; t.breakoutBar = i; }
  }
  if (signal !== 0) {
    if (i - (t.lastSignalBar ?? -100000) >= RM.minBarsBetween) t.lastSignalBar = i; else signal = 0;
    t.state = 0;
  }
  return signal;
}

// Levels for one finished opening range. `atr` is the ATR on the bar the range closed (null falls back to half the range).
export function rangeLevels(high, low, atr) {
  const rg = high - low;
  const prices = [high, low, low + rg * RM.ext1, low + rg * RM.ext2, high - rg * RM.ext1, high - rg * RM.ext2];
  const half = thickness(atr ?? rg * 0.5) / 2;
  return prices.map((p, k) => {
    let h = half;
    if (RM.narrowNeighbours) {
      let nearest = null;
      prices.forEach((q, j) => { if (j !== k) { const d = Math.abs(q - p); nearest = nearest === null ? d : Math.min(nearest, d); } });
      if (nearest !== null && nearest > 0) h = Math.min(h, nearest * 0.25);
    }
    h = Math.max(h, RM.minBandTicks * RM.tick / 2);
    return {name: LEVELS[k], price: p, upper: p + h, lower: p - h, state: 0, breakoutBar: null, lastSignalBar: null};
  });
}

// Per-candle signal series: 1 long, -1 short, 0 none, null before the first range closes.
// A candle that fires on both sides at once is neutral, as in the indicator.
export function rangemapSignals(rows, minutes) {
  const n = rows.length, out = Array(n).fill(null), atr = atrSeries(rows, RM.atrLength), end = SESSION_OPEN + minutes;
  let day = null, high = null, low = null, inRange = false, levels = null;
  for (let i = 0; i < n; i++) {
    const c = rows[i], d = dayOf(c.timestamp), m = minuteOf(c.timestamp);
    if (d !== day) { day = d; high = null; low = null; inRange = false; levels = null; }
    const inside = m >= SESSION_OPEN && m < end;
    if (inside) { high = high === null ? c.high : Math.max(high, c.high); low = low === null ? c.low : Math.min(low, c.low); inRange = true; continue; }
    if (inRange && high !== null && levels === null && m >= end) levels = rangeLevels(high, low, atr[i]);
    if (levels === null) continue;
    let up = false, down = false;
    const prev = i > 0 ? rows[i - 1].close : c.close;
    for (const t of levels) { const s = step(t, i, c, prev, atr[i]); if (s === 1) up = true; else if (s === -1) down = true; }
    out[i] = up && !down ? 1 : down && !up ? -1 : 0;
  }
  return out;
}
