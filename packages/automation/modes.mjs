// The installation's operating mode, resolved from live state. Real-money modes are reserved: live order
// placement does not exist, so the resolver can never return them.
import {nseCalendar, istDate} from '../market-data/calendar.mjs';

export const MODES = Object.freeze({
  EMERGENCY_STOP: 'Paper execution paused by the owner',
  DEGRADED: 'Paper automation is armed but something it needs is missing',
  PAPER_RUNNING: 'Paper automation armed',
  BACKTESTING: 'A historical backtest is running',
  PAPER_IDLE: 'Paper mode, no automation armed',
  LIVE_PENDING_AUTHORIZATION: 'Reserved: live trading is not built',
  LIVE_ARMED: 'Reserved: live trading is not built',
  LIVE_RUNNING: 'Reserved: live trading is not built',
});
export const RESERVED_MODES = Object.freeze(['LIVE_PENDING_AUTHORIZATION', 'LIVE_ARMED', 'LIVE_RUNNING']);

// Regular NSE session on a trading day, 09:15–15:30 IST.
export function inRegularSession(now, calendar = nseCalendar) {
  const local = new Date(now + 19_800_000), minutes = local.getUTCHours() * 60 + local.getUTCMinutes();
  return minutes >= 555 && minutes < 930 && calendar.isTradingDay(istDate(now));
}

export function resolveMode({halted = false, paperArmed = false, backtesting = false, databaseOk = true, brokerAuthorized = false, feedState = 'STOPPED', inSession = false}) {
  if (!databaseOk) return {mode: 'DEGRADED', reasons: ['Database unavailable']};
  if (halted) return {mode: 'EMERGENCY_STOP', reasons: ['Paper execution is paused']};
  if (paperArmed) {
    const reasons = [];
    if (!brokerAuthorized) reasons.push('Upstox authorization missing or expired');
    if (inSession && feedState !== 'CONNECTED') reasons.push(`Market feed ${String(feedState).toLowerCase()} during the session`);
    return reasons.length ? {mode: 'DEGRADED', reasons} : {mode: 'PAPER_RUNNING', reasons: []};
  }
  if (backtesting) return {mode: 'BACKTESTING', reasons: []};
  return {mode: 'PAPER_IDLE', reasons: []};
}

export async function currentMode({store, runner, broker, market, backtesting = () => false, clock = Date.now, calendar = nseCalendar}) {
  const now = clock();
  let account = null, databaseOk = true;
  try { account = await store.snapshot('owner'); } catch (e) { if (!/Unknown paper account/.test(e.message)) databaseOk = false; }
  const paper = runner ? await runner.status().catch(() => null) : null;
  const brokers = broker ? await broker.status().catch(() => []) : [];
  const r = resolveMode({halted: Boolean(account?.halted), paperArmed: Boolean(paper?.enabled), backtesting: backtesting(), databaseOk,
    brokerAuthorized: brokers.some(b => b.provider === 'upstox' && (b.dataAuthorized ?? b.authorized)), feedState: market?.snapshot?.().state ?? 'UNAVAILABLE', inSession: inRegularSession(now, calendar)});
  return {...r, label: MODES[r.mode], liveExecution: false, checkedAt: now};
}
