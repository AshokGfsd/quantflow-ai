import protobuf from 'protobufjs';
import WebSocket from 'ws';
import {randomUUID} from 'node:crypto';
// LTPC-only subset of the official V3 wire schema. Unknown full-depth and auction fields are ignored.
const root=protobuf.parse("syntax=\"proto3\"; message Quote { double ltp=1; int64 ltt=2; int64 ltq=3; double cp=4; } message Feed { Quote ltpc=1; } message MarketInfo { map<string,int32> segmentStatus=1; } message Response { int32 type=1; map<string,Feed> feeds=2; int64 currentTs=3; MarketInfo marketInfo=4; }").root;
export const wire=root.lookupType('Response');
// NSE equities (ISIN), the main NSE indices and NSE F&O contracts (Upstox numeric token).
// Paper trading still accepts equities only; indices and F&O are watched, never traded here.
export const INDEX_KEYS=Object.freeze(['NSE_INDEX|Nifty 50','NSE_INDEX|Nifty Bank','NSE_INDEX|Nifty Fin Service','NSE_INDEX|Nifty Midcap 50','NSE_INDEX|Nifty IT','NSE_INDEX|India VIX']);
export const instrumentKind=s=>typeof s!=='string'?null:/^NSE_EQ\|[A-Z0-9]{12}$/.test(s)?'EQUITY':INDEX_KEYS.includes(s)?'INDEX':/^NSE_FO\|[0-9]{1,10}$/.test(s)?'FUTURES_OPTIONS':null;
const isInstrument=s=>instrumentKind(s)!==null;
export function validateInstruments(keys){
 if(!Array.isArray(keys)||keys.length<1||keys.length>100||keys.some(k=>!isInstrument(k))||new Set(keys).size!==keys.length)throw Error('Invalid instrument list: NSE equities (NSE_EQ|ISIN), the listed NSE indices or NSE F&O contracts (NSE_FO|token)');
 return [...keys];
}
export function validateFeedUrl(raw){
 const u=new URL(raw);
 if(u.protocol!=='wss:'||!u.hostname.endsWith('.upstox.com')||u.port||u.username||u.password||u.hash||u.pathname!=='/market-data-feeder/v3/upstox-developer-api/feeds'||!u.searchParams.get('code'))throw Error('Invalid authorized broker feed URL');
 return u.href;
}
const ts=v=>{const n=Number(v);return Number.isSafeInteger(n)&&n>0?n:null;};
export function decodeFrame(buffer,allowed,now=Date.now()){
 if(!(buffer instanceof Uint8Array)||buffer.length<1||buffer.length>2*1024*1024)throw Error('Invalid market frame');
 const frame=wire.toObject(wire.decode(buffer),{longs:String,defaults:true});
 if(![0,1,2].includes(frame.type))throw Error('Invalid market frame type');
 const currentTs=ts(frame.currentTs);
 if(!currentTs||currentTs>now+5000)throw Error('Invalid market frame timestamp');
 const quotes=[];
 for(const [instrument,feed] of Object.entries(frame.feeds||{})){
  if(!allowed.has(instrument)||!feed.ltpc)continue;
  // An index has no trades; when its frame carries no time, the frame's own time is used.
  const {ltp,ltt,ltq,cp}=feed.ltpc,kind=instrumentKind(instrument),tradeTs=ts(ltt)??(kind==='INDEX'?currentTs:null);
  if(!Number.isFinite(ltp)||ltp<=0||ltp>10000000||!tradeTs||tradeTs>currentTs+5000)continue;
  const price=Math.round(ltp*100);
  if(Math.abs(ltp*100-price)>1e-5)continue;
  quotes.push({instrument,kind,pricePaise:String(price),previousClosePaise:Number.isFinite(cp)&&cp>0&&Math.abs(cp*100-Math.round(cp*100))<=1e-5?String(Math.round(cp*100)):null,lastTradeAt:tradeTs,lastQuantity:String(ltq),brokerTimestamp:currentTs,receivedAt:now,snapshot:frame.type===0});
 }
 const marketStatus=frame.type===2&&frame.marketInfo?.segmentStatus?({0:'PRE_OPEN_START',1:'PRE_OPEN_END',2:'NORMAL_OPEN',3:'NORMAL_CLOSE',4:'CLOSING_START',5:'CLOSING_END'}[frame.marketInfo.segmentStatus.NSE_EQ]??'UNKNOWN'):null;
 return {quotes,marketStatus};
}
export class MarketFeed {
 constructor({authorize,clock=Date.now,socketFactory=url=>new WebSocket(url,{followRedirects:false,maxPayload:2*1024*1024,perMessageDeflate:false,handshakeTimeout:10000})}){
  this.authorize=authorize;this.clock=clock;this.socketFactory=socketFactory;this.generation=0;this.state='STOPPED';this.keys=[];this.quotes=new Map();this.marketStatus='UNKNOWN';this.attempts=0;this.socket=null;this.retry=null;this.monitor=null;this.lastActivity=0;this.expiry=0;this.error=null;
 }
 start(keys){
  const valid=validateInstruments(keys);this.stop();this.keys=valid;this.state='CONNECTING';this.error=null;this.attempts=0;
  const generation=this.generation;
  void this.connect(generation);
  return this.snapshot();
 }
 stop(){
  this.generation++;clearTimeout(this.retry);clearInterval(this.monitor);this.retry=null;this.monitor=null;
  const socket=this.socket;this.socket=null;if(socket)socket.terminate();
  this.state='STOPPED';this.keys=[];this.quotes.clear();this.marketStatus='UNKNOWN';this.error=null;this.expiry=0;
  return this.snapshot();
 }
 async connect(generation){
  if(generation!==this.generation)return;
  this.state='CONNECTING';this.marketStatus='UNKNOWN';this.quotes.clear();
  try{
   const auth=await this.authorize();
   if(generation!==this.generation)return;
   const url=validateFeedUrl(auth.url);
   if(!Number.isSafeInteger(auth.expiresAt)||auth.expiresAt<=this.clock())throw Error('Broker authorization expired');
   this.expiry=auth.expiresAt;
   const socket=this.socketFactory(url);this.socket=socket;this.lastActivity=this.clock();
   const active=()=>generation===this.generation&&this.socket===socket;
   socket.on('open',()=>{if(!active())return;this.state='CONNECTED';this.lastActivity=this.clock();socket.send(Buffer.from(JSON.stringify({guid:randomUUID(),method:'sub',data:{mode:'ltpc',instrumentKeys:this.keys}})),{binary:true},err=>{if(err&&active())socket.terminate();});});
   socket.on('message',(buffer,binary)=>{
    if(!active())return;
    if(!binary){this.error='Unexpected text market frame';socket.terminate();return;}
    try{
     const out=decodeFrame(buffer,new Set(this.keys),this.clock());
     this.lastActivity=this.clock();
     if(out.marketStatus)this.marketStatus=out.marketStatus;
     for(const q of out.quotes){const old=this.quotes.get(q.instrument);if(!old||q.lastTradeAt>=old.lastTradeAt&&q.brokerTimestamp>=old.brokerTimestamp)this.quotes.set(q.instrument,q);}
     if(out.quotes.length||out.marketStatus)this.attempts=0;
    }catch{this.error='Invalid market data frame';socket.terminate();}
   });
   socket.on('ping',()=>{if(active())this.lastActivity=this.clock();});
   socket.on('pong',()=>{if(active())this.lastActivity=this.clock();});
   socket.on('error',()=>{if(active())this.error='Broker WebSocket unavailable';});
   socket.on('close',()=>{if(!active())return;this.socket=null;clearInterval(this.monitor);this.monitor=null;this.schedule(generation);});
   this.monitor=setInterval(()=>{
    if(!active())return;
    if(this.clock()>=this.expiry){this.error='Broker authorization expired';this.stop();this.state='AUTH_REQUIRED';return;}
    if(this.clock()-this.lastActivity>45000){this.error='Market feed heartbeat timeout';socket.terminate();return;}
    if(socket.readyState===WebSocket.OPEN)socket.ping();
   },15000);this.monitor.unref?.();
  }catch{if(generation===this.generation){this.state='AUTH_REQUIRED';this.error='Broker feed authorization unavailable';}}
 }
 schedule(generation){
  if(generation!==this.generation)return;
  this.marketStatus='UNKNOWN';this.quotes.clear();
  if(this.clock()>=this.expiry){this.state='AUTH_REQUIRED';this.error='Broker authorization expired';return;}
  if(++this.attempts>5){this.state='ERROR';this.error='Reconnect limit reached';return;}
  this.state='RECONNECTING';
  this.retry=setTimeout(()=>void this.connect(generation),Math.min(30000,1000*2**this.attempts));this.retry.unref?.();
 }
 snapshot(){
  const now=this.clock(),connected=this.state==='CONNECTED'&&now<this.expiry;
  return {state:connected?'CONNECTED':this.state==='CONNECTED'?'AUTH_REQUIRED':this.state,marketStatus:this.marketStatus,provider:'upstox',mode:'READ_ONLY_LTPC',executionAllowed:false,error:this.error,instruments:[...this.keys],quotes:this.keys.map(instrument=>{const q=this.quotes.get(instrument);return q?{...q,stale:!connected||now-q.lastTradeAt>15000||now-q.receivedAt>15000}: {instrument,stale:true,pricePaise:null};})};
 }
}
