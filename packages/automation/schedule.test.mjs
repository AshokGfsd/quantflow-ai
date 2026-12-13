import {test} from 'node:test';
import assert from 'node:assert/strict';
import {JOBS, istClock, scheduleHandlers, skipReason, validateJobSettings} from './schedule.mjs';

const MONDAY = Date.parse('2026-12-14T08:30:00+05:30');

test('the suggested schedule follows the plan and stays outside the session where it should', () => {
  assert.deepEqual(JOBS.map(j => [j.key, j.defaultTime]), [['SYSTEM_HEALTH', '08:30'], ['BROKER_CHECK', '08:35'], ['MARKET_PREPARATION', '09:00'], ['MARKET_CLOSE', '15:30'], ['RESEARCH', '20:00']]);
  for (const j of JOBS) assert.ok(j.earliest <= j.defaultTime && j.defaultTime <= j.latest && j.latest <= j.until, j.key);
  assert.ok(JOBS.filter(j => ['SYSTEM_HEALTH', 'BROKER_CHECK', 'MARKET_PREPARATION'].includes(j.key)).every(j => j.latest < '09:15'));
  assert.ok(JOBS.filter(j => ['MARKET_CLOSE', 'RESEARCH'].includes(j.key)).every(j => j.earliest >= '15:30'));
  assert.equal(istClock(MONDAY), '08:30');
});

test('schedule settings are validated job by job', () => {
  assert.deepEqual(validateJobSettings([{key: 'RESEARCH', time: '21:15', enabled: true}]), [{key: 'RESEARCH', time: '21:15', enabled: true}]);
  for (const bad of [[], [{key: 'RESEARCH', time: '12:00', enabled: true}], [{key: 'SYSTEM_HEALTH', time: '09:30', enabled: true}], [{key: 'NOPE', time: '08:00', enabled: true}],
    [{key: 'RESEARCH', time: '21:00', enabled: 'yes'}], [{key: 'RESEARCH', time: '9:00', enabled: true}], [{key: 'RESEARCH', time: '21:00', enabled: true, extra: 1}],
    [{key: 'RESEARCH', time: '21:00', enabled: true}, {key: 'RESEARCH', time: '22:00', enabled: true}]]) {
    assert.throws(() => validateJobSettings(bad), /Invalid/, JSON.stringify(bad));
  }
  assert.throws(() => validateJobSettings([{key: 'RESEARCH', time: '12:00', enabled: true}]), /choose 15:30–23:00 IST/);
});

test('skipped days say why', () => {
  assert.equal(skipReason({status: 'HOLIDAY', description: 'Christmas'}), 'NSE holiday: Christmas.');
  assert.equal(skipReason({status: 'WEEKEND', description: 'Weekend'}), 'Weekend.');
  assert.match(skipReason({status: 'SPECIAL_SESSION', description: 'Muhurat trading'}), /Special session \(Muhurat trading\); the regular schedule does not run/);
  assert.match(skipReason({status: 'UNVERIFIED', description: 'No verified NSE calendar for 2027'}), /Sync the holiday calendar/);
});

function deps(over = {}) {
  const events = [], calls = [];
  const center = {
    active: false, feedOwned: false,
    checks: async () => [{id: 'core', label: 'Trading Core health', status: 'PASS', detail: 'ok'}, {id: 'broker', label: 'Broker connection', status: 'FAIL', detail: 'Upstox login required for today.'}, {id: 'feed', label: 'Price feed freshness', status: 'WARN', detail: 'Stopped.'}],
    strategyCheck: async () => ['PASS', '1 instrument assignment(s) on current published revisions.'],
    startFeed: async selected => { calls.push(['startFeed', [...selected]]); return 'Started for 1 instrument(s).'; },
  };
  return {
    events, calls, center,
    handlers: scheduleHandlers({
      center,
      broker: {status: async () => [{provider: 'upstox', configured: true, authorized: false, dataAuthorized: false}]},
      store: {accounting: async () => ({}), snapshot: async () => ({positions: [{instrument: 'NSE_EQ|INE002A01018', quantity: '2'}]}), listPending: async () => [{state: 'OPEN'}, {state: 'CANCELLED'}]},
      runner: {status: async () => ({assignments: [{instrument: 'NSE_EQ|INE002A01018'}]})},
      market: {stop: () => calls.push('market.stop')},
      pendingMatcher: {status: () => ({enabled: true})},
      candidateRunner: {enabled: true, status() { return {enabled: this.enabled, last: {state: 'WAIT_NEW_DATA'}}; }, tick: async () => calls.push('candidate.tick')},
      ai: {status: async () => ({paired: true, reachable: true}), ml: async () => ({jobs: [{state: 'SUCCEEDED', finishedAt: new Date(MONDAY - 3600000).toISOString()}, {state: 'FAILED', finishedAt: new Date(MONDAY - 7200000).toISOString()}, {state: 'SUCCEEDED', finishedAt: new Date(MONDAY - 3 * 86400000).toISOString()}]})},
      event: async (kind, message, id) => { events.push({kind, message, id}); },
      clock: () => MONDAY,
      ...over,
    }),
  };
}

test('the health check records failures and raises one notification a day', async () => {
  const {handlers, events} = deps();
  const r = await handlers.SYSTEM_HEALTH({jobs: []});
  assert.equal(r.state, 'WARNING');
  assert.match(r.detail, /^1 passed, 1 warning\(s\), 1 failed\. Broker connection: Upstox login required/);
  assert.deepEqual(events.map(e => [e.kind, e.id]), [['AUTOMATION_CHECKS_FAILED', 'checks-failed:2026-12-14']]);
});

test('the broker check reuses the daily login reminder', async () => {
  const {handlers, events} = deps();
  const r = await handlers.BROKER_CHECK({jobs: []});
  assert.equal(r.state, 'WARNING');
  assert.deepEqual(events.map(e => [e.kind, e.id]), [['BROKER_AUTH_REQUIRED', 'broker-auth:upstox:2026-12-14']], 'same ID as the health watcher, so it is recorded once');
  const analytics = deps({broker: {status: async () => [{provider: 'upstox', configured: true, authorized: false, dataAuthorized: true}]}});
  assert.match((await analytics.handlers.BROKER_CHECK({jobs: []})).detail, /analytics token/);
  assert.equal(analytics.events.length, 0);
  assert.equal((await deps({broker: null}).handlers.BROKER_CHECK({jobs: []})).state, 'SKIPPED');
});

test('morning preparation starts the feed only while automation is on', async () => {
  const off = deps();
  assert.match((await off.handlers.MARKET_PREPARATION({jobs: []})).detail, /Automation is not started/);
  assert.equal(off.calls.length, 0);
  const on = deps();
  on.center.active = true;
  const r = await on.handlers.MARKET_PREPARATION({jobs: []});
  assert.equal(r.state, 'SUCCEEDED');
  assert.deepEqual(on.calls, [['startFeed', ['paper', 'pending']]]);
});

test('market close reconciles, summarises and stops an automation feed only when the morning job restarts it', async () => {
  const kept = deps();
  kept.center.feedOwned = true;
  const r = await kept.handlers.MARKET_CLOSE({jobs: [{key: 'MARKET_PREPARATION', enabled: false}]});
  assert.equal(r.state, 'SUCCEEDED');
  assert.match(r.detail, /Paper ledger reconciled\. 1 open position\(s\) and 1 open pending order\(s\)/);
  assert.equal(kept.calls.length, 0);
  const stopped = deps();
  stopped.center.feedOwned = true;
  assert.match((await stopped.handlers.MARKET_CLOSE({jobs: [{key: 'MARKET_PREPARATION', enabled: true}]})).detail, /Price feed stopped for the night/);
  assert.deepEqual(stopped.calls, ['market.stop']);
  const failed = deps({store: {accounting: async () => { throw Error('Invalid operation: paper ledger reconciliation required'); }, snapshot: async () => ({positions: []}), listPending: async () => []}});
  assert.equal((await failed.handlers.MARKET_CLOSE({jobs: []})).state, 'WARNING');
  assert.deepEqual(failed.events.map(e => e.id), ['reconcile:2026-12-14']);
});

test('research jobs run the armed candidate check and count recent training', async () => {
  const {handlers, calls} = deps();
  const r = await handlers.RESEARCH({jobs: []});
  assert.equal(r.state, 'SUCCEEDED');
  assert.deepEqual(calls, ['candidate.tick']);
  assert.match(r.detail, /Candidate research check: WAIT_NEW_DATA\. 2 training job\(s\) finished in the last 24 hours, 1 failed\./);
  assert.equal((await deps({ai: {status: async () => ({paired: false})}}).handlers.RESEARCH({jobs: []})).state, 'SKIPPED');
});
