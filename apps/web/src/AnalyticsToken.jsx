import React, {useState} from 'react';

// Read-only Upstox analytics token: keeps market data, the live feed and paper automation working without the daily login.
export default function AnalyticsToken({api, status, onChanged}) {
  const a = status?.analytics ?? {configured: false}, [token, setToken] = useState(''), [expiresOn, setExpiresOn] = useState('');
  const [error, setError] = useState(''), [message, setMessage] = useState(''), [busy, setBusy] = useState(false);
  async function run(fn, done) { setBusy(true); setError(''); setMessage(''); try { onChanged(await fn()); setMessage(done); setToken(''); } catch (e) { setError(e.message); } finally { setBusy(false); } }
  const days = a.valid && a.expiresAt ? Math.floor((Date.parse(a.expiresAt) - Date.now()) / 86400000) : null;
  return <section aria-labelledby="analytics-heading">
    <h2 id="analytics-heading">Upstox analytics token</h2>
    <p>A read-only Upstox token, valid for a year, that cannot place, change or cancel orders. Core uses it for market data (history, quotes and depth, option chain, instrument search, news, holidays, the live price feed and paper automation's candles) when there is no daily login. Account data, broker orders and the sandbox still need the daily login. Generate it in Upstox Developer → My Apps → Analytics.</p>
    {error && <p className="alert" role="alert">{error}</p>}
    {message && <p role="status">{message}</p>}
    <div className="mini-metrics">
      <div><small>Analytics token</small><strong>{!a.configured ? 'Not added' : a.valid ? 'Active' : 'Not usable'}</strong></div>
      <div><small>Expires</small><strong>{a.expiresAt ? `${new Date(a.expiresAt).toLocaleDateString('en-IN', {timeZone: 'Asia/Kolkata', dateStyle: 'medium'})}${days !== null ? ` (${days} days)` : ''}` : '—'}</strong></div>
      <div><small>Market data now</small><strong>{status?.authorized ? 'Daily login' : a.valid ? 'Analytics token' : 'Unavailable'}</strong></div>
    </div>
    {a.lastError && <p role="note">{a.lastError}</p>}
    {days !== null && days <= 14 && <p role="note">The token expires soon. Generate a new one in Upstox and add it here.</p>}
    <form className="terminal-form" onSubmit={e => { e.preventDefault(); void run(() => api('brokers/upstox/analytics-token', {token: token.trim(), expiresOn}), 'Analytics token checked with Upstox and saved.'); }}>
      <label>Analytics token<input type="password" autoComplete="off" value={token} onChange={e => setToken(e.target.value)} required minLength={20}/></label>
      <label>Expires on (as shown by Upstox)<input type="date" value={expiresOn} onChange={e => setExpiresOn(e.target.value)} required/></label>
      <div className="action-row">
        <button disabled={busy}>{a.configured ? 'Replace analytics token' : 'Add analytics token'}</button>
        {a.configured && <button type="button" className="danger" disabled={busy} onClick={() => void run(() => api('brokers/upstox/analytics-token/remove', {}), 'Analytics token removed.')}>Remove</button>}
      </div>
    </form>
  </section>;
}
