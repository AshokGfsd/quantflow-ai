// Exchange announcements, regulator notices and RSS/Atom news sources added by the owner.
// Feed text is untrusted: it is stored as plain text, never rendered as HTML and never acted on.
import {createHash,randomUUID} from 'node:crypto';
import {request} from 'node:https';
import {lookup as dnsLookup} from 'node:dns';
import {isIP} from 'node:net';

export const FEED_PRESETS=Object.freeze([
 {name:'NSE corporate announcements',url:'https://nsearchives.nseindia.com/content/RSS/Online_announcements.xml',language:'en',kind:'EXCHANGE'},
 {name:'BSE notices',url:'https://www.bseindia.com/data/xml/notices.xml',language:'en',kind:'EXCHANGE'},
 {name:'SEBI press releases, circulars and orders',url:'https://www.sebi.gov.in/sebirss.xml',language:'en',kind:'REGULATOR'}
]);
export const FEED_KINDS=Object.freeze(['EXCHANGE','REGULATOR','NEWS']);
export const LANGUAGES=Object.freeze(['en','ta']);
const MAX_BYTES=2*1024*1024,MAX_ITEMS=200,MAX_FEEDS=20,WEEK=7*86400000;

// ---------- Validation ----------
export function validateFeedUrl(value){
 let url;try{url=new URL(value);}catch{throw Error('Invalid feed URL');}
 if(typeof value!=='string'||value.length>2048||url.protocol!=='https:'||url.username||url.password||url.port&&url.port!=='443'||isIP(url.hostname.replace(/^\[|\]$/g,''))||!url.hostname.includes('.')||/\.(local|internal|localhost)$/i.test(url.hostname))throw Error('Invalid feed URL: use a public https:// address with a host name');
 url.hash='';return url.href;
}
export function validateFeed(input){
 const name=typeof input?.name==='string'?input.name.trim():'';
 if(!name||name.length>80||/[\u0000-\u001f]/.test(name))throw Error('Invalid feed name');
 if(!LANGUAGES.includes(input.language))throw Error('Invalid feed language: en or ta');
 if(!FEED_KINDS.includes(input.kind))throw Error('Invalid feed kind');
 return {name,url:validateFeedUrl(input.url),language:input.language,kind:input.kind};
}

// Private, loopback, link-local and other non-public addresses are refused, so a feed cannot reach the host's own network.
export function isPublicAddress(ip){
 if(isIP(ip)===4){
  const [a,b]=ip.split('.').map(Number);
  return !(a===0||a===10||a===127||a>=224||a===100&&b>=64&&b<=127||a===169&&b===254||a===172&&b>=16&&b<=31||a===192&&b===168||a===192&&b===0||a===198&&(b===18||b===19));
 }
 if(isIP(ip)===6){
  const x=ip.toLowerCase();
  if(x.startsWith('::ffff:'))return isPublicAddress(x.slice(7));
  return !(x==='::'||x==='::1'||/^f[cd]/.test(x)||/^fe[89ab]/.test(x)||x.startsWith('ff')||x.startsWith('64:ff9b')||x.startsWith('2001:db8'));
 }
 return false;
}
export function guardedLookup(host,options,callback){
 dnsLookup(host,{...options,all:true},(err,addresses)=>{
  if(err)return callback(err);
  const list=addresses.filter(a=>isPublicAddress(a.address));
  if(!list.length||list.length!==addresses.length)return callback(Object.assign(Error('Feed host resolves to a private address'),{code:'EPRIVATE'}));
  if(options?.all)return callback(null,list);
  callback(null,list[0].address,list[0].family);
 });
}

// ---------- Fetching ----------
export function fetchFeed(url,{timeoutMs=15000,totalMs=30000,lookup=guardedLookup,requester=request}={}){
 return new Promise((resolve,reject)=>{
  let deadline=null;
  const done=f=>x=>{clearTimeout(deadline);f(x);};resolve=done(resolve);reject=done(reject);
  const req=requester(validateFeedUrl(url),{method:'GET',lookup,timeout:timeoutMs,headers:{'user-agent':'QuantFlow-AI news reader','accept':'application/rss+xml, application/atom+xml, application/xml, text/xml'}},res=>{
   if(res.statusCode>=300&&res.statusCode<400){res.resume();return reject(Error('Feed redirected; add the final address instead'));}
   if(res.statusCode!==200){res.resume();return reject(Error('Feed answered HTTP '+res.statusCode));}
   const chunks=[];let size=0;
   res.on('data',c=>{size+=c.length;if(size>MAX_BYTES){req.destroy(Error('Feed is larger than 2 MB'));return;}chunks.push(c);});
   res.on('end',()=>resolve(Buffer.concat(chunks).toString('utf8')));
   res.on('error',reject);
  });
  // The socket timeout restarts with every byte, so a slow server could hold the read open; this ends it.
  deadline=setTimeout(()=>req.destroy(Error('Feed took longer than 30 seconds')),totalMs);
  req.on('timeout',()=>req.destroy(Error('Feed timed out')));
  req.on('error',e=>reject(e.code==='EPRIVATE'?Error('Feed host resolves to a private address'):e));
  req.end();
 });
}

// ---------- Parsing (RSS 2.0, RSS 1.0 and Atom) ----------
const ENTITIES={amp:'&',lt:'<',gt:'>',quot:'"',apos:"'",nbsp:' '};
export function decodeEntities(s){
 return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi,(m,e)=>{
  if(e[0]==='#'){const n=e[1].toLowerCase()==='x'?parseInt(e.slice(2),16):Number(e.slice(1));return Number.isInteger(n)&&n>0&&n<=0x10ffff&&!(n>=0xd800&&n<=0xdfff)?String.fromCodePoint(n):'';}
  return ENTITIES[e.toLowerCase()]??m;
 });
}
// Feed text may hold escaped HTML; it is reduced to plain text.
export function plainText(raw,max){
 let s=raw.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g,'$1');
 const strip=x=>x.replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1\s*>/gi,' ').replace(/<[^>]*>/g,' ');
 // Twice: once for markup, once for HTML that the feed escaped inside the text.
 s=strip(decodeEntities(strip(s)));
 s=decodeEntities(s).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f​-‏‪-‮⁦-⁩]/g,'').replace(/\s+/g,' ').trim();
 return s.length>max?s.slice(0,max-1)+'…':s;
}
function field(block,names){
 for(const n of names){
  const m=block.match(new RegExp('<'+n+'(?:\\s[^>]*)?>([\\s\\S]*?)</'+n+'>','i'));
  if(m)return m[1];
 }
 return null;
}
function atomLink(block){
 const links=[...block.matchAll(/<link\b([^>]*)\/?>/gi)].map(m=>m[1]);
 const pick=links.find(a=>!/rel\s*=/.test(a)||/rel\s*=\s*["']alternate["']/.test(a))??links[0];
 return pick?.match(/href\s*=\s*["']([^"']+)["']/)?.[1]??null;
}
function parseDate(s){if(!s)return null;const t=Date.parse(plainText(s,100));return Number.isFinite(t)?t:null;}
function safeLink(raw,base){
 if(!raw)return null;
 try{const u=new URL(decodeEntities(plainText(raw,2048)),base);return u.protocol==='https:'&&!u.username&&!u.password?u.href:null;}catch{return null;}
}
export function parseFeed(xml,{feedUrl,now=Date.now()}={}){
 if(typeof xml!=='string'||xml.length>MAX_BYTES)throw Error('Invalid feed document');
 if(/<!DOCTYPE|<!ENTITY/i.test(xml))throw Error('Invalid feed document: DOCTYPE is not accepted');
 if(!/<(rss|feed|rdf:RDF)\b/i.test(xml))throw Error('Invalid feed document: not RSS or Atom');
 const blocks=[...xml.matchAll(/<(item|entry)\b[^>]*>([\s\S]*?)<\/\1>/gi)].slice(0,MAX_ITEMS);
 const out=[];
 for(const [, tag,block] of blocks){
  const title=plainText(field(block,['title'])??'',500);
  const summary=plainText(field(block,['description','summary','content','content:encoded'])??'',4000);
  const url=tag.toLowerCase()==='entry'?safeLink(atomLink(block),feedUrl):safeLink(field(block,['link','guid']),feedUrl);
  const published=parseDate(field(block,['pubDate','published','updated','dc:date']));
  if(!title||!url)continue;
  // Undated items get the time they were first read; future or older than a week are skipped.
  const at=published??now;
  if(at>now+3600000||at<now-WEEK)continue;
  out.push({title,summary,url,publishedAt:Math.min(at,now)});
 }
 return out;
}

// ---------- Language ----------
// Tamil script is U+0B80–U+0BFF. A text is Tamil when at least 30% of its letters are Tamil.
export function detectLanguage(text,declared='en'){
 const letters=[...text].filter(c=>/\p{L}|\p{M}/u.test(c));
 if(!letters.length)return declared;
 const tamil=letters.filter(c=>c>='஀'&&c<='௿').length;
 if(tamil/letters.length>=0.3)return 'ta';
 // A Tamil feed may mix in English words; any Tamil letters keep it Tamil.
 return declared==='ta'&&tamil>0?'ta':'en';
}

// ---------- Relevance ----------
const STOP=new Set(['THE','AND','FOR','LTD','LIMITED','INDIA','BANK','NSE','BSE','SEBI','IPO','NEW','ALL','ONE','TOP','CEO','CFO','AGM','EGM','NIFTY','SENSEX','OUT','NOW','BUY','SELL','DAY','NET','GAS','OIL','PAY','ITS','HAS','WAS','ARE','NOT','CAN','MAY','JUST','INFO','DATA','CASH','GOLD','POWER','TODAY','RESULTS','FUND']);
export function normalName(name){
 return String(name).toUpperCase().replace(/&/g,' AND ').replace(/\b(LIMITED|LTD|PVT|PRIVATE|CO|CORPORATION|CORP|COMPANY|INC)\b\.?/g,' ').replace(/[^A-Z0-9]+/g,' ').trim();
}
export class RelevanceIndex{
 // instruments: [{instrument,symbol,name}], watched: Set of instrument keys the owner watches
 constructor(instruments,watched=new Set()){
  this.bySymbol=new Map();this.names=[];this.watched=watched;
  for(const r of instruments){
   const sym=String(r.symbol??'').toUpperCase();
   if(/^[A-Z][A-Z0-9&-]{2,19}$/.test(sym)&&!STOP.has(sym))this.bySymbol.set(sym,r.instrument);
   const n=normalName(r.name??'');
   if(n.length>=5&&n.split(' ').some(w=>w.length>=3&&!STOP.has(w)))this.names.push([n,r.instrument]);
  }
  this.names.sort((a,b)=>b[0].length-a[0].length);
 }
 // Score 0–1: company name in the title 0.9, symbol in the title 0.7, name in the summary 0.6, symbol in the summary 0.4.
 // A match on an instrument the owner watches adds 0.1 (capped at 1).
 score(title,summary){
  let best={relevance:0,instrument:null,reason:'NO_MATCH'};
  const consider=(rel,instrument,reason)=>{if(rel>best.relevance)best={relevance:rel,instrument,reason};};
  for(const [text,base,where] of [[title,0,'TITLE'],[summary,1,'SUMMARY']]){
   const norm=' '+normalName(text)+' ';
   for(const [n,inst] of this.names)if(norm.includes(' '+n+' ')){consider(base?0.6:0.9,inst,'NAME_IN_'+where);break;}
   for(const tok of new Set(String(text).toUpperCase().split(/[^A-Z0-9&-]+/)))if(this.bySymbol.has(tok)){consider(base?0.4:0.7,this.bySymbol.get(tok),'SYMBOL_IN_'+where);break;}
  }
  if(best.instrument&&this.watched.has(best.instrument))best={...best,relevance:Math.min(1,Math.round((best.relevance+0.1)*1000)/1000),watched:true};
  return best;
 }
}

// ---------- Store ----------
const feedRow=r=>({id:r.id,name:r.name,url:r.url,language:r.language,kind:r.kind,enabled:Boolean(r.enabled),lastFetchedAt:r.last_fetched_ms==null?null:Number(r.last_fetched_ms),lastItems:r.last_items==null?null:Number(r.last_items),lastError:r.last_error??null,createdAt:r.created_at});
export class FeedStore{
 constructor(pool,{clock=Date.now,fetcher=fetchFeed}={}){this.pool=pool;this.clock=clock;this.fetcher=fetcher;}
 async list(){const [rows]=await this.pool.execute('SELECT * FROM news_feeds ORDER BY created_at,id');return {feeds:rows.map(feedRow),presets:FEED_PRESETS,limit:MAX_FEEDS,executionAllowed:false};}
 async add(input){
  const f=validateFeed(input);
  const [[{n}]]=await this.pool.execute('SELECT COUNT(*) n FROM news_feeds');
  if(Number(n)>=MAX_FEEDS)throw Error('Invalid feed: at most '+MAX_FEEDS+' feeds');
  const [[dup]]=await this.pool.execute('SELECT id FROM news_feeds WHERE url=?',[f.url]);
  if(dup)throw Error('Invalid feed: this address is already added');
  const id=randomUUID().replace(/-/g,'');
  await this.pool.execute('INSERT INTO news_feeds (id,name,url,language,kind,enabled) VALUES (?,?,?,?,?,TRUE)',[id,f.name,f.url,f.language,f.kind]);
  return this.list();
 }
 async setEnabled(id,enabled){
  if(typeof id!=='string'||!/^[0-9a-f]{32}$/.test(id)||typeof enabled!=='boolean')throw Error('Invalid feed');
  const [r]=await this.pool.execute('UPDATE news_feeds SET enabled=? WHERE id=?',[enabled,id]);
  if(!r.affectedRows)throw Error('Invalid feed: not found');
  return this.list();
 }
 async remove(id){
  if(typeof id!=='string'||!/^[0-9a-f]{32}$/.test(id))throw Error('Invalid feed');
  const [r]=await this.pool.execute('DELETE FROM news_feeds WHERE id=?',[id]);
  if(!r.affectedRows)throw Error('Invalid feed: not found');
  await this.pool.execute("DELETE FROM news_articles WHERE source='FEED' AND feed_id=?",[id]);
  return this.list();
 }
 async relevanceIndex(){
  const [inst]=await this.pool.execute("SELECT instrument,symbol,name FROM instruments WHERE segment='NSE_EQ' ORDER BY last_seen_ms DESC LIMIT 20000");
  const [items]=await this.pool.execute('SELECT DISTINCT instrument FROM watchlist_items');
  return new RelevanceIndex(inst,new Set(items.map(r=>r.instrument)));
 }
 // Reads every enabled feed (or one) and stores new items. One failing feed does not stop the others.
 async refresh(id=null){
  if(id!==null&&(typeof id!=='string'||!/^[0-9a-f]{32}$/.test(id)))throw Error('Invalid feed');
  const [feeds]=await this.pool.execute(id?'SELECT * FROM news_feeds WHERE id=?':'SELECT * FROM news_feeds WHERE enabled=TRUE ORDER BY created_at,id',id?[id]:[]);
  if(id&&!feeds.length)throw Error('Invalid feed: not found');
  const index=await this.relevanceIndex(),results=[];
  for(const f of feeds){
   const now=this.clock();
   try{
    const items=parseFeed(await this.fetcher(f.url),{feedUrl:f.url,now});
    const c=await this.pool.getConnection();
    try{
     await c.beginTransaction();
     for(const it of items){
      const language=detectLanguage(it.title+' '+it.summary,f.language);
      const m=index.score(it.title,it.summary);
      const aid=createHash('sha256').update('FEED\n'+f.id+'\n'+it.url+'\n'+it.title).digest('hex');
      await c.execute("INSERT INTO news_articles (id,instrument,heading,summary,url,published_ms,retrieved_ms,source,feed_id,language,relevance,matched_instrument,match_reason) VALUES (?,?,?,?,?,?,?,'FEED',?,?,?,?,?) ON DUPLICATE KEY UPDATE summary=VALUES(summary),retrieved_ms=VALUES(retrieved_ms),language=VALUES(language),relevance=VALUES(relevance),matched_instrument=VALUES(matched_instrument),match_reason=VALUES(match_reason)",
       [aid,m.instrument??('FEED|'+f.id),it.title,it.summary,it.url,String(it.publishedAt),String(now),f.id,language,m.relevance.toFixed(3),m.instrument,m.reason]);
     }
     await c.execute('UPDATE news_feeds SET last_fetched_ms=?,last_items=?,last_error=NULL WHERE id=?',[String(now),items.length,f.id]);
     await c.commit();
    }catch(e){await c.rollback();throw e;}finally{c.release();}
    results.push({id:f.id,name:f.name,items:items.length,error:null});
   }catch(e){
    const msg=String(e?.message??'Feed could not be read').slice(0,200);
    await this.pool.execute('UPDATE news_feeds SET last_fetched_ms=?,last_error=? WHERE id=?',[String(now),msg,f.id]);
    results.push({id:f.id,name:f.name,items:0,error:msg});
   }
  }
  await this.pool.execute('DELETE FROM news_articles WHERE published_ms<?',[String(this.clock()-WEEK)]);
  return {results,...await this.list()};
 }
}
