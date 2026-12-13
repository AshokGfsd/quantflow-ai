import {test} from 'node:test';
import assert from 'node:assert/strict';
import {OPERATOR_LABELS} from './rule-labels.mjs';
test('every rule operator has a plain label with no code names', () => {
  assert.deepEqual(Object.keys(OPERATOR_LABELS), ['gt', 'gte', 'lt', 'lte', 'crossAbove', 'crossBelow']);
  for (const label of Object.values(OPERATOR_LABELS)) assert.match(label, /^[a-z ]+$/);
});
