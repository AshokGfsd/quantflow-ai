import test from 'node:test';
import assert from 'node:assert/strict';
import {AuditLog, NOT_AUDITED, auditDetail, auditMiddleware, clientOf} from './audit.mjs';
import {EventEmitter} from 'node:events';

test('details keep field names and only safe scalar values', () => {
  assert.deepEqual(auditDetail({maxDailyOrders: 20, enabled: true, name: 'x', token: 'abc', apiSecret: 's', password: 'p', confirmation: 'YES', maxRiskPerTrade: '500', keyCount: 3}),
    {fields: ['maxDailyOrders', 'enabled', 'name', 'token', 'apiSecret', 'password', 'confirmation', 'maxRiskPerTrade', 'keyCount'], values: {maxDailyOrders: 20, enabled: true}});
  assert.deepEqual(auditDetail({}), {fields: []});
  assert.equal(auditDetail(null), null);
});

test('read-like and chat POSTs are excluded; changes are not', () => {
  for (const p of ['/api/market/search', '/api/brokers/upstox/history', '/api/ai/chat-stream', '/api/research/backtest', '/api/cluster/heartbeat', '/api/login']) assert.ok(NOT_AUDITED.test(p), p);
  for (const p of ['/api/paper/risk', '/api/compliance', '/api/brokers/upstox/setup', '/api/automation/paper/arm', '/api/strategies/abc/rollback', '/api/brokers/upstox/history-sync']) assert.equal(NOT_AUDITED.test(p), false, p);
});

test('client address comes from the proxy header only when it is an IP', () => {
  assert.equal(clientOf({headers: {'x-forwarded-for': '203.0.113.5, 10.0.0.1'}, socket: {remoteAddress: '127.0.0.1'}}), '203.0.113.5');
  assert.equal(clientOf({headers: {'x-forwarded-for': 'evil<script>'}, socket: {remoteAddress: '127.0.0.1'}}), '127.0.0.1');
});

test('security events are throttled per kind and unknown kinds ignored', async () => {
  const rows = []; let now = 0;
  const log = new AuditLog({pool: {execute: async (sql, args) => { rows.push(args[0]); return [{}]; }}, clock: () => now, perMinute: 2});
  for (let i = 0; i < 5; i++) await log.security('LOGIN_FAILED', null);
  await log.security('NOT_A_KIND', null);
  now = 60_000; await log.security('LOGIN_FAILED', null);
  assert.deepEqual(rows, ['LOGIN_FAILED', 'LOGIN_FAILED', 'LOGIN_FAILED']);
});

test('middleware records successful, non-excluded POSTs after they finish', async () => {
  const recorded = [], audit = {record: async e => recorded.push(e)};
  const run = (req, status) => { const res = new EventEmitter(); res.statusCode = status; auditMiddleware(audit)(req, res, () => {}); res.emit('finish'); };
  run({method: 'POST', originalUrl: '/api/strategies/s1/rollback', baseUrl: '', route: {path: '/api/strategies/:id/rollback'}, params: {id: 's1'}, body: {expectedVersion: 3, toVersion: 1}}, 200);
  run({method: 'POST', originalUrl: '/api/paper/risk', baseUrl: '', route: {path: '/api/paper/risk'}, params: {}, body: {maxDailyOrders: 5}}, 400);
  run({method: 'POST', originalUrl: '/api/ai/chat', route: {path: '/api/ai/chat'}, body: {}}, 200);
  run({method: 'GET', originalUrl: '/api/paper/risk', route: {path: '/api/paper/risk'}}, 200);
  assert.deepEqual(recorded, [{action: 'POST /api/strategies/:id/rollback', target: 'id=s1', detail: {fields: ['expectedVersion', 'toVersion'], values: {expectedVersion: 3, toVersion: 1}}}]);
});
