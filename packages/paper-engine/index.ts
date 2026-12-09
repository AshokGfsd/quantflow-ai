// Pure paper-only cash equity ledger. All money is integer paise.
export type Side = 'BUY' | 'SELL';
export type Account = { cash: bigint; positions: ReadonlyMap<string,bigint>; processed: ReadonlySet<string>; halted: boolean };
export type Order = { id: string; instrument: string; side: Side; quantity: bigint; mode: 'PAPER' };
export type Quote = { instrument: string; price: bigint; timestampMs: number; feePaise?: bigint };
export type Limits = { maxOrderValue: bigint; maxPositionQuantity: bigint; maxQuoteAgeMs: number };
export function paperFee(value:bigint,bps:number):bigint {
  if(typeof value!=='bigint'||value<=0n||!Number.isInteger(bps)||bps<0||bps>1000)throw Error('Invalid simulated fee');
  return (value*BigInt(bps)+9999n)/10000n;
}
export function createAccount(cash: bigint): Account {
  if (typeof cash !== 'bigint' || cash < 0n) throw new Error('Invalid virtual capital');
  return {cash, positions: new Map(), processed: new Set(), halted: false};
}
export function executePaper(account: Account, order: Order, quote: Quote, limits: Limits, nowMs: number): Account {
  if (order.mode !== 'PAPER') throw new Error('Live execution unavailable');
  if (account.halted) throw new Error('Paper execution paused');
  if (!order.id.trim() || !order.instrument.trim() || order.instrument !== quote.instrument) throw new Error('Invalid order identity');
  if (account.processed.has(order.id)) throw new Error('Duplicate order');
  if (order.side !== 'BUY' && order.side !== 'SELL') throw new Error('Invalid side');
  if (typeof order.quantity !== 'bigint' || typeof quote.price !== 'bigint' || order.quantity <= 0n || quote.price <= 0n) throw new Error('Invalid quantity or price');
  if (typeof limits.maxOrderValue !== 'bigint' || typeof limits.maxPositionQuantity !== 'bigint' || limits.maxOrderValue <= 0n || limits.maxPositionQuantity <= 0n || !Number.isSafeInteger(limits.maxQuoteAgeMs) || limits.maxQuoteAgeMs <= 0) throw new Error('Invalid limits');
  if (!Number.isSafeInteger(nowMs) || !Number.isSafeInteger(quote.timestampMs) || quote.timestampMs < 0 || nowMs < quote.timestampMs || nowMs - quote.timestampMs > limits.maxQuoteAgeMs) throw new Error('Invalid or stale quote');
  const value = order.quantity * quote.price;
  const fee=quote.feePaise??0n;
  if(typeof fee!=='bigint'||fee<0n||fee>value)throw Error('Invalid simulated fee');
  const held = account.positions.get(order.instrument) ?? 0n;
  if (value > limits.maxOrderValue) throw new Error('Order value limit');
  const nextHeld = order.side === 'BUY' ? held + order.quantity : held - order.quantity;
  if (nextHeld < 0n) throw new Error('Insufficient holdings');
  if (order.side === 'BUY' && nextHeld > limits.maxPositionQuantity) throw new Error('Position limit');
  const cash = order.side === 'BUY' ? account.cash - value - fee : account.cash + value - fee;
  if (cash < 0n) throw new Error('Insufficient virtual funds');
  const positions = new Map(account.positions);
  if (nextHeld === 0n) positions.delete(order.instrument); else positions.set(order.instrument, nextHeld);
  return {cash, positions, processed: new Set([...account.processed, order.id]), halted: account.halted};
}
