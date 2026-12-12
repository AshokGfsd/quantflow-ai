import React, {useEffect, useRef, useState} from 'react';

const gib = b => typeof b === 'number' ? (b / 1024 ** 3).toFixed(2) + ' GiB' : '—';

// Allowlisted models on the AI server: download, remove, load, unload and benchmark.
export default function ModelInventory({api, disabled, onChanged = () => {}}) {
  const [inv, setInv] = useState(null), [result, setResult] = useState(null), [confirmRemove, setConfirmRemove] = useState('');
  const [error, setError] = useState(''), [busy, setBusy] = useState(false);
  const timer = useRef(null);

  async function refresh() { const s = await api('ai/model-status'); setInv(s); return s; }
  async function run(fn) { setBusy(true); setError(''); try { await fn(); } catch (e) { setError(e.message); } finally { setBusy(false); } }
  async function control(model, action) { setResult(await api('ai/model-control', {model, action})); await refresh(); onChanged(); }

  useEffect(() => { void run(refresh); return () => clearTimeout(timer.current); }, []);
  // Poll while a download runs.
  useEffect(() => {
    clearTimeout(timer.current);
    if (inv?.download?.state === 'RUNNING') timer.current = setTimeout(() => { void refresh().then(s => { if (s.download?.state !== 'RUNNING') onChanged(); }).catch(() => {}); }, 2000);
  }, [inv]);

  const d = inv?.download, running = d?.state === 'RUNNING';
  const installed = new Map((inv?.installed ?? []).map(m => [m.name, m])), loaded = new Set((inv?.running ?? []).map(m => m.name));
  return <section className="model-lifecycle-panel" aria-labelledby="model-inventory-heading">
    <h2 id="model-inventory-heading">Model manager</h2>
    <p>Only models on the AI server's allowlist can be downloaded. Check the model's size against the AI server's free disk and memory first; a download runs in the background and keeps going if you leave this page.</p>
    {error && <p className="alert" role="alert">{error}</p>}
    {d && d.state !== 'IDLE' && <p role="status">Download {d.model}: <strong>{d.state === 'RUNNING' ? (d.status ?? 'starting') : d.state.toLowerCase()}</strong>{d.total ? ` · ${gib(d.completed ?? 0)} of ${gib(d.total)} (${Math.floor(100 * (d.completed ?? 0) / d.total)}%)` : ''}{d.error ? ` · ${d.error}` : ''}</p>}
    {inv && <div className="table-scroll"><table>
      <thead><tr><th>Model</th><th>State</th><th>Size</th><th>Actions</th></tr></thead>
      <tbody>{inv.allowlist.map(name => { const m = installed.get(name); return <tr key={name}>
        <td>{name}</td>
        <td>{!m ? 'Not downloaded' : loaded.has(name) ? 'Loaded in memory' : 'Downloaded'}</td>
        <td>{m ? gib(m.size) : '—'}</td>
        <td><div className="action-row">{!m
          ? <button className="secondary" disabled={busy || disabled || running} onClick={() => run(() => control(name, 'pull'))}>Download</button>
          : <>
            <button className="secondary" disabled={busy || disabled} onClick={() => run(() => control(name, loaded.has(name) ? 'unload' : 'load'))}>{loaded.has(name) ? 'Unload' : 'Load'}</button>
            <button className="secondary" disabled={busy || disabled} onClick={() => run(() => control(name, 'benchmark'))}>Benchmark</button>
            {confirmRemove === name
              ? <button className="danger" disabled={busy || disabled} onClick={() => run(async () => { await control(name, 'remove'); setConfirmRemove(''); })}>Confirm remove</button>
              : <button className="danger" disabled={busy || disabled || (running && d.model === name)} onClick={() => setConfirmRemove(name)}>Remove</button>}
          </>}</div></td>
      </tr>; })}</tbody>
    </table></div>}
    <button className="secondary" disabled={busy} onClick={() => run(refresh)}>Refresh</button>
    {result && <pre>{JSON.stringify(result, null, 2)}</pre>}
  </section>;
}
