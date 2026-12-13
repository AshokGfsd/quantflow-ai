import test from 'node:test';
import assert from 'node:assert/strict';
import {ClusterMonitor, buildCommit, coreNode, HISTORY} from './index.mjs';

const status = commit => ({node: 'ai', version: {gatewayCommit: commit, ollama: '0.13.5'}, cpu: {}, memory: {}, jobs: {}, executionAllowed: false});

test('build commit accepts only a full git SHA', () => {
  assert.equal(buildCommit('a'.repeat(40)), 'a'.repeat(40));
  for (const bad of [undefined, '', 'main', 'A'.repeat(40), 'a'.repeat(39)]) assert.equal(buildCommit(bad), 'unknown');
});

test('core node reports its own resources', async () => {
  const n = await coreNode({clock: () => 5});
  assert.equal(n.node, 'core'); assert.equal(n.reportedAt, 5);
  assert.ok(n.cpu.cpus >= 1 && n.memory.totalBytes > 0 && n.disk.totalBytes > 0 && n.uptime.processSeconds >= 0);
});

test('heartbeat states, latency and history cap', async () => {
  let now = 1_000_000, fail = false;
  const ai = {nodeStatus: async () => { now += 40; if (fail) throw Error('Invalid operation: AI gateway unavailable'); return status('b'.repeat(40)); }};
  const m = new ClusterMonitor({ai, clock: () => now});
  assert.equal(m.state(), 'WAITING');
  await m.beat();
  let s = await m.snapshot();
  assert.equal(s.ai.state, 'HEALTHY'); assert.equal(s.ai.averageLatencyMs, 40); assert.equal(s.ai.status.version.ollama, '0.13.5');
  fail = true; await m.beat();
  assert.equal(m.state(), 'DEGRADED');
  await m.beat(); await m.beat();
  now += 100_000; assert.equal(m.state(), 'UNREACHABLE');
  assert.equal((await m.snapshot()).ai.lastError, 'AI gateway unavailable');
  fail = false; await m.beat();
  assert.equal(m.state(), 'HEALTHY'); assert.equal(m.failures, 0);
  for (let i = 0; i < 40; i++) await m.beat();
  assert.equal(m.history.length, HISTORY);
  now += 100_000; assert.equal(m.state(), 'STALE', 'no recent heartbeat, but no failure either');
  assert.equal(new ClusterMonitor({ai: null}).state(), 'NOT_CONFIGURED');
});

test('overlapping heartbeats share one request, and versions are compared', async () => {
  let calls = 0; const commit = 'c'.repeat(40);
  const m = new ClusterMonitor({ai: {nodeStatus: async () => { calls++; await new Promise(r => setTimeout(r, 5)); return status(commit); }}});
  await Promise.all([m.beat(), m.beat()]);
  assert.equal(calls, 1);
  const old = process.env.QF_BUILD_COMMIT; process.env.QF_BUILD_COMMIT = commit;
  try { assert.equal((await m.snapshot()).versionsMatch, true); process.env.QF_BUILD_COMMIT = 'd'.repeat(40); assert.equal((await m.snapshot()).versionsMatch, false); }
  finally { if (old === undefined) delete process.env.QF_BUILD_COMMIT; else process.env.QF_BUILD_COMMIT = old; }
});
