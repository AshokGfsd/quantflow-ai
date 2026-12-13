import {test} from 'node:test';
import assert from 'node:assert/strict';
import {copyText} from './copy.mjs';
test('success is reported only after the clipboard accepts the text', async () => {
  const seen = []; let finish;
  const clipboard = {writeText: t => new Promise(r => { finish = () => { seen.push(t); r(); }; })};
  let state = 'pending'; const p = copyText('abc', clipboard).then(r => { state = r.ok; return r; });
  await Promise.resolve(); assert.equal(state, 'pending'); finish();
  assert.deepEqual(await p, {ok: true}); assert.deepEqual(seen, ['abc']);
});
test('a refusing, missing or empty clipboard is a failure with a reason', async () => {
  assert.equal((await copyText('x', {writeText: async () => { throw Error('denied'); }})).ok, false);
  assert.match((await copyText('x', {})).reason, /does not allow/);
  assert.equal((await copyText('', {writeText: async () => {}})).ok, false);
});
