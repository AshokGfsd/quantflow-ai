// Strategy profile: segment, timeframe, position sizing, daily trade cap, entry window and
// paper/live eligibility (master plan §16). All optional; without a profile a strategy keeps
// its old behaviour (1-minute candles, fixed quantity, no cap, whole session, paper only).
import {istMinute, SESSION_OPEN_MINUTE} from './indicators.mjs';

export const SEGMENTS = ['NSE_EQ'];
export const TIMEFRAMES = {'1m': 1, '3m': 3, '5m': 5, '15m': 15, '30m': 30, '1h': 60};
export const ELIGIBILITY = ['PAPER_ONLY', 'PAPER_AND_LIVE'];
const TIME = /^([01][0-9]|2[0-3]):[0-5][0-9]$/;
const SESSION_CLOSE_MINUTE = 930;
const DAY_MS = 86_400_000, IST_MS = 19_800_000, MIN_MS = 60_000;
export const minuteOf = hhmm => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3));
const fail = m => { throw Error(m); };
const exactKeys = (o, allowed) => o && typeof o === 'object' && !Array.isArray(o) && Object.keys(o).every(k => allowed.includes(k));

export function validateProfile(p) {
  if (!exactKeys(p, ['segment', 'timeframe', 'sizing', 'maxTradesPerDay', 'entryWindow', 'eligibility']) || !Object.keys(p).length) fail('Invalid profile');
  if (p.segment !== undefined && !SEGMENTS.includes(p.segment)) fail('Invalid segment: only NSE equity (NSE_EQ) is supported');
  if (p.timeframe !== undefined && !Object.hasOwn(TIMEFRAMES, p.timeframe)) fail('Invalid timeframe: use 1m, 3m, 5m, 15m, 30m or 1h');
  if (p.sizing !== undefined) {
    if (!exactKeys(p.sizing, ['mode', 'valuePaise'])) fail('Invalid position sizing');
    if (p.sizing.mode === 'FIXED_QUANTITY') { if (Object.keys(p.sizing).length !== 1) fail('Invalid position sizing'); }
    else if (p.sizing.mode === 'FIXED_VALUE') { if (!Number.isSafeInteger(p.sizing.valuePaise) || p.sizing.valuePaise < 100 || p.sizing.valuePaise > 1e12) fail('Invalid position sizing: value from ₹1'); }
    else fail('Invalid position sizing: FIXED_QUANTITY or FIXED_VALUE');
  }
  if (p.maxTradesPerDay !== undefined && !(Number.isSafeInteger(p.maxTradesPerDay) && p.maxTradesPerDay >= 1 && p.maxTradesPerDay <= 100)) fail('Invalid maximum trades per day: 1 to 100');
  if (p.entryWindow !== undefined) {
    const w = p.entryWindow;
    if (!exactKeys(w, ['start', 'end']) || Object.keys(w).length !== 2 || !TIME.test(w.start) || !TIME.test(w.end)) fail('Invalid entry window');
    if (minuteOf(w.start) < SESSION_OPEN_MINUTE || minuteOf(w.end) > SESSION_CLOSE_MINUTE || minuteOf(w.start) >= minuteOf(w.end)) fail('Invalid entry window: inside 09:15–15:30 IST, start before end');
  }
  if (p.eligibility !== undefined && !ELIGIBILITY.includes(p.eligibility)) fail('Invalid eligibility');
}

export const timeframeMinutes = s => TIMEFRAMES[s.profile?.timeframe ?? '1m'];
export const sessionBucket = (ts, minutes) => Math.floor((istMinute(ts) - SESSION_OPEN_MINUTE) / minutes);
// True when a 1-minute candle starting at ts is the last minute of its timeframe candle.
export const closesBucket = (ts, minutes) => minutes === 1 || (istMinute(ts) - SESSION_OPEN_MINUTE + 1) % minutes === 0;

// 1-minute candles to session-aligned candles of `minutes` (from 09:15 IST). Only candles inside
// the session are used; with complete=true the last group is dropped unless it has closed.
export function aggregateCandles(rows, minutes, {complete = true} = {}) {
  if (minutes === 1) return rows;
  const out = [];
  let key = null, cur = null, last = null;
  for (const c of rows) {
    const m = istMinute(c.timestamp);
    if (m < SESSION_OPEN_MINUTE || m >= SESSION_CLOSE_MINUTE) continue;
    const k = Math.floor((c.timestamp + IST_MS) / DAY_MS) + ':' + sessionBucket(c.timestamp, minutes);
    if (k !== key) {
      if (cur) out.push(cur);
      key = k;
      const start = c.timestamp - ((m - SESSION_OPEN_MINUTE) % minutes) * MIN_MS;
      cur = {timestamp: start, open: c.open, high: c.high, low: c.low, close: c.close, volume: c.volume};
    } else { cur.high = Math.max(cur.high, c.high); cur.low = Math.min(cur.low, c.low); cur.close = c.close; cur.volume += c.volume; }
    last = c;
  }
  if (cur && (!complete || closesBucket(last.timestamp, minutes) || istMinute(last.timestamp) === SESSION_CLOSE_MINUTE - 1)) out.push(cur);
  return out;
}

// Median spacing of consecutive candles on the same day, in minutes (null when unknown).
export function candleSpacing(rows) {
  const gaps = [];
  for (let i = 1; i < rows.length; i++) {
    const a = rows[i - 1].timestamp, b = rows[i].timestamp;
    if (Math.floor((a + IST_MS) / DAY_MS) === Math.floor((b + IST_MS) / DAY_MS)) gaps.push((b - a) / MIN_MS);
  }
  if (!gaps.length) return null;
  gaps.sort((x, y) => x - y);
  return gaps[Math.floor(gaps.length / 2)];
}

// Quantity for an entry at `price` (paise); 0n when the value does not buy one share.
export function entryQuantity(s, price) {
  if (s.profile?.sizing?.mode === 'FIXED_VALUE') return BigInt(s.profile.sizing.valuePaise) / BigInt(price);
  return BigInt(s.quantity);
}

export function windowBlock(s, ts) {
  const w = s.profile?.entryWindow;
  if (!w) return null;
  const m = istMinute(ts);
  return m < minuteOf(w.start) || m >= minuteOf(w.end) ? `outside the entry window ${w.start}–${w.end} IST` : null;
}

export const istDay = ts => Math.floor((ts + IST_MS) / DAY_MS);
