// Central automation control: pre-checks, Start All and Stop All (master plan §28).
// Paper only. Nothing here reaches a live order path: the operations it starts are the
// paper runner, pending-order matching, the scanner, news classification, candidate
// research and daily reports, each through its own guarded API.
import {randomUUID} from 'node:crypto';
import {statfs} from 'node:fs/promises';
import {nseCalendar, istDate} from '../market-data/calendar.mjs';
import {validateStrategy} from '../strategy-engine/index.mjs';
import {inRegularSession} from './modes.mjs';
import {STORAGE_MIN_FREE_BYTES, STORAGE_MIN_FREE_RATIO} from './watchers.mjs';

export const START_CONFIRMATION = 'START_PAPER_AUTOMATION';
const GIB = 1024 ** 3;
export const STORAGE_BLOCK_BYTES = GIB / 2;

export const CHECKS = Object.freeze([
  ['core', 'Trading Core health'], ['database', 'Database and virtual account'], ['ai', 'AI server'],
  ['broker', 'Broker connection'], ['data', 'Market data permission'], ['feed', 'Price feed freshness'],
  ['strategies', 'Strategy validity'], ['risk', 'Risk limits'], ['mode', 'Trading mode'], ['calendar', 'Market calendar'],
  ['reconciliation', 'Paper ledger reconciliation'], ['storage', 'Available storage'], ['models', 'Model readiness'],
  ['compliance', 'Compliance requirements'],
]);
const CHECK_LABEL = Object.fromEntries(CHECKS);

// Order matters: the price feed starts before anything that reads quotes.
// `requires`: a FAIL blocks the operation. `needs`: a FAIL or SKIP (not set up) blocks it.
export const OPERATIONS = Object.freeze([
  {id: 'feed', label: 'Price feed for automated instruments', requires: ['core', 'data', 'calendar']},
  {id: 'paper', label: 'Strategy evaluation and paper execution', requires: ['core', 'database', 'data', 'strategies', 'risk', 'mode', 'calendar', 'reconciliation', 'storage']},
  {id: 'pending', label: 'Pending paper order matching', requires: ['core', 'database', 'data', 'risk', 'mode', 'calendar', 'reconciliation']},
  {id: 'scanner', label: 'Market scanner', requires: ['core', 'data', 'calendar']},
  {id: 'news', label: 'News sentiment on the AI server', requires: ['core', 'storage'], needs: ['ai']},
  {id: 'training', label: 'Background model training', requires: ['core', 'storage'], needs: ['ai']},
  {id: 'reports', label: 'Daily activity reports', requires: ['database']},
]);
const OPERATION_LABEL = Object.fromEntries(OPERATIONS.map(o => [o.id, o.label]));

// Shown with the operations so the owner sees what Start All never does.
export const NOT_STARTED = Object.freeze([
  {id: 'analysis', label: 'AI market analysis', detail: 'Runs when you ask for it in AI Opportunities or AI Workspace. It is never automatic and cannot place orders.'},
  {id: 'live', label: 'Authorized live execution', detail: 'Locked. Live trading is not available in this release, and Start All only starts paper automation.'},
]);

const OPEN_PENDING = ['OPEN', 'TRIGGERED', 'PARTIALLY_FILLED'];
const FEED_ACTIVE = ['CONNECTED', 'CONNECTING', 'RECONNECTING'];

// Only messages written for the owner are shown; anything unexpected is summarised.
export function reason(e) {
  const message = String(e?.message ?? e ?? '');
  if (/^(Invalid |Unknown paper account)/.test(message)) return message.replace(/^Invalid operation: /, '').slice(0, 200);
  return typeof e?.code === 'string' && /^[A-Z0-9_]{2,40}$/.test(e.code) ? `Unexpected error (${e.code}).` : 'Unexpected error.';
}

export function blockers(operation, checks) {
  const byId = new Map(checks.map(c => [c.id, c]));
  const blocking = [
    ...operation.requires.filter(id => !byId.has(id) || byId.get(id).status === 'FAIL'),
    ...(operation.needs ?? []).filter(id => !byId.has(id) || ['FAIL', 'SKIP'].includes(byId.get(id).status)),
  ];
  return [...new Set(blocking)].map(id => byId.get(id) ? `${byId.get(id).label}: ${byId.get(id).detail}` : `${CHECK_LABEL[id]}: not checked.`);
}

export function istStamp(ms) { return new Date(ms + 19_800_000).toISOString().slice(0, 16).replace('T', ' ') + ' IST'; }
const rupees = paise => '₹' + (Number(BigInt(paise)) / 100).toLocaleString('en-IN', {maximumFractionDigits: 2});

export class AutomationCenter {
  constructor({readiness = null, store, strategies = null, broker = null, market = null, ai = null, runner = null, pendingMatcher = null,
    scanner = null, sentimentRunner = null, candidateRunner = null, reports = null, compliance = null, coreModel = null, event = null,
    calendar = nseCalendar, clock = Date.now, disk = path => statfs(path), diskPath = '/', sleep = ms => new Promise(r => setTimeout(r, ms)), feedWaitMs = 15_000}) {
    Object.assign(this, {readiness, store, strategies, broker, market, ai, runner, pendingMatcher, scanner, sentimentRunner, candidateRunner,
      reports, compliance, coreModel, event, calendar, clock, disk, diskPath, sleep, feedWaitMs});
    this.active = false; this.startedAt = null; this.busy = false; this.feedOwned = false;
    this.candidatePolicy = null; this.lastChecks = null; this.lastResult = null;
  }

  // ----- Pre-checks ---------------------------------------------------------------------------
  // Run one after another: several take the virtual-account row lock.
  async checks() {
    const now = this.clock();
    const brokers = this.broker ? await this.broker.status().catch(() => null) : null;
    const upstox = brokers?.find(b => b.provider === 'upstox') ?? null;
    const paper = this.runner ? await this.runner.status().catch(() => null) : null;
    const steps = {
      core: () => this.coreCheck(), database: () => this.databaseCheck(), ai: () => this.aiCheck(),
      broker: () => this.brokerCheck(brokers, upstox), data: () => this.dataCheck(upstox), feed: () => this.feedCheck(now),
      strategies: () => this.strategyCheck(paper), risk: () => this.riskCheck(), mode: () => this.modeCheck(),
      calendar: () => this.calendarCheck(now), reconciliation: () => this.reconciliationCheck(), storage: () => this.storageCheck(),
      models: () => this.modelCheck(), compliance: () => this.complianceCheck(),
    };
    const list = [];
    for (const [id, label] of CHECKS) {
      try { const [status, detail] = await steps[id](); list.push({id, label, status, detail}); }
      catch (e) { list.push({id, label, status: 'FAIL', detail: 'Check failed: ' + reason(e)}); }
    }
    this.lastChecks = {checkedAt: now, checks: list};
    return list;
  }

  async coreCheck() {
    if (!this.readiness) return ['SKIP', 'Readiness probe not configured in this process.'];
    return await this.readiness() ? ['PASS', 'Database and session store answered.'] : ['FAIL', 'Database or session store did not answer within 2.5 seconds.'];
  }

  async databaseCheck() {
    try {
      const a = await this.store.snapshot('owner');
      return ['PASS', `Virtual account ready${a.positions.length ? `, ${a.positions.length} open position(s)` : ''}.`];
    } catch (e) {
      if (/Unknown paper account/.test(e?.message ?? '')) return ['FAIL', 'Create the virtual account on Portfolio first.'];
      throw e;
    }
  }

  async aiCheck() {
    if (!this.ai) return ['SKIP', 'AI server not configured on Core.'];
    const s = await this.ai.status();
    if (!s.paired) return ['SKIP', 'AI server not paired. Pair it in AI Workspace to use news sentiment and training.'];
    if (!s.reachable) return ['FAIL', 'Paired, but not reachable over the signed link.'];
    return ['PASS', `Reachable${Number.isFinite(s.latencyMs) ? ` in ${s.latencyMs} ms` : ''}, ${s.models?.length ?? 0} model(s) installed.`];
  }

  brokerCheck(brokers, upstox) {
    if (!this.broker) return ['FAIL', 'Broker connections unavailable: QF_BROKER_ENCRYPTION_KEY is not set on Core.'];
    if (!brokers) return ['FAIL', 'Broker status unavailable.'];
    if (!upstox?.configured) return ['FAIL', 'Set up the Upstox app in Connections.'];
    if (upstox.authorized) return ['PASS', `Upstox authorized until ${upstox.expiresAt ? istStamp(Date.parse(upstox.expiresAt)) : 'the daily cutoff'}.`];
    if (upstox.dataAuthorized) return ['WARN', 'Daily Upstox login not done. Market data works through the analytics token, and paper trading needs no order access.'];
    return ['FAIL', 'Upstox login required for today. Authorize it in Connections.'];
  }

  dataCheck(upstox) {
    if (upstox?.authorized) return ['PASS', 'Market data permitted through the daily Upstox login.'];
    if (upstox?.analytics?.valid) return ['PASS', `Market data permitted through the analytics token${upstox.analytics.expiresAt ? `, valid until ${upstox.analytics.expiresAt.slice(0, 10)}` : ''}.`];
    return ['FAIL', 'No market data permission. Authorize Upstox or add an analytics token in Connections.'];
  }

  feedCheck(now) {
    if (!this.market) return ['FAIL', 'Price feed unavailable without a broker connection.'];
    const s = this.market.snapshot(), n = s.instruments?.length ?? 0;
    if (s.state === 'STOPPED') return ['WARN', 'Stopped. Start All starts it for the instruments that paper automation and pending matching use.'];
    if (s.state === 'AUTH_REQUIRED') return ['FAIL', 'The price feed needs broker authorization.'];
    if (s.state === 'ERROR') return ['FAIL', 'The price feed stopped after repeated connection errors.'];
    if (s.state !== 'CONNECTED') return ['WARN', `Price feed ${String(s.state).toLowerCase()} for ${n} instrument(s).`];
    if (!inRegularSession(now, this.calendar)) return ['PASS', `Connected for ${n} instrument(s). Quotes refresh during the session.`];
    const stale = (s.quotes ?? []).filter(q => q.stale).length;
    return stale ? ['WARN', `${stale} of ${n} quote(s) older than 15 seconds.`] : ['PASS', `Connected, all ${n} quote(s) fresh.`];
  }

  async strategyCheck(paper) {
    if (!this.runner || !this.strategies) return ['FAIL', 'Paper automation unavailable without a broker connection.'];
    const assignments = paper?.assignments ?? [];
    if (!assignments.length) return ['FAIL', 'No saved paper assignments. Arm paper automation once on this page to choose strategies and instruments.'];
    const problems = [], seen = new Set();
    for (const a of assignments) {
      const key = a.strategyId + '@' + a.version;
      if (seen.has(key)) continue;
      seen.add(key);
      try {
        const s = await this.strategies.get(a.strategyId, a.version);
        if (s.archived) problems.push(`${s.name} is archived`);
        else if (s.currentVersion !== a.version) problems.push(`${s.name} v${a.version} is no longer the current revision (now v${s.currentVersion})`);
        else if (s.state !== 'PUBLISHED_PAPER') problems.push(`${s.name} v${a.version} is not published for paper trading`);
        else validateStrategy(s.config);
      } catch (e) { problems.push(`strategy for ${a.instrument}: ${reason(e)}`); }
    }
    return problems.length ? ['FAIL', problems.join('; ') + '.'] : ['PASS', `${assignments.length} instrument assignment(s) on current published revisions.`];
  }

  async riskCheck() {
    const r = await this.store.getRisk('owner');
    if (!r) return ['FAIL', 'Set paper risk limits on Portfolio first.'];
    if (!r.maxDailyRealizedLoss) return ['FAIL', 'Set a daily realized loss limit; automated paper trading needs one.'];
    return ['PASS', `Limits set: ${r.maxDailyOrders} orders a day, ${r.maxOpenPositions} open positions, daily realized loss ${rupees(r.maxDailyRealizedLoss)}.`];
  }

  async modeCheck() {
    const a = await this.store.snapshot('owner');
    if (a.halted) return ['FAIL', 'Emergency stop is on. Resume paper entries in Emergency controls first.'];
    if (a.entriesStopped) return ['WARN', 'New paper entries are stopped; exits still run. Resume entries to open new positions.'];
    return ['PASS', 'Paper trading only. Live execution is locked and Start All cannot enable it.'];
  }

  calendarCheck(now) {
    const today = istDate(now), day = this.calendar.day(today);
    if (day.status === 'TRADING') return ['PASS', inRegularSession(now, this.calendar) ? 'Regular NSE session open now.' : 'Regular NSE trading day.'];
    if (day.status === 'UNVERIFIED') return ['FAIL', `${day.description}. Sync the holiday calendar on Market Watch.`];
    const next = this.calendar.nextTradingDay(today);
    const what = day.status === 'HOLIDAY' ? `NSE holiday (${day.description})` : day.status === 'SPECIAL_SESSION' ? `Special session (${day.description}); regular automation does not trade in it` : 'Weekend';
    return ['WARN', `${what}. Automation waits for ${next ? 'the next trading day, ' + next : 'a verified trading day'}.`];
  }

  async reconciliationCheck() {
    try { await this.store.accounting('owner'); return ['PASS', 'Paper ledger matches the recorded fills.']; }
    catch (e) {
      if (/reconciliation/.test(e?.message ?? '')) return ['FAIL', 'Paper ledger reconciliation failed; new entries stay blocked until it is resolved.'];
      throw e;
    }
  }

  async storageCheck() {
    const s = await this.disk(this.diskPath);
    const free = Number(s.bavail) * Number(s.bsize), total = Number(s.blocks) * Number(s.bsize);
    if (!Number.isFinite(free) || !(total > 0)) return ['WARN', 'Free disk space on the Trading Core is unknown.'];
    const text = `${(free / GIB).toFixed(1)} GiB free on the Trading Core (${Math.round(100 * free / total)}%)`;
    if (free < STORAGE_BLOCK_BYTES) return ['FAIL', text + '. Free some space before starting automation.'];
    if (free < STORAGE_MIN_FREE_BYTES || free / total < STORAGE_MIN_FREE_RATIO) return ['WARN', text + ', which is low.'];
    return ['PASS', text + '.'];
  }

  async modelCheck() {
    if (!this.coreModel) return ['SKIP', 'Model scoring is unavailable on this Core.'];
    const m = await this.coreModel.status();
    return m.installed
      ? ['PASS', `Approved model ${m.modelId} installed on Core. Its scores can only block entries of strategies with a model filter.`]
      : ['SKIP', 'No approved model installed on Core. Strategies with a model filter will skip every entry until one is installed.'];
  }

  async complianceCheck() {
    if (!this.compliance) return ['SKIP', 'Applies to live orders only, which are locked.'];
    const c = await this.compliance.status();
    return ['SKIP', c.gate.length ? `Applies to live orders only, which are locked. Before any live use: ${c.gate[0]}` : 'Applies to live orders only, which are locked. The current settings pass the compliance gate.'];
  }

  // ----- State -----------------------------------------------------------------------------------
  async operationStates() {
    const safe = async (fn, fallback) => { try { return await fn(); } catch { return fallback; } };
    const feed = this.market?.snapshot() ?? null;
    const paper = await safe(() => this.runner?.status(), null);
    const pending = this.pendingMatcher?.status() ?? null;
    const news = this.sentimentRunner?.status() ?? null;
    const training = this.candidateRunner?.status() ?? null;
    if (training?.policy) this.candidatePolicy = training.policy;
    const reports = await safe(() => this.reports?.preferences(), null);
    // ready: Start All has what it needs to start this operation (it may still be blocked by a check).
    const row = (id, running, ready, detail) => ({id, label: OPERATION_LABEL[id], running, ready, detail});
    const scan = this.scanner?.config;
    return [
      row('feed', Boolean(feed && FEED_ACTIVE.includes(feed.state)), Boolean(this.market), feed ? `${feed.state}, ${feed.instruments.length} instrument(s)${this.feedOwned ? ', started by Start All' : ''}.` : 'Unavailable without a broker connection.'),
      row('paper', Boolean(paper?.enabled), Boolean(paper?.assignments.length), !paper ? 'Unavailable without a broker connection.' : paper.enabled ? `Armed for ${paper.assignments.length} instrument(s).` : paper.requiresRearm ? 'Needs Start All again after the restart.' : paper.assignments.length ? `Saved for ${paper.assignments.length} instrument(s), not armed.` : 'No saved assignments.'),
      row('pending', Boolean(pending?.enabled), Boolean(pending), !pending ? 'Unavailable without a broker connection.' : pending.enabled ? `Matching ${pending.orderIds.length} order(s).` : 'Not armed. Start All arms matching for every open pending order (up to 20).'),
      row('scanner', Boolean(scan?.enabled), Boolean(scan?.instruments.length), !scan ? 'Unavailable without a broker connection.' : scan.instruments.length ? `${scan.instruments.length} instrument(s) every ${scan.intervalMinutes} minutes.` : 'No scanner instruments saved.'),
      row('news', Boolean(news?.enabled), Boolean(news), !news ? 'Needs the AI server and its FinBERT worker.' : news.enabled ? 'Classifying stored articles every two minutes.' : 'Off.'),
      row('training', Boolean(training?.enabled), Boolean(training && (training.enabled || this.candidatePolicy)), !training ? 'Needs the AI server.' : training.enabled ? `Hourly candidate checks for ${training.policy.instrument}; training waits for the market to close.` : this.candidatePolicy ? 'Off; the last policy is kept for Start All.' : 'Not set up in this session (ML Research).'),
      row('reports', Boolean(reports?.enabled), Boolean(reports), reports ? `${reports.enabled ? 'On' : 'Off'}, at ${reports.reportTime} IST.` : 'Unavailable.'),
    ];
  }

  async status() {
    return {active: this.active, startedAt: this.startedAt, busy: this.busy, checkedAt: this.lastChecks?.checkedAt ?? null, checks: this.lastChecks?.checks ?? null,
      operations: await this.operationStates(), notStarted: NOT_STARTED, lastResult: this.lastResult, confirmation: START_CONFIRMATION, liveExecution: false};
  }

  // ----- Start All / Stop All ----------------------------------------------------------------------
  async startAll({operations, confirmation} = {}) {
    if (confirmation !== START_CONFIRMATION) throw Error('Invalid Start All confirmation');
    if (!Array.isArray(operations) || operations.length < 1 || operations.some(id => !OPERATION_LABEL[id]) || new Set(operations).size !== operations.length) throw Error('Invalid automation selection');
    if (this.busy) throw Error('Invalid operation: automation control is busy');
    this.busy = true;
    try {
      const selected = new Set(operations);
      // Paper execution and pending matching read live quotes, so they bring the price feed with them.
      if (selected.has('paper') || selected.has('pending')) selected.add('feed');
      const checks = await this.checks(), results = [];
      for (const op of OPERATIONS.filter(o => selected.has(o.id))) {
        const blocked = blockers(op, checks);
        if (blocked.length) { results.push({id: op.id, label: op.label, started: false, reason: 'Blocked. ' + blocked.join(' ')}); continue; }
        try { results.push({id: op.id, label: op.label, started: true, detail: await this.start(op.id, selected)}); }
        catch (e) { results.push({id: op.id, label: op.label, started: false, reason: reason(e)}); }
      }
      const started = results.filter(r => r.started).length;
      if (started) {
        this.active = true; this.startedAt = this.clock();
        await this.event?.('AUTOMATION_STARTED', `Start All: ${started} of ${results.length} operation(s) running. Paper only.`, 'automation-start:' + randomUUID()).catch(() => {});
      }
      this.lastResult = {kind: 'START', at: this.clock(), results};
      return {...await this.status(), results};
    } finally { this.busy = false; }
  }

  async start(id, selected) {
    if (id === 'feed') return this.startFeed(selected);
    if (id === 'paper') {
      const st = await this.runner.status();
      if (st.enabled) return 'Already armed.';
      if (st.requiresRearm) await this.runner.disarm();
      const s = await this.runner.arm({assignments: st.assignments, confirmation: 'ENABLE_PAPER_ONLY'});
      return `Armed for ${s.assignments.length} instrument(s), paper only.`;
    }
    if (id === 'pending') {
      if (!this.pendingMatcher) throw Error('Invalid operation: pending matching needs a broker connection');
      const st = this.pendingMatcher.status();
      if (st.enabled) return `Already matching ${st.orderIds.length} order(s).`;
      const open = await this.openPending();
      if (!open.length) throw Error('Invalid operation: no open pending paper orders');
      if (open.length > 20) throw Error('Invalid operation: more than 20 open pending orders; choose up to 20 on Paper orders');
      await this.waitForFeed(open.map(o => o.instrument));
      await this.pendingMatcher.arm({orderIds: open.map(o => o.id), confirmation: 'ENABLE_PENDING_PAPER_ONLY'});
      return `Matching ${open.length} open pending order(s).`;
    }
    if (id === 'scanner') {
      if (!this.scanner) throw Error('Invalid operation: the scanner needs a broker connection');
      const c = this.scanner.config;
      if (c.enabled) return 'Already on.';
      if (!c.instruments.length) throw Error('Invalid operation: add scanner instruments on Scanner first');
      this.scanner.configure({...c, enabled: true});
      return `Scanning ${c.instruments.length} instrument(s) every ${c.intervalMinutes} minutes during the session.`;
    }
    if (id === 'news') {
      if (!this.sentimentRunner) throw Error('Invalid operation: the FinBERT worker needs the AI server');
      if (this.sentimentRunner.status().enabled) return 'Already on.';
      await this.sentimentRunner.enable('ENABLE_PRIVATE_SENTIMENT');
      return 'Stored articles are classified by FinBERT on your AI server.';
    }
    if (id === 'training') {
      if (!this.candidateRunner) throw Error('Invalid operation: background training needs the AI server');
      const st = this.candidateRunner.status();
      if (st.enabled) return 'Already armed.';
      if (!this.candidatePolicy) throw Error('Invalid operation: set up continuous candidate research on ML Research first; it is needed again after a restart');
      this.candidateRunner.arm({...this.candidatePolicy, confirmation: 'AUTHORIZE_CANDIDATE_RETRAINING'});
      return 'Hourly candidate checks armed; training waits for the market to close.';
    }
    if (id === 'reports') {
      const p = await this.reports.preferences();
      if (p.enabled) return `Already on at ${p.reportTime} IST.`;
      await this.reports.configure({enabled: true, reportTime: p.reportTime});
      return `Daily report at ${p.reportTime} IST.`;
    }
    throw Error('Invalid automation selection');
  }

  async openPending() {
    return (await this.store.listPending('owner')).filter(o => OPEN_PENDING.includes(o.state));
  }

  async feedInstruments(selected) {
    const want = new Set();
    if (selected.has('paper')) for (const i of (await this.runner?.status())?.instruments ?? []) want.add(i);
    if (selected.has('pending')) for (const o of await this.openPending()) want.add(o.instrument);
    return want;
  }

  async startFeed(selected) {
    if (!this.market) throw Error('Invalid operation: the price feed needs a broker connection');
    const s = this.market.snapshot(), running = FEED_ACTIVE.includes(s.state);
    const want = await this.feedInstruments(selected);
    if (!want.size) throw Error('Invalid operation: nothing to watch yet; save paper assignments or open a pending order first');
    if (running && [...want].every(i => s.instruments.includes(i))) return `Already running for ${s.instruments.length} instrument(s).`;
    // Keep what is already being watched, for example from Market Watch.
    const keys = [...new Set([...(running ? s.instruments : []), ...want])];
    if (keys.length > 100) throw Error('Invalid operation: more than 100 instruments to watch');
    this.market.start(keys);
    this.feedOwned = true;
    return `Started for ${keys.length} instrument(s).`;
  }

  async waitForFeed(instruments) {
    for (let waited = 0; ; waited += 500) {
      const s = this.market.snapshot();
      if (s.state === 'CONNECTED' && instruments.every(i => s.instruments.includes(i))) return;
      if (['STOPPED', 'ERROR', 'AUTH_REQUIRED'].includes(s.state) || waited >= this.feedWaitMs) throw Error('Invalid operation: the price feed has not connected for the pending order instruments yet; try again in a minute');
      await this.sleep(500);
    }
  }

  async stopAll() {
    if (this.busy) throw Error('Invalid operation: automation control is busy');
    this.busy = true;
    try {
      const results = [];
      const step = async (id, fn) => {
        try { results.push({id, label: OPERATION_LABEL[id], stopped: true, detail: await fn()}); }
        catch (e) { results.push({id, label: OPERATION_LABEL[id], stopped: false, reason: reason(e)}); }
      };
      await step('paper', async () => { if (!this.runner) return 'Not available.'; await this.runner.disarm(); return 'Disarmed. Saved assignments are kept for the next start.'; });
      await step('pending', async () => { if (!this.pendingMatcher) return 'Not available.'; await this.pendingMatcher.disarm(); return 'Disarmed. Pending orders stay open.'; });
      await step('scanner', async () => { if (!this.scanner) return 'Not available.'; if (this.scanner.config.enabled) this.scanner.configure({...this.scanner.config, enabled: false}); return 'Off. Saved instruments are kept.'; });
      await step('news', async () => { if (!this.sentimentRunner) return 'Not available.'; this.sentimentRunner.disable(); return 'Off.'; });
      await step('training', async () => {
        if (!this.candidateRunner) return 'Not available.';
        const policy = this.candidateRunner.status().policy;
        if (policy) this.candidatePolicy = policy;
        this.candidateRunner.disable();
        return 'Off. The last policy is kept for the next start.';
      });
      await step('feed', async () => {
        if (!this.market || !this.feedOwned) return 'Left as it is: Start All did not start it.';
        this.market.stop(); this.feedOwned = false;
        return 'Stopped.';
      });
      this.active = false; this.startedAt = null;
      await this.event?.('AUTOMATION_STOPPED', 'Stop All: paper automation stopped.', 'automation-stop:' + randomUUID()).catch(() => {});
      this.lastResult = {kind: 'STOP', at: this.clock(), results};
      return {...await this.status(), results};
    } finally { this.busy = false; }
  }

  // The emergency stop turns everything off by its own route; keep this view in step.
  reset() { this.active = false; this.startedAt = null; this.feedOwned = false; }
}
