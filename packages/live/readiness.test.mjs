import test from 'node:test';
import assert from 'node:assert/strict';
import {liveReadiness, trackRecord} from './readiness.mjs';

const day = d => Date.parse(`2026-12-${String(d).padStart(2, '0')}T10:00:00+05:30`);
const fills = n => Array.from({length: n}, (_, i) => ({side: i % 2 ? 'SELL' : 'BUY', executedAtMs: String(day(1 + Math.floor(i / 4)))}));

test('track record counts IST days and closed trades', () => {
  const t = trackRecord([{side: 'BUY', executedAtMs: String(Date.parse('2026-12-01T18:45:00Z'))}, {side: 'SELL', executedAtMs: String(Date.parse('2026-12-01T17:00:00Z'))}], {realizedPnlPaise: '-50'});
  assert.deepEqual(t, {paperDays: 2, closedTrades: 1, realizedPnlPaise: '-50', fills: 2}, '00:15 IST on Dec 2 is a different day from 22:30 IST on Dec 1');
});

test('always locked; checks show exactly what is missing', async () => {
  const store = {snapshot: async () => ({}), getRisk: async () => ({maxDailyRealizedLoss: '100', maxDailyMarkedLoss: null, maxRiskPerTrade: null, maxConsecutiveLosses: 3, maxOrdersPerMinute: 2}), history: async () => fills(10), accounting: async () => ({realizedPnlPaise: '2500'})};
  const r = await liveReadiness({totpRequired: false, broker: {status: async () => [{provider: 'upstox', authorized: true, expiresAt: '2026-12-13T00:00:00Z'}]}, store, clock: () => 7});
  const by = Object.fromEntries(r.checks.map(c => [c.id, c]));
  assert.equal(r.mode, 'LOCKED'); assert.equal(r.liveExecution, false); assert.equal(r.executionAllowed, false);
  assert.equal(by.totp.state, 'FAIL'); assert.equal(by.broker.state, 'PASS');
  assert.equal(by.risk.state, 'FAIL'); assert.match(by.risk.detail, /risk per trade/); assert.doesNotMatch(by.risk.detail, /daily loss/);
  assert.equal(by['paper-days'].state, 'FAIL'); assert.equal(by['paper-days'].detail, '3 day(s) with paper fills.');
  assert.equal(by['paper-trades'].detail, '5 closed (sell) fill(s).');
  assert.equal(by['paper-pnl'].state, 'PASS');
  assert.equal(by['live-adapter'].state, 'FAIL'); assert.equal(by['static-ip'].state, 'FAIL'); assert.match(by['static-ip'].detail, /unavailable/);
});

test('even with every owner-side check passing it stays locked', async () => {
  const store = {snapshot: async () => ({}), getRisk: async () => ({maxDailyRealizedLoss: '100', maxRiskPerTrade: '50', maxConsecutiveLosses: 3, maxOrdersPerMinute: 2}), history: async () => fills(200), accounting: async () => ({realizedPnlPaise: '0'})};
  const compliance = {status: async () => ({reviewed: true, revision: 3, settings: {maxOrdersPerSecond: 5}, staticIp: {observedIp: '203.0.113.10'}, gate: []})};
  const r = await liveReadiness({totpRequired: true, broker: {status: async () => [{provider: 'upstox', authorized: true}]}, store, compliance});
  assert.deepEqual(r.checks.filter(c => c.state === 'FAIL').map(c => c.id), ['live-adapter']);
  assert.match(r.checks.find(c => c.id === 'static-ip').detail, /203\.0\.113\.10 is registered/);
  const unreviewed = {status: async () => ({reviewed: false, revision: 1, settings: {}, staticIp: null, gate: ['Compliance settings have not been reviewed by the owner since they last changed.', 'Static IP not checked yet.']})};
  const u = await liveReadiness({totpRequired: true, broker: null, store, compliance: unreviewed});
  assert.deepEqual(u.checks.filter(c => ['static-ip', 'compliance'].includes(c.id)).map(c => [c.id, c.state, c.detail]), [['static-ip', 'FAIL', 'Static IP not checked yet.'], ['compliance', 'FAIL', 'Review the compliance settings on the Live Trading page.']]);
  assert.equal(r.mode, 'LOCKED');
});

test('no account and no broker are reported, not thrown', async () => {
  const r = await liveReadiness({totpRequired: true, broker: null, store: {snapshot: async () => { throw Error('Unknown paper account'); }}});
  assert.deepEqual(r.checks.map(c => [c.id, c.state]).slice(0, 3), [['totp', 'PASS'], ['broker', 'FAIL'], ['account', 'FAIL']]);
});
