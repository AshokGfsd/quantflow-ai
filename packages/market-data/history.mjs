// Long historical ranges: split into the largest spans one broker request allows, fetch them one after another
// (the broker connection allows one call a second) and merge the candles.
import {HISTORY_INTERVALS} from '../broker-adapters/adapters.mjs';

const DAY = 86_400_000;
export const MAX_REQUESTS = 40, MAX_CANDLES = 100_000;
const iso = ms => new Date(ms).toISOString().slice(0, 10);

// Inclusive date spans, oldest first, each within maxDays (to minus from).
export function historySpans(from, to, maxDays) {
  const spans = [];
  let end = Date.parse(to);
  const start = Date.parse(from);
  while (end >= start) {
    const s = Math.max(start, end - maxDays * DAY);
    spans.push({from: iso(s), to: iso(end)});
    end = s - DAY;
  }
  return spans.reverse();
}

export function planHistory(provider, {interval, from, to}, today) {
  const spec = HISTORY_INTERVALS[interval], max = spec?.maxDays[provider];
  const valid = v => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && new Date(v).toISOString().slice(0, 10) === v;
  if (!max) throw Error(`Invalid historical request: ${provider} does not offer ${interval} candles`);
  if (!valid(from) || !valid(to) || from > to) throw Error('Invalid historical request: use YYYY-MM-DD dates with from before to');
  if (today && to > today) throw Error('Invalid historical request: the end date is in the future');
  const start = from < spec.since ? spec.since : from;
  if (start > to) throw Error(`Invalid historical request: ${spec.label} history starts on ${spec.since}`);
  const spans = historySpans(start, to, max);
  if (spans.length > MAX_REQUESTS) throw Error(`Invalid historical request: that range needs ${spans.length} requests at ${spec.label}; the limit is ${MAX_REQUESTS}. Use a shorter range or a longer interval.`);
  return {spans, from: start, clampedFrom: start !== from ? from : null};
}

export async function fetchHistory(broker, provider, input, {wait = ms => new Promise(r => setTimeout(r, ms)), today = null} = {}) {
  const {instrument, interval} = input, plan = planHistory(provider, input, today);
  const byTime = new Map();
  for (let i = 0; i < plan.spans.length; i++) {
    if (i) await wait(1100);
    let batch;
    for (let attempt = 0; ; attempt++) {
      try { batch = await broker.access(provider, 'historical', {instrument, interval, ...plan.spans[i]}); break; }
      catch (e) { if (!/request limited/.test(e.message) || attempt === 3) throw e; await wait(1200); }
    }
    for (const c of batch.candles) byTime.set(c.timestamp, c);
    if (byTime.size > MAX_CANDLES) throw Error(`Invalid historical request: more than ${MAX_CANDLES.toLocaleString('en-IN')} candles; use a shorter range or a longer interval`);
  }
  const candles = [...byTime.values()].sort((a, b) => a.timestamp - b.timestamp);
  return {provider, instrument, interval, from: plan.from, to: input.to, requestedFrom: input.from, clampedFrom: plan.clampedFrom, requests: plan.spans.length, candles, dataSource: 'AUTHORIZED_HISTORICAL', retrievedAt: new Date().toISOString()};
}
