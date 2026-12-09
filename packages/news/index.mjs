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
 async list(){
  const [rows]=await this.pool.execute('SELECT * FROM news_articles WHERE published_ms>=? ORDER BY published_ms DESC,id LIMIT 200',[String(this.clock()-7*86400000)]);
  return rows.map(r=>({id:r.id,instrument:r.instrument,heading:r.heading,summary:r.summary,url:r.url,publishedAt:Number(r.published_ms),retrievedAt:Number(r.retrieved_ms),source:'UPSTOX',sentiment:null}));
 }
}
