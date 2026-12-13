import {test} from 'node:test';
import assert from 'node:assert/strict';
import {HealthWatcher, STORAGE_MIN_FREE_BYTES} from './watchers.mjs';
import {EVENT_CATALOG, TELEGRAM_KINDS, riskLimitFrom, recordRiskLimit} from './events.mjs';
import {TradingCalendar} from '../market-data/calendar.mjs';
import {TelegramNotifier} from './telegram.mjs';

const ist = s => Date.parse(s + '+05:30');

function fixture(overrides = {}) {
  let t = ist('2026-12-09T09:00:00');
  const events = new Map();
  const state = {brokers: [{provider: 'upstox', configured: true, authorized: true}], ai: {paired: true, reachable: true}, feed: {state: 'CONNECTED', instruments: ['NSE_EQ|INE002A01018']}, jobs: [], ledgerError: null, disk: {bavail: 10e9 / 4096, blocks: 50e9 / 4096, bsize: 4096}};
  const w = new HealthWatcher({
    broker: {status: async () => state.brokers},
    ai: {status: async () => state.ai, ml: async () => ({jobs: state.jobs})},
    market: {snapshot: () => state.feed},
    store: {accounting: async () => { if (state.ledgerError) throw Error(state.ledgerError); return {}; }},
    event: async (kind, message, id) => { if (!events.has(id)) events.set(id, {kind, message}); },
    calendar: new TradingCalendar(),
    clock: () => t,
    disk: async () => state.disk,
    ...overrides
  });
  return {w, state, events, at: s => { t = ist(s); }, kinds: () => [...events.values()].map(e => e.kind)};
}

test('broker login reminder: once per trading day during 08:30-15:30 IST, never on holidays', async () => {
  const f = fixture();
  f.state.brokers = [{provider: 'upstox', configured: true, authorized: false}, {provider: 'zerodha', configured: false, authorized: false}];
  f.at('2026-12-09T08:00:00'); await f.w.tick();
  assert.deepEqual(f.kinds(), []);
  f.at('2026-12-09T08:31:00'); await f.w.tick(); await f.w.tick();
  assert.deepEqual([...f.events.keys()], ['broker-auth:upstox:2026-12-09']);
  const holiday = fixture(); holiday.state.brokers = f.state.brokers;
  holiday.at('2026-12-25T09:00:00'); await holiday.w.tick();
  assert.deepEqual(holiday.kinds(), []);
});

test('AI server down after two failed checks, restored once when it answers again', async () => {
  const f = fixture();
  f.state.ai = {paired: true, reachable: false};
  f.at('2026-12-09T10:00:00'); await f.w.tick();
  assert.deepEqual(f.kinds(), [], 'one failed check is not an outage');
  f.at('2026-12-09T10:01:00'); await f.w.tick(); f.at('2026-12-09T10:02:00'); await f.w.tick();
  assert.deepEqual(f.kinds(), ['AI_SERVER_DOWN']);
  f.state.ai = {paired: true, reachable: true};
  f.at('2026-12-09T10:03:00'); await f.w.tick();
  assert.deepEqual(f.kinds(), ['AI_SERVER_DOWN', 'AI_SERVER_RESTORED']);
  const unpaired = fixture(); unpaired.state.ai = {paired: false, reachable: false};
  await unpaired.w.tick(); await unpaired.w.tick();
  assert.deepEqual(unpaired.kinds(), [], 'no alert when no AI server is paired');
});

test('price feed failure only in session with subscriptions; reconnecting gets a minute to recover', async () => {
  const f = fixture();
  f.state.feed = {state: 'RECONNECTING', instruments: ['NSE_EQ|INE002A01018']};
  f.at('2026-12-09T10:00:00'); await f.w.tick();
  assert.deepEqual(f.kinds(), []);
  f.at('2026-12-09T10:01:00'); await f.w.tick();
  assert.deepEqual(f.kinds(), ['MARKET_FEED_FAILURE']);
  f.state.feed = {state: 'ERROR', instruments: ['NSE_EQ|INE002A01018']};
  f.at('2026-12-09T10:02:00'); await f.w.tick();
  assert.equal(f.kinds().length, 1, 'no repeat until the feed recovers');
  f.state.feed = {state: 'CONNECTED', instruments: ['NSE_EQ|INE002A01018']}; await f.w.tick();
  f.state.feed = {state: 'AUTH_REQUIRED', instruments: ['NSE_EQ|INE002A01018']};
  f.at('2026-12-09T11:00:00'); await f.w.tick();
  assert.equal(f.kinds().length, 2);
  const evening = fixture(); evening.state.feed = {state: 'ERROR', instruments: ['NSE_EQ|INE002A01018']};
  evening.at('2026-12-09T18:00:00'); await evening.w.tick();
  assert.deepEqual(evening.kinds(), []);
  const idle = fixture(); idle.state.feed = {state: 'STOPPED', instruments: []};
  idle.at('2026-12-09T10:00:00'); await idle.w.tick();
  assert.deepEqual(idle.kinds(), []);
});

test('ledger, training and disk checks run every five minutes', async () => {
  const f = fixture();
  f.state.ledgerError = 'Invalid operation: paper ledger reconciliation required';
  f.state.jobs = [
    {id: '6f1c0a52-3d5e-4b8a-9a5e-0d7c4b2b9f11', state: 'SUCCEEDED', finishedAt: new Date(ist('2026-12-09T09:59:00')).toISOString()},
    {id: '7a2d1b63-4e6f-4c9b-8b6f-1e8d5c3c0a22', state: 'FAILED', finishedAt: new Date(ist('2026-12-09T09:58:00')).toISOString()},
    {id: '8b3e2c74-5f70-4dac-9c70-2f9e6d4d1b33', state: 'RUNNING'},
    {id: '9c4f3d85-6081-4ebd-ad81-30af7e5e2c44', state: 'SUCCEEDED', finishedAt: new Date(ist('2026-12-07T09:00:00')).toISOString()}
  ];
  f.state.disk = {bavail: (STORAGE_MIN_FREE_BYTES - 1) / 4096, blocks: 100e9 / 4096, bsize: 4096};
  f.at('2026-12-09T10:00:00'); await f.w.tick();
  assert.deepEqual(f.kinds().sort(), ['RECONCILIATION_FAILURE', 'STORAGE_LOW', 'TRAINING_FINISHED', 'TRAINING_FINISHED']);
  f.state.jobs.push({id: 'a05f4e96-7192-4fce-be92-41b08f6f3d55', state: 'SUCCEEDED', finishedAt: new Date(ist('2026-12-09T10:00:30')).toISOString()});
  f.at('2026-12-09T10:01:00'); await f.w.tick();
  assert.equal(f.kinds().length, 4, 'slow checks wait five minutes');
  f.at('2026-12-09T10:05:00'); await f.w.tick();
  assert.equal(f.kinds().filter(k => k === 'TRAINING_FINISHED').length, 3);
  assert.equal(f.kinds().filter(k => k === 'STORAGE_LOW').length, 1, 'one storage alert per day');
});

test('an unknown paper account or a healthy disk raises nothing', async () => {
  const f = fixture();
  f.state.ledgerError = 'Unknown paper account';
  f.at('2026-12-09T10:00:00'); await f.w.tick();
  assert.deepEqual(f.kinds(), []);
});

test('risk limit errors map to one event per limit per day', async () => {
  assert.deepEqual(riskLimitFrom(Error('Invalid operation: daily marked loss limit reached')), {key: 'daily-marked-loss', label: 'daily marked loss limit'});
  assert.equal(riskLimitFrom(Error('Insufficient virtual funds')), null);
  assert.equal(riskLimitFrom(null), null);
  const events = [];
  await recordRiskLimit(async (...a) => events.push(a), Error('Invalid operation: open position limit reached'), '2026-12-09');
  assert.deepEqual(events, [['RISK_LIMIT_HIT', 'Paper entries blocked: open position limit reached.', 'risk:open-positions:2026-12-09']]);
  assert.equal(await recordRiskLimit(async () => events.push(1), Error('other'), '2026-12-09'), false);
});

test('every catalog event has fixed Telegram text with no placeholders', async () => {
  for (const kind of ['BROKER_AUTH_REQUIRED', 'AI_SERVER_DOWN', 'MARKET_FEED_FAILURE', 'RISK_LIMIT_HIT', 'ORDER_REJECTED', 'RECONCILIATION_FAILURE', 'TRAINING_FINISHED', 'STORAGE_LOW']) {
    assert.ok(TELEGRAM_KINDS.includes(kind));
    assert.match(EVENT_CATALOG[kind], /^QuantFlow: [^{}$]+$/);
  }
  const sent = [];
  const n = new TelegramNotifier({pool: null, token: '123456:abcdefghijklmnopqrstuvwxyz', chatId: '12345678', fetcher: async (url, opts) => { sent.push(JSON.parse(opts.body).text); return Response.json({ok: true, result: {message_id: 1}}); }});
  assert.equal(await n.send('STORAGE_LOW'), 'SENT');
  assert.deepEqual(sent, [EVENT_CATALOG.STORAGE_LOW]);
});
