import {test} from 'node:test';
import assert from 'node:assert/strict';
import {diagnose} from './ml-diagnosis.mjs';
test('configuration, outage, pairing and refusal are told apart', () => {
  assert.equal(diagnose('Invalid operation: the research worker is not running on the AI server; run ./deploy.sh research-enable there').kind, 'NOT_ENABLED');
  assert.match(diagnose('Invalid operation: the research worker is not running on the AI server; run ./deploy.sh research-enable there').next, /research-enable/);
  assert.equal(diagnose('Invalid operation: the AI server could not be reached (network error or timeout).').kind, 'UNREACHABLE');
  assert.equal(diagnose("Invalid operation: the AI server rejected this Core's pairing key. Pair again in AI Workspace.").kind, 'PAIRING');
  assert.equal(diagnose('AI origin not configured').kind, 'NOT_CONFIGURED');
  assert.equal(diagnose('AI gateway unavailable or rejected request').kind, 'FAILED');
  assert.equal(diagnose('Operation unavailable; verify current state before retry').kind, 'FAILED');
});
