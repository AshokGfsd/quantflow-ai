// Pure layout maths for the Trading Terminal chart: windowing, scales, ticks and labels.
// Kept free of React so it can be unit-tested.

// Default ranges keep the first load quick; longer ranges are fetched in several broker requests.
export const INTERVALS = {'1m': {label: '1 minute', days: 2}, '3m': {label: '3 minutes', days: 5}, '5m': {label: '5 minutes', days: 7}, '15m': {label: '15 minutes', days: 30}, '30m': {label: '30 minutes', days: 60}, '1h': {label: '1 hour', days: 90}, '1d': {label: '1 day', days: 365}, '1w': {label: '1 week', days: 1825}};
export const INTRADAY = new Set(['1m', '3m', '5m', '15m', '30m', '1h']);
export const MIN_VISIBLE = 20, DEFAULT_VISIBLE = 120;
const IST = 19_800_000;

// The visible slice: `count` candles ending at `end` (exclusive), clamped to the data.
export function clampWindow(n, {end = n, count = DEFAULT_VISIBLE} = {}) {
  const size = Math.min(n, Math.max(Math.min(MIN_VISIBLE, n), Math.round(count)));
  const stop = Math.min(n, Math.max(size, Math.round(end)));
  return {start: stop - size, end: stop, count: size};
}

// Zoom around the right edge (factor < 1 zooms in) and pan by whole candles (negative = earlier).
export const zoom = (n, w, factor) => clampWindow(n, {end: w.end, count: w.count * factor});
export const pan = (n, w, candles) => clampWindow(n, {end: w.end + candles, count: w.count});

// Round tick spacing: 1, 2 or 5 × a power of ten, whichever gives closest to `target` ticks.
export function niceTicks(lo, hi, target = 5) {
  if (!(hi > lo)) return [lo];
  const raw = (hi - lo) / target, power = 10 ** Math.floor(Math.log10(raw)), step = [1, 2, 5, 10].map(m => m * power).reduce((best, s) => Math.abs(Math.log(s / raw)) < Math.abs(Math.log(best / raw)) ? s : best);
  const ticks = [];
  for (let v = Math.ceil(lo / step) * step; v <= hi + step * 1e-9; v += step) ticks.push(Math.round(v * 1e6) / 1e6);
  return ticks;
}

export function layout(rows, w, {width = 960, height = 420, volumeHeight = 70, left = 8, right = 76, top = 12, bottom = 26, overlays = [], live = null} = {}) {
  const slice = rows.slice(w.start, w.end), lines = overlays.map(o => o.values.slice(w.start, w.end));
  const prices = [...slice.flatMap(c => [c.low, c.high]), ...lines.flat().filter(v => v !== null && Number.isFinite(v))];
  if (live !== null) prices.push(live);
  let lo = Math.min(...prices), hi = Math.max(...prices);
  const pad = (hi - lo) * 0.04 || hi * 0.01 || 1; lo -= pad; hi += pad;
  const plotWidth = width - left - right, priceBottom = height - bottom - volumeHeight - 8, dx = plotWidth / Math.max(1, slice.length);
  const maxVolume = Math.max(1, ...slice.map(c => c.volume));
  return {
    slice, lines, lo, hi, dx, width, height, left, right, top, plotWidth, priceBottom,
    x: i => left + (i + 0.5) * dx,
    y: v => top + (hi - v) / (hi - lo) * (priceBottom - top),
    volumeY: v => height - bottom - v / maxVolume * volumeHeight,
    volumeBase: height - bottom,
    ticks: niceTicks(lo, hi, 6).filter(t => t >= lo && t <= hi),
    indexAt: px => Math.min(slice.length - 1, Math.max(0, Math.floor((px - left) / dx))),
  };
}

const pad2 = n => String(n).padStart(2, '0');
export function istParts(ts) {
  const d = new Date(ts + IST);
  return {date: `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())}`, time: `${pad2(d.getUTCHours())}:${pad2(d.getUTCMinutes())}`};
}
export function timeLabel(ts, interval) {
  const p = istParts(ts);
  return INTRADAY.has(interval) ? `${p.date.slice(5)} ${p.time}` : p.date;
}

// About `target` evenly spaced x-axis labels; intraday charts also label the first candle of each day.
export function timeTicks(slice, interval, target = 6) {
  if (!slice.length) return [];
  const step = Math.max(1, Math.ceil(slice.length / target)), out = [];
  for (let i = 0; i < slice.length; i += step) out.push({index: i, label: timeLabel(slice[i].timestamp, interval)});
  return out;
}

export function defaultRange(interval, today) {
  const days = INTERVALS[interval]?.days ?? 7, to = new Date(today + 'T00:00:00Z'), from = new Date(to.getTime() - (days - 1) * 86_400_000);
  return {from: from.toISOString().slice(0, 10), to: today};
}

export function istToday(now = Date.now()) { return istParts(now).date; }

export function changeSummary(candle, previous) {
  if (!candle) return null;
  const base = previous?.close ?? candle.open, change = candle.close - base;
  return {change, percent: base ? change / base : 0};
}
