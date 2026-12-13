import {test} from 'node:test';
import assert from 'node:assert/strict';
import {savedAnswer} from './index.mjs';
test('only the displayed answer fields are kept', () => {
  assert.deepEqual(savedAnswer({text: 'Hello', model: 'qwen3.5:4b', fallbackUsed: false, outputWarnings: ['w', 5], context: {scope: 'portfolio', data: {cash: '1'}}, secret: 'x'}),
    {text: 'Hello', model: 'qwen3.5:4b', fallbackUsed: false, outputWarnings: ['w'], context: {scope: 'portfolio'}});
  assert.equal(savedAnswer({text: 'x'.repeat(30000)}).text.length, 20000);
  for (const bad of [null, {}, {text: '  '}, {text: 5}, []]) assert.throws(() => savedAnswer(bad), /Invalid answer/);
});
