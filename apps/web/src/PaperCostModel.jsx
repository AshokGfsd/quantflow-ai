import React, {useEffect, useState} from 'react';
import CostModelFields, {costModelFrom} from './CostModelFields.jsx';

const describe = m => m ? `NSE ${m.product.toLowerCase()} statutory charges, brokerage ${m.brokerage.bps} bps (₹${m.brokerage.minPaise / 100}–₹${m.brokerage.maxPaise / 100} per order)${m.product === 'DELIVERY' ? `, DP ₹${m.dpSellPaise / 100} per sell` : ''}` : 'Flat fee basis points set on each order or strategy';

export default function PaperCostModel({api}) {
  const [model, setModel] = useState(undefined), [error, setError] = useState(''), [busy, setBusy] = useState(false);
  async function run(fn) { setBusy(true); setError(''); try { setModel((await fn()).costModel); } catch (e) { setError(e.message); } finally { setBusy(false); } }
  useEffect(() => { void run(() => api('paper/cost-model')); }, []);
  return <section className="paper-cost-panel" aria-labelledby="paper-cost-heading">
    <h2 id="paper-cost-heading">Paper trading charges</h2>
    <p>Applies to every new paper fill: manual, automated and pending. Earlier fills keep the charges they were recorded with.</p>
    {error && <p role="alert" className="alert">{error}</p>}
    {model !== undefined && <p>Current: <strong>{describe(model)}</strong></p>}
    <form className="terminal-form" onSubmit={e => { e.preventDefault(); const v = Object.fromEntries(new FormData(e.currentTarget)); void run(() => api('paper/cost-model', {costModel: costModelFrom(v)})); }}>
      <CostModelFields prefix="paper-"/>
      <button disabled={busy}>Save paper charges</button>
    </form>
  </section>;
}
