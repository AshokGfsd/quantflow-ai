// Read-only snapshots. No quote is accepted as an executable order.
const equity=k=>typeof k==='string'&&/^NSE_EQ\|[A-Z0-9]{12}$/.test(k);
const index=k=>typeof k==='string'&&/^NSE_INDEX\|[A-Za-z0-9][A-Za-z0-9 &_.-]{0,79}$/.test(k);
const option=k=>typeof k==='string'&&/^NSE_FO\|[0-9]{1,12}$/.test(k);
const invalid=()=>{throw Error('Invalid market snapshot response');};
const object=v=>v&&typeof v==='object'&&!Array.isArray(v);
const paise=v=>{
 if(v==null)return null;
 if(typeof v!=='number'||!Number.isFinite(v)||v<0||v>10000000)invalid();
 const p=Math.round(v*100);if(Math.abs(v*100-p)>1e-5)invalid();return String(p);
};
const count=v=>{if(v==null)return null;if(!Number.isSafeInteger(v)||v<0)invalid();return String(v);};
const finite=v=>{if(v==null)return null;if(typeof v!=='number'||!Number.isFinite(v)||Math.abs(v)>1e12)invalid();return v;};
const nonnegative=v=>{const n=finite(v);if(n!==null&&n<0)invalid();return n;};
const iso=v=>{if(typeof v!=='string'||!/T.*(?:Z|[+-]\d{2}:\d{2})$/.test(v)||!Number.isFinite(Date.parse(v)))invalid();return Date.parse(v);};
export function depthInstrument(v){if(!equity(v))throw Error('Invalid cash-equity instrument key');return v;}
export function chainRequest(v){
 if(!object(v)||!equity(v.underlying)&&!index(v.underlying)||typeof v.expiry!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(v.expiry)||!Number.isFinite(Date.parse(v.expiry))||new Date(v.expiry).toISOString().slice(0,10)!==v.expiry)throw Error('Invalid option chain request');
 return {underlying:v.underlying,expiry:v.expiry};
}
function depthLevels(rows,side){
 if(!Array.isArray(rows)||rows.length>5)invalid();
 const levels=rows.map(x=>{if(!object(x))invalid();const pricePaise=paise(x.price),quantity=count(x.quantity),orders=count(x.orders);if(pricePaise===null||quantity===null||orders===null)invalid();return {pricePaise,quantity,orders};});
 const active=levels.filter(l=>l.pricePaise!=='0'&&l.quantity!=='0');
 if(active.some((l,i)=>i>0&&(side==='BUY'?BigInt(l.pricePaise)>=BigInt(active[i-1].pricePaise):BigInt(l.pricePaise)<=BigInt(active[i-1].pricePaise))))invalid();
 return levels;
}
export function normalizeDepth(response,instrument,now=Date.now()){
 depthInstrument(instrument);
 if(response?.status!=='success'||!object(response.data)||Object.keys(response.data).length!==1)invalid();
 const q=Object.values(response.data)[0];
 if(!object(q)||q.instrument_token!==instrument||typeof q.symbol!=='string'||q.symbol.length<1||q.symbol.length>100||!object(q.depth))invalid();
 const bids=depthLevels(q.depth.buy,'BUY'),asks=depthLevels(q.depth.sell,'SELL'),snapshotAt=iso(q.timestamp);
 if(snapshotAt>now+60000)invalid();
 const bestBid=bids.find(l=>l.quantity!=='0'&&l.pricePaise!=='0'),bestAsk=asks.find(l=>l.quantity!=='0'&&l.pricePaise!=='0');
 const spread=bestBid&&bestAsk?BigInt(bestAsk.pricePaise)-BigInt(bestBid.pricePaise):null;
 return {instrument,symbol:q.symbol,lastPricePaise:paise(q.last_price),bids,asks,volume:count(q.volume),snapshotAt,retrievedAt:now,stale:snapshotAt>now||now-snapshotAt>15000,spreadPaise:spread!==null&&spread>=0n?String(spread):null,crossed:spread!==null&&spread<0n,source:'AUTHORIZED_UPSTOX_REST_DEPTH',executionAllowed:false};
}
function leg(value){
 if(value==null)return null;
 if(!object(value)||!option(value.instrument_key)||!object(value.market_data)||!object(value.option_greeks))invalid();
 const d=value.market_data,g=value.option_greeks;
 const delta=finite(g.delta);if(delta!==null&&(delta< -1||delta>1))invalid();
 return {instrument:value.instrument_key,ltpPaise:paise(d.ltp),bidPaise:paise(d.bid_price),askPaise:paise(d.ask_price),bidQuantity:count(d.bid_qty),askQuantity:count(d.ask_qty),volume:count(d.volume),oi:count(d.oi),previousOi:count(d.prev_oi),greeks:{delta,gamma:finite(g.gamma),theta:finite(g.theta),vega:finite(g.vega),ivPercent:nonnegative(g.iv)}};
}
export function normalizeChain(response,request,now=Date.now()){
 const {underlying,expiry}=chainRequest(request);
 if(response?.status!=='success'||!Array.isArray(response.data)||response.data.length>1000)invalid();
 const seen=new Set(),keys=new Set();
 const strikes=response.data.map(r=>{
  if(!object(r)||r.underlying_key!==underlying||r.expiry!==expiry)invalid();
  const strikePaise=paise(r.strike_price);
  if(strikePaise===null||strikePaise==='0'||seen.has(strikePaise))invalid();seen.add(strikePaise);
  const call=leg(r.call_options),put=leg(r.put_options);
  if(!call&&!put)invalid();
  for(const x of [call,put])if(x){if(keys.has(x.instrument))invalid();keys.add(x.instrument);}
  return {strikePaise,spotPaise:paise(r.underlying_spot_price),pcr:nonnegative(r.pcr),call,put};
 }).sort((a,b)=>Number(BigInt(a.strikePaise)-BigInt(b.strikePaise)));
 return {underlying,expiry,strikes,retrievedAt:now,exchangeTimestamp:null,source:'AUTHORIZED_UPSTOX_OPTION_CHAIN_SNAPSHOT',executionAllowed:false};
}
