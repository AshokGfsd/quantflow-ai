import {test} from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {MarketFeed,wire,decodeFrame,validateFeedUrl,validateInstruments} from './upstox-feed.mjs';
const key='NSE_EQ|INE848E01016',now=1760000000000,url='wss://feed.upstox.com/market-data-feeder/v3/upstox-developer-api/feeds?code=example';
const frame=(price=125.25,ltt=now-1000)=>wire.encode(wire.create({type:1,currentTs:now,feeds:{[key]:{ltpc:{ltp:price,ltt,ltq:2,cp:124}}}})).finish();
test('official V3 LTPC field numbers decode exact prices and timestamps',()=>{const out=decodeFrame(frame(),new Set([key]),now);assert.equal(out.quotes[0].pricePaise,'12525');assert.equal(out.quotes[0].lastTradeAt,now-1000);assert.equal(out.quotes[0].lastQuantity,'2');});
test('rejects untrusted URLs and duplicate subscriptions',()=>{assert.equal(validateFeedUrl(url),url);for(const bad of [url.replace('feed.upstox.com','upstox.com.evil.test'),url.replace('wss:','ws:'),'wss://localhost/path'])assert.throws(()=>validateFeedUrl(bad));assert.throws(()=>validateInstruments([key,key]));});
test('invalid price, unknown instruments and future frame are rejected',()=>{assert.equal(decodeFrame(frame(1.001),new Set([key]),now).quotes.length,0);assert.equal(decodeFrame(frame(),new Set(),now).quotes.length,0);assert.throws(()=>decodeFrame(frame(),new Set([key]),now-10000));});
test('market state and stale quotes, binary subscription, stop',async()=>{let sock,clock=now;class Socket extends EventEmitter{readyState=1;send(bytes,opts){this.sub=JSON.parse(bytes);assert.equal(opts.binary,true);}ping(){}terminate(){this.emit('close');}}
 const feed=new MarketFeed({authorize:async()=>({url,expiresAt:now+60000}),clock:()=>clock,socketFactory:()=>sock=new Socket()});feed.start([key]);await new Promise(r=>setImmediate(r));sock.emit('open');assert.equal(sock.sub.data.mode,'ltpc');sock.emit('message',frame(),true);assert.equal(feed.snapshot().quotes[0].stale,false);clock+=16000;assert.equal(feed.snapshot().quotes[0].stale,true);const state=wire.encode(wire.create({type:2,currentTs:clock,marketInfo:{segmentStatus:{NSE_EQ:2}}})).finish();sock.emit('message',state,true);assert.equal(feed.snapshot().marketStatus,'NORMAL_OPEN');feed.stop();assert.equal(feed.snapshot().state,'STOPPED');assert.equal(feed.snapshot().quotes.length,0);});
test('authorization failure and cancellation do not expose secrets',async()=>{const f=new MarketFeed({authorize:async()=>{throw Error('private code');}});f.start([key]);await new Promise(r=>setImmediate(r));assert.equal(f.snapshot().state,'AUTH_REQUIRED');assert.ok(!JSON.stringify(f.snapshot()).includes('private code'));f.stop();});
test('indices and F&O contracts can be watched; other keys cannot',async()=>{
 const {instrumentKind,INDEX_KEYS}=await import('./upstox-feed.mjs');
 assert.deepEqual(validateInstruments(['NSE_INDEX|Nifty 50','NSE_FO|35001','NSE_EQ|INE848E01016']),['NSE_INDEX|Nifty 50','NSE_FO|35001','NSE_EQ|INE848E01016']);
 assert.deepEqual(['NSE_INDEX|Nifty 50','NSE_FO|35001','NSE_EQ|INE848E01016','BSE_EQ|INE848E01016'].map(instrumentKind),['INDEX','FUTURES_OPTIONS','EQUITY',null]);
 for(const bad of [['NSE_INDEX|Made Up'],['NSE_FO|abc'],['NSE_FO|12345678901'],['MCX_FO|1']])assert.throws(()=>validateInstruments(bad),/Invalid instrument list/);
 assert.ok(INDEX_KEYS.includes('NSE_INDEX|India VIX'));
 // An index frame without a trade time takes the frame's own time.
 const buf=wire.encode(wire.fromObject({type:1,currentTs:String(now),feeds:{'NSE_INDEX|Nifty 50':{ltpc:{ltp:24012.35,ltt:'0',cp:23950.1}},'NSE_FO|35001':{ltpc:{ltp:105.5,ltt:'0',ltq:'75',cp:100}}}})).finish();
 const {quotes}=decodeFrame(buf,new Set(['NSE_INDEX|Nifty 50','NSE_FO|35001']),now);
 assert.deepEqual(quotes.map(q=>[q.instrument,q.kind,q.pricePaise,q.lastTradeAt]),[['NSE_INDEX|Nifty 50','INDEX','2401235',now]],'a contract without a trade time is skipped');
});
