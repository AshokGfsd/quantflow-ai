import React, {useEffect, useState} from 'react';

const gib = b => typeof b === 'number' ? (b / 1024 ** 3).toFixed(1) + ' GiB' : '—';
const duration = s => {
  if (typeof s !== 'number') return '—';
  const d = Math.floor(s / 86400), h = Math.floor(s % 86400 / 3600), m = Math.floor(s % 3600 / 60);
  return d ? `${d}d ${h}h` : h ? `${h}h ${m}m` : `${m}m`;
};
const short = c => c && c !== 'unknown' ? c.slice(0, 7) : 'unknown';
const STATE = {HEALTHY: 'Healthy', DEGRADED: 'Missing heartbeats', UNREACHABLE: 'Unreachable', STALE: 'No recent heartbeat', WAITING: 'Waiting for first heartbeat', NOT_CONFIGURED: 'Not configured'};
const LANES = {model: 'Model answers', research: 'Research worker', sentiment: 'Sentiment worker'};

function Usage({label, used, total}) {
  const ok = typeof used === 'number' && typeof total === 'number' && total > 0;
  return <div className="usage"><small>{label}</small>{ok ? <><meter min="0" max={total} value={used} low={total * 0.7} high={total * 0.9} optimum={0} aria-label={`${label} ${Math.round(100 * used / total)}% used`}/><span>{gib(used)} of {gib(total)} used</span></> : <span>Unknown</span>}</div>;
}

function NodeCard({title, node, extra}) {
  if (!node) return <article className="node-card" aria-label={title}><h3>{title}</h3><p>No data yet.</p>{extra}</article>;
  const m = node.memory ?? {}, d = node.disk ?? {}, cpu = node.cpu ?? {};
  return <article className="node-card" aria-label={title}>
    <h3>{title}</h3>
    <dl>
      <div><dt>CPU</dt><dd>{typeof cpu.percent === 'number' ? cpu.percent.toFixed(1) + '% · ' : ''}{Array.isArray(cpu.load) ? `load ${cpu.load[0]}` : 'load —'} on {cpu.cpus ?? '?'} cores</dd></div>
      <div><dt>Uptime</dt><dd>server {duration(node.uptime?.hostSeconds)} · service {duration(node.uptime?.processSeconds ?? node.uptime?.gatewaySeconds)}</dd></div>
      <div><dt>Version</dt><dd>{node.node === 'ai' ? <>gateway {short(node.version?.gatewayCommit)} · Ollama {node.version?.ollama ?? 'not reachable'}</> : <>core {short(node.version?.coreCommit)} · Node {node.version?.node}</>}</dd></div>
    </dl>
    <Usage label="Memory" used={typeof m.totalBytes === 'number' && typeof m.availableBytes === 'number' ? m.totalBytes - m.availableBytes : null} total={m.totalBytes}/>
    <Usage label={`Disk (${d.path ?? '?'})`} used={typeof d.totalBytes === 'number' && typeof d.freeBytes === 'number' ? d.totalBytes - d.freeBytes : null} total={d.totalBytes}/>
    {extra}
  </article>;
}

// Both servers' health, the heartbeat between them and the AI server's running jobs. Read-only.
export default function Cluster({api}) {
  const [data, setData] = useState(null), [error, setError] = useState(''), [busy, setBusy] = useState(false);
  async function load(path = 'cluster', body) { try { setData(await api(path, body)); setError(''); } catch (e) { setError(e.message); } }
  useEffect(() => { void load(); const t = setInterval(() => void load(), 10000); return () => clearInterval(t); }, []);
  if (!data) return <section><h2>Cluster</h2>{error ? <p className="alert" role="alert">{error}</p> : <p>Loading…</p>}</section>;
  const ai = data.ai, status = ai.status;
  return <>
    <section className="cluster-summary">
      <h2>Cluster</h2>
      <p>Trading Core polls the AI server every {data.heartbeatIntervalMs / 1000} seconds over the signed link. Paper trading and risk controls run on Core and keep working when the AI server is down.</p>
      {error && <p className="alert" role="alert">{error}</p>}
      <div className="mini-metrics">
        <div><small>AI server</small><strong className={'cluster-state cluster-' + ai.state.toLowerCase()}>{STATE[ai.state] ?? ai.state}</strong></div>
        <div><small>Last heartbeat</small><strong>{ai.heartbeatAgeMs === null ? '—' : `${Math.round(ai.heartbeatAgeMs / 1000)} s ago`}</strong></div>
        <div><small>Average round trip</small><strong>{ai.averageLatencyMs === null ? '—' : ai.averageLatencyMs + ' ms'}</strong></div>
        <div><small>Versions</small><strong>{data.versionsMatch ? 'Same commit' : status ? 'Different or unknown' : '—'}</strong></div>
      </div>
      {ai.lastError && <p role="status">Last heartbeat error: {ai.lastError}{ai.consecutiveFailures ? ` (${ai.consecutiveFailures} in a row)` : ''}</p>}
      {status && !data.versionsMatch && <p role="note">Core runs {short(data.core.version.coreCommit)} and the AI server runs {short(status.version?.gatewayCommit)}. Update the AI server first, then Core, to the same release.</p>}
      <div className="heartbeats" role="img" aria-label={`Last ${ai.history.length} heartbeats: ${ai.history.filter(h => h.ok).length} answered`}>{ai.history.map(h => <span key={h.at} className={h.ok ? 'beat ok' : 'beat failed'} title={new Date(h.at).toLocaleTimeString('en-IN', {timeZone: 'Asia/Kolkata'}) + (h.ok ? ` · ${h.latencyMs} ms` : ' · no answer')}/>)}</div>
      <div className="action-row"><button className="secondary" disabled={busy || ai.state === 'NOT_CONFIGURED'} onClick={async () => { setBusy(true); await load('cluster/heartbeat', {}); setBusy(false); }}>Check AI server now</button></div>
    </section>
    <div className="node-grid">
      <NodeCard title="Trading Core" node={data.core}/>
      <NodeCard title="AI server" node={status} extra={status && <p><small>Reported {new Date(status.reportedAt).toLocaleTimeString('en-IN', {timeZone: 'Asia/Kolkata'})} IST</small></p>}/>
    </div>
    <Maintenance api={api} data={data} onDone={setData} reload={() => load()}/>
    {data.recorded && <RecordedHealth recorded={data.recorded}/>}
    {status?.jobs && <section aria-labelledby="cluster-jobs"><h2 id="cluster-jobs">AI server jobs</h2><div className="table-scroll"><table aria-label="AI server jobs">
      <thead><tr><th>Lane</th><th>Running</th><th>Waiting</th><th>Completed</th><th>Turned away</th></tr></thead>
      <tbody>{Object.entries(status.jobs).map(([lane, l]) => <tr key={lane}><td>{LANES[lane] ?? lane}</td><td>{l.running ? `${l.running.kind} (${l.running.priority})` : 'Idle'}</td><td>{l.queued?.length ? l.queued.map(q => q.kind).join(', ') : '—'}</td><td>{l.completed}</td><td>{l.refused}</td></tr>)}</tbody>
    </table></div><p>Counts are since the AI gateway last started.</p></section>}
  </>;
}

const ACTIONS = {
  'unload-models': {label: 'Free model memory', phrase: 'FREE_AI_MODEL_MEMORY', help: 'Unloads every loaded model from memory. The next answer will be slower while a model loads again.'},
  'restart-gateway': {label: 'Restart AI gateway', phrase: 'RESTART_AI_GATEWAY', help: 'Stops the gateway process; Docker starts it again within about 30 seconds. Download progress and job counts reset.'},
};

// Maintenance that Core can ask the AI server to do. Both actions are refused while the AI server has work running.
function Maintenance({api, data, reload}) {
  const [action, setAction] = useState(''), [phrase, setPhrase] = useState(''), [result, setResult] = useState(''), [error, setError] = useState(''), [busy, setBusy] = useState(false);
  const core = data.core.version.coreCommit, ai = data.ai.status?.version?.gatewayCommit;
  async function run(fn) { setBusy(true); setError(''); setResult(''); try { await fn(); } catch (e) { setError(e.message); } finally { setBusy(false); } }
  return <section aria-labelledby="cluster-maintenance">
    <h2 id="cluster-maintenance">AI server maintenance</h2>
    {error && <p className="alert" role="alert">{error}</p>}
    {result && <p role="status">{result}</p>}
    <div className="action-row">
      <button className="secondary" disabled={busy || data.ai.state === 'NOT_CONFIGURED'} onClick={() => run(async () => { await api('cluster/heartbeat', {}); await reload(); setResult('Reconnected: a new heartbeat was sent.'); })}>Reconnect</button>
      {Object.entries(ACTIONS).map(([k, a]) => <button key={k} className={k === 'restart-gateway' ? 'danger' : 'secondary'} disabled={busy || !data.ai.status} onClick={() => { setAction(k); setPhrase(''); }}>{a.label}</button>)}
    </div>
    {action && <form className="terminal-form" onSubmit={e => { e.preventDefault(); void run(async () => { const r = await api('cluster/control', {action, confirmation: phrase}); setAction(''); setResult(action === 'restart-gateway' ? 'Restart requested. The heartbeat will miss for up to 30 seconds, then recover.' : r.unloaded?.length ? 'Unloaded ' + r.unloaded.join(', ') + '.' : 'No models were loaded.'); await reload(); }); }}>
      <p>{ACTIONS[action].help}</p>
      <label>Type {ACTIONS[action].phrase} to confirm<input value={phrase} onChange={e => setPhrase(e.target.value)} autoComplete="off" required/></label>
      <div className="action-row"><button disabled={busy || phrase !== ACTIONS[action].phrase}>{ACTIONS[action].label}</button><button type="button" className="secondary" onClick={() => setAction('')}>Cancel</button></div>
    </form>}
    <details><summary>Update the AI server</summary>
      <p>Updates run on the AI server itself, so they can take a backup and roll back; Trading Core cannot change software on it. Update the AI server first, then Core, to the same tested commit. On the AI server, run:</p>
      <pre>{`./scripts/update.sh check
./scripts/update.sh ai ${core !== 'unknown' ? core : '<TESTED_RELEASE_SHA>'} /secure/backups/ai-$(date +%F).age <AGE_RECIPIENT> --approve-tested-release`}</pre>
      <p>{core !== 'unknown' ? `The command uses the commit Core runs (${core.slice(0, 7)}).` : 'Core\'s own commit is unknown, so fill in the tested release commit.'} {ai && ai !== 'unknown' ? `The AI server runs ${ai.slice(0, 7)}.` : ''}</p>
    </details>
  </section>;
}


const pct = v => v === null || v === undefined ? '—' : (Math.round(v * 1000) / 10) + '%';
const ms = v => v === null || v === undefined ? '—' : v + ' ms';
const when = t => t ? new Date(t).toLocaleString('en-IN', {timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short'}) + ' IST' : '—';
// Stored heartbeats (7 days) and the backup history written by the backup script.
function RecordedHealth({recorded}) {
  const rows = [['Trading Core', recorded.core], ...(recorded.ai ? [['AI server', recorded.ai]] : [])];
  const b = recorded.backups;
  return <section aria-labelledby="cluster-recorded"><h2 id="cluster-recorded">Availability and backups</h2>
    <div className="table-scroll"><table aria-label="Availability"><thead><tr><th>Server</th><th>24 h</th><th>7 days</th><th>Median round trip</th><th>95th percentile</th></tr></thead><tbody>
      {rows.map(([name, r]) => <tr key={name}><td>{name}</td><td>{pct(r.day.availability)} <small>({r.day.checks} checks)</small></td><td>{pct(r.week.availability)}</td><td>{ms(r.week.p50LatencyMs)}</td><td>{ms(r.week.p95LatencyMs)}</td></tr>)}
    </tbody></table></div>
    <p>Heartbeats every 30 seconds are kept for 7 days. The Trading Core records itself as available whenever it is running.</p>
    {b && <><h3>Backups</h3>
      <p>{b.lastBackupAt ? `Last Core backup ${when(b.lastBackupAt)}.` : 'No Core backup recorded yet.'}{b.overdue ? ' Take one with bash deploy.sh backup-core OUTPUT.age AGE_RECIPIENT; backups older than 7 days are flagged.' : ''}</p>
      {b.records.length > 0 && <div className="table-scroll"><table aria-label="Backup history"><thead><tr><th>Time</th><th>Action</th><th>File</th><th>Size</th><th>SHA-256</th></tr></thead><tbody>
        {b.records.map(r => <tr key={r.id}><td>{when(r.createdAt)}</td><td>{r.action === 'BACKUP' ? 'Backup' : 'Verified'}</td><td>{r.fileName}</td><td>{(r.sizeBytes / 1048576).toFixed(1)} MiB</td><td><code>{r.sha256.slice(0, 16)}…</code></td></tr>)}
      </tbody></table></div>}</>}
  </section>;
}
