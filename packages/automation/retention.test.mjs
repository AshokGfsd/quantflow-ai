import {test} from 'node:test';
import assert from 'node:assert/strict';
import {RETENTION, validateQuota, validateRetention} from './retention.mjs';
test('retention settings stay within each rule\'s bounds', () => {
  assert.deepEqual(validateRetention([{key: 'news', days: 30}]), [{key: 'news', days: 30}]);
  for (const bad of [[], [{key: 'news', days: 3}], [{key: 'news', days: 4000}], [{key: 'paper_fills', days: 30}], [{key: 'news', days: 30}, {key: 'news', days: 40}], [{key: 'news', days: '30'}]])
    assert.throws(() => validateRetention(bad), /Invalid/, JSON.stringify(bad));
  assert.equal(validateQuota(null), null);
  assert.throws(() => validateQuota(0), /Invalid database quota/);
});
test('ledger and audit tables are never pruned', () => {
  const sql = RETENTION.flatMap(r => r.sql).join(' ');
  for (const table of ['paper_fills', 'paper_positions', 'strategy_revisions', 'strategy_audit', 'backtest_runs', 'audit_log', 'security_events', 'ai_conversation'])
    assert.doesNotMatch(sql, new RegExp('DELETE (FROM )?' + table), table);
  assert.match(sql, /state='RECORDED' AND decision IN \('HOLD','SKIP'\)/, 'only decisions without an order');
});
