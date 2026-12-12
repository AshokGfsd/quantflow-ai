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

// Today's marked P&L: current equity minus start-of-day equity, with positions held at the start
// of the day valued at the exchange's previous close. Unavailable unless every price it needs is fresh.
export function markDay(book,feed,now=Date.now()){
 const sod=book?.startOfDay;
 if(!sod?.reliable)return {available:false,reason:'Start-of-day ledger state unavailable',missing:[]};
 const current=markPortfolio(book,feed,now),quotes=new Map((feed?.quotes||[]).map(q=>[q.instrument,q]));
 const missing=new Set(current.positions.filter(p=>p.markPaise===null).map(p=>p.instrument));
 let sodValue=0n;
 for(const p of sod.positions){
  const q=quotes.get(p.instrument),close=q?.previousClosePaise;
  if(feed?.state!=='CONNECTED'||!q||q.stale||typeof close!=='string'||!/^[1-9][0-9]{0,9}$/.test(close)){missing.add(p.instrument);continue;}
  sodValue+=BigInt(p.quantity)*BigInt(close);
 }
 if(missing.size)return {available:false,reason:'Fresh last-traded prices and previous closes required',missing:[...missing].sort()};
 const sodEquity=BigInt(sod.cashPaise)+sodValue,equity=BigInt(current.equityPaise);
 return {available:true,startOfDayEquityPaise:String(sodEquity),equityPaise:String(equity),dayPnlPaise:String(equity-sodEquity),valuedAt:now,method:'EQUITY_CHANGE_FROM_PREVIOUS_CLOSE',limitations:'Paper only. Positions held overnight are valued at the previous close from the authorized feed; recorded simulated fees are included; exit costs are not.'};
}
