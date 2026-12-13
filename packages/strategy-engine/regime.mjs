// Causal market-regime labels: each candle is classified using only that candle and earlier ones.
// Trend comes from Wilder's ADX with +DI/-DI; volatility from where ATR/close sits among recent values.

export const REGIME_DEFAULTS = Object.freeze({adxPeriod: 14, trendAdx: 25, rangeAdx: 20, volatilityLookback: 100, highVolatility: 0.8, lowVolatility: 0.2});
export const TRENDS = ['TREND_UP', 'TREND_DOWN', 'RANGE', 'UNSETTLED'];
export const VOLATILITIES = ['HIGH', 'NORMAL', 'LOW'];

export function validateRegimeOptions(raw = {}) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw Error('Invalid regime options');
  for (const k of Object.keys(raw)) if (!Object.hasOwn(REGIME_DEFAULTS, k)) throw Error('Unknown regime option ' + k);
  const o = {...REGIME_DEFAULTS, ...raw};
  const integer = (x, min, max) => Number.isSafeInteger(x) && x >= min && x <= max;
  const real = (x, min, max) => typeof x === 'number' && Number.isFinite(x) && x >= min && x <= max;
  if (!integer(o.adxPeriod, 2, 100) || !integer(o.volatilityLookback, 20, 1000)) throw Error('Invalid regime periods');
  if (!real(o.rangeAdx, 1, 99) || !real(o.trendAdx, o.rangeAdx, 100)) throw Error('Invalid ADX thresholds: range must not exceed trend');
  if (!real(o.lowVolatility, 0, 1) || !real(o.highVolatility, o.lowVolatility, 1) || o.highVolatility === o.lowVolatility) throw Error('Invalid volatility percentiles');
  return o;
}

// Wilder's directional movement system. Values are null during warm-up (ADX needs 2 × period − 1 candles).
export function adxSeries(rows, p) {
  const n = rows.length, adx = Array(n).fill(null), plusDi = Array(n).fill(null), minusDi = Array(n).fill(null);
  let tr = 0, plus = 0, minus = 0, dxSum = 0, average = null;
  for (let i = 1; i < n; i++) {
    const c = rows[i], prev = rows[i - 1];
    const range = Math.max(c.high - c.low, Math.abs(c.high - prev.close), Math.abs(c.low - prev.close));
    const up = c.high - prev.high, down = prev.low - c.low;
    const pdm = up > down && up > 0 ? up : 0, mdm = down > up && down > 0 ? down : 0;
    if (i <= p) { tr += range; plus += pdm; minus += mdm; } else { tr += range - tr / p; plus += pdm - plus / p; minus += mdm - minus / p; }
    if (i < p) continue;
    const pdi = tr > 0 ? 100 * plus / tr : 0, mdi = tr > 0 ? 100 * minus / tr : 0;
    plusDi[i] = pdi; minusDi[i] = mdi;
    const dx = pdi + mdi > 0 ? 100 * Math.abs(pdi - mdi) / (pdi + mdi) : 0;
    if (i < 2 * p - 1) { dxSum += dx; continue; }
    average = average === null ? (dxSum + dx) / p : (average * (p - 1) + dx) / p;
    adx[i] = average;
  }
  return {adx, plusDi, minusDi};
}

function atrFraction(rows, p) {
  const out = Array(rows.length).fill(null); let a = 0;
  for (let i = 0; i < rows.length; i++) {
    const c = rows[i], tr = i === 0 ? c.high - c.low : Math.max(c.high - c.low, Math.abs(c.high - rows[i - 1].close), Math.abs(c.low - rows[i - 1].close));
    if (i < p) a += tr / p; else a = (a * (p - 1) + tr) / p;
    if (i >= p - 1) out[i] = a / c.close;
  }
  return out;
}

export function regimeSeries(rows, raw) {
  const o = validateRegimeOptions(raw), n = rows.length;
  const {adx, plusDi, minusDi} = adxSeries(rows, o.adxPeriod), vol = atrFraction(rows, o.adxPeriod);
  const out = Array(n).fill(null);
  for (let i = 0; i < n; i++) {
    if (adx[i] === null) continue;
    const trend = adx[i] >= o.trendAdx ? (plusDi[i] >= minusDi[i] ? 'TREND_UP' : 'TREND_DOWN') : adx[i] < o.rangeAdx ? 'RANGE' : 'UNSETTLED';
    // Percentile rank of today's ATR/close among the lookback window ending today (inclusive).
    let volatility = null, rank = null;
    const start = i - o.volatilityLookback + 1;
    if (start >= 0 && vol[start] !== null) {
      let below = 0;
      for (let j = start; j <= i; j++) if (vol[j] < vol[i]) below++;
      rank = below / (o.volatilityLookback - 1);
      volatility = rank >= o.highVolatility ? 'HIGH' : rank <= o.lowVolatility ? 'LOW' : 'NORMAL';
    }
    out[i] = {timestamp: rows[i].timestamp, trend, volatility, adx: adx[i], plusDi: plusDi[i], minusDi: minusDi[i], atrFraction: vol[i], volatilityRank: rank};
  }
  return out;
}

const label = r => r ? r.trend + (r.volatility ? ' · ' + r.volatility : '') : null;

// Summary for a candle set and, when given, the trades of a backtest on the same candles.
// A round trip is attributed to the regime of its entry signal candle.
export function regimeReport(rows, trades = [], raw) {
  const o = validateRegimeOptions(raw), series = regimeSeries(rows, o), index = new Map(rows.map((c, i) => [c.timestamp, i]));
  const counts = {}; let labelled = 0;
  for (const r of series) if (r) { counts[label(r)] = (counts[label(r)] ?? 0) + 1; labelled++; }
  const byRegime = new Map(); let open = null;
  // Partial fills: a round trip runs from the first buy until the position is flat again.
  let held = 0n, flow = 0n;
  for (const t of trades) {
    const value = BigInt(t.price) * BigInt(t.quantity), fee = BigInt(t.fee), qty = BigInt(t.quantity);
    if (t.side === 'BUY') { if (!open) { open = t; flow = 0n; } held += qty; flow -= value + fee; continue; }
    if (t.side !== 'SELL' || !open) continue;
    held -= qty; flow += value - fee;
    if (held > 0n) continue;
    const r = series[index.get(open.signalTimestamp)] ?? null, key = label(r) ?? 'WARM_UP', pnl = flow;
    const s = byRegime.get(key) ?? {regime: key, trades: 0, wins: 0, netPnl: 0n};
    s.trades++; if (pnl > 0n) s.wins++; s.netPnl += pnl; byRegime.set(key, s);
    open = null; held = 0n;
  }
  const last = series.findLast(r => r);
  return {
    options: o,
    current: last ? {...last, label: label(last)} : null,
    labelledCandles: labelled,
    warmUpCandles: rows.length - labelled,
    distribution: Object.entries(counts).sort(([, a], [, b]) => b - a).map(([regime, candles]) => ({regime, candles, share: candles / labelled})),
    trades: [...byRegime.values()].sort((a, b) => b.trades - a.trades).map(s => ({...s, netPnl: String(s.netPnl), winRate: s.wins / s.trades})),
    method: `Trend from ADX(${o.adxPeriod}): ≥ ${o.trendAdx} trending (direction from +DI/−DI), < ${o.rangeAdx} range, between unsettled. Volatility from ATR/close rank over ${o.volatilityLookback} candles: top ${Math.round((1 - o.highVolatility) * 100)}% high, bottom ${Math.round(o.lowVolatility * 100)}% low. Labels use only past and current candles. Research description, not a forecast.`,
  };
}
