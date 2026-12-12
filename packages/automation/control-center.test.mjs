import {test} from 'node:test';
import assert from 'node:assert/strict';
import {AutomationCenter, OPERATIONS, START_CONFIRMATION, blockers, reason} from './control-center.mjs';
import {TradingCalendar} from '../market-data/calendar.mjs';

const MONDAY_10AM = Date.parse('2026-12-14T10:00:00+05:30');
const strategy = {entry: {left: {kind: 'close'}, op: 'gt', right: {kind: 'constant', value: 110}}, exit: {left: {kind: 'close'}, op: 'lt', right: {kind: 'constant', value: 110}}, quantity: 2, maxOrderValue: 1000, feeBps: 0, slippageBps: 10};
const RELIANCE = 'NSE_EQ|INE002A01018', TCS = 'NSE_EQ|INE467B01029';
const STRATEGY_ID = '6f1c0a52-3d5e-4b8a-9a5e-0d7c4b2b9f11';

function setup(over = {}) {
  const calls = [];
  const assignments = [{instrument: RELIANCE, strategyId: STRATEGY_ID, version: 2, protection: {stopLossBps: 150, targetProfitBps: null, trailingStopBps: null, cooldownBars: 2}}];
  const paper = {enabled: false, requiresRearm: false};
  const runner = {
    status: async () => ({...paper, assignments, instruments: assignments.map(a => a.instrument)}),
    disarm: async () => { calls.push('runner.disarm'); paper.enabled = false; paper.requiresRearm = false; },
    arm: async v => { calls.push(['runner.arm', v]); if (paper.enabled || paper.requiresRearm) throw Error('Invalid operation: disarm existing paper automation first'); paper.enabled = true; return {assignments: v.assignments}; },
  };
  let feed = {state: 'STOPPED', instruments: [], quotes: []};
  const market = {
    snapshot: () => feed,
    start: keys => { calls.push(['market.start', keys]); feed = {state: 'CONNECTED', instruments: keys, quotes: keys.map(instrument => ({instrument, stale: false}))}; return feed; },
    stop: () => { calls.push('market.stop'); feed = {state: 'STOPPED', instruments: [], quotes: []}; },
    set: v => { feed = v; },
  };
  const pending = [{id: 'pend-1', instrument: TCS, state: 'OPEN'}, {id: 'pend-2', instrument: TCS, state: 'FILLED'}];
  const matcher = {ids: [], status() { return {enabled: this.ids.length > 0, orderIds: this.ids}; }, async arm(v) { calls.push(['pending.arm', v]); this.ids = v.orderIds; }, async disarm() { calls.push('pending.disarm'); this.ids = []; }};
  const scanner = {config: {instruments: [RELIANCE], intervalMinutes: 15, enabled: false}, configure(v) { calls.push(['scanner.configure', v]); this.config = v; }};
  const sentiment = {enabled: false, status() { return {enabled: this.enabled}; }, async enable(c) { calls.push(['news.enable', c]); this.enabled = true; }, disable() { calls.push('news.disable'); this.enabled = false; }};
  const candidate = {policy: {provider: 'upstox', instrument: RELIANCE, interval: '1m', windowRows: 900, minNewRows: 100, costBps: 10},
    status() { return {enabled: Boolean(this.policy), policy: this.policy}; }, arm(v) { calls.push(['training.arm', v]); const {confirmation, ...p} = v; this.policy = p; }, disable() { calls.push('training.disable'); this.policy = null; }};
  const prefs = {enabled: false, reportTime: '16:00'};
  const reports = {preferences: async () => ({...prefs}), configure: async v => { calls.push(['reports.configure', v]); Object.assign(prefs, v); }};
  const events = [];
  const center = new AutomationCenter({
    readiness: async () => true,
    store: {snapshot: async () => ({halted: false, entriesStopped: false, positions: []}), getRisk: async () => ({maxDailyOrders: 10, maxOpenPositions: 3, maxDailyRealizedLoss: '500000'}), accounting: async () => ({}), listPending: async () => pending},
    strategies: {get: async () => ({name: 'Trend follow', archived: false, currentVersion: 2, state: 'PUBLISHED_PAPER', config: strategy})},
    broker: {status: async () => [{provider: 'upstox', configured: true, authorized: true, dataAuthorized: true, expiresAt: '2026-12-14T22:00:00.000Z', analytics: {valid: false}}]},
    market, ai: {status: async () => ({paired: true, reachable: true, latencyMs: 40, models: [{}]})}, runner, pendingMatcher: matcher, scanner,
    sentimentRunner: sentiment, candidateRunner: candidate, reports, coreModel: {status: async () => ({installed: false})},
    compliance: {status: async () => ({gate: ['No static IP registered in the settings.']})},
    event: async (kind, message) => { events.push([kind, message]); },
    disk: async () => ({bavail: 10 * 1024 ** 2, bsize: 4096, blocks: 50 * 1024 ** 2}),
    clock: () => MONDAY_10AM, sleep: async () => {}, feedWaitMs: 2000, ...over,
  });
  return {center, calls, paper, market, matcher, scanner, sentiment, candidate, prefs, events};
}

test('pre-checks cover every item in the plan and pass on a ready Core', async () => {
  const {center} = setup();
  const checks = await center.checks();
  assert.deepEqual(checks.map(c => c.id), ['core', 'database', 'ai', 'broker', 'data', 'feed', 'strategies', 'risk', 'mode', 'calendar', 'reconciliation', 'storage', 'models', 'compliance']);
  const by = Object.fromEntries(checks.map(c => [c.id, c]));
  assert.equal(by.feed.status, 'WARN', 'a stopped feed is started by Start All');
  assert.equal(by.models.status, 'SKIP');
  assert.equal(by.compliance.status, 'SKIP');
  assert.match(by.compliance.detail, /live orders only.*No static IP/);
  assert.match(by.mode.detail, /Live execution is locked/);
  assert.ok(checks.filter(c => !['feed', 'models', 'compliance'].includes(c.id)).every(c => c.status === 'PASS'), JSON.stringify(checks));
});

test('each failing check explains itself and an unexpected error stays generic', async () => {
  const {center} = setup({
    readiness: async () => false,
    store: {snapshot: async () => ({halted: true, entriesStopped: false, positions: []}), getRisk: async () => ({maxDailyOrders: 5, maxOpenPositions: 1, maxDailyRealizedLoss: null}),
      accounting: async () => { throw Error('Invalid operation: paper ledger reconciliation required'); }, listPending: async () => []},
    strategies: {get: async () => ({name: 'Old', archived: false, currentVersion: 3, state: 'PUBLISHED_PAPER', config: strategy})},
    broker: {status: async () => [{provider: 'upstox', configured: true, authorized: false, dataAuthorized: false, analytics: {valid: false}}]},
    ai: {status: async () => { throw Object.assign(Error('connect ECONNREFUSED 10.0.0.2:443'), {code: 'ECONNREFUSED'}); }},
    disk: async () => ({bavail: 100 * 1024, bsize: 4096, blocks: 50 * 1024 ** 2}),
  });
  const by = Object.fromEntries((await center.checks()).map(c => [c.id, c]));
  for (const id of ['core', 'broker', 'data', 'strategies', 'risk', 'mode', 'reconciliation', 'storage', 'ai']) assert.equal(by[id].status, 'FAIL', id);
  assert.match(by.strategies.detail, /no longer the current revision \(now v3\)/);
  assert.match(by.risk.detail, /daily realized loss limit/);
  assert.match(by.mode.detail, /Emergency stop is on/);
  assert.equal(by.ai.detail, 'Check failed: Unexpected error (ECONNREFUSED).', 'internal addresses are not shown');
  assert.equal(reason(Error('Invalid operation: no open pending paper orders')), 'no open pending paper orders');
});

test('the market calendar check knows holidays, special sessions and unverified years', async () => {
  const calendar = new TradingCalendar({baseline: {2026: {sources: [], holidays: {'2026-12-25': 'Christmas'}, specialSessions: {'2026-11-08': 'Muhurat trading'}}}});
  const at = iso => setup({calendar, clock: () => Date.parse(iso)}).center.calendarCheck(Date.parse(iso));
  assert.equal(at('2026-12-14T10:00:00+05:30')[0], 'PASS');
  assert.match(at('2026-12-25T08:30:00+05:30')[1], /NSE holiday \(Christmas\)\. Automation waits for the next trading day, 2026-12-28/);
  assert.match(at('2026-11-08T18:00:00+05:30')[1], /Special session \(Muhurat trading\)/);
  assert.deepEqual(at('2027-01-04T08:30:00+05:30')[0], 'FAIL');
});

test('Start All needs the confirmation and a valid selection, and never offers live trading', async () => {
  const {center} = setup();
  await assert.rejects(center.startAll({operations: ['paper']}), /Start All confirmation/);
  await assert.rejects(center.startAll({operations: ['live'], confirmation: START_CONFIRMATION}), /automation selection/);
  await assert.rejects(center.startAll({operations: [], confirmation: START_CONFIRMATION}), /automation selection/);
  await assert.rejects(center.startAll({operations: ['paper', 'paper'], confirmation: START_CONFIRMATION}), /automation selection/);
  assert.ok(!OPERATIONS.some(o => /live/i.test(o.id)));
  const s = await center.status();
  assert.equal(s.liveExecution, false);
  assert.deepEqual(s.notStarted.map(o => o.id), ['analysis', 'live']);
});

test('Start All starts the feed first, re-arms saved paper assignments after a restart and arms open pending orders', async () => {
  const {center, calls, paper, events} = setup();
  paper.requiresRearm = true;
  const r = await center.startAll({operations: ['paper', 'pending', 'scanner', 'reports'], confirmation: START_CONFIRMATION});
  assert.deepEqual(r.results.map(x => [x.id, x.started]), [['feed', true], ['paper', true], ['pending', true], ['scanner', true], ['reports', true]]);
  assert.deepEqual(calls[0], ['market.start', [RELIANCE, TCS]]);
  assert.equal(calls[1], 'runner.disarm', 'a stale arm from before the restart is cleared first');
  assert.deepEqual(calls[2], ['runner.arm', {assignments: [{instrument: RELIANCE, strategyId: STRATEGY_ID, version: 2, protection: {stopLossBps: 150, targetProfitBps: null, trailingStopBps: null, cooldownBars: 2}}], confirmation: 'ENABLE_PAPER_ONLY'}]);
  assert.deepEqual(calls[3], ['pending.arm', {orderIds: ['pend-1'], confirmation: 'ENABLE_PENDING_PAPER_ONLY'}], 'filled orders are left out');
  assert.equal(r.active, true);
  assert.equal(r.liveExecution, false);
  assert.match(events[0][1], /5 of 5 operation\(s\) running\. Paper only\./);
  const again = await center.startAll({operations: ['paper'], confirmation: START_CONFIRMATION});
  assert.deepEqual(again.results.map(x => x.detail), ['Already running for 2 instrument(s).', 'Already armed.']);
});

test('a failing check blocks only the operations that depend on it', async () => {
  const {center, calls} = setup({store: {snapshot: async () => ({halted: true, entriesStopped: false, positions: []}), getRisk: async () => ({maxDailyOrders: 10, maxOpenPositions: 3, maxDailyRealizedLoss: '500000'}), accounting: async () => ({}), listPending: async () => []}});
  const r = await center.startAll({operations: ['paper', 'scanner', 'reports'], confirmation: START_CONFIRMATION});
  const by = Object.fromEntries(r.results.map(x => [x.id, x]));
  assert.equal(by.paper.started, false);
  assert.match(by.paper.reason, /^Blocked\. Trading mode: Emergency stop is on/);
  assert.equal(by.scanner.started, true);
  assert.equal(by.reports.started, true);
  assert.ok(!calls.some(c => c[0] === 'runner.arm'));
});

test('services that need the AI server stay off when it is not paired', async () => {
  const {center, calls} = setup({ai: {status: async () => ({paired: false})}});
  const r = await center.startAll({operations: ['news', 'training'], confirmation: START_CONFIRMATION});
  assert.deepEqual(r.results.map(x => x.started), [false, false]);
  assert.match(r.results[0].reason, /AI server: AI server not paired/);
  assert.equal(calls.length, 0);
  assert.equal(r.active, false);
});

test('pending matching waits for the feed and reports when it does not connect', async () => {
  const {center, market} = setup();
  market.start = keys => { market.set({state: 'CONNECTING', instruments: keys, quotes: []}); };
  const r = await center.startAll({operations: ['pending'], confirmation: START_CONFIRMATION});
  assert.equal(r.results.find(x => x.id === 'pending').started, false);
  assert.match(r.results.find(x => x.id === 'pending').reason, /price feed has not connected/);
});

test('Stop All stops what automation started, keeps the research policy and leaves a manual feed alone', async () => {
  const {center, calls, candidate, market} = setup();
  market.set({state: 'CONNECTED', instruments: [RELIANCE], quotes: [{instrument: RELIANCE, stale: false}]});
  await center.startAll({operations: ['scanner', 'news', 'training'], confirmation: START_CONFIRMATION});
  const stopped = await center.stopAll();
  assert.equal(stopped.active, false);
  assert.deepEqual(stopped.results.map(x => [x.id, x.stopped]), [['paper', true], ['pending', true], ['scanner', true], ['news', true], ['training', true], ['feed', true]]);
  assert.match(stopped.results.find(x => x.id === 'feed').detail, /Start All did not start it/);
  assert.ok(!calls.includes('market.stop'));
  assert.equal(candidate.policy, null);
  const restarted = await center.startAll({operations: ['training'], confirmation: START_CONFIRMATION});
  assert.equal(restarted.results[0].started, true);
  assert.deepEqual(calls.at(-1), ['training.arm', {provider: 'upstox', instrument: RELIANCE, interval: '1m', windowRows: 900, minNewRows: 100, costBps: 10, confirmation: 'AUTHORIZE_CANDIDATE_RETRAINING'}]);
});

test('blockers name the check and its reason', () => {
  const checks = [{id: 'core', label: 'Trading Core health', status: 'PASS', detail: 'ok'}, {id: 'ai', label: 'AI server', status: 'SKIP', detail: 'Not paired.'}];
  assert.deepEqual(blockers({requires: ['core'], needs: ['ai']}, checks), ['AI server: Not paired.']);
  assert.deepEqual(blockers({requires: ['storage']}, checks), ['Available storage: not checked.']);
});
