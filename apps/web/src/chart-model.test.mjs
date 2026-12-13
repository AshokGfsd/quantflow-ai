import test from 'node:test';
import assert from 'node:assert/strict';
import {clampWindow, zoom, pan, niceTicks, layout, timeLabel, timeTicks, defaultRange, istToday, changeSummary} from './chart-model.mjs';

const rows = Array.from({length: 300}, (_, i) => ({timestamp: Date.UTC(2026, 11, 11, 3, 45) + i * 300_000, open: 10_000 + i, high: 10_050 + i, low: 9_950 + i, close: 10_020 + i, volume: 100 + i}));

test('window stays inside the data while zooming and panning', () => {
  assert.deepEqual(clampWindow(300), {start: 180, end: 300, count: 120});
  assert.deepEqual(clampWindow(50), {start: 0, end: 50, count: 50});
  assert.deepEqual(clampWindow(10, {count: 5}), {start: 0, end: 10, count: 10}, 'short series show every candle');
  const w = clampWindow(300);
  assert.deepEqual(zoom(300, w, 0.1), {start: 280, end: 300, count: 20}, 'never fewer than 20 candles');
  assert.deepEqual(zoom(300, w, 10), {start: 0, end: 300, count: 300});
  assert.deepEqual(pan(300, w, -500), {start: 0, end: 120, count: 120});
  assert.deepEqual(pan(300, pan(300, w, -60), 1000), w);
});

test('price ticks are round numbers inside the range', () => {
  assert.deepEqual(niceTicks(9_960, 10_470, 5), [10_000, 10_100, 10_200, 10_300, 10_400]);
  assert.deepEqual(niceTicks(1, 1), [1]);
  for (const t of niceTicks(123.4, 129.9, 6)) assert.ok(t >= 123.4 && t <= 129.9);
});

test('layout maps prices and pixels consistently and includes overlays and the live price', () => {
  const w = clampWindow(300), L = layout(rows, w, {overlays: [{values: rows.map(() => 9_000)}], live: 11_000});
  assert.equal(L.slice.length, 120);
  assert.ok(L.lo < 9_000 && L.hi > 11_000);
  assert.ok(L.y(L.hi) < L.y(L.lo));
  for (const i of [0, 37, 119]) assert.equal(L.indexAt(L.x(i)), i);
  assert.equal(L.indexAt(-50), 0); assert.equal(L.indexAt(10_000), 119);
  assert.equal(L.volumeY(0), L.volumeBase);
});

test('labels are in IST', () => {
  assert.equal(timeLabel(Date.UTC(2026, 11, 11, 3, 45), '5m'), '12-11 09:15');
  assert.equal(timeLabel(Date.UTC(2026, 11, 10, 18, 45), '1d'), '2026-12-11');
  assert.equal(istToday(Date.UTC(2026, 11, 11, 19, 0)), '2026-12-12', 'after 18:30 UTC it is already the next day in India');
  const ticks = timeTicks(rows.slice(0, 120), '5m', 6);
  assert.equal(ticks.length, 6); assert.equal(ticks[0].label, '12-11 09:15');
});

test('default ranges per interval', () => {
  assert.deepEqual(defaultRange('1d', '2026-12-12'), {from: '2025-12-13', to: '2026-12-12'});
  assert.deepEqual(defaultRange('1w', '2026-12-12'), {from: '2021-12-14', to: '2026-12-12'});
  assert.equal(timeLabel(Date.UTC(2026, 11, 7, 3, 45), '1w'), '2026-12-07');
  assert.equal(timeLabel(Date.UTC(2026, 11, 7, 3, 45), '1h'), '12-07 09:15');
  assert.deepEqual(defaultRange('5m', '2026-12-12'), {from: '2026-12-06', to: '2026-12-12'});
  assert.deepEqual(defaultRange('1m', '2026-01-01'), {from: '2025-12-31', to: '2026-01-01'});
});

test('change is measured from the previous close, or the open for the first candle', () => {
  assert.deepEqual(changeSummary({open: 100, close: 110}, {close: 120}), {change: -10, percent: -10 / 120});
  assert.deepEqual(changeSummary({open: 100, close: 110}, undefined), {change: 10, percent: .1});
  assert.equal(changeSummary(undefined), null);
});
