import {randomUUID} from 'node:crypto';
import {terminal} from '../paper-store/pending.mjs';

// Owner emergency actions. Each does only what it names, and reports every item it could not
// complete. Nothing here touches a live broker: these are paper-ledger actions.
export const EMERGENCY_ACTIONS = Object.freeze({
  STOP_ENTRIES: 'STOP_NEW_PAPER_ENTRIES',
  RESUME_ENTRIES: 'RESUME_NEW_PAPER_ENTRIES',
  PAUSE_STRATEGIES: 'PAUSE_PAPER_AUTOMATION',
  CANCEL_PENDING: 'CANCEL_ALL_PENDING_PAPER_ORDERS',
  CLOSE_SELECTED: 'CLOSE_SELECTED_PAPER_POSITIONS',
  EXIT_ALL: 'EXIT_ALL_PAPER_POSITIONS'
});

const QUOTE_MAX_AGE_MS = 15000;

export class EmergencyControl {
  constructor({store, runner, pendingMatcher, market, event, clock = Date.now, account = 'owner'}) {
    Object.assign(this, {store, runner, pendingMatcher, market, event, clock, account});
    this.busy = false;
  }

  validate(input) {
    if (!input || typeof input !== 'object' || Array.isArray(input)) throw Error('Invalid emergency request');
    const keys = Object.keys(input).sort().join(',');
    const {action, confirmation, instruments} = input;
    if (!Object.hasOwn(EMERGENCY_ACTIONS, action) || confirmation !== EMERGENCY_ACTIONS[action]) throw Error('Invalid emergency action or confirmation');
    if (action === 'CLOSE_SELECTED') {
      if (keys !== 'action,confirmation,instruments' || !Array.isArray(instruments) || instruments.length < 1 || instruments.length > 50 || new Set(instruments).size !== instruments.length || instruments.some(i => typeof i !== 'string' || !/^[A-Za-z0-9_.:|-]{1,128}$/.test(i))) throw Error('Invalid emergency instrument selection');
    } else if (keys !== 'action,confirmation') throw Error('Invalid emergency request fields');
    return {action, instruments: instruments ?? null};
  }

  async run(input) {
    const {action, instruments} = this.validate(input);
    if (this.busy) throw Error('Invalid operation: another emergency action is running');
    this.busy = true;
    try {
      const result = await this[action](instruments);
      return {action, ...result, mode: 'PAPER', liveExecution: false, at: new Date(this.clock()).toISOString()};
    } finally { this.busy = false; }
  }

  async note(kind, message) { await this.event?.(kind, message, kind.toLowerCase() + ':' + randomUUID()).catch(() => {}); }

  async STOP_ENTRIES() {
    await this.store.setEntriesStopped(this.account, true);
    await this.note('ENTRIES_STOPPED', 'New paper entries stopped by the owner. Exits, cancellations and open positions are unchanged.');
    return {completed: ['New paper buys are blocked'], failed: []};
  }

  async RESUME_ENTRIES() {
    await this.store.setEntriesStopped(this.account, false);
    await this.note('ENTRIES_RESUMED', 'New paper entries resumed by the owner. Automated strategies stay paused until re-armed.');
    return {completed: ['New paper buys are allowed again'], failed: []};
  }

  async PAUSE_STRATEGIES() {
    await this.pendingMatcher?.disarm();
    await this.runner?.disarm();
    await this.note('STRATEGIES_PAUSED', 'Automated paper strategies and pending matching paused by the owner. Open positions and pending orders are unchanged.');
    return {completed: ['Automated strategies disarmed', 'Automatic pending matching disarmed'], failed: []};
  }

  async CANCEL_PENDING() {
    await this.pendingMatcher?.disarm();
    const orders = (await this.store.listPending(this.account)).filter(o => !terminal(o.state));
    const completed = [], failed = [];
    for (const o of orders) {
      try { await this.store.cancelPending(this.account, o.id); completed.push(`Cancelled pending ${o.side} ${o.instrument}`); }
      catch (e) { failed.push({item: o.id, instrument: o.instrument, reason: /^Invalid /.test(e.message) ? e.message : 'Cancellation not confirmed; check the order'}); }
    }
    await this.note('PENDING_CANCELLED', `Owner cancelled ${completed.length} pending paper order(s); ${failed.length} not cancelled.`);
    return {completed, failed};
  }

  // Simulated sell of the whole position at the fresh observed price. A position with no fresh
  // quote, or an account whose paper execution is paused, is reported, never sold blind.
  async exit(selected) {
    const account = await this.store.snapshot(this.account);
    const held = account.positions.filter(p => BigInt(p.quantity) > 0n && (!selected || selected.includes(p.instrument)));
    const completed = [], failed = [];
    for (const i of selected ?? []) if (!held.some(p => p.instrument === i)) failed.push({item: i, instrument: i, reason: 'No open paper position'});
    if (account.halted) {
      for (const p of held) failed.push({item: p.instrument, instrument: p.instrument, reason: 'Paper execution is paused; resume it to exit'});
      return {completed, failed};
    }
    // Stop automation first so it cannot re-enter what is being closed.
    await this.pendingMatcher?.disarm();
    await this.runner?.disarm();
    const now = this.clock(), feed = this.market?.snapshot();
    for (const p of held) {
      const q = feed?.state === 'CONNECTED' ? feed.quotes.find(x => x.instrument === p.instrument) : null;
      if (!q || q.stale || typeof q.pricePaise !== 'string' || !/^[1-9][0-9]{0,9}$/.test(q.pricePaise) || !Number.isSafeInteger(q.lastTradeAt) || now - q.lastTradeAt > QUOTE_MAX_AGE_MS || q.lastTradeAt > now) {
        failed.push({item: p.instrument, instrument: p.instrument, reason: 'No fresh observed quote; subscribe it in Market Watch or close it manually'});
        continue;
      }
      try {
        const fill = await this.store.execute(this.account, {id: 'exit-' + randomUUID(), instrument: p.instrument, side: 'SELL', quantity: BigInt(p.quantity), feeBps: 0, mode: 'PAPER'}, {instrument: p.instrument, price: BigInt(q.pricePaise), timestampMs: q.lastTradeAt});
        completed.push(`Sold ${p.quantity} ${p.instrument} at ${q.pricePaise} paise (order ${fill.orderId})`);
      } catch (e) {
        failed.push({item: p.instrument, instrument: p.instrument, reason: /^(Invalid |Insufficient |Paper execution paused)/.test(e.message) ? e.message : 'Exit not confirmed; check the paper ledger before retrying'});
      }
    }
    await this.note('POSITIONS_CLOSED', `Owner exit: ${completed.length} paper position(s) closed, ${failed.length} not closed.`);
    return {completed, failed};
  }

  CLOSE_SELECTED(instruments) { return this.exit(instruments); }
  EXIT_ALL() { return this.exit(null); }
}
