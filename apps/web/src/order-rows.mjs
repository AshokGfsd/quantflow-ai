// Turns every order source into one row shape for the Orders page.
export const SOURCES = {PAPER_FILL: 'Paper fill', PAPER_PENDING: 'Paper pending', PAPER_DECISION: 'Paper decision', SANDBOX: 'Broker sandbox', BROKER_ORDER: 'Broker order', BROKER_TRADE: 'Broker trade'};
const ORIGIN = {MANUAL_SIMULATION: 'manual', AUTOMATED_OBSERVED_LTPC: 'automatic', PENDING_OBSERVED_LTPC: 'pending order'};

export function paperFillRows(fills = []) {
  return fills.map(f => ({key: 'fill:' + f.orderId, source: 'PAPER_FILL', time: Number(f.executedAtMs), instrument: f.instrument, side: f.side, quantity: f.quantity, pricePaise: f.price, status: 'Filled', detail: ORIGIN[f.dataSource] ?? f.dataSource, id: f.orderId}));
}
export function pendingRows(pending = []) {
  return pending.map(p => ({key: 'pending:' + p.id, source: 'PAPER_PENDING', time: p.createdAt, instrument: p.instrument, side: p.side, quantity: p.quantity, pricePaise: p.thresholdPrice, status: p.state, detail: `${p.type} · ${p.filledQuantity} filled`, id: p.id}));
}
// Automated decisions that produced an order attempt (BUY or EXIT); holds and skips are not orders.
export function decisionRows(decisions = []) {
  return decisions.filter(d => d.decision === 'BUY' || d.decision === 'EXIT').map(d => ({key: 'decision:' + d.id, source: 'PAPER_DECISION', time: d.candleTimestamp + 60_000, instrument: d.instrument, side: d.decision === 'BUY' ? 'BUY' : 'SELL', quantity: d.report?.quantity ?? null, pricePaise: d.report?.simulatedPricePaise ?? null, status: d.state, detail: d.riskResult === 'BLOCKED' ? d.report?.risk?.reason ?? 'Blocked' : d.report?.reason ?? '', id: d.id}));
}
export function sandboxRows(commands = []) {
  return commands.map(c => {
    const p = c.payload ?? {};
    return {key: 'sandbox:' + c.id, source: 'SANDBOX', time: c.createdAt, instrument: p.instrument_token ?? p.instrument ?? null, side: p.transaction_type ?? p.side ?? null, quantity: p.quantity ?? null, pricePaise: typeof p.price === 'number' ? String(Math.round(p.price * 100)) : null, status: c.state, detail: c.action + (c.brokerOrderId ? ' · ' + c.brokerOrderId : ''), id: c.id};
  });
}
export function brokerRows(provider, orders = [], trades = []) {
  const name = provider === 'upstox' ? 'Upstox' : 'Zerodha';
  return [
    ...orders.map(o => ({key: `${provider}:order:${o.orderId}`, source: 'BROKER_ORDER', time: o.time, instrument: o.symbol ?? o.instrument, side: o.side, quantity: o.quantity, pricePaise: o.averagePricePaise ?? o.pricePaise, status: o.status, detail: `${name} · ${o.orderType ?? ''} ${o.filledQuantity ?? 0} filled${o.statusMessage ? ' · ' + o.statusMessage : ''}`.trim(), id: o.orderId})),
    ...trades.map(t => ({key: `${provider}:trade:${t.tradeId}`, source: 'BROKER_TRADE', time: t.time, instrument: t.symbol, side: t.side, quantity: t.quantity, pricePaise: t.pricePaise, status: 'Traded', detail: `${name} · order ${t.orderId}`, id: t.tradeId})),
  ];
}
export function mergeRows(...lists) {
  return lists.flat().sort((a, b) => (b.time ?? 0) - (a.time ?? 0) || a.key.localeCompare(b.key));
}
export function filterRows(rows, {sources, text = ''}) {
  const q = text.trim().toLowerCase();
  return rows.filter(r => sources.includes(r.source) && (!q || [r.instrument, r.id, r.status, r.detail].some(v => String(v ?? '').toLowerCase().includes(q))));
}
