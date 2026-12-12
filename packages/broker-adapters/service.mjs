import {createCipheriv,createDecipheriv,randomBytes,randomUUID,createHash,timingSafeEqual} from 'node:crypto';
import {BrokerAdapter,PROVIDERS,credentials,providerCheck,authUrl,expiryCutoff} from './adapters.mjs';
const hash=x=>createHash('sha256').update(x).digest('hex');
const stateFormat=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const equal=(a,b)=>stateFormat(a)&&stateFormat(b)&&timingSafeEqual(Buffer.from(a),Buffer.from(b));
export function seal(value,key,aad){
 const iv=randomBytes(12),c=createCipheriv('aes-256-gcm',key,iv);c.setAAD(Buffer.from(aad));const encrypted=Buffer.concat([c.update(JSON.stringify(value),'utf8'),c.final()]);return Buffer.concat([iv,c.getAuthTag(),encrypted]);
}
export function unseal(blob,key,aad){const c=createDecipheriv('aes-256-gcm',key,blob.subarray(0,12));c.setAAD(Buffer.from(aad));c.setAuthTag(blob.subarray(12,28));return JSON.parse(Buffer.concat([c.update(blob.subarray(28)),c.final()]).toString('utf8'));}
async function tx(pool,fn){const c=await pool.getConnection();try{await c.beginTransaction();const out=await fn(c);await c.commit();return out;}catch(e){try{await c.rollback();}catch{c.destroy();}throw e;}finally{c.release();}}
export class BrokerService {
 constructor({pool,key,origin,sessionStore,clock=Date.now,adapterFactory=p=>new BrokerAdapter(p)}){
  if(!Buffer.isBuffer(key)||key.length!==32)throw Error('Invalid broker encryption key');
  this.pool=pool;this.key=key;this.origin=origin;this.sessionStore=sessionStore;this.clock=clock;this.adapterFactory=adapterFactory;
  this.inflight=new Set();this.lastRead=new Map();
 }
 callback(p){return this.origin+'/api/brokers/'+providerCheck(p)+'/callback';}
 async status(){
  const [rows]=await this.pool.execute('SELECT provider,token_expiry_ms,encrypted_token IS NOT NULL AS has_token FROM broker_connections');
  return PROVIDERS.map(provider=>{const r=rows.find(x=>x.provider===provider);return {provider,configured:Boolean(r),authorized:Boolean(r?.has_token)&&Number(r.token_expiry_ms)>this.clock(),expiresAt:r?.token_expiry_ms?new Date(Number(r.token_expiry_ms)).toISOString():null,callbackUrl:this.callback(provider),liveExecution:false};});
 }
 async setup(provider,raw){
  providerCheck(provider);const config=credentials(raw),id=randomUUID(),sealed=seal(config,this.key,provider+':config:'+id);
  await tx(this.pool,async c=>{
   await c.execute('INSERT INTO broker_connections (provider,config_id,encrypted_config) VALUES (?,?,?) ON DUPLICATE KEY UPDATE config_id=?,encrypted_config=?,encrypted_token=NULL,token_expiry_ms=NULL,flow_hash=NULL',[provider,id,sealed,id,sealed]);
   await c.execute('DELETE FROM broker_oauth WHERE provider=?',[provider]);
  });
  return this.status();
 }
 async start(provider,sessionHash){
  providerCheck(provider);if(!stateFormat(sessionHash)||!await this.sessionStore.valid(sessionHash))throw Error('Invalid session');
  const state=randomBytes(32).toString('hex'),stateHash=hash(state);
  return tx(this.pool,async c=>{
   const [[r]]=await c.execute('SELECT * FROM broker_connections WHERE provider=? FOR UPDATE',[provider]);
   if(!r)throw Error('Invalid operation: configure broker first');
   const config=unseal(r.encrypted_config,this.key,provider+':config:'+r.config_id);
   await c.execute('DELETE FROM broker_oauth WHERE provider=?',[provider]);
   await c.execute('INSERT INTO broker_oauth (provider,state_hash,session_hash,expires_ms) VALUES (?,?,?,?)',[provider,stateHash,sessionHash,String(this.clock()+300000)]);
   await c.execute('UPDATE broker_connections SET flow_hash=? WHERE provider=?',[stateHash,provider]);
   return {state,url:authUrl(provider,config,this.callback(provider),state)};
  });
 }
 async finish(provider,state,cookie,code){
  providerCheck(provider);if(!equal(state,cookie))throw Error('Invalid OAuth state');
  const stateHash=hash(state);
  const context=await tx(this.pool,async c=>{
   const [[r]]=await c.execute('SELECT * FROM broker_connections WHERE provider=? FOR UPDATE',[provider]);
   const [[s]]=await c.execute('SELECT * FROM broker_oauth WHERE provider=? FOR UPDATE',[provider]);
   if(!r||!s||!equal(s.state_hash,stateHash)||!equal(r.flow_hash,stateHash)||Number(s.expires_ms)<=this.clock()||!await this.sessionStore.valid(s.session_hash))throw Error('Invalid or expired OAuth session');
   await c.execute('DELETE FROM broker_oauth WHERE provider=?',[provider]);
   return {id:r.config_id,session:s.session_hash,config:unseal(r.encrypted_config,this.key,provider+':config:'+r.config_id)};
  });
  const adapter=this.adapterFactory(provider);
  const token=await adapter.exchange(context.config,this.callback(provider),code);
  const profile=await adapter.read(context.config,token,'profile');
  if(!await this.sessionStore.valid(context.session))throw Error('Invalid session');
  const expiry=expiryCutoff(provider,this.clock()),encrypted=seal(token,this.key,provider+':token:'+context.id);
  const [result]=await this.pool.execute('UPDATE broker_connections SET encrypted_token=?,token_expiry_ms=?,flow_hash=NULL WHERE provider=? AND config_id=? AND flow_hash=?',[encrypted,String(expiry),provider,context.id,stateHash]);
  if(result.affectedRows!==1)throw Error('Invalid operation: authorization superseded');
  try{await this.onAuthorized?.(provider,profile);}catch{/* recording the user is best effort */}
 }
 async marketFeedAuthorization(){
  const [[r]]=await this.pool.execute("SELECT * FROM broker_connections WHERE provider='upstox'");
  if(!r?.encrypted_token||Number(r.token_expiry_ms)<=this.clock())throw Error('Invalid operation: broker authorization required');
  const config=unseal(r.encrypted_config,this.key,'upstox:config:'+r.config_id),token=unseal(r.encrypted_token,this.key,'upstox:token:'+r.config_id);
  const adapter=this.adapterFactory('upstox'),result=await adapter.request('/v3/feed/market-data-feed/authorize',{headers:adapter.headers(config,token)});
  if(result.status!=='success'||typeof result.data?.authorized_redirect_uri!=='string')throw Error('Invalid broker feed authorization');
  return {url:result.data.authorized_redirect_uri,expiresAt:Number(r.token_expiry_ms)};
 }
 async disconnect(provider){
  providerCheck(provider);
  await tx(this.pool,async c=>{await c.execute('UPDATE broker_connections SET encrypted_token=NULL,token_expiry_ms=NULL,flow_hash=NULL WHERE provider=?',[provider]);await c.execute('DELETE FROM broker_oauth WHERE provider=?',[provider]);});
  return this.status();
 }
 async access(provider,operation,input){
  providerCheck(provider);if(this.inflight.has(provider)||this.clock()-(this.lastRead.get(provider)??0)<1000)throw Error('Invalid operation: broker request limited');
  this.inflight.add(provider);this.lastRead.set(provider,this.clock());
  try{
   const [[r]]=await this.pool.execute('SELECT * FROM broker_connections WHERE provider=?',[provider]);
   if(!r?.encrypted_token||Number(r.token_expiry_ms)<=this.clock())throw Error('Invalid operation: broker authorization required');
   const config=unseal(r.encrypted_config,this.key,provider+':config:'+r.config_id),token=unseal(r.encrypted_token,this.key,provider+':token:'+r.config_id);
   const adapter=this.adapterFactory(provider);
   try{return operation==='historical'?await adapter.historical(config,token,input):operation==='news'?await adapter.news(config,token,input):operation==='searchInstruments'?await adapter.searchInstruments(config,token,input):operation==='depth'?await adapter.depth(config,token,input):operation==='optionChain'?await adapter.optionChain(config,token,input):operation==='paperContext'?await adapter.paperContext(config,token,input):operation==='holidays'?await adapter.holidays(config,token,input):await adapter.read(config,token,operation);}
   catch(e){if(e.brokerStatus===401)await this.pool.execute('UPDATE broker_connections SET encrypted_token=NULL,token_expiry_ms=NULL WHERE provider=? AND config_id=? AND encrypted_token=?',[provider,r.config_id,r.encrypted_token]);throw e;}
  }finally{this.inflight.delete(provider);}
 }
}
