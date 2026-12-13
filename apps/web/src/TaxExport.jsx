import React, {useEffect, useState} from 'react';

const rupees = v => { try { const n = BigInt(v), a = n < 0n ? -n : n; return (n < 0n ? '-' : '') + '₹' + (a / 100n).toLocaleString('en-IN') + '.' + String(a % 100n).padStart(2, '0'); } catch { return '—'; } };
// Current Indian financial year (April to March, IST) and the three before it.
export function recentYears(now = Date.now()) {
  const d = new Date(now + 19_800_000), start = d.getUTCMonth() >= 3 ? d.getUTCFullYear() : d.getUTCFullYear() - 1;
  return [0, 1, 2, 3].map(k => `${start - k}-${String((start - k + 1) % 100).padStart(2, '0')}`);
}

// Trade-wise P&L of the paper ledger for a financial year, with a CSV download for spreadsheets or an accountant.
export default function TaxExport({api}) {
  const years = recentYears(), [fy, setFy] = useState(years[0]), [report, setReport] = useState(null), [error, setError] = useState(''), [busy, setBusy] = useState(false);
  useEffect(() => { setBusy(true); setError(''); api('paper/tax-export?fy=' + fy).then(setReport).catch(e => { setReport(null); setError(e.message); }).finally(() => setBusy(false)); }, [fy]);
  async function download() {
    const r = await fetch('/api/paper/tax-export?format=csv&fy=' + encodeURIComponent(fy), {cache: 'no-store'});
    if (r.status === 401) window.dispatchEvent(new Event('qf-session-expired'));
    if (!r.ok) { setError('Download failed'); return; }
    const url = URL.createObjectURL(await r.blob()), a = document.createElement('a');
    a.href = url; a.download = `quantflow-paper-tax-${fy}.csv`; a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  return <section className="tax-export" aria-labelledby="tax-heading">
    <h2 id="tax-heading">Tax and accounting export</h2>
    <p>Trade-wise profit and loss of the paper ledger for a financial year: FIFO lots, charges split by quantity, grouped as intraday, short term or long term. These are simulated trades, so this is not a tax statement.</p>
    {error && <p className="alert" role="alert">{error}</p>}
    <div className="action-row">
      <label>Financial year<select value={fy} onChange={e => setFy(e.target.value)}>{years.map(y => <option key={y} value={y}>{y}</option>)}</select></label>
      <button className="secondary" disabled={busy || !report} onClick={() => void download()}>Download CSV</button>
    </div>
    {report && <>
      <div className="table-scroll"><table aria-label={`Paper P&L summary ${fy}`}>
        <thead><tr><th>Category</th><th>Lots</th><th>Buy value</th><th>Sell value</th><th>Charges</th><th>Net P&amp;L</th></tr></thead>
        <tbody>{report.summary.map(s => <tr key={s.category}><td>{s.label}</td><td>{s.lots}</td><td>{rupees(s.buyValuePaise)}</td><td>{rupees(s.sellValuePaise)}</td><td>{rupees(s.chargesPaise)}</td><td>{rupees(s.netPaise)}</td></tr>)}</tbody>
      </table></div>
      <p><small>{report.openAtExport.length} open lot(s) not yet sold{report.unmatchedSells.length ? `; ${report.unmatchedSells.length} sell(s) without a matching buy in the ledger` : ''}. {report.method}</small></p>
    </>}
  </section>;
}
