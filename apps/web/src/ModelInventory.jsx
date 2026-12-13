import React, {useEffect, useRef, useState} from 'react';

const yes = v => v === true ? 'Pass' : v === false ? 'Fail' : 'Not run';
const secs = v => typeof v === 'number' ? (v / 1000).toFixed(1) + ' s' : '—';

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
    {inv?.jobs && <JobSummary jobs={inv.jobs}/>}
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
    {inv && Object.keys(inv.benchmarks ?? {}).length > 0 && <div className="table-scroll"><table aria-label="Benchmark results">
      <caption>Last benchmark on the AI server. Four fixed probes: speed, a JSON trade signal, a Tamil answer, and paise-to-rupee arithmetic. They show fit for this hardware, not trading skill.</caption>
      <thead><tr><th>Model</th><th>Tokens/s</th><th>Load</th><th>Prompt</th><th>Total</th><th>Memory</th><th>JSON</th><th>Tamil script</th><th>Arithmetic</th><th>Measured</th></tr></thead>
      <tbody>{Object.entries(inv.benchmarks).sort(([, a], [, b]) => (b.tokensPerSecond ?? 0) - (a.tokensPerSecond ?? 0)).map(([name, b]) => <tr key={name}>
        <td>{name}</td><td>{typeof b.tokensPerSecond === 'number' ? b.tokensPerSecond.toFixed(1) : '—'}</td><td>{secs(b.loadMs)}</td><td>{secs(b.promptMs)}</td><td>{secs(b.wallMs)}</td><td>{gib(b.memoryBytes)}</td>
        <td>{yes(b.jsonValid)}</td><td>{typeof b.tamilScriptRatio === 'number' ? Math.round(b.tamilScriptRatio * 100) + '%' : 'Not run'}</td><td>{yes(b.arithmeticCorrect)}</td>
        <td>{b.measuredAt ? new Date(b.measuredAt * 1000).toLocaleString('en-IN', {timeZone: 'Asia/Kolkata'}) : '—'}</td>
      </tr>)}</tbody>
    </table></div>}
    {inv && inv.installed.length > 0 && <details>
      <summary>Model settings</summary>
      <p>Blank uses the default: 2,048 tokens of context for chat (4,096 with history or a snapshot), 512-token replies, and up to 58 seconds, or 25 plus 30 with a fallback model. Larger contexts use more memory on the AI server.</p>
      {inv.installed.map(({name}) => { const v = inv.settings?.[name] ?? {}; const num = x => x === '' ? null : Number(x); return <form key={name + JSON.stringify(v)} className="terminal-form" onSubmit={e => { e.preventDefault(); const d = Object.fromEntries(new FormData(e.currentTarget)); void run(async () => { setResult(await api('ai/model-settings', {model: name, contextLength: num(d.contextLength), maxTokens: num(d.maxTokens), timeoutSeconds: num(d.timeoutSeconds)})); await refresh(); }); }}>
        <h3>{name}</h3>
        <label>Context length (tokens, 1,024–32,768)<input name="contextLength" type="number" min="1024" max="32768" step="1" defaultValue={v.contextLength ?? ''}/></label>
        <label>Maximum reply (tokens, 64–2,048)<input name="maxTokens" type="number" min="64" max="2048" step="1" defaultValue={v.maxTokens ?? ''}/></label>
        <label>Timeout (seconds, 10–60)<input name="timeoutSeconds" type="number" min="10" max="60" step="1" defaultValue={v.timeoutSeconds ?? ''}/></label>
        <button className="secondary" disabled={busy || disabled}>Save {name} settings</button>
      </form>; })}
    </details>}
    <button className="secondary" disabled={busy} onClick={() => run(refresh)}>Refresh</button>
    {result && <pre>{JSON.stringify(result, null, 2)}</pre>}
  </section>;
}

const LANES = {model: 'Model answers', research: 'Research worker', sentiment: 'Sentiment worker'};

// What the AI server is doing now and how much memory it has, from the gateway's job queues.
function JobSummary({jobs}) {
  const m = jobs.memory ?? {};
  return <div role="status" aria-label="AI server work">
    <p>AI server memory: {typeof m.availableBytes === 'number' ? `${gib(m.availableBytes)} free` : 'unknown'}{typeof m.totalBytes === 'number' ? ` of ${gib(m.totalBytes)}` : ''}{Array.isArray(jobs.load) ? ` · load ${jobs.load[0]} on ${jobs.cpus ?? '?'} CPUs` : ''}</p>
    <ul>{Object.entries(jobs.lanes ?? {}).map(([lane, l]) => <li key={lane}>{LANES[lane] ?? lane}: {l.running ? `running ${l.running.kind}` : 'idle'}{l.queued?.length ? `, ${l.queued.length} waiting (${l.queued.map(q => q.kind).join(', ')})` : ''}{l.refused ? ` · ${l.refused} turned away since restart` : ''}</li>)}</ul>
    <p>Work waits up to a few seconds for its turn, chat first. A model that needs more memory than is free is refused instead of slowing the server.</p>
  </div>;
}
