import test from 'node:test';
import assert from 'node:assert/strict';
import {fetchHistory, historySpans, planHistory, MAX_REQUESTS} from './history.mjs';
import {BrokerAdapter, HISTORY_INTERVALS} from '../broker-adapters/adapters.mjs';

test('spans cover the range exactly, oldest first, within the per-request limit', () => {
  const spans = historySpans('2025-01-01', '2026-12-12', 88);
  assert.equal(spans[0].from, '2025-01-01'); assert.equal(spans.at(-1).to, '2026-12-12');
  for (let i = 0; i < spans.length; i++) {
    assert.ok(Date.parse(spans[i].to) - Date.parse(spans[i].from) <= 88 * 86_400_000);
    if (i) assert.equal(Date.parse(spans[i].from) - Date.parse(spans[i - 1].to), 86_400_000, 'no gaps or overlaps');
  }
  assert.deepEqual(historySpans('2026-12-12', '2026-12-12', 30), [{from: '2026-12-12', to: '2026-12-12'}]);
});

test('plans respect each interval, its start of history and the request cap', () => {
  assert.equal(planHistory('upstox', {interval: '1m', from: '2026-01-01', to: '2026-12-12'}).spans.length, 12);
  const clamped = planHistory('upstox', {interval: '5m', from: '2019-01-01', to: '2022-02-01'});
  assert.deepEqual([clamped.from, clamped.clampedFrom], ['2022-01-01', '2019-01-01']);
  assert.equal(planHistory('upstox', {interval: '1w', from: '2000-01-01', to: '2026-12-12'}).spans.length, 3);
  assert.throws(() => planHistory('zerodha', {interval: '1w', from: '2026-01-01', to: '2026-02-01'}), /zerodha does not offer 1w/);
  assert.throws(() => planHistory('upstox', {interval: '1m', from: '2022-01-01', to: '2026-12-12'}), new RegExp(`limit is ${MAX_REQUESTS}`));
  assert.throws(() => planHistory('upstox', {interval: '2m', from: '2026-01-01', to: '2026-01-02'}), /does not offer 2m/);
  assert.throws(() => planHistory('upstox', {interval: '1d', from: '2026-02-01', to: '2026-01-01'}), /from before to/);
  assert.throws(() => planHistory('upstox', {interval: '1d', from: '2026-01-01', to: '2026-12-31'}, '2026-12-12'), /future/);
  assert.throws(() => planHistory('upstox', {interval: '1m', from: '2010-01-01', to: '2021-06-01'}), /starts on 2022-01-01/);
});

test('fetch waits between requests, retries a busy broker and merges without duplicates', async () => {
  const calls = [], waits = [];
  let busyOnce = true;
  const broker = {access: async (provider, op, input) => {
    calls.push(input.from + '..' + input.to);
    if (busyOnce && calls.length === 2) { busyOnce = false; throw Error('Invalid operation: broker request limited'); }
    const t = Date.parse(input.to + 'T09:15:00+05:30');
    return {candles: [{timestamp: t, open: 1, high: 1, low: 1, close: 1, volume: 1}, {timestamp: Date.parse(input.from + 'T09:15:00+05:30'), open: 1, high: 1, low: 1, close: 1, volume: 1}]};
  }};
  const r = await fetchHistory(broker, 'upstox', {instrument: 'NSE_EQ|INE002A01018', interval: '1h', from: '2026-01-01', to: '2026-06-30'}, {wait: async ms => waits.push(ms)});
  assert.equal(r.requests, 3); assert.equal(calls.length, 4, 'one retry after the busy answer');
  assert.deepEqual(waits, [1100, 1200, 1100]);
  assert.equal(r.candles.length, 6); assert.ok(r.candles.every((c, i) => !i || c.timestamp > r.candles[i - 1].timestamp));
  await assert.rejects(fetchHistory({access: async () => { throw Error('Invalid operation: broker authorization required'); }}, 'upstox', {instrument: 'x', interval: '1d', from: '2026-01-01', to: '2026-01-02'}, {wait: async () => {}}), /authorization required/);
});

test('adapter paths for the new intervals', async () => {
  const seen = [];
  const up = new BrokerAdapter('upstox', async url => { seen.push(url); return Response.json({status: 'success', data: {candles: []}}); });
  for (const i of ['3m', '15m', '30m', '1h', '1w']) await up.historical({}, 't', {instrument: 'NSE_EQ|INE002A01018', interval: i, from: '2026-11-01', to: '2026-11-20'});
  assert.deepEqual(seen.map(u => u.split('/v3/historical-candle/NSE_EQ%7CINE002A01018/')[1]), ['minutes/3/2026-11-20/2026-11-01', 'minutes/15/2026-11-20/2026-11-01', 'minutes/30/2026-11-20/2026-11-01', 'hours/1/2026-11-20/2026-11-01', 'weeks/1/2026-11-20/2026-11-01']);
  await assert.rejects(up.historical({}, 't', {instrument: 'NSE_EQ|INE002A01018', interval: '15m', from: '2026-01-01', to: '2026-03-01'}), /Invalid historical request/, 'over one month in one request');
  const z = new BrokerAdapter('zerodha', async url => { seen.push(url); return Response.json({status: 'success', data: {candles: []}}); });
  await z.historical({apiKey: 'k'}, 't', {instrument: '256265', interval: '1h', from: '2026-01-01', to: '2026-12-01'});
  assert.match(seen.at(-1), /\/instruments\/historical\/256265\/60minute\?/);
  assert.equal(Object.keys(HISTORY_INTERVALS).length, 8);
});
