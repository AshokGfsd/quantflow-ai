import test from 'node:test';
import assert from 'node:assert/strict';
import {Scanner, mergeCandles, scoreInstrument, toFiveMinute, validateScannerConfig, istDate} from './index.mjs';

const KEY = 'NSE_EQ|INE002A01018', KEY2 = 'NSE_EQ|INE467B01029', MIN = 60_000;
// 09:15 IST on Friday 2026-12-11.
const OPEN = Date.UTC(2026, 11, 11, 3, 45);
const series = (n, step, start = 100_000, t0 = OPEN - n * 5 * MIN, volume = i => 1000) => Array.from({length: n}, (_, i) => {
  const o = start + i * step, c = o + step;
  return {timestamp: t0 + i * 5 * MIN, open: o, high: Math.max(o, c) + 30, low: Math.min(o, c) - 30, close: c, volume: volume(i)};
});

test('settings are validated', () => {
  assert.deepEqual(validateScannerConfig({instruments: [KEY], intervalMinutes: 15, enabled: true}), {instruments: [KEY], intervalMinutes: 15, enabled: true});
  for (const bad of [{instruments: [KEY, KEY], intervalMinutes: 15, enabled: false}, {instruments: ['RELIANCE'], intervalMinutes: 15, enabled: false}, {instruments: [KEY], intervalMinutes: 2, enabled: false}, {instruments: [], intervalMinutes: 15, enabled: true}, {instruments: [KEY], intervalMinutes: 15, enabled: false, extra: 1}, {instruments: Array.from({length: 26}, (_, i) => 'NSE_EQ|INE' + String(i).padStart(9, '0')), intervalMinutes: 15, enabled: false}])
    assert.throws(() => validateScannerConfig(bad));
});

test('1-minute candles become IST-aligned 5-minute candles, and the open bucket is dropped', () => {
  const ones = Array.from({length: 12}, (_, i) => ({timestamp: OPEN + i * MIN, open: 100 + i, high: 110 + i, low: 90 + i, close: 105 + i, volume: 10}));
  const five = toFiveMinute([...ones].reverse(), OPEN + 12 * MIN);
  assert.deepEqual(five, [
    {timestamp: OPEN, open: 100, high: 114, low: 90, close: 109, volume: 50},
    {timestamp: OPEN + 5 * MIN, open: 105, high: 119, low: 95, close: 114, volume: 50},
  ], 'the 09:25 bucket has only 2 of 5 minutes and is still open');
  assert.equal(toFiveMinute(ones, OPEN + 15 * MIN).length, 3);
  assert.equal(mergeCandles(five, [{...five[1], close: 1}]).at(-1).close, 1, 'today overrides history for the same bucket');
});

test('a steady rise with rising volume scores higher than a steady fall', () => {
  const up = scoreInstrument(series(120, 40, 100_000, undefined, i => 1000 + (i > 115 ? 3000 : 0)));
  const down = scoreInstrument(series(120, -40, 200_000));
  assert.ok(up.score > down.score + 40, `${up.score} vs ${down.score}`);
  assert.equal(up.components.find(c => c.name === 'Trend').points, 30);
  assert.equal(down.components.find(c => c.name === 'Trend').points, 0);
  assert.equal(up.components.reduce((s, c) => s + c.max, 0), 100);
  assert.ok(up.components.every(c => c.points >= 0 && c.points <= c.max));
  assert.throws(() => scoreInstrument(series(40, 10)), /at least 60/);
});

test('published strategies with an entry on the last closed candle add signal points', () => {
  const rows = series(120, 40);
  const always = {id: 'a', name: 'Always', version: 1, config: {entry: {left: {kind: 'close'}, op: 'gt', right: {kind: 'constant', value: 1}}, exit: {left: {kind: 'close'}, op: 'lt', right: {kind: 'constant', value: 1}}, quantity: 1, maxOrderValue: 1, feeBps: 0, slippageBps: 0}};
  const never = {...always, id: 'n', name: 'Never', config: {...always.config, entry: {left: {kind: 'close'}, op: 'lt', right: {kind: 'constant', value: 1}}}};
  const r = scoreInstrument(rows, [always, never]);
  assert.deepEqual(r.signals, [{id: 'a', name: 'Always', version: 1}]);
  assert.equal(r.components.find(c => c.name === 'Strategy signals').value, '1 of 2');
});

function fakeBroker(data, calls) {
  return {async access(provider, op, input) {
    calls.push([op, input]);
    if (data[input.instrument] instanceof Error) throw data[input.instrument];
    return op === 'historical' ? {candles: data[input.instrument]} : {timing: {}, candles: []};
  }};
}

test('a run ranks instruments, records failures and only calls the broker between seconds 25 and 55', async () => {
  let now = OPEN + 3 * 60 * MIN + 10_000; const waits = [], calls = [];
  const scanner = new Scanner({
    broker: fakeBroker({[KEY]: series(120, -40, 200_000), [KEY2]: series(120, 40), 'NSE_EQ|INE000000001': Error('No candles')}, calls),
    strategies: {list: async () => [{id: 'p', state: 'PUBLISHED_PAPER', archived: false, version: 1}, {id: 'd', state: 'DRAFT', archived: false, version: 1}], get: async () => ({id: 'p', name: 'P', version: 1, config: {entry: {left: {kind: 'close'}, op: 'lt', right: {kind: 'constant', value: 1}}, exit: {left: {kind: 'close'}, op: 'lt', right: {kind: 'constant', value: 1}}, quantity: 1, maxOrderValue: 1, feeBps: 0, slippageBps: 0}})},
    market: {snapshot: () => ({quotes: [{instrument: KEY2, pricePaise: '105000', stale: false}]})},
    clock: () => now, wait: async ms => { waits.push(ms); now += ms; },
  });
  scanner.configure({instruments: [KEY, KEY2, 'NSE_EQ|INE000000001'], intervalMinutes: 15, enabled: true});
  const s = await scanner.run();
  assert.deepEqual(s.results.map(r => [r.rank, r.instrument]), [[1, KEY2], [2, KEY]]);
  assert.equal(s.results[0].livePricePaise, '105000');
  assert.deepEqual(s.errors, [{instrument: 'NSE_EQ|INE000000001', error: 'No candles'}]);
  assert.equal(waits[0], 15_000, 'started at second 10, waited until second 25');
  assert.deepEqual(calls[0], ['historical', {instrument: KEY, from: istDate(OPEN + 3 * 60 * MIN - 7 * 86_400_000), to: '2026-12-10', interval: '5m'}]);
  assert.equal(s.running, false); assert.equal(s.executionAllowed, false);
});

test('busy broker is retried; authorization failure stops the run', async () => {
  let now = OPEN + 30_000, n = 0; const calls = [];
  const busy = {async access(p, op, input) { calls.push(op); if (op === 'historical' && n++ === 0) throw Error('Invalid operation: broker request limited'); return op === 'historical' ? {candles: series(120, 40)} : {candles: []}; }};
  const scanner = new Scanner({broker: busy, strategies: {list: async () => []}, clock: () => now, wait: async ms => { now += ms; }});
  scanner.configure({instruments: [KEY], intervalMinutes: 5, enabled: false});
  assert.equal((await scanner.run()).results.length, 1);
  assert.deepEqual(calls.slice(0, 2), ['historical', 'historical']);
  const denied = new Scanner({broker: {access: async () => { throw Error('Invalid operation: broker authorization required'); }}, strategies: {list: async () => []}, clock: () => now, wait: async () => {}});
  denied.configure({instruments: [KEY, KEY2], intervalMinutes: 5, enabled: false});
  assert.deepEqual((await denied.run()).errors, [{instrument: KEY, error: 'Upstox authorization required'}]);
});

test('scheduled scans run only on weekdays in session and after the interval', () => {
  const scanner = new Scanner({broker: {}, strategies: {}});
  scanner.configure({instruments: [KEY], intervalMinutes: 15, enabled: true});
  assert.equal(scanner.due(OPEN), false, '09:15 is before the first scan at 09:20');
  assert.equal(scanner.due(OPEN + 10 * MIN), true);
  scanner.lastStartedAt = OPEN + 10 * MIN;
  assert.equal(scanner.due(OPEN + 20 * MIN), false); assert.equal(scanner.due(OPEN + 25 * MIN), true);
  assert.equal(scanner.due(OPEN + 86_400_000 + 60 * MIN), false, 'Saturday');
  const holiday = new Scanner({broker: {}, strategies: {}, calendar: {isTradingDay: d => d !== '2026-12-11'}});
  holiday.configure({instruments: [KEY], intervalMinutes: 15, enabled: true});
  assert.equal(holiday.due(OPEN + 60 * MIN), false, 'an NSE holiday');
  assert.equal(scanner.due(OPEN + 6 * 60 * MIN + 20 * MIN), false, '15:35 is after the session');
  scanner.configure({instruments: [KEY], intervalMinutes: 15, enabled: false});
  assert.equal(scanner.due(OPEN + 60 * MIN), false);
});
