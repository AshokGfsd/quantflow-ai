import React, {useEffect, useState} from 'react';

const CONFIRM = {
  STOP_ENTRIES: 'STOP_NEW_PAPER_ENTRIES',
  RESUME_ENTRIES: 'RESUME_NEW_PAPER_ENTRIES',
  PAUSE_STRATEGIES: 'PAUSE_PAPER_AUTOMATION',
  CANCEL_PENDING: 'CANCEL_ALL_PENDING_PAPER_ORDERS',
  CLOSE_SELECTED: 'CLOSE_SELECTED_PAPER_POSITIONS',
  EXIT_ALL: 'EXIT_ALL_PAPER_POSITIONS'
};

export default function EmergencyControls({api}) {
  const [account, setAccount] = useState(null), [selected, setSelected] = useState([]), [consent, setConsent] = useState(false);
  const [result, setResult] = useState(null), [error, setError] = useState(''), [busy, setBusy] = useState(false);

  async function load() { try { setAccount(await api('paper/account')); } catch { setAccount(null); } }
  useEffect(() => { void load(); }, []);

  async function act(action) {
    setBusy(true); setError(''); setResult(null);
    try {
      const body = {action, confirmation: CONFIRM[action], ...(action === 'CLOSE_SELECTED' ? {instruments: selected} : {})};
      setResult(await api('paper/emergency', body));
      setSelected([]); setConsent(false); await load();
    } catch (e) { setError(e.message); } finally { setBusy(false); }
  }

  const positions = account?.positions ?? [];
  return <section className="emergency-panel" aria-labelledby="emergency-heading">
    <h2 id="emergency-heading">Emergency controls</h2>
    <p>Each action does only what it says. Stopping entries or pausing strategies never sells anything. Exits sell whole paper positions at the fresh observed price; any position without a fresh quote is listed as not closed.</p>
    {error && <p role="alert" className="alert">{error}</p>}
    {account && <p>New entries: <strong>{account.entriesStopped ? 'Stopped' : 'Allowed'}</strong> · Paper execution: <strong>{account.halted ? 'Paused' : 'Enabled'}</strong></p>}
    <div className="action-row">
      {account?.entriesStopped
        ? <button className="secondary" disabled={busy || !account} onClick={() => act('RESUME_ENTRIES')}>Resume new entries</button>
        : <button className="danger" disabled={busy || !account} onClick={() => act('STOP_ENTRIES')}>Stop new entries</button>}
      <button className="danger" disabled={busy} onClick={() => act('PAUSE_STRATEGIES')}>Pause all strategies</button>
      <button className="danger" disabled={busy || !account} onClick={() => act('CANCEL_PENDING')}>Cancel pending orders</button>
    </div>
    {positions.length > 0 && <fieldset className="cost-model">
      <legend>Close paper positions</legend>
      {positions.map(p => <label key={p.instrument}><input type="checkbox" checked={selected.includes(p.instrument)} onChange={e => setSelected(e.target.checked ? [...selected, p.instrument] : selected.filter(x => x !== p.instrument))}/>{p.instrument} · {p.quantity}</label>)}
      <label><input type="checkbox" checked={consent} onChange={e => setConsent(e.target.checked)}/>I want these simulated positions sold now at the observed price.</label>
      <div className="action-row">
        <button className="danger" disabled={busy || !consent || !selected.length} onClick={() => act('CLOSE_SELECTED')}>Close selected positions</button>
        <button className="danger" disabled={busy || !consent} onClick={() => act('EXIT_ALL')}>Exit all positions</button>
      </div>
    </fieldset>}
    {result && <div role="status">
      <h3>{result.action.replaceAll('_', ' ').toLowerCase()}: {result.completed.length} done{result.failed.length ? `, ${result.failed.length} not completed` : ''}</h3>
      {result.completed.length > 0 && <ul>{result.completed.map(c => <li key={c}>{c}</li>)}</ul>}
      {result.failed.length > 0 && <><p role="alert" className="alert">Not completed:</p><ul>{result.failed.map(f => <li key={f.item}>{f.instrument}: {f.reason}</li>)}</ul></>}
    </div>}
  </section>;
}
