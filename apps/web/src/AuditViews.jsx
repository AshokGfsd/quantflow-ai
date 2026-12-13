import React, {useEffect, useState} from 'react';

const ist = t => new Date(t).toLocaleString('en-IN', {timeZone: 'Asia/Kolkata', dateStyle: 'short', timeStyle: 'medium'});
const KIND = {AI_PAIRED: 'AI server paired', AI_DISCONNECTED: 'AI server disconnected', AI_KEY_ROTATED: 'AI pairing key rotated', AI_KEY_ROTATION_PENDING: 'AI key rotation awaiting confirmation', LOGIN_SUCCEEDED: 'Signed in', LOGIN_FAILED: 'Sign-in failed', LOGIN_LIMITED: 'Sign-in throttled', LOGOUT: 'Signed out', ORIGIN_REJECTED: 'Request from another site rejected', SESSION_REJECTED: 'Request without a valid session', WEBHOOK_REJECTED: 'Webhook delivery rejected'};

// Sign-in and rejected-request events, and the audit log of changes made through the dashboard or API.
export default function AuditViews({api}) {
  const [events, setEvents] = useState(null), [log, setLog] = useState(null), [filter, setFilter] = useState(''), [error, setError] = useState('');
  async function load() { try { const [e, l] = await Promise.all([api('security/events'), api('audit-log')]); setEvents(e); setLog(l); setError(''); } catch (err) { setError(err.message); } }
  useEffect(() => { void load(); }, []);
  const q = filter.trim().toLowerCase(), shown = (log ?? []).filter(r => !q || [r.action, r.target, ...(r.detail?.fields ?? [])].some(v => String(v ?? '').toLowerCase().includes(q)));
  return <>
    <section aria-labelledby="security-events-heading">
      <h2 id="security-events-heading">Security events</h2>
      <p>Sign-ins and rejected requests, latest 200. Addresses come from the reverse proxy in front of Core. Kept for a year.</p>
      {error && <p className="alert" role="alert">{error}</p>}
      <button className="secondary" onClick={() => void load()}>Refresh</button>
      {events && (events.length ? <div className="table-scroll"><table aria-label="Security events"><thead><tr><th>Time (IST)</th><th>Event</th><th>Address</th><th>Detail</th><th>Browser</th></tr></thead>
        <tbody>{events.map(e => <tr key={e.id}><td>{ist(e.at)}</td><td>{KIND[e.kind] ?? e.kind}</td><td>{e.client ?? '—'}</td><td>{e.detail ?? ''}</td><td><small>{e.userAgent ?? ''}</small></td></tr>)}</tbody></table></div>
        : <p>No security events recorded.</p>)}
    </section>
    <section aria-labelledby="audit-heading">
      <h2 id="audit-heading">Audit log</h2>
      <p>Every change made through the dashboard or API: settings, risk limits, strategies, automation, broker and AI connections, emergency controls and paper orders. Field names are recorded; values only when they are numbers or yes/no and the field is not secret. Latest 200, kept for a year. Strategy revisions also have their own history.</p>
      <label>Filter by action, target or field<input value={filter} onChange={e => setFilter(e.target.value)}/></label>
      {log && (shown.length ? <div className="table-scroll"><table aria-label="Audit log"><thead><tr><th>Time (IST)</th><th>Action</th><th>Target</th><th>Fields</th></tr></thead>
        <tbody>{shown.map(r => <tr key={r.id}><td>{ist(r.at)}</td><td><code>{r.action}</code></td><td>{r.target ?? '—'}</td><td>{(r.detail?.fields ?? []).map(f => r.detail?.values && f in r.detail.values ? `${f}=${r.detail.values[f]}` : f).join(', ')}</td></tr>)}</tbody></table></div>
        : <p>{log.length ? 'Nothing matches the filter.' : 'No changes recorded yet.'}</p>)}
    </section>
  </>;
}
