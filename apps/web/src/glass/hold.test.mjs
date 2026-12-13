import {test} from 'node:test';
import assert from 'node:assert/strict';
import {HOLD_MS, holdProgress, holdDone, isHoldKey} from './hold.mjs';
test('progress grows with time and is clamped', () => {
  assert.equal(holdProgress(0), 0);
  assert.equal(holdProgress(-5), 0);
  assert.equal(holdProgress(HOLD_MS / 2), 0.5);
  assert.equal(holdProgress(HOLD_MS * 3), 1);
  assert.equal(holdProgress(NaN), 0);
});
test('only a full hold completes', () => {
  assert.equal(holdDone(HOLD_MS - 1), false);
  assert.equal(holdDone(HOLD_MS), true);
  assert.equal(holdDone(500, 500), true);
});
test('only a fresh Space or Enter press starts a hold', () => {
  assert.equal(isHoldKey({key: ' ', repeat: false}), true);
  assert.equal(isHoldKey({key: 'Enter', repeat: false}), true);
  assert.equal(isHoldKey({key: 'Enter', repeat: true}), false);
  assert.equal(isHoldKey({key: 'a', repeat: false}), false);
});
