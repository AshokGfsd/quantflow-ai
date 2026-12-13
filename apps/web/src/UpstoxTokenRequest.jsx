import LiquidCopy from './glass/LiquidCopy.jsx';
import React, {useEffect, useState} from 'react';

const ist = t => t ? new Date(t).toLocaleString('en-IN', {timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short'}) + ' IST' : '—';

// Daily Upstox login without the browser flow: Core requests a token, the owner approves it on their phone,
// and Upstox delivers it to Core's notifier webhook.
export default function UpstoxTokenRequest({api, onAuthorized = () => {}}) {
  const [s, setS] = useState(null), [time, setTime] = useState('08:30'), [enabled, setEnabled] = useState(false);
  const [error, setError] = useState(''), [message, setMessage] = useState(''), [busy, setBusy] = useState(false);
  function show(v) { setS(v); setTime(v.requestTime); setEnabled(v.enabled); }
  async function run(fn) { setBusy(true); setError(''); setMessage(''); try { await fn(); } catch (e) { setError(e.message); } finally { setBusy(false); } }
  useEffect(() => { api('brokers/upstox/token-request').then(show).catch(e => setError(e.message)); }, []);
  // While a request is outstanding, poll for the approval.
  useEffect(() => {
    if (!s?.pending) return;
    const t = setInterval(() => api('brokers/upstox/token-request').then(v => { show(v); if (!v.pending && /Token received/.test(v.lastResult ?? '')) { setMessage('Approved: Upstox is authorized for today.'); onAuthorized(); } }).catch(() => {}), 5000);
    return () => clearInterval(t);
  }, [s?.pending]);
  if (!s) return error ? <section><h2>Automatic Upstox login</h2><p className="alert" role="alert">{error}</p></section> : null;
  return <section aria-labelledby="token-request-heading">
    <h2 id="token-request-heading">Automatic Upstox login</h2>
    <p>Upstox tokens expire at 03:30 IST every day. Instead of logging in through the browser, Core can request today's token at a set time; you approve it in the Upstox app or WhatsApp, and Upstox sends the token to Core. Core accepts it only on the secret URL below, only for a request it made, and only for the same Upstox account.</p>
    {error && <p className="alert" role="alert">{error}</p>}
    {message && <p role="status">{message}</p>}
    {s.configured && <>
      <label>Notifier webhook URL: set this in Upstox Developer → My Apps → your app<input readOnly value={s.notifierUrl} onFocus={e => e.target.select()}/></label>
      <LiquidCopy text={s.notifierUrl} label="Copy webhook URL"/>
      <div className="mini-metrics">
        <div><small>Scheduled request</small><strong>{s.enabled ? `Daily at ${s.requestTime} IST on trading days` : 'Off'}</strong></div>
        <div><small>Last request</small><strong>{s.pending ? 'Waiting for your approval' : ist(s.lastRequestAt)}</strong></div>
        <div><small>Upstox user</small><strong>{s.userId ?? 'Learned at first login'}</strong></div>
      </div>
      {s.lastResult && <p><small>{s.lastResult}</small></p>}
    </>}
    <form className="terminal-form" onSubmit={e => { e.preventDefault(); void run(async () => show(await api('brokers/upstox/token-request/settings', {enabled, requestTime: time}))); }}>
      <label className="checkbox"><input type="checkbox" checked={enabled} onChange={e => setEnabled(e.target.checked)}/>Request the Upstox login automatically on trading days</label>
      <label>Request time (IST, 05:00–14:59)<input type="time" min="05:00" max="14:59" value={time} onChange={e => setTime(e.target.value)} required/></label>
      <div className="action-row">
        <button disabled={busy}>{s.configured ? 'Save' : 'Create notifier webhook URL'}</button>
        {s.configured && <button type="button" className="secondary" disabled={busy || s.pending} onClick={() => void run(async () => { const v = await api('brokers/upstox/token-request', {}); show(v); setMessage(v.notifierMatches ? 'Requested. Approve it in the Upstox app or WhatsApp.' : 'Requested, but Upstox has a different notifier URL configured for this app; update it in My Apps first.'); })}>Request login now</button>}
        {s.configured && <button type="button" className="secondary" disabled={busy} onClick={() => { if (confirm('Replace the webhook URL? The old one stops working and must be updated in Upstox.')) void run(async () => show(await api('brokers/upstox/token-request/settings', {enabled, requestTime: time, rotate: true}))); }}>Replace webhook URL</button>}
      </div>
    </form>
  </section>;
}
