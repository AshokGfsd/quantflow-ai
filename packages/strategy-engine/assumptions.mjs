// Backtest execution assumptions (master plan §20): spread, partial fills against a share of
// the previous candle's volume, latency in candles, intrabar stop loss and target, and an
// optional benchmark series. Every assumption is reported with the result.
const fail = m => { throw Error(m); };
const keysOnly = (o, allowed) => o && typeof o === 'object' && !Array.isArray(o) && Object.keys(o).every(k => allowed.includes(k));

export const DEFAULT_ASSUMPTIONS = Object.freeze({spread: {mode: 'NONE'}, participation: null, maxFillCandles: 1, latencyCandles: 0, protection: null});

export function validateAssumptions(a = {}) {
  if (!keysOnly(a, ['spread', 'participation', 'maxFillCandles', 'latencyCandles', 'protection'])) fail('Invalid assumptions');
  const out = {...DEFAULT_ASSUMPTIONS};
  if (a.spread !== undefined) {
    const s = a.spread;
    if (!keysOnly(s, ['mode', 'bps'])) fail('Invalid spread');
    if (s.mode === 'NONE' || s.mode === 'HIGH_LOW_ESTIMATE') { if (Object.keys(s).length !== 1) fail('Invalid spread'); }
    else if (s.mode === 'FIXED') { if (!Number.isSafeInteger(s.bps) || s.bps < 0 || s.bps > 1000) fail('Invalid spread: 0 to 1000 bps'); }
    else fail('Invalid spread: NONE, FIXED or HIGH_LOW_ESTIMATE');
    out.spread = {...s};
  }
  if (a.participation !== undefined && a.participation !== null) {
    if (typeof a.participation !== 'number' || !(a.participation >= 0.001 && a.participation <= 1)) fail('Invalid participation: 0.001 to 1 of the previous candle volume');
    out.participation = a.participation;
  }
  if (a.maxFillCandles !== undefined) {
    if (!Number.isSafeInteger(a.maxFillCandles) || a.maxFillCandles < 1 || a.maxFillCandles > 20) fail('Invalid fill window: 1 to 20 candles');
    out.maxFillCandles = a.maxFillCandles;
  }
  if (out.maxFillCandles > 1 && out.participation === null) fail('Invalid fill window: set participation to allow partial fills');
  if (a.latencyCandles !== undefined) {
    if (!Number.isSafeInteger(a.latencyCandles) || a.latencyCandles < 0 || a.latencyCandles > 5) fail('Invalid latency: 0 to 5 candles');
    out.latencyCandles = a.latencyCandles;
  }
  if (a.protection !== undefined && a.protection !== null) {
    const p = a.protection;
    if (!keysOnly(p, ['stopLossBps', 'targetProfitBps']) || !Object.keys(p).length) fail('Invalid protection');
    for (const k of ['stopLossBps', 'targetProfitBps']) if (p[k] !== undefined && (!Number.isSafeInteger(p[k]) || p[k] < 1 || p[k] > 5000)) fail('Invalid protection: 1 to 5000 bps');
    out.protection = {...p};
  }
  return out;
}

// Corwin–Schultz (2012) spread from two consecutive candles' highs and lows, as a fraction of
// price; negative estimates are floored at zero. Null when there is no earlier candle.
export function highLowSpread(rows, i) {
  if (i < 1) return null;
  const a = rows[i - 1], b = rows[i];
  const beta = Math.log(a.high / a.low) ** 2 + Math.log(b.high / b.low) ** 2;
  const gamma = Math.log(Math.max(a.high, b.high) / Math.min(a.low, b.low)) ** 2;
  const k = 3 - 2 * Math.SQRT2;
  const alpha = (Math.sqrt(2 * beta) - Math.sqrt(beta)) / k - Math.sqrt(gamma / k);
  const spread = 2 * (Math.exp(alpha) - 1) / (1 + Math.exp(alpha));
  return Number.isFinite(spread) ? Math.max(0, spread) : 0;
}

// Half-spread in basis points (rounded up) paid on each side of a fill at candle i,
// estimated from the candle before it so the fill never uses its own range.
export function halfSpreadBps(assumptions, rows, i) {
  const s = assumptions.spread;
  if (s.mode === 'FIXED') return Math.ceil(s.bps / 2);
  if (s.mode === 'HIGH_LOW_ESTIMATE') { const e = highLowSpread(rows, i - 1); return e === null ? 0 : Math.ceil(e * 10000 / 2); }
  return 0;
}

// Buy-and-hold return of a benchmark over the same period: candles at or after the first test
// candle and at or before the last.
export function benchmarkReturn(benchmark, rows) {
  if (!Array.isArray(benchmark) || benchmark.length < 2) fail('Invalid benchmark: at least two candles');
  const start = rows[0].timestamp, end = rows.at(-1).timestamp;
  const inside = benchmark.filter(c => c.timestamp >= start && c.timestamp <= end);
  if (inside.length < 2) fail('Invalid benchmark: it does not cover the test period');
  return {startTimestamp: inside[0].timestamp, endTimestamp: inside.at(-1).timestamp, candles: inside.length, return: (inside.at(-1).close - inside[0].close) / inside[0].close};
}
