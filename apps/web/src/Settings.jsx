import React, {useEffect, useState} from 'react';
import {ThemePicker} from './TerminalShell.jsx';
import PaperCostModel from './PaperCostModel.jsx';
import AuditViews from './AuditViews.jsx';

const rupees = v => { try { const n = BigInt(v), a = n < 0n ? -n : n; return (n < 0n ? '-' : '') + '₹' + (a / 100n).toLocaleString('en-IN') + '.' + String(a % 100n).padStart(2, '0'); } catch { return '—'; } };
// Label and kind for each paper risk setting; money values are stored in paise.
export const RISK_FIELDS = [
  ['maxDailyOrders', 'Orders per day', 'count'], ['maxOpenPositions', 'Open positions', 'count'], ['maxGrossCost', 'Gross open cost', 'money'],
  ['maxDailyBuyValue', 'Buy value per day', 'money'], ['maxDailyRealizedLoss', 'Realized loss per day', 'money'], ['maxDailyMarkedLoss', 'Marked loss per day', 'money'],
  ['maxInstrumentCost', 'Cost in one instrument', 'money'], ['maxOpenUnrealizedLoss', 'Open unrealized loss', 'money'], ['maxRiskPerTrade', 'Risk per trade', 'money'],
  ['maxOrdersPerMinute', 'Orders per minute', 'count'], ['maxPriceDeviationBps', 'Price deviation from last trade', 'bps'], ['maxConsecutiveLosses', 'Consecutive losing trades per day', 'count'],
];
export function riskValue(v, kind) {
  if (v === null || v === undefined) return 'Not set';
  return kind === 'money' ? rupees(v) : kind === 'bps' ? `${v} bps (${(Number(v) / 100).toFixed(2)}%)` : String(v);
}

// One place for preferences and a summary of how the account is configured, with links to where each is changed.
export default function Settings({api, theme, onTheme, account, onNavigate}) {
  const [health, setHealth] = useState(null), [risk, setRisk] = useState(undefined), [telegram, setTelegram] = useState(null), [cluster, setCluster] = useState(null);
  useEffect(() => {
    let alive = true;
    const set = (fn, path) => api(path).then(v => alive && fn(v)).catch(() => alive && fn(false));
    set(setHealth, 'health'); set(setTelegram, 'automation/telegram'); set(setCluster, 'cluster');
    if (account) set(v => setRisk(v ? v.limits : false), 'paper/risk');
    return () => { alive = false; };
  }, [account]);
  const go = tab => onNavigate && <button className="secondary" onClick={() => onNavigate(tab)}>Open {tab}</button>;
  return <>
    <section aria-labelledby="settings-appearance"><h2 id="settings-appearance">Appearance</h2>
      <p>Saved in this browser only.</p>
      <ThemePicker theme={theme} onTheme={onTheme}/>
    </section>
    <section aria-labelledby="settings-account"><h2 id="settings-account">Paper account</h2>
      {!account ? <><p>No virtual account yet.</p>{go('Portfolio')}</> : <div className="table-scroll"><table aria-label="Paper account settings"><tbody>
        <tr><td>Initial virtual capital</td><td>{rupees(account.initialCash)}</td></tr>
        <tr><td>Execution</td><td>{account.halted ? 'Paused' : 'Enabled'}</td></tr>
        <tr><td>Mode</td><td>Paper only. Real-money orders are unavailable.</td></tr>
      </tbody></table></div>}
    </section>
    {account && <section aria-labelledby="settings-risk"><h2 id="settings-risk">Risk limits</h2>
      {risk === undefined ? <p>Loading…</p> : risk === false ? <p>Risk limits could not be loaded.</p> : risk === null ? <p>No risk limits saved yet.</p> : <div className="table-scroll"><table aria-label="Risk limits"><tbody>
        {RISK_FIELDS.map(([k, label, kind]) => <tr key={k}><td>{label}</td><td>{riskValue(risk?.[k], kind)}</td></tr>)}
      </tbody></table></div>}
      <p>Limits apply to every paper order, manual or automatic. Change them in Risk &amp; Research.</p>{go('Risk & Research')}
    </section>}
    {account && <PaperCostModel api={api}/>}
    <section aria-labelledby="settings-notifications"><h2 id="settings-notifications">Notifications</h2>
      {telegram === null ? <p>Loading…</p> : telegram?.configured ? <p>Telegram is configured. Delivered: {telegram.counts?.SENT ?? 0}, failed: {telegram.counts?.FAILED ?? 0}. Failed messages are not retried automatically.</p>
        : <p>Telegram is not configured. Set <code>QF_TELEGRAM_TOKEN</code> and <code>QF_TELEGRAM_CHAT_ID</code> in the Core's <code>runtime/core/config.env</code>, then restart Core. Events still appear under Automation.</p>}
      {go('Automation')}
    </section>
    <section aria-labelledby="settings-security"><h2 id="settings-security">Sign-in and security</h2>
      <div className="table-scroll"><table aria-label="Security settings"><tbody>
        <tr><td>Authenticator code at sign-in</td><td>{health === null ? '…' : health?.totpRequired ? 'Required' : 'Not required'}</td></tr>
        <tr><td>Password</td><td>Set at install as a hash (<code>QF_PASSWORD_HASH</code>); change it on the Core server and restart.</td></tr>
        <tr><td>Session</td><td>Ends when you sign out or it expires; signing in again does not change paper state.</td></tr>
      </tbody></table></div>
      {!health?.totpRequired && health && <p role="note">Turn on authenticator codes by setting <code>QF_TOTP_SECRET</code> on Core. Recommended before any public exposure.</p>}
    </section>
    <AuditViews api={api}/>
    <section aria-labelledby="settings-about"><h2 id="settings-about">About this installation</h2>
      <div className="table-scroll"><table aria-label="Installation"><tbody>
        <tr><td>Trading Core version</td><td>{cluster?.core?.version?.coreCommit ? (cluster.core.version.coreCommit === 'unknown' ? 'Unknown build' : cluster.core.version.coreCommit.slice(0, 12)) : '—'}</td></tr>
        <tr><td>AI server</td><td>{cluster ? (cluster.ai.state === 'NOT_CONFIGURED' ? 'Not configured' : cluster.ai.status?.version?.gatewayCommit ? `${cluster.ai.state.toLowerCase().replace('_', ' ')} · ${cluster.ai.status.version.gatewayCommit.slice(0, 12)}` : cluster.ai.state.toLowerCase()) : '—'}</td></tr>
        <tr><td>Live trading</td><td>{health?.liveExecution ? 'Enabled' : 'Locked'}</td></tr>
      </tbody></table></div>
      {go('Cluster')}
    </section>
  </>;
}
