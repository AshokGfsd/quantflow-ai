import {InstrumentKeyListPicker} from './InstrumentPicker.jsx';
import React, {useEffect, useRef, useState} from 'react';

const rupees = p => p === null || p === undefined ? '—' : '₹' + (Number(p) / 100).toLocaleString('en-IN', {minimumFractionDigits: 2, maximumFractionDigits: 2});
const pct = v => typeof v === 'number' ? (v >= 0 ? '+' : '−') + Math.abs(v * 100).toFixed(2) + '%' : '—';
const ist = t => t ? new Date(t).toLocaleString('en-IN', {timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short'}) + ' IST' : '—';
const regimeText = r => r ? r.trend.replace('_', ' ').toLowerCase() + (r.volatility ? ', ' + r.volatility.toLowerCase() + ' vol' : '') : 'warming up';

// Ranks a basket of NSE equities on closed 5-minute candles. Read-only: it never places orders.
export default function Scanner({api, onChart}) {
  const [state, setState] = useState(null), [watchlists, setWatchlists] = useState([]), [draft, setDraft] = useState(null);
  const [open, setOpen] = useState(''), [error, setError] = useState(''), [busy, setBusy] = useState(false);
  const timer = useRef(null);

  async function refresh() { const s = await api('scanner'); setState(s); setDraft(d => d ?? {instruments: s.config.instruments.join('\n'), intervalMinutes: s.config.intervalMinutes, enabled: s.config.enabled}); return s; }
  async function run(fn) { setBusy(true); setError(''); try { await fn(); } catch (e) { setError(e.message); } finally { setBusy(false); } }
  useEffect(() => { void run(refresh); api('market/watchlists').then(setWatchlists).catch(() => {}); return () => clearTimeout(timer.current); }, []);
  // Poll quickly while a scan runs, slowly otherwise so scheduled results appear.
  useEffect(() => {
    clearTimeout(timer.current);
    if (state) timer.current = setTimeout(() => { void refresh().catch(() => {}); }, state.running ? 2000 : 30000);
  }, [state]);

  function save(e) {
    e.preventDefault();
    const instruments = draft.instruments.split(/[\s,]+/).map(s => s.trim().toUpperCase()).filter(Boolean);
    void run(async () => { setState(await api('scanner/config', {instruments: [...new Set(instruments)], intervalMinutes: Number(draft.intervalMinutes), enabled: draft.enabled})); });
  }

  if (!state) return <section><h2>Scanner</h2>{error ? <p className="alert" role="alert">{error}</p> : <p>Loading scanner…</p>}</section>;
  return <>
    <section className="scanner-settings">
      <h2>Scanner settings</h2>
      <p>Ranks up to 25 NSE equities on closed 5-minute candles from Upstox history (the last 7 days plus today). Scheduled scans run on weekdays from 09:20 to 15:30 IST. To stay clear of paper automation, the scanner only calls Upstox between seconds 25 and 55 of each minute, so a scan of 25 instruments takes a few minutes. Settings reset when the Trading Core restarts.</p>
      {error && <p className="alert" role="alert">{error}</p>}
      {draft && <form className="terminal-form" onSubmit={save}>
        <InstrumentKeyListPicker api={api} label="Add a stock to the scan" keys={draft.instruments.split(/[\s,]+/).filter(Boolean)} onChange={keys => setDraft({...draft, instruments: keys.join('\n')})}/>
        {watchlists.length > 0 && <label>Fill from watchlist<select value="" onChange={e => { const w = watchlists.find(x => x.id === e.target.value); if (w) setDraft({...draft, instruments: w.instruments.filter(k => k.startsWith('NSE_EQ|')).slice(0, 25).join('\n')}); }}><option value="">Choose a watchlist</option>{watchlists.map(w => <option key={w.id} value={w.id}>{w.name} ({w.instruments.length})</option>)}</select></label>}
        <label>Scan every (minutes, 5–60)<input type="number" name="intervalMinutes" min="5" max="60" value={draft.intervalMinutes} onChange={e => setDraft({...draft, intervalMinutes: e.target.value})} required/></label>
        <label className="checkbox"><input type="checkbox" checked={draft.enabled} onChange={e => setDraft({...draft, enabled: e.target.checked})}/>Scan automatically during market hours</label>
        <div className="action-row">
          <button disabled={busy}>Save scanner settings</button>
          <button type="button" className="secondary" disabled={busy || state.running || !state.config.instruments.length} onClick={() => run(async () => setState(await api('scanner/run', {})))}>Scan now</button>
        </div>
      </form>}
    </section>
    <section className="scanner-results" aria-labelledby="scanner-results-heading">
      <h2 id="scanner-results-heading">Ranked instruments</h2>
      <div className="mini-metrics">
        <div><small>Status</small><strong>{state.running ? `Scanning ${state.progress?.done ?? 0} of ${state.progress?.total ?? '?'}` : state.config.enabled ? 'Scheduled' : 'Manual only'}</strong></div>
        <div><small>Last scan finished</small><strong>{ist(state.lastFinishedAt)}</strong></div>
        <div><small>Ranked</small><strong>{state.results.length}</strong></div>
      </div>
      {state.lastError && <p className="alert" role="alert">Last scan failed: {state.lastError}</p>}
      {state.errors.length > 0 && <p role="status">Skipped: {state.errors.map(e => `${e.instrument} (${e.error})`).join('; ')}</p>}
      {!state.results.length ? <div className="empty-state"><strong>No results yet</strong><p>Save some instruments and choose Scan now. Upstox must be connected in Connections.</p></div> :
        <div className="table-scroll"><table aria-label="Scanner ranking">
          <thead><tr><th>#</th><th>Instrument</th><th>Score</th><th>Close</th><th>Change</th><th>Regime</th><th>RSI</th><th>Rel. volume</th><th>Signals</th><th>Live</th><th></th></tr></thead>
          <tbody>{state.results.map(r => <React.Fragment key={r.instrument}>
            <tr>
              <td>{r.rank}</td><td>{r.instrument}</td>
              <td><meter min="0" max="100" value={r.score} aria-label={`Score ${r.score} of 100`}/> {r.score.toFixed(1)}</td>
              <td>{rupees(r.close)}</td><td>{pct(r.changeFromPriorClose)}</td><td>{regimeText(r.regime)}</td>
              <td>{r.rsi === null ? '—' : r.rsi.toFixed(1)}</td><td>{r.relativeVolume === null ? '—' : r.relativeVolume.toFixed(2) + '×'}</td>
              <td>{r.signals.length ? r.signals.map(s => s.name).join(', ') : '—'}</td><td>{rupees(r.livePricePaise)}</td>
              <td><div className="action-row">
                <button className="secondary" aria-expanded={open === r.instrument} onClick={() => setOpen(open === r.instrument ? '' : r.instrument)}>Why</button>
                {onChart && <button className="secondary" onClick={() => onChart(r.instrument)}>Chart</button>}
              </div></td>
            </tr>
            {open === r.instrument && <tr><td colSpan="11"><table aria-label={`Score breakdown for ${r.instrument}`}><tbody>{r.components.map(c => <tr key={c.name}><td>{c.name}</td><td>{c.value}</td><td>{c.points} of {c.max}</td></tr>)}</tbody></table><p>Candle closed {ist(r.candleTimestamp + 300000)} · {r.candles} candles used.</p></td></tr>}
          </React.Fragment>)}</tbody>
        </table></div>}
      <p>{state.method}</p>
    </section>
  </>;
}
