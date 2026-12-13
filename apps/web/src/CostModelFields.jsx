import React, {useState} from 'react';

// Builds the backtest cost model from the form's fields, or null for the strategy's flat feeBps.
export function costModelFrom(values) {
  if (values.costKind !== 'NSE_EQ_STATUTORY') return null;
  const paise = (v, name) => { const n = Number(v || 0); if (!Number.isSafeInteger(n) || n < 0) throw Error(name + ' must be whole paise'); return n; };
  return {
    kind: 'NSE_EQ_STATUTORY',
    product: values.costProduct,
    brokerage: {bps: paise(values.brokerageBps, 'Brokerage basis points'), minPaise: paise(values.brokerageMinPaise, 'Minimum brokerage'), maxPaise: paise(values.brokerageMaxPaise, 'Maximum brokerage')},
    dpSellPaise: values.costProduct === 'DELIVERY' ? paise(values.dpSellPaise, 'DP charge') : 0
  };
}

export default function CostModelFields({prefix = ''}) {
  const [kind, setKind] = useState('NSE_EQ_STATUTORY'), [product, setProduct] = useState('DELIVERY');
  const id = name => prefix + name;
  return <fieldset className="cost-model">
    <legend>Transaction costs</legend>
    <label htmlFor={id('costKind')}>Cost model<select id={id('costKind')} name="costKind" value={kind} onChange={e => setKind(e.target.value)}>
      <option value="NSE_EQ_STATUTORY">NSE statutory charges + brokerage</option>
      <option value="FLAT_BPS">Strategy feeBps only (flat)</option>
    </select></label>
    {kind === 'NSE_EQ_STATUTORY' && <>
      <label htmlFor={id('costProduct')}>Product<select id={id('costProduct')} name="costProduct" value={product} onChange={e => setProduct(e.target.value)}>
        <option value="DELIVERY">Delivery (CNC): STT 0.1% both sides, stamp 0.015% on buy</option>
        <option value="INTRADAY">Intraday (MIS): STT 0.025% on sell, stamp 0.003% on buy</option>
      </select></label>
      <label htmlFor={id('brokerageBps')}>Brokerage (basis points of order value)<input id={id('brokerageBps')} name="brokerageBps" type="number" min="0" max="1000" step="1" defaultValue="0"/></label>
      <label htmlFor={id('brokerageMinPaise')}>Minimum brokerage per order (paise)<input id={id('brokerageMinPaise')} name="brokerageMinPaise" type="number" min="0" step="1" defaultValue="2000"/></label>
      <label htmlFor={id('brokerageMaxPaise')}>Maximum brokerage per order (paise)<input id={id('brokerageMaxPaise')} name="brokerageMaxPaise" type="number" min="0" step="1" defaultValue="2000"/></label>
      {product === 'DELIVERY' && <label htmlFor={id('dpSellPaise')}>DP charge per delivery sell (paise)<input id={id('dpSellPaise')} name="dpSellPaise" type="number" min="0" step="1" defaultValue="2000"/></label>}
      <small>Defaults model a flat ₹20 per order and a ₹20 DP charge. Set them to your broker's plan. Statutory rates are verified from 1 March 2026; GST is 18% on brokerage, transaction, SEBI and DP charges.</small>
    </>}
  </fieldset>;
}

const CHARGE_LABELS = [['brokerage', 'Brokerage'], ['stt', 'STT'], ['exchange', 'Exchange transaction'], ['sebi', 'SEBI fee'], ['stamp', 'Stamp duty'], ['dp', 'DP charges'], ['gst', 'GST'], ['total', 'Total']];

export function ChargesTable({charges, money}) {
  if (!charges) return null;
  return <div className="table-scroll"><table>
    <caption>Simulated transaction costs</caption>
    <thead><tr><th>Charge</th><th>Amount</th></tr></thead>
    <tbody>{CHARGE_LABELS.map(([k, label]) => <tr key={k}><td>{k === 'total' ? <strong>{label}</strong> : label}</td><td>{k === 'total' ? <strong>{money(charges[k])}</strong> : money(charges[k])}</td></tr>)}</tbody>
  </table></div>;
}
