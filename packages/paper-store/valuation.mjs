export function markPortfolio(book,feed,now=Date.now()){
 if(!book||!Array.isArray(book.positions)||!Number.isSafeInteger(now))throw Error('Invalid paper valuation');
 const quotes=new Map((feed?.quotes||[]).map(q=>[q.instrument,q]));
 let total=0n,unrealized=0n,missing=0;
 const positions=book.positions.map(p=>{
  const q=quotes.get(p.instrument);
  const valid=feed?.state==='CONNECTED'&&q&&!q.stale&&typeof q.pricePaise==='string'&&/^[1-9][0-9]{0,9}$/.test(q.pricePaise)&&Number.isSafeInteger(q.lastTradeAt)&&Number.isSafeInteger(q.receivedAt)&&q.lastTradeAt<=now&&q.receivedAt<=now&&now-q.lastTradeAt<=15000&&now-q.receivedAt<=15000;
  if(!valid){missing++;return {...p,markPaise:null,marketValuePaise:null,unrealizedPnlPaise:null,markTimestamp:null,source:'UNAVAILABLE'};}
  const value=BigInt(p.quantity)*BigInt(q.pricePaise),pnl=value-BigInt(p.costPaise);total+=value;unrealized+=pnl;
  return {...p,markPaise:q.pricePaise,marketValuePaise:String(value),unrealizedPnlPaise:String(pnl),markTimestamp:q.lastTradeAt,source:'OBSERVED_UPSTOX_LTPC'};
 });
 const complete=missing===0;
 return {...book,positions,markToMarketAvailable:complete,unpricedPositions:missing,marketValuePaise:complete?String(total):null,unrealizedPnlPaise:complete?String(unrealized):null,equityPaise:complete?String(BigInt(book.cashPaise)+total):null,totalPnlPaise:complete?String(BigInt(book.realizedPnlPaise)+unrealized):null,valuedAt:now,source:positions.length?'OBSERVED_LTPC_WHEN_FRESH':'CASH_ONLY',limitations:'Paper valuation only; not broker equity or executable bid/ask. Recorded simulated fees included in cost/P&L; unmodeled charges and exit fees excluded. Missing or stale marks never become zero-valued positions.'};
}
