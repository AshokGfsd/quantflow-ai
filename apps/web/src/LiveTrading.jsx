import React, {useEffect, useState} from 'react';
import ComplianceSettings from './ComplianceSettings.jsx';

const BADGE = {PASS: ['Done', 'ready'], FAIL: ['Missing', 'missing'], NOT_AVAILABLE: ['Not available yet', 'unavailable']};
const LINKS = {totp: 'Settings', broker: 'Connections', account: 'Portfolio', risk: 'Risk & Research', 'paper-days': 'Trade Journal', 'paper-trades': 'Trade Journal', 'paper-pnl': 'Trade Journal'};

// Live trading status: locked, with the checklist that stands between paper and real money.
export default function LiveTrading({api, onNavigate}) {
  const [r, setR] = useState(null), [error, setError] = useState('');
  async function load() { try { setR(await api('live/readiness')); setError(''); } catch (e) { setError(e.message); } }
  useEffect(() => { void load(); }, []);
  return <>
    <section className="live-lock" aria-labelledby="live-heading">
      <h2 id="live-heading">Live trading is locked</h2>
      <p>This installation trades on paper only and cannot send a real order: live order placement has not been built. The checklist shows what has to be true before going live could even be considered. Passing it does not unlock anything by itself.</p>
      {error && <p className="alert" role="alert">{error}</p>}
      {r && <div className="mini-metrics">
        <div><small>Mode</small><strong>{r.mode === 'LOCKED' ? 'Locked (paper only)' : r.mode}</strong></div>
        <div><small>Checks done</small><strong>{r.passed} of {r.total}</strong></div>
        <div><small>Checked</small><strong>{new Date(r.checkedAt).toLocaleTimeString('en-IN', {timeZone: 'Asia/Kolkata'})} IST</strong></div>
      </div>}
      <button className="secondary" onClick={() => void load()}>Check again</button>
    </section>
    {r && <section aria-labelledby="live-checklist"><h2 id="live-checklist">Readiness checklist</h2>
      <ol className="readiness-list">{r.checks.map(c => <li key={c.id} className={'readiness-' + BADGE[c.state][1]}>
        <div><strong>{c.label}</strong><span className="state-chip">{BADGE[c.state][0]}</span></div>
        <p>{c.detail}</p>
        {c.state === 'FAIL' && LINKS[c.id] && onNavigate && <button className="secondary" onClick={() => onNavigate(LINKS[c.id])}>Open {LINKS[c.id]}</button>}
      </li>)}</ol>
      <p>Thresholds: at least {r.thresholds.paperDays} days with paper fills and {r.thresholds.closedTrades} closed paper trades. Emergency stop, exits and every paper risk control stay available on Automation and Paper orders.</p>
    </section>}
    <ComplianceSettings api={api} onChanged={() => void load()}/>
  </>;
}
