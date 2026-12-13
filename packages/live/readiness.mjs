// Pre-live readiness: what must be true before real-money trading could even be considered.
// Live order placement does not exist in this codebase, so the result is always LOCKED; the checks show the path.
const IST = 19_800_000, DAY = 86_400_000;
export const DEFAULT_THRESHOLDS = Object.freeze({paperDays: 20, closedTrades: 30});

export function trackRecord(fills, accounting) {
  const days = new Set(fills.map(f => Math.floor((Number(f.executedAtMs) + IST) / DAY)));
  return {paperDays: days.size, closedTrades: fills.filter(f => f.side === 'SELL').length, realizedPnlPaise: accounting?.realizedPnlPaise ?? null, fills: fills.length};
}

export async function liveReadiness({totpRequired, broker, store, compliance = null, thresholds = DEFAULT_THRESHOLDS, clock = Date.now}) {
  const checks = [], add = (id, label, state, detail) => checks.push({id, label, state, detail});
  add('totp', 'Authenticator code required at sign-in', totpRequired ? 'PASS' : 'FAIL', totpRequired ? 'QF_TOTP_SECRET is set.' : 'Set QF_TOTP_SECRET on Core.');
  const brokers = broker ? await broker.status().catch(() => []) : [];
  const upstox = brokers.find(b => b.provider === 'upstox');
  add('broker', 'Upstox authorized', upstox?.authorized ? 'PASS' : 'FAIL', upstox?.authorized ? `Authorized until ${upstox.expiresAt}.` : broker ? 'Authorize Upstox in Connections.' : 'Broker encryption key not configured on Core.');
  let account = null;
  try { account = await store.snapshot('owner'); } catch { /* no account */ }
  if (!account) {
    add('account', 'Paper account', 'FAIL', 'Create the virtual account and trade on paper first.');
  } else {
    const limits = await store.getRisk('owner').catch(() => null);
    const missing = !limits ? ['all limits'] : [['daily loss (realized or marked)', limits.maxDailyRealizedLoss ?? limits.maxDailyMarkedLoss], ['risk per trade', limits.maxRiskPerTrade], ['consecutive-loss circuit breaker', limits.maxConsecutiveLosses], ['order rate', limits.maxOrdersPerMinute]].filter(([, v]) => v === null || v === undefined).map(([n]) => n);
    add('risk', 'Protective risk limits set', missing.length ? 'FAIL' : 'PASS', missing.length ? 'Set ' + missing.join(', ') + ' in Risk & Research.' : 'Daily loss, risk per trade, circuit breaker and order rate limits are set.');
    const t = trackRecord(await store.history('owner', {all: true}), await store.accounting('owner'));
    add('paper-days', `At least ${thresholds.paperDays} days of paper trading`, t.paperDays >= thresholds.paperDays ? 'PASS' : 'FAIL', `${t.paperDays} day(s) with paper fills.`);
    add('paper-trades', `At least ${thresholds.closedTrades} closed paper trades`, t.closedTrades >= thresholds.closedTrades ? 'PASS' : 'FAIL', `${t.closedTrades} closed (sell) fill(s).`);
    const pnl = t.realizedPnlPaise === null ? null : BigInt(t.realizedPnlPaise);
    add('paper-pnl', 'Paper results not negative after charges', pnl === null ? 'FAIL' : pnl >= 0n ? 'PASS' : 'FAIL', pnl === null ? 'No realized result yet.' : `Realized paper P&L ${pnl >= 0n ? '' : '-'}₹${(Number(pnl < 0n ? -pnl : pnl) / 100).toLocaleString('en-IN', {minimumFractionDigits: 2})}.`);
  }
  const c = compliance ? await compliance.status().catch(() => null) : null;
  if (!c) {
    add('static-ip', 'Static IP matches the registered one', 'FAIL', 'Compliance settings unavailable (database not configured).');
    add('compliance', 'Compliance settings reviewed', 'FAIL', 'Compliance settings unavailable (database not configured).');
  } else {
    const ipReasons = c.gate.filter(r => /static IP|IP check|public IP/i.test(r));
    add('static-ip', 'Static IP matches the registered one', ipReasons.length ? 'FAIL' : 'PASS', ipReasons.length ? ipReasons.join(' ') : `This server's public IP ${c.staticIp.observedIp} is registered.`);
    add('compliance', 'Compliance settings reviewed', c.reviewed ? 'PASS' : 'FAIL', c.reviewed ? `Revision ${c.revision} reviewed; at most ${c.settings.maxOrdersPerSecond} order actions per second, limit orders only.` : 'Review the compliance settings on the Live Trading page.');
  }
  add('live-adapter', 'Live order placement built and tested', 'FAIL', 'Not built. This installation cannot send a real order; that needs your explicit decision, broker sandbox testing and a static IP.');
  return {mode: 'LOCKED', liveExecution: false, checkedAt: clock(), passed: checks.filter(c => c.state === 'PASS').length, total: checks.length, checks, thresholds, executionAllowed: false};
}
