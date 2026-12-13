import {depthInstrument,chainRequest,normalizeDepth,normalizeChain} from './market-snapshots.mjs';
import {normalizeUpstoxHolidays} from '../market-data/calendar.mjs';
import {createHash} from 'node:crypto';
export const PROVIDERS=['upstox','zerodha'];
const paths={
 upstox:{profile:'/v2/user/profile',funds:'/v3/user/get-funds-and-margin',holdings:'/v2/portfolio/long-term-holdings',positions:'/v2/portfolio/short-term-positions',orders:'/v2/order/retrieve-all',trades:'/v2/order/trades/get-trades-for-day'},
 zerodha:{profile:'/user/profile',funds:'/user/margins',holdings:'/portfolio/holdings',positions:'/portfolio/positions',orders:'/orders',trades:'/trades'}
};
const hosts={upstox:'https://api.upstox.com',zerodha:'https://api.kite.trade'};
export function providerCheck(p){if(!PROVIDERS.includes(p))throw Error('Invalid broker provider');return p;}
export function expiryCutoff(provider,now){
 providerCheck(provider);
 const offset=19800000,local=new Date(now+offset),h=provider==='upstox'?3:6,m=provider==='upstox'?30:0;
 let target=Date.UTC(local.getUTCFullYear(),local.getUTCMonth(),local.getUTCDate(),h,m)-offset;
 if(target<=now)target+=86400000;return target;
}
export function credentials(raw,provider){
 if(!raw||typeof raw.apiKey!=='string'||typeof raw.apiSecret!=='string'||!/^[A-Za-z0-9_.-]{1,256}$/.test(raw.apiKey)||raw.apiSecret.length<1||raw.apiSecret.length>1024||/[\u0000-\u001f]/.test(raw.apiSecret))throw Error('Invalid broker API credentials');
 // An Upstox app key is a 36-character UUID. A login token pasted here has the key charset but is hundreds of characters long, and Upstox then answers UDAPI100068.
 if(provider==='upstox'&&!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(raw.apiKey))throw Error('Invalid Upstox API key: it must be the 36-character key shown for your app in the Upstox developer console (like 1a2b3c4d-1234-5678-9abc-0123456789ab), not an access token');
 if(provider==='upstox'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(raw.apiSecret))throw Error('Invalid Upstox API secret: this looks like an app key; the key and secret may be swapped');
 return {apiKey:raw.apiKey,apiSecret:raw.apiSecret};
}
export function authUrl(provider,config,redirect,state){
 providerCheck(provider);
 if(provider==='upstox'){
  const u=new URL(hosts.upstox+'/v2/login/authorization/dialog');u.search=new URLSearchParams({client_id:config.apiKey,redirect_uri:redirect,response_type:'code',state});return u.href;
 }
 const u=new URL('https://kite.zerodha.com/connect/login');u.search=new URLSearchParams({v:'3',api_key:config.apiKey,redirect_params:new URLSearchParams({state}).toString()});return u.href;
}
export function normalizeCandles(r){
 if(r.status!=='success'||!Array.isArray(r.data?.candles)||r.data.candles.length>20000)throw Error('Invalid historical response');
 const paise=v=>{if(typeof v!=='number'||!Number.isFinite(v)||v<=0||v>10000000)throw Error('Invalid candle price');const p=Math.round(v*100);if(Math.abs(v*100-p)>1e-5)throw Error('Invalid sub-paise price');return p;};
 const candles=r.data.candles.map(c=>{if(!Array.isArray(c)||c.length<6||typeof c[0]!=='string'||!/(Z|[+-]\d{2}:?\d{2})$/.test(c[0]))throw Error('Invalid candle');const [t,o,h,l,cl,v]=c;const row={timestamp:Date.parse(t),open:paise(o),high:paise(h),low:paise(l),close:paise(cl),volume:v};if(!Number.isSafeInteger(row.timestamp)||!Number.isSafeInteger(v)||v<0||row.low>Math.min(row.open,row.close)||row.high<Math.max(row.open,row.close))throw Error('Invalid candle');return row;}).sort((a,b)=>a.timestamp-b.timestamp);
 if(candles.some((c,i)=>i>0&&c.timestamp===candles[i-1].timestamp))throw Error('Invalid duplicate candles');
 return candles;
}
// Today's broker order book or trade list, read-only, reduced to the fields the Orders page shows.
export function normalizeOrderBook(provider,resource,data){
 if(!Array.isArray(data)||data.length>2000)throw Error('Invalid broker '+resource+' response');
 const text=(v,max=64)=>typeof v==='string'?v.slice(0,max):null,num=v=>typeof v==='number'&&Number.isFinite(v)?v:typeof v==='string'&&/^-?\d+(\.\d+)?$/.test(v)?Number(v):null;
 const paise=v=>{const n=num(v);return n===null||n<0||n>10000000?null:String(Math.round(n*100));};
 const time=v=>{if(typeof v!=='string')return null;const t=Date.parse(/[zZ]|[+-]\d{2}:?\d{2}$/.test(v)?v:v.replace(' ','T')+'+05:30');return Number.isFinite(t)?t:null;};
 const up=provider==='upstox';
 return data.filter(o=>o&&typeof o==='object').map(o=>resource==='orders'?{
  orderId:text(o.order_id),time:time(up?(o.order_timestamp??o.exchange_timestamp):o.order_timestamp),symbol:text(up?o.trading_symbol??o.tradingsymbol:o.tradingsymbol),instrument:text(up?o.instrument_token:String(o.instrument_token??''),128),exchange:text(o.exchange,16),
  side:['BUY','SELL'].includes(o.transaction_type)?o.transaction_type:null,product:text(o.product,16),orderType:text(o.order_type,16),quantity:num(o.quantity),filledQuantity:num(o.filled_quantity),
  pricePaise:paise(o.price),averagePricePaise:paise(o.average_price),status:text(o.status,40),statusMessage:text(o.status_message,160),tag:text(o.tag,40)
 }:{
  tradeId:text(o.trade_id),orderId:text(o.order_id),time:time(up?(o.exchange_timestamp??o.order_timestamp):(o.fill_timestamp??o.exchange_timestamp)),symbol:text(up?o.trading_symbol??o.tradingsymbol:o.tradingsymbol),exchange:text(o.exchange,16),
  side:['BUY','SELL'].includes(o.transaction_type)?o.transaction_type:null,product:text(o.product,16),quantity:num(up?o.quantity:o.quantity??o.filled),pricePaise:paise(up?o.average_price:o.average_price)
 });
}
// Candle intervals and the longest date span (to minus from, in days) each broker returns in one request.
// Upstox v3: 1–15 minutes one month, longer minutes and hours one quarter, days one decade, weeks unlimited.
// Kite: minute 60 days, 3/5 minutes 100, 15/30 minutes 200, 60 minutes 400, day 2000; no weekly candles.
export const HISTORY_INTERVALS=Object.freeze({
 '1m':{label:'1 minute',upstox:['minutes','1'],zerodha:'minute',maxDays:{upstox:30,zerodha:59},since:'2022-01-01'},
 '3m':{label:'3 minutes',upstox:['minutes','3'],zerodha:'3minute',maxDays:{upstox:30,zerodha:99},since:'2022-01-01'},
 '5m':{label:'5 minutes',upstox:['minutes','5'],zerodha:'5minute',maxDays:{upstox:30,zerodha:99},since:'2022-01-01'},
 '15m':{label:'15 minutes',upstox:['minutes','15'],zerodha:'15minute',maxDays:{upstox:30,zerodha:199},since:'2022-01-01'},
 '30m':{label:'30 minutes',upstox:['minutes','30'],zerodha:'30minute',maxDays:{upstox:88,zerodha:199},since:'2022-01-01'},
 '1h':{label:'1 hour',upstox:['hours','1'],zerodha:'60minute',maxDays:{upstox:88,zerodha:399},since:'2022-01-01'},
 '1d':{label:'1 day',upstox:['days','1'],zerodha:'day',maxDays:{upstox:3600,zerodha:1999},since:'2000-01-01'},
 '1w':{label:'1 week',upstox:['weeks','1'],zerodha:null,maxDays:{upstox:3600},since:'2000-01-01'},
});
export class BrokerAdapter {
 constructor(provider,fetcher=fetch,clock=Date.now){this.provider=providerCheck(provider);this.fetcher=fetcher;this.clock=clock;}
 async request(path,{method='GET',headers={},body}={}){
  const r=await this.fetcher(hosts[this.provider]+path,{method,headers:{Accept:'application/json',...headers},body,redirect:'error',signal:AbortSignal.timeout(15000)});
  if(!r.ok){await r.body?.cancel();const e=new Error(r.status===401||r.status===403?'Broker authorization unavailable':'Broker request unavailable');e.brokerStatus=r.status;throw e;}
  let size=0;const chunks=[];for await(const chunk of r.body){size+=chunk.length;if(size>4*1024*1024)throw Error('Broker response too large');chunks.push(Buffer.from(chunk));}
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
 }
 async exchange(config,redirect,code){
  if(typeof code!=='string'||!code.length||code.length>2048||/[\u0000-\u001f]/.test(code))throw Error('Invalid broker authorization code');
  const up=this.provider==='upstox';
  const body=up?new URLSearchParams({code,client_id:config.apiKey,client_secret:config.apiSecret,redirect_uri:redirect,grant_type:'authorization_code'}):new URLSearchParams({api_key:config.apiKey,request_token:code,checksum:createHash('sha256').update(config.apiKey+code+config.apiSecret).digest('hex')});
  const response=await this.request(up?'/v2/login/authorization/token':'/session/token',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded',...(up?{}:{'X-Kite-Version':'3'})},body});
  const token=up?response.access_token:response.status==='success'?response.data?.access_token:null;
  if(typeof token!=='string'||!token.length||token.length>4096||/[\u0000-\u0020]/.test(token))throw Error('Invalid broker token response');
  return token;
 }
 headers(config,token){return this.provider==='upstox'?{Authorization:'Bearer '+token}:{'X-Kite-Version':'3',Authorization:'token '+config.apiKey+':'+token};}
 async read(config,token,resource){
  if(!Object.hasOwn(paths[this.provider],resource))throw Error('Invalid broker resource');
  const r=await this.request(paths[this.provider][resource],{headers:this.headers(config,token)});
  if(r.status!=='success'||r.data===undefined)throw Error('Invalid broker response');
  if(resource==='profile'){
   const p=r.data;if(!p||typeof p.user_id!=='string')throw Error('Invalid broker profile');
   return {userId:p.user_id,userName:typeof p.user_name==='string'?p.user_name:null,exchanges:Array.isArray(p.exchanges)?p.exchanges:[],products:Array.isArray(p.products)?p.products:[]};
  }
  if(resource==='orders'||resource==='trades')return normalizeOrderBook(this.provider,resource,r.data);
  // Return only documented portfolio/funds endpoints; recursively drop sensitive token/secret fields.
  const redact=value=>Array.isArray(value)?value.map(redact):value&&typeof value==='object'?Object.fromEntries(Object.entries(value).filter(([k])=>!/(token|secret|password|api_key|email|phone)/i.test(k)).map(([k,v])=>[k,redact(v)])):value;
  return redact(r.data);
 }
 async searchInstruments(config,token,{query,page=1}){
  if(this.provider!=='upstox'||typeof query!=='string'||query.trim().length<2||query.length>50||/[\u0000-\u001f]/.test(query)||!Number.isSafeInteger(page)||page<1||page>100)throw Error('Invalid instrument search');
  const r=await this.request('/v2/instruments/search?'+new URLSearchParams({query:query.trim(),exchanges:'NSE',segments:'EQ',page_number:String(page),records:'20'}),{headers:this.headers(config,token)});
  if(r.status!=='success'||!Array.isArray(r.data)||r.data.length>30)throw Error('Invalid instrument response');
  const seen=new Set(),items=[];for(const x of r.data){if(x.segment!=='NSE_EQ'||typeof x.instrument_key!=='string'||!/^NSE_EQ\|[A-Z0-9]{12}$/.test(x.instrument_key)||typeof x.trading_symbol!=='string'||!x.trading_symbol||x.trading_symbol.length>100||seen.has(x.instrument_key))continue;seen.add(x.instrument_key);items.push({instrument:x.instrument_key,symbol:x.trading_symbol,name:typeof x.name==='string'?x.name.slice(0,200):typeof x.short_name==='string'?x.short_name.slice(0,200):x.trading_symbol});}
  const total=r.meta_data?.page?.total_pages;
  return {items,page,hasNext:Number.isSafeInteger(total)&&page<total&&page<100,source:'AUTHORIZED_UPSTOX_INSTRUMENT_SEARCH'};
 }
 async news(config,token,{keys}){
  if(this.provider!=='upstox'||!Array.isArray(keys)||keys.length<1||keys.length>30||keys.some(k=>typeof k!=='string'||!/^NSE_EQ\|[A-Z0-9]{12}$/.test(k)))throw Error('Invalid news instrument keys');
  return this.request('/v2/news?'+new URLSearchParams({category:'instrument_keys',instrument_keys:keys.join(','),page_number:'1',page_size:'50'}),{headers:this.headers(config,token)});
 }
 async depth(config,token,input){
  if(this.provider!=='upstox')throw Error('Invalid market depth provider');
  const instrument=depthInstrument(input?.instrument);
  const r=await this.request('/v3/market-quote/quotes?'+new URLSearchParams({instrument_key:instrument}),{headers:this.headers(config,token)});
  return normalizeDepth(r,instrument,this.clock());
 }
 async optionChain(config,token,input){
  if(this.provider!=='upstox')throw Error('Invalid option chain provider');
  const request=chainRequest(input);
  const r=await this.request('/v2/option/chain?'+new URLSearchParams({instrument_key:request.underlying,expiry_date:request.expiry}),{headers:this.headers(config,token)});
  return normalizeChain(r,request,this.clock());
 }
 // Current year's exchange holidays (Upstox GET /v2/market/holidays), reduced to NSE equity days.
 async holidays(config,token,{year}={}){
  if(this.provider!=='upstox')throw Error('Invalid holiday calendar provider');
  const r=await this.request('/v2/market/holidays',{headers:this.headers(config,token)});
  return normalizeUpstoxHolidays(r,year);
 }
 async paperContext(config,token,{instrument,date}){
  if(this.provider!=='upstox'||typeof instrument!=='string'||!/^NSE_EQ\|[A-Z0-9]{12}$/.test(instrument)||typeof date!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(date))throw Error('Invalid intraday context');
  const headers=this.headers(config,token);
  const t=await this.request('/v2/market/timings/'+date,{headers});
  if(t.status!=='success'||!Array.isArray(t.data))throw Error('Invalid exchange timings');
  const nse=t.data.filter(x=>x.exchange==='NSE');
  if(nse.length!==1||!Number.isSafeInteger(nse[0].start_time)||!Number.isSafeInteger(nse[0].end_time))throw Error('Invalid regular NSE timings');
  const r=await this.request('/v3/historical-candle/intraday/'+encodeURIComponent(instrument)+'/minutes/1',{headers});
  return {timing:{start:nse[0].start_time,end:nse[0].end_time},candles:normalizeCandles(r)};
 }
 async historical(config,token,input){
  const {instrument,from,to,interval}=input;
  const date=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v;
  const spec=HISTORY_INTERVALS[interval],limit=spec?.maxDays[this.provider];
  if(!date(from)||!date(to)||from>to||!limit||Date.parse(to)-Date.parse(from)>limit*86400000)throw Error('Invalid historical request');
  const up=this.provider==='upstox';
  if(up?!/^NSE_EQ\|[A-Z0-9]{12}$/.test(instrument):!/^[1-9][0-9]{0,11}$/.test(instrument))throw Error('Invalid instrument identifier');
  let path;
  if(up){const [unit,period]=spec.upstox;path='/v3/historical-candle/'+encodeURIComponent(instrument)+'/'+unit+'/'+period+'/'+to+'/'+from;}
  else path='/instruments/historical/'+instrument+'/'+spec.zerodha+'?'+new URLSearchParams({from:from+' 00:00:00',to:to+' 23:59:59'});
  const r=await this.request(path,{headers:this.headers(config,token)});
  const candles=normalizeCandles(r);
  return {provider:this.provider,instrument,interval,from,to,candles,dataSource:'AUTHORIZED_HISTORICAL',retrievedAt:new Date().toISOString()};
 }
}
