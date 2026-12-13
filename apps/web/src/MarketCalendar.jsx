import React, {useEffect, useState} from 'react';

const label = {
  TRADING: 'Regular trading day',
  WEEKEND: 'Weekend',
  HOLIDAY: 'Trading holiday',
  SPECIAL_SESSION: 'Special session only',
  UNVERIFIED: 'Calendar not verified'
};

const formatDate = d => new Date(d + 'T00:00:00Z').toLocaleDateString('en-IN', {weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC'});

export default function MarketCalendar({api}) {
  const [calendar, setCalendar] = useState(null), [error, setError] = useState(''), [busy, setBusy] = useState(false);

  async function run(fn) {
    setBusy(true); setError('');
    try { setCalendar(await fn()); } catch (e) { setError(e.message); } finally { setBusy(false); }
  }

  useEffect(() => { void run(() => api('market/calendar')); }, []);

  const today = calendar?.today;
  return <section className="feed-panel" aria-labelledby="market-calendar-heading">
    <h2 id="market-calendar-heading">NSE trading calendar</h2>
    <p>Paper automation and pending-order matching run only on verified regular trading days ({calendar ? `${calendar.regularSession.open}–${calendar.regularSession.close} IST` : '09:15–15:30 IST'}). Holidays come from NSE circulars and the Upstox holiday API; a holiday from either source closes the day.</p>
    {error && <p role="alert" className="alert">{error}</p>}
    {calendar?.lastSyncError && <p role="alert">Last holiday sync: {calendar.lastSyncError}</p>}
    {today && <div className="mini-metrics">
      <div><span>Today (IST)</span><strong>{formatDate(today.date)}</strong></div>
      <div><span>Status</span><strong className="state-chip">{label[today.status]}</strong>{today.status !== 'TRADING' && today.status !== 'WEEKEND' && <small>{today.description}</small>}</div>
      <div><span>Next trading day</span><strong>{calendar.nextTradingDay ? formatDate(calendar.nextTradingDay) : 'Not yet verified'}</strong></div>
    </div>}
    {calendar && <div className="table-scroll"><table>
      <caption>Coming closures and special sessions</caption>
      <thead><tr><th>Date</th><th>Status</th><th>Reason</th></tr></thead>
      <tbody>{calendar.upcoming.length ? calendar.upcoming.map(d => <tr key={d.date}><td>{formatDate(d.date)}</td><td>{label[d.status]}</td><td>{d.description}</td></tr>) : <tr><td colSpan="3">None in the next 120 days.</td></tr>}</tbody>
    </table></div>}
    {calendar && <details>
      <summary>Calendar sources ({calendar.coverage.map(c => c.year).join(', ') || 'none'})</summary>
      <ul>{calendar.coverage.flatMap(c => c.sources.map(s => <li key={c.year + s.ref}>{c.year}: {s.kind === 'EXCHANGE_CIRCULAR' ? <a href={s.url} target="_blank" rel="noreferrer noopener">{s.ref}</a> : <>Upstox holiday API, retrieved {new Date(s.retrievedAt).toLocaleString('en-IN', {timeZone: 'Asia/Kolkata'})}</>}</li>))}</ul>
      {calendar.discrepancies.length > 0 && <p role="alert">The broker calendar differs from the NSE circulars on {calendar.discrepancies.map(d => d.date).join(', ')}. The more cautious status is used.</p>}
    </details>}
    <button className="secondary" disabled={busy} onClick={() => run(() => api('market/calendar/sync', {}))}>Sync holidays from Upstox</button>
  </section>;
}
