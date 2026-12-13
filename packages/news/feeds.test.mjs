import test from 'node:test';
import assert from 'node:assert/strict';
import {validateFeedUrl,validateFeed,isPublicAddress,parseFeed,plainText,detectLanguage,RelevanceIndex,normalName,FeedStore,fetchFeed} from './feeds.mjs';
import {EventEmitter} from 'node:events';
const now=Date.UTC(2026,11,13,6,0);
const rss=`<?xml version="1.0"?><rss version="2.0"><channel><title>NSE</title>
<item><title>Infosys Limited - Outcome of Board Meeting</title><link>https://nsearchives.nseindia.com/corporate/INFY_1.pdf</link><description><![CDATA[<p>Board approved <b>dividend</b> &amp; buyback</p><script>alert(1)</script>]]></description><pubDate>Sat, 13 Dec 2026 10:15:00 +0530</pubDate></item>
<item><title>Old item</title><link>https://example.com/old</link><pubDate>Mon, 01 Dec 2025 10:00:00 +0530</pubDate></item>
<item><title>Bad link</title><link>javascript:alert(1)</link></item>
<item><title>HDFCBANK record date</title><link>https://example.com/hdfc</link></item>
</channel></rss>`;
const atom=`<feed xmlns="http://www.w3.org/2005/Atom"><entry><title type="html">இன்ஃபோசிஸ் பங்கு உயர்வு</title><link rel="alternate" href="/ta/1"/><updated>2026-12-13T04:00:00Z</updated><summary>சந்தை செய்தி</summary></entry></feed>`;

test('feed addresses must be public https host names',()=>{
 assert.equal(validateFeedUrl('https://www.sebi.gov.in/sebirss.xml#x'),'https://www.sebi.gov.in/sebirss.xml');
 for(const bad of ['http://www.sebi.gov.in/a','https://127.0.0.1/a','https://[::1]/a','https://user:p@x.com/a','https://intranet/a','https://x.local/a','https://x.com:8443/a','ftp://x.com/a','nope'])assert.throws(()=>validateFeedUrl(bad),/Invalid feed URL/,bad);
 assert.throws(()=>validateFeed({name:'x',url:'https://x.com/a',language:'hi',kind:'NEWS'}),/language/);
 assert.throws(()=>validateFeed({name:'',url:'https://x.com/a',language:'en',kind:'NEWS'}),/name/);
 assert.throws(()=>validateFeed({name:'x',url:'https://x.com/a',language:'en',kind:'ORDERS'}),/kind/);
});
test('private and special addresses are refused',()=>{
 for(const ip of ['10.1.2.3','127.0.0.1','169.254.169.254','172.16.0.1','172.31.255.255','192.168.1.1','100.64.0.1','0.0.0.0','224.0.0.1','::1','fd00::1','fe80::1','::ffff:10.0.0.1','198.18.0.1'])assert.equal(isPublicAddress(ip),false,ip);
 for(const ip of ['8.8.8.8','172.32.0.1','2606:4700::1111','::ffff:1.1.1.1'])assert.equal(isPublicAddress(ip),true,ip);
});
test('RSS items become plain text; old, unsafe and DOCTYPE feeds are dropped',()=>{
 const items=parseFeed(rss,{feedUrl:'https://nsearchives.nseindia.com/content/RSS/Online_announcements.xml',now});
 assert.deepEqual(items.map(i=>i.title),['Infosys Limited - Outcome of Board Meeting','HDFCBANK record date']);
 assert.equal(items[0].summary,'Board approved dividend & buyback');
 assert.equal(items[0].publishedAt,Date.parse('2026-12-13T04:45:00Z'));
 assert.equal(items[1].publishedAt,now,'undated items take the read time');
 assert.throws(()=>parseFeed('<!DOCTYPE x [<!ENTITY a "b">]><rss></rss>'),/DOCTYPE/);
 assert.throws(()=>parseFeed('<html></html>'),/not RSS or Atom/);
 assert.equal(plainText('&lt;b&gt;Hi&lt;/b&gt; &#x1F600; ‮x',100),'Hi 😀 x');
});
test('Atom entries resolve relative links and Tamil is detected',()=>{
 const [e]=parseFeed(atom,{feedUrl:'https://tamil.example.com/feed',now});
 assert.equal(e.url,'https://tamil.example.com/ta/1');
 assert.equal(detectLanguage(e.title+' '+e.summary,'en'),'ta');
 assert.equal(detectLanguage('Sensex rises 300 points','ta'),'en');
 assert.equal(detectLanguage('Nifty 50 இன்று உயர்வு, Sensex steady today with banks','ta'),'ta');
 assert.equal(detectLanguage('',' ta'.trim()),'ta');
});
test('relevance prefers names and symbols in the title and favours watched instruments',()=>{
 const idx=new RelevanceIndex([
  {instrument:'NSE_EQ|INE009A01021',symbol:'INFY',name:'Infosys Limited'},
  {instrument:'NSE_EQ|INE040A01034',symbol:'HDFCBANK',name:'HDFC Bank Limited'},
  {instrument:'NSE_EQ|INE000000001',symbol:'THE',name:'The Ltd'}],new Set(['NSE_EQ|INE040A01034']));
 assert.equal(normalName('Tata Consultancy Services Ltd.'),'TATA CONSULTANCY SERVICES');
 assert.deepEqual(idx.score('Infosys Limited - Outcome of Board Meeting',''),{relevance:0.9,instrument:'NSE_EQ|INE009A01021',reason:'NAME_IN_TITLE'});
 assert.deepEqual(idx.score('INFY slips',''),{relevance:0.7,instrument:'NSE_EQ|INE009A01021',reason:'SYMBOL_IN_TITLE'});
 assert.deepEqual(idx.score('Market wrap','HDFC Bank gains'),{relevance:0.7,instrument:'NSE_EQ|INE040A01034',reason:'NAME_IN_SUMMARY',watched:true});
 assert.equal(idx.score('The market is flat','').relevance,0,'stop words never match');
});
test('fetching refuses redirects, errors and oversize bodies',async()=>{
 const fake=(status,chunks,headers={})=>(url,opts,cb)=>{const req=new EventEmitter();req.end=()=>{const res=new EventEmitter();res.statusCode=status;res.headers=headers;res.resume=()=>{};cb(res);for(const c of chunks)res.emit('data',Buffer.from(c));res.emit('end');};req.destroy=e=>req.emit('error',e);return req;};
 assert.equal(await fetchFeed('https://x.com/a',{requester:fake(200,['<rss>','</rss>'])}),'<rss></rss>');
 await assert.rejects(fetchFeed('https://x.com/a',{requester:fake(301,[])}),/redirected/);
 await assert.rejects(fetchFeed('https://x.com/a',{requester:fake(503,[])}),/HTTP 503/);
 await assert.rejects(fetchFeed('http://x.com/a',{requester:fake(200,[])}),/Invalid feed URL/);
 // A server that keeps sending slowly is cut off by the total deadline.
 const slow=(url,opts,cb)=>{const req=new EventEmitter();req.end=()=>{const res=new EventEmitter();res.statusCode=200;res.resume=()=>{};cb(res);const t=setInterval(()=>res.emit('data',Buffer.from('x')),5);req.destroy=e=>{clearInterval(t);req.emit('error',e);};};return req;};
 await assert.rejects(fetchFeed('https://x.com/a',{requester:slow,totalMs:60}),/longer than 30 seconds/);
});
test('store records failures per feed without stopping the others',async()=>{
 const feeds=[{id:'a'.repeat(32),name:'Good',url:'https://good.example.com/rss',language:'en'},{id:'b'.repeat(32),name:'Bad',url:'https://bad.example.com/rss',language:'en'}],calls=[];
 const conn={beginTransaction:async()=>{},commit:async()=>{},rollback:async()=>{},release:()=>{},execute:async(sql,p)=>{calls.push([sql,p]);return [{}];}};
 const pool={getConnection:async()=>conn,execute:async(sql,p)=>{calls.push([sql,p]);if(sql.startsWith('SELECT * FROM news_feeds WHERE enabled'))return [feeds];if(sql.includes('FROM instruments'))return [[{instrument:'NSE_EQ|INE009A01021',symbol:'INFY',name:'Infosys Limited'}]];if(sql.includes('watchlist_items'))return [[]];if(sql.startsWith('SELECT * FROM news_feeds'))return [[]];return [{affectedRows:1}];}};
 const store=new FeedStore(pool,{clock:()=>now,fetcher:async url=>{if(url.includes('bad'))throw Error('Feed answered HTTP 404');return rss;}});
 const r=await store.refresh();
 assert.deepEqual(r.results.map(x=>[x.name,x.items,x.error]),[['Good',2,null],['Bad',0,'Feed answered HTTP 404']]);
 const insert=calls.find(([s])=>s.startsWith('INSERT INTO news_articles'));
 assert.equal(insert[1][1],'NSE_EQ|INE009A01021');assert.equal(insert[1][9],'0.900');
 assert.ok(calls.some(([s,p])=>s.startsWith('UPDATE news_feeds SET last_fetched_ms=?,last_error=?')&&p[1]==='Feed answered HTTP 404'));
 await assert.rejects(store.setEnabled('x',true),/Invalid feed/);
});
