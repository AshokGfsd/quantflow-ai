import {markPortfolio} from './valuation.mjs';
export function optionalRiskAmount(v){
 if(v!==undefined&&v!==null&&(typeof v!=='string'||!/^[1-9][0-9]{0,17}$/.test(v)))throw Error('Invalid portfolio risk amount');
 return v;
}
export function checkPortfolioEntry({limits,book,instrument,quantity,price,fee,feed,now}){
 if(!limits)return;
 const total=quantity*price+fee,prior=book.positions.find(p=>p.instrument===instrument);
 const cost=BigInt(prior?.costPaise??0)+total;
 if(limits.max_instrument_cost!=null&&cost>BigInt(limits.max_instrument_cost))throw Error('Invalid operation: instrument cost concentration limit reached');
 if(limits.max_open_loss==null)return;
 const maximum=BigInt(limits.max_open_loss);
 if(total>BigInt(book.cashPaise))throw Error('Insufficient virtual funds');
 const positions=book.positions.filter(p=>p.instrument!==instrument).concat({instrument,quantity:String(BigInt(prior?.quantity??0)+quantity),costPaise:String(cost)});
 const current=markPortfolio(book,feed,now);
 const projected=markPortfolio({...book,cashPaise:String(BigInt(book.cashPaise)-total),positions},feed,now);
 if(!current.markToMarketAvailable||!projected.markToMarketAvailable)throw Error('Invalid operation: fresh observed marks required for all positions and proposed instrument');
 // Gross unrealized losses do not allow profitable positions to mask losing positions.
 const gross=v=>v.positions.reduce((sum,p)=>{const loss=BigInt(p.unrealizedPnlPaise);return sum+(loss<0n?-loss:0n);},0n);
 if(gross(current)>=maximum||gross(projected)>=maximum)throw Error('Invalid operation: gross open unrealized loss limit reached');
}

const CONTROL_FIELDS={maxRiskPerTrade:'max_risk_per_trade',maxOrdersPerMinute:'max_orders_per_minute',maxPriceDeviationBps:'max_price_deviation_bps',maxConsecutiveLosses:'max_consecutive_losses'};
export const ENTRY_CONTROL_KEYS=Object.freeze(Object.keys(CONTROL_FIELDS));
// Optional entry controls. undefined leaves a value unchanged, null clears it.
export function validateEntryControls(raw){
 const out={};
 for(const k of ENTRY_CONTROL_KEYS){
  const v=raw?.[k];if(v===undefined||v===null){out[k]=v;continue;}
  if(k==='maxRiskPerTrade'){optionalRiskAmount(v);out[k]=v;continue;}
  const max={maxOrdersPerMinute:600,maxPriceDeviationBps:5000,maxConsecutiveLosses:100}[k];
  if(!Number.isInteger(v)||v<1||v>max)throw Error('Invalid entry control: '+k);
  out[k]=v;
 }
 return out;
}
export function controlsView(row){return Object.fromEntries(ENTRY_CONTROL_KEYS.map(k=>{const v=row?.[CONTROL_FIELDS[k]];return [k,v==null?null:k==='maxRiskPerTrade'?String(v):Number(v)];}));}
export function controlsRow(prior,patch){return Object.fromEntries(ENTRY_CONTROL_KEYS.map(k=>[CONTROL_FIELDS[k],patch[k]===undefined?prior?.[CONTROL_FIELDS[k]]??null:patch[k]]));}

// Limits checked inside the ledger transaction, before the fill.
export function checkEntryControls({controls,value,fee,stopLossBps,recentOrders,consecutiveLosses}){
 if(!controls)return;
 if(controls.max_risk_per_trade!=null){
  // With an automated stop-loss the trade risks value x stop; without one, all of it.
  const risk=(stopLossBps==null?value:(value*BigInt(stopLossBps)+9999n)/10000n)+fee;
  if(risk>BigInt(controls.max_risk_per_trade))throw Error('Invalid operation: risk per trade limit reached');
 }
 if(controls.max_orders_per_minute!=null&&recentOrders>=Number(controls.max_orders_per_minute))throw Error('Invalid operation: order rate limit reached');
 if(controls.max_consecutive_losses!=null&&consecutiveLosses>=Number(controls.max_consecutive_losses))throw Error('Invalid operation: circuit breaker tripped after '+consecutiveLosses+' consecutive losing trades today');
}
// The fill price must stay within the band around a fresh observed quote.
export function checkPriceBand({controls,instrument,price,feed,now}){
 if(controls?.max_price_deviation_bps==null)return;
 const q=feed?.state==='CONNECTED'?(feed.quotes||[]).find(x=>x.instrument===instrument):null;
 const fresh=q&&!q.stale&&typeof q.pricePaise==='string'&&/^[1-9][0-9]{0,9}$/.test(q.pricePaise)&&Number.isSafeInteger(q.lastTradeAt)&&q.lastTradeAt<=now&&now-q.lastTradeAt<=15000;
 if(!fresh)throw Error('Invalid operation: price deviation limit needs a fresh observed quote');
 const ref=BigInt(q.pricePaise),gap=price>ref?price-ref:ref-price;
 if(gap*10000n>ref*BigInt(controls.max_price_deviation_bps))throw Error('Invalid operation: price deviation limit reached');
}
