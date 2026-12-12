import test from 'node:test';
import assert from 'node:assert/strict';
import {MODES, RESERVED_MODES, currentMode, inRegularSession, resolveMode} from './modes.mjs';

test('precedence: database, emergency stop, armed automation, backtest, idle', () => {
  assert.deepEqual(resolveMode({}), {mode: 'PAPER_IDLE', reasons: []});
  assert.equal(resolveMode({backtesting: true}).mode, 'BACKTESTING');
  assert.equal(resolveMode({paperArmed: true, brokerAuthorized: true, inSession: true, feedState: 'CONNECTED', backtesting: true}).mode, 'PAPER_RUNNING');
  assert.equal(resolveMode({halted: true, paperArmed: true}).mode, 'EMERGENCY_STOP');
  assert.deepEqual(resolveMode({databaseOk: false, halted: true}), {mode: 'DEGRADED', reasons: ['Database unavailable']});
});

test('armed automation is degraded when it lacks authorization or a feed during the session', () => {
  assert.deepEqual(resolveMode({paperArmed: true, brokerAuthorized: false, inSession: true, feedState: 'RECONNECTING'}).reasons, ['Upstox authorization missing or expired', 'Market feed reconnecting during the session']);
  assert.equal(resolveMode({paperArmed: true, brokerAuthorized: true, inSession: false, feedState: 'STOPPED'}).mode, 'PAPER_RUNNING', 'no feed needed outside the session');
});

test('real-money modes are reserved and never returned', () => {
  for (const m of RESERVED_MODES) assert.match(MODES[m], /not built/);
  const inputs = [true, false].flatMap(a => [true, false].flatMap(b => [true, false].flatMap(c => [true, false].map(d => ({halted: a, paperArmed: b, backtesting: c, brokerAuthorized: d, inSession: true, feedState: 'CONNECTED'})))));
  for (const i of inputs) assert.equal(RESERVED_MODES.includes(resolveMode(i).mode), false);
});

test('regular session follows IST hours and the exchange calendar', () => {
  const cal = {isTradingDay: d => d !== '2026-12-25'};
  assert.equal(inRegularSession(Date.parse('2026-12-11T09:15:00+05:30'), cal), true);
  assert.equal(inRegularSession(Date.parse('2026-12-11T15:30:00+05:30'), cal), false);
  assert.equal(inRegularSession(Date.parse('2026-12-11T09:14:59+05:30'), cal), false);
  assert.equal(inRegularSession(Date.parse('2026-12-25T11:00:00+05:30'), cal), false);
});

test('current mode reads the real components and survives their failures', async () => {
  const r = await currentMode({store: {snapshot: async () => ({halted: false})}, runner: {status: async () => ({enabled: true})}, broker: {status: async () => { throw Error('db'); }}, market: {snapshot: () => ({state: 'CONNECTED'})}, clock: () => Date.parse('2026-12-13T11:00:00+05:30')});
  assert.deepEqual([r.mode, r.reasons, r.liveExecution], ['DEGRADED', ['Upstox authorization missing or expired'], false]);
  const none = await currentMode({store: {snapshot: async () => { throw Error('Unknown paper account'); }}, runner: null, broker: null, market: null});
  assert.equal(none.mode, 'PAPER_IDLE');
  assert.equal((await currentMode({store: {snapshot: async () => { throw Error('ECONNREFUSED'); }}})).mode, 'DEGRADED');
});
