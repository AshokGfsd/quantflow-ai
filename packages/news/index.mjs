import {contentHash,validateSentimentReport} from './sentiment.mjs';
import {createHash} from 'node:crypto';
export function normalizeNews(response,keys,now=Date.now()){
 if(response?.status!=='success'||!response.data||typeof response.data!=='object'||Array.isArray(response.data))throw Error('Invalid news response');
 const out=new Map();
 for(const key of keys){
  const rows=response.data[key]??[];
  if(!Array.isArray(rows)||rows.length>100)throw Error('Invalid news records');
  for(const row of rows){
   if(typeof row?.heading!=='string'||!row.heading.trim()||row.heading.length>500||typeof row.summary!=='string'||row.summary.length>10000||typeof row.article_link!=='string'||row.article_link.length>2048||!Number.isSafeInteger(row.published_time)||row.published_time>now+60000||row.published_time<now-7*86400000)continue;
   let url;try{url=new URL(row.article_link);}catch{continue;}
   if(url.protocol!=='https:'||url.username||url.password)continue;
   const id=createHash('sha256').update(key+'\n'+url.href).digest('hex');
   out.set(id,{id,instrument:key,heading:row.heading,summary:row.summary,url:url.href,publishedAt:row.published_time,retrievedAt:now});
  }
 }
 return [...out.values()].sort((a,b)=>b.publishedAt-a.publishedAt);
}
export class NewsStore {
 constructor(pool,broker,clock=Date.now){this.pool=pool;this.broker=broker;this.clock=clock;}
 async refresh(keys){
  if(!Array.isArray(keys)||keys.length<1||keys.length>30||new Set(keys).size!==keys.length||keys.some(k=>typeof k!=='string'||!/^NSE_EQ\|[A-Z0-9]{12}$/.test(k)))throw Error('Invalid news instrument keys');
  const now=this.clock(),raw=await this.broker.access('upstox','news',{keys});
  const rows=normalizeNews(raw,keys,now);
  const c=await this.pool.getConnection();
  try{await c.beginTransaction();for(const r of rows)await c.execute('INSERT INTO news_articles (id,instrument,heading,summary,url,published_ms,retrieved_ms) VALUES (?,?,?,?,?,?,?) ON DUPLICATE KEY UPDATE heading=?,summary=?,retrieved_ms=?',[r.id,r.instrument,r.heading,r.summary,r.url,String(r.publishedAt),String(r.retrievedAt),r.heading,r.summary,String(r.retrievedAt)]);await c.execute('DELETE FROM news_articles WHERE published_ms<?',[String(now-7*86400000)]);await c.commit();}catch(e){await c.rollback();throw e;}finally{c.release();}
  return this.list();
 }
 async exportSentiment(){
  const rows=await this.list();return rows.filter(r=>!r.sentiment&&r.language==='en').slice(0,100).map(({id,heading,summary})=>({id,heading,summary,contentHash:contentHash(heading,summary)}));
 }
 async importSentiment(report,provenance='OWNER_IMPORTED_UNVERIFIED'){
  if(!['OWNER_IMPORTED_UNVERIFIED','PAIRED_AI_CLASSIFIER_UNVERIFIED'].includes(provenance))throw Error('Invalid sentiment provenance');
  const entries=validateSentimentReport(report),c=await this.pool.getConnection();
  try{
   await c.beginTransaction();
   for(const a of entries){
    const [[row]]=await c.execute('SELECT heading,summary,published_ms FROM news_articles WHERE id=? FOR UPDATE',[a.id]);
    if(!row||Number(row.published_ms)<this.clock()-7*86400000||contentHash(row.heading,row.summary)!==a.contentHash)throw Error('Invalid sentiment report: article missing, expired or changed');
    await c.execute("INSERT INTO news_sentiment(article_id,content_hash,label,scores,model,provenance) VALUES (?,?,?,?,?,?) ON DUPLICATE KEY UPDATE content_hash=?,label=?,scores=?,model=?,provenance=?,analyzed_at=CURRENT_TIMESTAMP(3)",[a.id,a.contentHash,a.label,JSON.stringify(a.scores),report.model,provenance,a.contentHash,a.label,JSON.stringify(a.scores),report.model,provenance]);
   }
   await c.commit();
  }catch(e){await c.rollback();throw e;}finally{c.release();}
  return this.list();
 }
 async list(){
  const [rows]=await this.pool.execute('SELECT n.*,s.content_hash,s.label,s.scores,s.model,s.analyzed_at,s.provenance FROM news_articles n LEFT JOIN news_sentiment s ON s.article_id=n.id WHERE n.published_ms>=? ORDER BY n.published_ms DESC,n.id LIMIT 200',[String(this.clock()-7*86400000)]);
  return rows.map(r=>({id:r.id,instrument:r.instrument,heading:r.heading,summary:r.summary,url:r.url,publishedAt:Number(r.published_ms),retrievedAt:Number(r.retrieved_ms),source:r.source??'UPSTOX',feedId:r.feed_id??null,language:r.language??'en',relevance:r.relevance==null?null:Number(r.relevance),matchedInstrument:r.matched_instrument??null,matchReason:r.match_reason??null,sentiment:r.content_hash===contentHash(r.heading,r.summary)?{label:r.label,scores:typeof r.scores==='string'?JSON.parse(r.scores):r.scores,model:r.model,analyzedAt:r.analyzed_at,provenance:r.provenance,executionAllowed:false}:null}));
 }
}
