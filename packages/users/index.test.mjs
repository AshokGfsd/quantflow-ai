import {test} from 'node:test';
import assert from 'node:assert/strict';
import {validateSettings} from './index.mjs';
test('only known interface settings with valid values are accepted', () => {
  assert.deepEqual(validateSettings({theme: 'light', saveConversations: true, defaultModel: 'qwen3.5:4b'}), {theme: 'light', saveConversations: true, defaultModel: 'qwen3.5:4b'});
  for (const bad of [{}, {theme: 'neon'}, {password: 'x'}, {saveConversations: 'yes'}, {defaultModel: 'a b'}, {startTab: 'Nowhere'}, []]) assert.throws(() => validateSettings(bad), /Invalid user setting/, JSON.stringify(bad));
});
