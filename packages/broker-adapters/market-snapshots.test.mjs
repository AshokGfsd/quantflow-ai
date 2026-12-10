import {test} from 'node:test';import assert from 'node:assert/strict';
import {normalizeDepth,normalizeChain,chainRequest} from './market-snapshots.mjs';
import {BrokerAdapter} from './adapters.mjs';
const instrument='NSE_EQ|INE002A01018',underlying='NSE_INDEX|Nifty 50',expiry='2026-12-31',now=Date.parse('2026-12-10T10:00:00+05:30');
const depth={status:'success',data:{symbol:{instrument_token:instrument,symbol:'TEST',timestamp:new Date(now).toISOString(),last_price:100.05,volume:200,depth:{buy:[{price:100,quantity:10,orders:1}],sell:[{price:100.1,quantity:20,orders:2}]}}}};
const leg=(key,delta)=>({instrument_key:key,market_data:{ltp:10.25,bid_price:10.2,ask_price:10.3,bid_qty:10,ask_qty:20,volume:100,oi:500,prev_oi:450},option_greeks:{delta,theta:-.1,gamma:.01,vega:.2,iv:15.5}});
const strike=(p)=>({expiry,underlying_key:underlying,strike_price:p,underlying_spot_price:24001,pcr:1.2,call_options:leg('NSE_FO|'+p,.5),put_options:leg('NSE_FO|'+(p+1),-.5)});
const chain={status:'success',data:[strike(24100),strike(24000)]};
test('depth normalizes paise, freshness and spread; rejects wrong instrument and malformed book',()=>{
 const r=normalizeDepth(depth,instrument,now);assert.equal(r.spreadPaise,'10');assert.equal(r.lastPricePaise,'10005');assert.equal(r.bids[0].quantity,'10');assert.equal(r.executionAllowed,false);
 assert.equal(normalizeDepth(depth,instrument,now+16000).stale,true);
 assert.throws(()=>normalizeDepth(depth,instrument,now-61000));
 assert.throws(()=>normalizeDepth(depth,'NSE_EQ|INE848E01016',now));
 const wrong=structuredClone(depth);wrong.data.symbol.depth.buy.push({price:101,quantity:2,orders:1});assert.throws(()=>normalizeDepth(wrong,instrument,now));
});
test('option chain validates request binding, sorts strikes and preserves missing values',()=>{
 const r=normalizeChain(chain,{underlying,expiry},now);assert.equal(r.strikes[0].strikePaise,'2400000');assert.equal(r.strikes[0].put.greeks.delta,-.5);assert.equal(r.exchangeTimestamp,null);assert.equal(r.executionAllowed,false);
 assert.throws(()=>normalizeChain(chain,{underlying,expiry:'2027-01-01'},now));
 assert.throws(()=>normalizeChain({status:'success',data:[strike(24000),strike(24000)]},{underlying,expiry},now));
 assert.throws(()=>chainRequest({underlying:'https://evil.test',expiry}));assert.throws(()=>chainRequest({underlying,expiry:'2026-02-30'}));
});
test('broker adapters use official fixed GET endpoints and no user URL',async()=>{
 const adapter=new BrokerAdapter('upstox',async(url,opts)=>{const u=new URL(url);assert.equal(u.origin,'https://api.upstox.com');assert.equal(opts.method,'GET');assert.equal(opts.headers.Authorization,'Bearer test-token');
 if(u.pathname==='/v3/market-quote/quotes'){assert.equal(u.searchParams.get('instrument_key'),instrument);return Response.json(depth);}
 assert.equal(u.pathname,'/v2/option/chain');assert.equal(u.searchParams.get('expiry_date'),expiry);return Response.json(chain);},()=>now);
 assert.equal((await adapter.depth({},'test-token',{instrument})).symbol,'TEST');
 assert.equal((await adapter.optionChain({},'test-token',{underlying,expiry})).strikes.length,2);
 await assert.rejects(adapter.depth({},'test-token',{instrument:'NSE_FO|123'}));
});
