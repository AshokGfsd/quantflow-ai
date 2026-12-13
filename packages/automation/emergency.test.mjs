import {test} from 'node:test';
import assert from 'node:assert/strict';
import {EmergencyControl, EMERGENCY_ACTIONS} from './emergency.mjs';

const A = 'NSE_EQ|INE002A01018', B = 'NSE_EQ|INE848E01016';
const now = 1_800_000_000_000;

function fixture({halted = false, feedQuotes = [[A, '1000']], sellError = null} = {}) {
  const log = [], events = [];
  const store = {
    stopped: false,
    setEntriesStopped: async (id, v) => { log.push(['entries', v]); store.stopped = v; },
    snapshot: async () => ({halted, entriesStopped: store.stopped, positions: [{instrument: A, quantity: '5'}, {instrument: B, quantity: '2'}]}),
    listPending: async () => [{id: 'p1', side: 'BUY', instrument: A, state: 'OPEN'}, {id: 'p2', side: 'SELL', instrument: B, state: 'FILLED'}, {id: 'p3', side: 'BUY', instrument: B, state: 'PARTIALLY_FILLED'}],
    cancelPending: async (id, orderId) => { if (orderId === 'p3') throw Error('database gone'); log.push(['cancel', orderId]); },
    execute: async (id, order, quote) => { if (sellError) throw Error(sellError); log.push(['sell', order.instrument, String(order.quantity), String(quote.price), order.id.slice(0, 5)]); return {orderId: order.id}; }
  };
  const runner = {disarm: async () => log.push(['runner-disarm'])}, pendingMatcher = {disarm: async () => log.push(['matcher-disarm'])};
  const market = {snapshot: () => ({state: 'CONNECTED', quotes: feedQuotes.map(([instrument, pricePaise, age = 1000]) => ({instrument, pricePaise, lastTradeAt: now - age, stale: false}))})};
  const c = new EmergencyControl({store, runner, pendingMatcher, market, event: async (kind) => events.push(kind), clock: () => now});
  return {c, log, events, store};
}
const run = (c, action, extra = {}) => c.run({action, confirmation: EMERGENCY_ACTIONS[action], ...extra});

test('every action needs its own confirmation phrase and exact fields', async () => {
  const {c} = fixture();
  await assert.rejects(c.run({action: 'EXIT_ALL', confirmation: 'STOP_NEW_PAPER_ENTRIES'}), /Invalid emergency action or confirmation/);
  await assert.rejects(c.run({action: 'SELL_EVERYTHING', confirmation: 'x'}), /Invalid emergency action/);
  await assert.rejects(c.run({action: 'EXIT_ALL', confirmation: EMERGENCY_ACTIONS.EXIT_ALL, instruments: [A]}), /fields/);
  await assert.rejects(run(c, 'CLOSE_SELECTED'), /instrument selection/);
  await assert.rejects(run(c, 'CLOSE_SELECTED', {instruments: [A, A]}), /instrument selection/);
});

test('stopping entries and pausing strategies never sell or cancel anything', async () => {
  const {c, log, events} = fixture();
  const stop = await run(c, 'STOP_ENTRIES');
  assert.deepEqual(stop.failed, []);
  await run(c, 'PAUSE_STRATEGIES');
  await run(c, 'RESUME_ENTRIES');
  assert.deepEqual(log, [['entries', true], ['matcher-disarm'], ['runner-disarm'], ['entries', false]]);
  assert.deepEqual(events, ['ENTRIES_STOPPED', 'STRATEGIES_PAUSED', 'ENTRIES_RESUMED']);
});

test('cancel pending skips finished orders and reports the ones it could not cancel', async () => {
  const {c, log} = fixture();
  const r = await run(c, 'CANCEL_PENDING');
  assert.deepEqual(log, [['matcher-disarm'], ['cancel', 'p1']]);
  assert.equal(r.completed.length, 1);
  assert.deepEqual(r.failed, [{item: 'p3', instrument: B, reason: 'Cancellation not confirmed; check the order'}]);
});

test('close selected sells only those positions, at the fresh observed price, after disarming automation', async () => {
  const {c, log} = fixture();
  const r = await run(c, 'CLOSE_SELECTED', {instruments: [A, 'NSE_EQ|INE000000000']});
  assert.deepEqual(log, [['matcher-disarm'], ['runner-disarm'], ['sell', A, '5', '1000', 'exit-']]);
  assert.equal(r.completed.length, 1);
  assert.deepEqual(r.failed, [{item: 'NSE_EQ|INE000000000', instrument: 'NSE_EQ|INE000000000', reason: 'No open paper position'}]);
  assert.equal(r.liveExecution, false);
});

test('exit all reports positions without a fresh quote instead of selling them blind', async () => {
  const {c, log} = fixture({feedQuotes: [[A, '1000'], [B, '500', 60000]]});
  const r = await run(c, 'EXIT_ALL');
  assert.deepEqual(log.filter(l => l[0] === 'sell').map(l => l[1]), [A]);
  assert.deepEqual(r.failed.map(f => [f.instrument, /fresh observed quote/.test(f.reason)]), [[B, true]]);
});

test('a paused account or a ledger refusal is reported, never retried', async () => {
  const paused = fixture({halted: true});
  const r = await run(paused.c, 'EXIT_ALL');
  assert.deepEqual([r.completed.length, r.failed.length], [0, 2]);
  assert.ok(r.failed.every(f => /resume it to exit/.test(f.reason)));
  assert.equal(paused.log.length, 0, 'nothing disarmed or sold while paused');
  const refused = fixture({sellError: 'socket hang up'});
  const r2 = await run(refused.c, 'CLOSE_SELECTED', {instruments: [A]});
  assert.deepEqual(r2.failed, [{item: A, instrument: A, reason: 'Exit not confirmed; check the paper ledger before retrying'}]);
});
