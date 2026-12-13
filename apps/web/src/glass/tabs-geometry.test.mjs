import {test} from 'node:test';
import assert from 'node:assert/strict';
import {nextIndex, stretchFrames} from './tabs-geometry.mjs';

test('the indicator stretches over both tabs, then settles on the destination', () => {
  const [a, b, c] = stretchFrames({left: 10, width: 60}, {left: 120, width: 80});
  assert.equal(a.transform, 'translateX(10px)'); assert.equal(a.width, '60px');
  assert.equal(b.transform, 'translateX(10px)'); assert.equal(b.width, '190px');
  assert.equal(c.transform, 'translateX(120px)'); assert.equal(c.width, '80px');
});
test('moving backwards stretches from the destination edge', () => {
  const mid = stretchFrames({left: 120, width: 80}, {left: 10, width: 60})[1];
  assert.equal(mid.transform, 'translateX(10px)'); assert.equal(mid.width, '190px');
});
test('arrow, home and end keys wrap and clamp as a radio group does', () => {
  assert.equal(nextIndex('ArrowRight', 2, 3), 0); assert.equal(nextIndex('ArrowLeft', 0, 3), 2);
  assert.equal(nextIndex('Home', 2, 5), 0); assert.equal(nextIndex('End', 0, 5), 4);
  assert.equal(nextIndex('a', 0, 5), null); assert.equal(nextIndex('ArrowRight', 0, 0), null);
});
