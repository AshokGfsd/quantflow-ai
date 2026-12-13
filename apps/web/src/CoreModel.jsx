import React, {useEffect, useState} from 'react';

const pct = v => typeof v === 'number' ? (100 * v).toFixed(2) + '%' : '—';

export default function CoreModel({api}) {
  const [status, setStatus] = useState(null), [result, setResult] = useState(null), [consent, setConsent] = useState(false);
  const [error, setError] = useState(''), [busy, setBusy] = useState(false), [registry, setRegistry] = useState([]);
  const reload = async () => { setStatus(await api('ml/core-model')); setRegistry(await api('ml/core-model/registry').catch(() => [])); };
  async function run(fn) { setBusy(true); setError(''); try { await fn(); } catch (e) { setError(e.message); } finally { setBusy(false); } }
  useEffect(() => { void run(reload); }, []);
  const s = status?.series;
  return <section className="core-model-panel" aria-labelledby="core-model-heading">
    <h2 id="core-model-heading">Model on Trading Core</h2>
    <p>Copies the approved research model from the AI server to Trading Core after checking its SHA-256, so it can score candles even when the AI server is down. A newly copied model first goes through a paper check: it is scored alongside paper trading on candles it never saw, and can be made active only when the check passes. It scores only its own series, on candles newer than its training data. A score is never an order.</p>
    {error && <p role="alert" className="alert">{error}</p>}
    {status && (status.installed
      ? <p>Installed: <strong>{status.modelId}</strong> · {s.provider} · {s.instrument} · {s.interval} · {status.trees} trees · installed {new Date(status.installedAt).toLocaleString('en-IN', {timeZone: 'Asia/Kolkata'})} IST</p>
      : <p>No model installed on Trading Core.</p>)}
    <label><input type="checkbox" checked={consent} onChange={e => setConsent(e.target.checked)}/>Copy the currently approved research model to Trading Core, or make a registry model active.</label>
    <div className="action-row">
      <button disabled={busy || !consent} onClick={() => run(async () => { await api('ml/core-model/sync', {confirmation: 'INSTALL_APPROVED_RESEARCH_MODEL_ON_CORE'}); await reload(); setConsent(false); setResult(null); })}>Copy approved model for paper check</button>
      {status?.installed && <button className="secondary" disabled={busy} onClick={() => run(async () => { await api('ml/core-model/remove', {}); await reload(); setResult(null); })}>Remove from Core</button>}
    </div>
    {status?.installed && <form className="terminal-form" onSubmit={e => { e.preventDefault(); const d = Object.fromEntries(new FormData(e.currentTarget)); void run(async () => setResult(await api('ml/core-predict', {provider: s.provider, instrument: s.instrument, interval: s.interval, from: d.from, to: d.to}))); }}>
      <label>From<input type="date" name="from" required/></label>
      <label>To<input type="date" name="to" required/></label>
      <button disabled={busy}>Score latest candle on Core</button>
    </form>}
    {registry.length > 0 && <details><summary>Model registry ({registry.length})</summary>
      <p>Every model installed on Core is kept here (the active one and the 10 most recent others) with its hash, so an earlier model can be made active again without the AI server.</p>
      <div className="table-scroll"><table aria-label="Core model registry"><thead><tr><th>Model</th><th>Series</th><th>Status</th><th>Installed</th><th>SHA-256</th><th></th></tr></thead><tbody>
        {registry.map(m => <tr key={m.id}><td>{m.modelId}</td><td>{m.series ? `${m.series.instrument} · ${m.series.interval}` : '—'}</td><td>{({ACTIVE: 'Active', REPLACED: 'Replaced', REMOVED: 'Removed', PAPER_CHECK: 'Paper check', REJECTED: 'Rejected'})[m.status]}{m.paperCheck && <PaperCheck c={m.paperCheck}/>}</td><td>{new Date(m.installedAt).toLocaleString('en-IN', {timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short'})} IST</td><td><code>{m.modelSha256.slice(0, 12)}…</code></td>
          <td>{m.status === 'PAPER_CHECK' && <button className="secondary" disabled={busy} onClick={() => run(async () => { setRegistry(await api('ml/core-model/reject', {id: m.id})); })}>Reject</button>}{!['ACTIVE', 'REJECTED'].includes(m.status) && (m.everActive || m.paperCheck?.passed) && <button className="secondary" disabled={busy || !consent} onClick={() => run(async () => { await api('ml/core-model/activate', {id: m.id, confirmation: 'INSTALL_APPROVED_RESEARCH_MODEL_ON_CORE'}); await reload(); setConsent(false); })}>Make active</button>}</td></tr>)}
      </tbody></table></div><p className="muted">Tick the checkbox above to enable Make active. A model that was never active shows Make active only after its paper check passes.</p></details>}
    {result && <p role="status">Candle {new Date(result.timestamp).toLocaleString('en-IN', {timeZone: 'Asia/Kolkata'})} IST · raw probability {pct(result.rawProbability)} · calibrated {pct(result.calibratedProbability)} · computed on Trading Core</p>}
  </section>;
}

// Paper check progress and result for a model that has not been active yet.
function PaperCheck({c}) {
  const r = c.rules;
  return <div className="paper-check">
    <p>{c.passed ? <strong>Passed</strong> : <strong>Not passed yet</strong>} · {c.resolved}/{r.minResolved} resolved predictions · {c.days}/{r.minDays} trading days · {c.pending} waiting for their outcome candles</p>
    {c.resolved > 0 && <p>Brier {c.brier} (limit {r.maxBrier}) · accuracy {(c.accuracy * 100).toFixed(1)}% · {c.signals} signals{c.meanSignalReturn !== null && <> · mean signal return {(c.meanSignalReturn * 100).toFixed(3)}%</>}{c.comparison && c.comparison.shared > 0 && <> · active model Brier {c.comparison.activeBrier} vs {c.comparison.candidateBrier} on {c.comparison.shared} shared candles</>}</p>}
    {!c.passed && <ul>{c.reasons.map(x => <li key={x}>{x}</li>)}</ul>}
  </div>;
}
