import React, {useEffect, useState} from 'react';

const ist = t => t ? new Date(t).toLocaleString('en-IN', {timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short'}) + ' IST' : '—';
const toForm = s => ({primary: s.staticIps.primary ?? '', backup: s.staticIps.backup ?? '', ipCheckUrl: s.ipCheckUrl, maxOrdersPerSecond: String(s.maxOrdersPerSecond), orderTag: s.orderTag ?? '', notes: s.notes});
const fromForm = (f, base) => ({...base, staticIps: {primary: f.primary.trim() || null, backup: f.backup.trim() || null}, ipCheckUrl: f.ipCheckUrl.trim(), maxOrdersPerSecond: Number(f.maxOrdersPerSecond), orderTag: f.orderTag.trim() || null, notes: f.notes});

// Compliance settings for API order flow: registered static IPs, order-rate cap, order tag. Reviewed by the owner after every change.
export default function ComplianceSettings({api, onChanged = () => {}}) {
  const [c, setC] = useState(null), [form, setForm] = useState(null), [agree, setAgree] = useState(false), [note, setNote] = useState('');
  const [error, setError] = useState(''), [message, setMessage] = useState(''), [busy, setBusy] = useState(false);
  function show(s) { setC(s); setForm(toForm(s.settings)); setAgree(false); }
  async function run(fn, done) { setBusy(true); setError(''); setMessage(''); try { await fn(); if (done) setMessage(done); onChanged(); } catch (e) { setError(e.message); } finally { setBusy(false); } }
  useEffect(() => { api('compliance').then(show).catch(e => setError(e.message)); }, []);
  if (!c) return <section aria-labelledby="compliance-heading"><h2 id="compliance-heading">Compliance settings</h2>{error ? <p className="alert" role="alert">{error}</p> : <p>Loading…</p>}</section>;
  const dirty = JSON.stringify(fromForm(form, c.settings)) !== JSON.stringify(c.settings);
  const set = k => e => setForm(f => ({...f, [k]: e.target.value}));
  async function exportFile() {
    const file = await api('compliance/export');
    const url = URL.createObjectURL(new Blob([JSON.stringify(file, null, 2) + '\n'], {type: 'application/json'})), a = document.createElement('a');
    a.href = url; a.download = 'compliance.json'; a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  async function importFile(e) {
    const f = e.target.files?.[0]; e.target.value = '';
    if (!f) return;
    try { const j = JSON.parse(await f.text()); const s = j.settings ?? j; setForm(toForm({...c.settings, ...s, staticIps: s.staticIps ?? c.settings.staticIps})); setMessage('Loaded from ' + f.name + '. Review the values, then save.'); setError(''); }
    catch { setError('That file is not a compliance.json export.'); }
  }
  return <section aria-labelledby="compliance-heading">
    <h2 id="compliance-heading">Compliance settings</h2>
    <p>Under the SEBI retail algo framework (in force since 1 April 2026), API orders must come from a static IP registered with the broker, stay at or below the exchange threshold of {c.exchangeOpsThreshold} orders per second, and algo orders may not be market orders. These settings record yours. Broker sandbox commands already follow them; live orders do not exist.</p>
    {error && <p className="alert" role="alert">{error}</p>}
    {message && <p role="status">{message}</p>}
    <div className="mini-metrics">
      <div><small>Revision</small><strong>{c.revision || 'Defaults (not saved)'}</strong></div>
      <div><small>Owner review</small><strong>{c.reviewed ? `Reviewed ${ist(c.reviewedAt)}` : 'Not reviewed'}</strong></div>
      <div><small>Public IP</small><strong>{c.staticIp ? (c.staticIp.error ? 'Check failed' : `${c.staticIp.observedIp} · ${c.staticIp.matches ? 'registered' : 'not registered'}`) : 'Not checked'}</strong></div>
    </div>
    {c.gate.length > 0 && <ul className="order-notes" aria-label="Compliance gaps">{c.gate.map(r => <li key={r}>{r}</li>)}</ul>}
    <form className="terminal-form" onSubmit={e => { e.preventDefault(); void run(async () => show(await api('compliance', {settings: fromForm(form, c.settings), revision: c.revision})), 'Saved. Review the new settings below.'); }}>
      <label>Registered static IP<input value={form.primary} onChange={set('primary')} placeholder="203.0.113.10" inputMode="decimal"/></label>
      <label>Backup static IP (optional)<input value={form.backup} onChange={set('backup')} inputMode="decimal"/></label>
      <label>Public IP check service (HTTPS)<input value={form.ipCheckUrl} onChange={set('ipCheckUrl')} required/></label>
      <label>Maximum order actions per second (1–{c.exchangeOpsThreshold}; place, modify and cancel all count)<input type="number" min="1" max={c.exchangeOpsThreshold} value={form.maxOrdersPerSecond} onChange={set('maxOrdersPerSecond')} required/></label>
      <label>Order tag (optional, sent with each sandbox order)<input value={form.orderTag} onChange={set('orderTag')} maxLength={20} pattern="[A-Za-z0-9_\-]{1,20}"/></label>
      <label>Notes<textarea rows={2} maxLength={500} value={form.notes} onChange={set('notes')}/></label>
      <p><small>Order types: limit only. Segments: NSE equity. These are fixed.</small></p>
      <div className="action-row">
        <button disabled={busy || !dirty}>Save compliance settings</button>
        <button type="button" className="secondary" disabled={busy || !c.settings.staticIps.primary} onClick={() => void run(async () => show(await api('compliance/static-ip-check', {})))}>Check public IP now</button>
        <button type="button" className="secondary" disabled={busy} onClick={() => void run(exportFile)}>Download compliance.json</button>
        <label className="secondary file-button">Load compliance.json<input type="file" accept="application/json,.json" onChange={importFile} hidden/></label>
      </div>
    </form>
    {c.revision > 0 && !c.reviewed && <form className="terminal-form" onSubmit={e => { e.preventDefault(); void run(async () => show(await api('compliance/review', {revision: c.revision, confirmation: 'REVIEWED_COMPLIANCE_SETTINGS', note})), 'Review recorded.'); }}>
      <label className="checkbox"><input type="checkbox" checked={agree} onChange={e => setAgree(e.target.checked)}/>I have checked these settings against my broker's static IP registration and the exchange rules.</label>
      <label>Review note (optional)<input value={note} maxLength={200} onChange={e => setNote(e.target.value)}/></label>
      <button disabled={busy || !agree || dirty}>Record review of revision {c.revision}</button>
    </form>}
  </section>;
}
