import React, {useEffect, useState} from 'react';
import {InstrumentName, useInstrumentNames} from './InstrumentPicker.jsx';
import {SOURCES, brokerRows, decisionRows, filterRows, mergeRows, paperFillRows, pendingRows, sandboxRows} from './order-rows.mjs';

const rupees = p => { try { const n = BigInt(p); return '₹' + (n / 100n).toLocaleString('en-IN') + '.' + String(n % 100n).padStart(2, '0'); } catch { return '—'; } };
const time = t => typeof t === 'number' && t > 0 ? new Date(t).toLocaleString('en-IN', {timeZone: 'Asia/Kolkata', dateStyle: 'short', timeStyle: 'medium'}) : '—';
const pause = ms => new Promise(r => setTimeout(r, ms));

// Every order in one list: paper fills, pending and automated paper orders, sandbox commands, and today's broker
// orders and trades (read-only). Placing orders stays on Paper orders and Sandbox.
export default function Orders({api, onNavigate}) {
  const [rows, setRows] = useState([]), [notes, setNotes] = useState([]), [sources, setSources] = useState(Object.keys(SOURCES)), [text, setText] = useState('');
  const [busy, setBusy] = useState(false), [loadedAt, setLoadedAt] = useState(null);
  const names = useInstrumentNames(api, rows.map(r => r.instrument));

  async function load(includeBroker) {
    setBusy(true);
    const out = [], issues = [];
    const get = async (path, label) => { try { return await api(path); } catch (e) { issues.push(`${label}: ${e.message}`); return null; } };
    const [fills, pending, decisions, sandbox] = await Promise.all([get('paper/history', 'Paper fills'), get('paper/pending', 'Paper pending'), get('automation/paper/decisions', 'Paper decisions'), get('sandbox/status', 'Sandbox')]);
    out.push(paperFillRows(fills ?? []), pendingRows(pending ?? []), decisionRows(decisions ?? []));
    if (sandbox?.configured) out.push(sandboxRows(await get('sandbox/commands', 'Sandbox commands') ?? []));
    if (includeBroker) {
      const brokers = (await get('brokers', 'Brokers') ?? []).filter(b => b.authorized);
      if (!brokers.length) issues.push('Broker: no authorized broker; connect one in Connections to see its orders.');
      // The broker connection allows one call a second, so these run one after another.
      for (const b of brokers) {
        const orders = await get(`brokers/${b.provider}/data/orders`, `${b.provider} orders`); await pause(1100);
        const trades = await get(`brokers/${b.provider}/data/trades`, `${b.provider} trades`); await pause(1100);
        out.push(brokerRows(b.provider, orders?.data ?? [], trades?.data ?? []));
      }
    }
    setRows(mergeRows(...out)); setNotes(issues); setLoadedAt(Date.now()); setBusy(false);
  }
  useEffect(() => { void load(false); }, []);

  const shown = filterRows(rows, {sources, text});
  return <>
    <section aria-labelledby="orders-heading">
      <h2 id="orders-heading">All orders</h2>
      <p>Paper fills, pending paper orders, automated paper decisions and broker sandbox commands. <strong>Load broker orders</strong> adds today's Upstox or Zerodha orders and trades, read-only. Nothing here places, changes or cancels a real order.</p>
      <div className="action-row">
        <button disabled={busy} onClick={() => void load(false)}>{busy ? 'Loading…' : 'Refresh'}</button>
        <button className="secondary" disabled={busy} onClick={() => void load(true)}>Load broker orders</button>
        {onNavigate && <button className="secondary" onClick={() => onNavigate('Paper orders')}>Place a paper order</button>}
      </div>
      {notes.length > 0 && <ul role="status" className="order-notes">{notes.map(n => <li key={n}>{n}</li>)}</ul>}
      <fieldset className="overlay-picker"><legend>Show</legend>{Object.entries(SOURCES).map(([k, label]) => <label key={k}><input type="checkbox" checked={sources.includes(k)} onChange={e => setSources(s => e.target.checked ? [...s, k] : s.filter(x => x !== k))}/>{label} ({rows.filter(r => r.source === k).length})</label>)}</fieldset>
      <label>Filter by instrument, ID, status or detail<input value={text} onChange={e => setText(e.target.value)}/></label>
    </section>
    <section aria-label="Order list">
      {!shown.length ? <div className="empty-state"><strong>No orders to show</strong><p>{rows.length ? 'Nothing matches the filter.' : 'Orders appear here after paper trading, sandbox commands or loading broker orders.'}</p></div> :
        <div className="table-scroll"><table aria-label="Orders">
          <thead><tr><th>Time (IST)</th><th>Source</th><th>Instrument</th><th>Side</th><th>Quantity</th><th>Price</th><th>Status</th><th>Detail</th><th>ID</th></tr></thead>
          <tbody>{shown.map(r => <tr key={r.key}><td>{time(r.time)}</td><td>{SOURCES[r.source]}</td><td>{typeof r.instrument === 'string' && r.instrument.startsWith('NSE_EQ|') ? <InstrumentName names={names} instrument={r.instrument}/> : r.instrument ?? '—'}</td><td>{r.side ?? '—'}</td><td>{r.quantity ?? '—'}</td><td>{r.pricePaise ? rupees(r.pricePaise) : '—'}</td><td>{r.status}</td><td>{r.detail}</td><td><code>{String(r.id ?? '').slice(0, 24)}</code></td></tr>)}</tbody>
        </table></div>}
      {loadedAt && <p><small>Loaded {time(loadedAt)}. Paper fills show the latest 200.</small></p>}
    </section>
  </>;
}
