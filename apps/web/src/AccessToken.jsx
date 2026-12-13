import React, {useState} from 'react';

// Optional fallback: paste today's Upstox access token. The normal ways are Authorize with broker and the automatic login above.
export default function AccessToken({api, status, onChanged}) {
  const [token, setToken] = useState(''), [error, setError] = useState(''), [message, setMessage] = useState(''), [busy, setBusy] = useState(false);
  const expires = status?.expiresAt ? new Date(status.expiresAt).toLocaleString('en-IN', {timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short'}) + ' IST' : null;
  async function save(e) {
    e.preventDefault(); setBusy(true); setError(''); setMessage('');
    try { onChanged(await api('brokers/upstox/access-token', {token: token.trim()})); setToken(''); setMessage('Access token checked with Upstox and saved.'); }
    catch (err) { setError(err.message); } finally { setBusy(false); }
  }
  return <section aria-labelledby="access-token-heading">
    <h2 id="access-token-heading">Upstox access token (optional)</h2>
    <p>Normally use Authorize with broker or the automatic login. If you already have today's access token from an Upstox login, you can paste it here. Upstox access tokens expire at 03:30 IST the next day, and Upstox may end an earlier token when a new one is issued. Save the API key and secret first. The token is checked against your Upstox profile, then stored encrypted on the Trading Core only. It is never shown again. An analytics or sandbox token does not belong here.</p>
    {error && <p className="alert" role="alert">{error}</p>}
    {message && <p role="status">{message}</p>}
    <p role="note">{status?.authorized ? `A login token is active until ${expires ?? '03:30 IST'}.` : 'No active login token.'}</p>
    <form className="terminal-form" onSubmit={save}>
      <label>Access token<input type="password" autoComplete="off" value={token} onChange={e => setToken(e.target.value)} required minLength={20}/></label>
      <div className="action-row"><button disabled={busy || !token.trim()}>{busy ? 'Checking…' : 'Check and save access token'}</button></div>
    </form>
  </section>;
}
