import {test} from 'node:test';
import assert from 'node:assert/strict';
import {PRICE_KINDS, isPriceKind} from './price-units.mjs';
import {rupeesToPaise, paiseToRupees} from './paise.mjs';
test('price operands are in rupees, scale operands are not', () => {
  for (const k of ['close', 'sma', 'atr', 'openingRangeHigh']) assert.equal(isPriceKind(k), true, k);
  for (const k of ['rsi', 'momentum', 'volume', 'adx', 'minuteOfDay', 'constant', 'rangemapLong']) assert.equal(isPriceKind(k), false, k);
  assert.equal(new Set(PRICE_KINDS).size, PRICE_KINDS.length);
});
test('a rupee constant round-trips to the same paise the backend stores', () => {
  for (const paise of [1, 5, 100, 12550, 250045, 99999999]) assert.equal(rupeesToPaise(paiseToRupees(String(paise))), String(paise));
  assert.equal(rupeesToPaise('2,510.45'), '251045');
});
