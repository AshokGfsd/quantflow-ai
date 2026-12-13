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
// Market-data operations: these may use the read-only Upstox analytics token when there is no current login.
export const DATA_OPERATIONS=Object.freeze(['historical','news','searchInstruments','depth','optionChain','paperContext','holidays']);
const DAY_MS=86400000;
export class BrokerService {
 constructor({pool,key,origin,sessionStore,clock=Date.now,adapterFactory=p=>new BrokerAdapter(p)}){
  if(!Buffer.isBuffer(key)||key.length!==32)throw Error('Invalid broker encryption key');
  this.pool=pool;this.key=key;this.origin=origin;this.sessionStore=sessionStore;this.clock=clock;this.adapterFactory=adapterFactory;
  this.inflight=new Set();this.lastRead=new Map();
 }
 callback(p){return this.origin+'/api/brokers/'+providerCheck(p)+'/callback';}
 async status(){
  const [rows]=await this.pool.execute('SELECT provider,token_expiry_ms,encrypted_token IS NOT NULL AS has_token FROM broker_connections');
  const [[a]]=await this.pool.execute("SELECT expires_ms,last_error,added_at FROM broker_analytics_tokens WHERE provider='upstox'");
  const analytics={configured:Boolean(a),valid:Boolean(a)&&Number(a.expires_ms)>this.clock(),expiresAt:a&&Number(a.expires_ms)>0?new Date(Number(a.expires_ms)).toISOString():null,lastError:a?.last_error??null};
  return PROVIDERS.map(provider=>{const r=rows.find(x=>x.provider===provider),authorized=Boolean(r?.has_token)&&Number(r.token_expiry_ms)>this.clock();return {provider,configured:Boolean(r)||(provider==='upstox'&&analytics.configured),authorized,dataAuthorized:authorized||(provider==='upstox'&&analytics.valid),...(provider==='upstox'?{analytics}:{}),expiresAt:r?.token_expiry_ms?new Date(Number(r.token_expiry_ms)).toISOString():null,callbackUrl:this.callback(provider),liveExecution:false};});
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
  const started=await tx(this.pool,async c=>{
   const [[r]]=await c.execute('SELECT * FROM broker_connections WHERE provider=? FOR UPDATE',[provider]);
   if(!r)throw Error('Invalid operation: configure broker first');
   const config=unseal(r.encrypted_config,this.key,provider+':config:'+r.config_id);
   await c.execute('DELETE FROM broker_oauth WHERE provider=?',[provider]);
   await c.execute('INSERT INTO broker_oauth (provider,state_hash,session_hash,expires_ms) VALUES (?,?,?,?)',[provider,stateHash,sessionHash,String(this.clock()+300000)]);
   await c.execute('UPDATE broker_connections SET flow_hash=? WHERE provider=?',[stateHash,provider]);
   return {state,url:authUrl(provider,config,this.callback(provider),state)};
  });
  const adapter=provider==='upstox'?this.adapterFactory(provider):null;
  const refused=adapter?.preflight?await adapter.preflight(started.url):null;
  if(refused?.code==='UDAPI100068')throw Error('Invalid operation: Upstox does not accept this API key with this redirect URL (UDAPI100068). In the Upstox developer console, open the app that owns this API key and register exactly this redirect URL: '+this.callback(provider));
  return started;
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
  const c=await this.credentialsFor('upstox','feed');
  const adapter=this.adapterFactory('upstox');
  let result;
  try{result=await adapter.request('/v3/feed/market-data-feed/authorize',{headers:adapter.headers(c.config,c.token)});}catch(e){await this.rejected(c,e);throw e;}
  if(result.status!=='success'||typeof result.data?.authorized_redirect_uri!=='string')throw Error('Invalid broker feed authorization');
  return {url:result.data.authorized_redirect_uri,expiresAt:c.expiresAt};
 }
 async disconnect(provider){
  providerCheck(provider);
  await tx(this.pool,async c=>{await c.execute('UPDATE broker_connections SET encrypted_token=NULL,token_expiry_ms=NULL,flow_hash=NULL WHERE provider=?',[provider]);await c.execute('DELETE FROM broker_oauth WHERE provider=?',[provider]);});
  return this.status();
 }
 // The daily login token when there is one; otherwise, for market data on Upstox, the analytics token.
 async credentialsFor(provider,operation){
  const now=this.clock(),[[r]]=await this.pool.execute('SELECT * FROM broker_connections WHERE provider=?',[provider]);
  if(r?.encrypted_token&&Number(r.token_expiry_ms)>now)return {kind:'login',row:r,config:unseal(r.encrypted_config,this.key,provider+':config:'+r.config_id),token:unseal(r.encrypted_token,this.key,provider+':token:'+r.config_id),expiresAt:Number(r.token_expiry_ms)};
  if(provider==='upstox'&&(operation==='feed'||DATA_OPERATIONS.includes(operation))){
   const [[a]]=await this.pool.execute("SELECT * FROM broker_analytics_tokens WHERE provider='upstox'");
   if(a&&Number(a.expires_ms)>now)return {kind:'analytics',row:a,config:r?unseal(r.encrypted_config,this.key,'upstox:config:'+r.config_id):{},token:unseal(a.encrypted_token,this.key,'upstox:analytics:'+a.token_id),expiresAt:Number(a.expires_ms)};
  }
  throw Error('Invalid operation: broker authorization required');
 }
 // A 401 means the token is no longer valid: forget a login token; mark an analytics token as rejected.
 async rejected(c,e){
  if(e?.brokerStatus!==401)return;
  if(c.kind==='login')await this.pool.execute('UPDATE broker_connections SET encrypted_token=NULL,token_expiry_ms=NULL WHERE provider=? AND config_id=? AND encrypted_token=?',[c.row.provider,c.row.config_id,c.row.encrypted_token]);
  else await this.pool.execute("UPDATE broker_analytics_tokens SET expires_ms=0,last_error='Upstox rejected the analytics token; generate a new one' WHERE provider='upstox' AND token_id=?",[c.row.token_id]);
 }
 // Owner-provided Upstox access token, a fallback beside the OAuth login and the approved token request. Upstox documents no console page that
 // issues one, so it must come from one of those logins. It is checked against the profile endpoint, never trusted for longer than Upstox's
 // documented 03:30 IST expiry, and sealed exactly like a token from the OAuth callback. Needs the app key and secret to be saved first.
 async setAccessToken(token){
  if(typeof token!=='string'||token.length<20||token.length>4096||/[\u0000-\u0020]/.test(token))throw Error('Invalid access token');
  const [[r]]=await this.pool.execute("SELECT config_id,encrypted_config FROM broker_connections WHERE provider='upstox'");
  if(!r)throw Error('Invalid operation: save the Upstox API key and secret first');
  const config=unseal(r.encrypted_config,this.key,'upstox:config:'+r.config_id),adapter=this.adapterFactory('upstox');
  let profile;
  try{profile=await adapter.read(config,token,'profile');}
  catch{throw Error('Invalid operation: Upstox did not accept this access token (it must be a login token that is still valid today, not an analytics or sandbox token)');}
  const expiry=expiryCutoff('upstox',this.clock()),sealed=seal(token,this.key,'upstox:token:'+r.config_id);
  const [u]=await this.pool.execute("UPDATE broker_connections SET encrypted_token=?,token_expiry_ms=?,flow_hash=NULL WHERE provider='upstox' AND config_id=?",[sealed,String(expiry),r.config_id]);
  if(u.affectedRows!==1)throw Error('Invalid operation: the Upstox app changed while saving; try again');
  await this.pool.execute("DELETE FROM broker_oauth WHERE provider='upstox'");
  try{await this.onAuthorized?.('upstox',profile);}catch{/* recording the user is best effort */}
  return this.status();
 }
 // Owner-provided Upstox analytics token: read-only, valid for a year. Checked against a market-data endpoint before it is stored.
 async setAnalyticsToken(token,expiresOn){
  if(typeof token!=='string'||token.length<20||token.length>4096||/[\u0000-\u0020]/.test(token))throw Error('Invalid analytics token');
  const now=this.clock(),day=new Date(now+19800000).toISOString().slice(0,10);
  if(typeof expiresOn!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(expiresOn)||expiresOn<=day||Date.parse(expiresOn)>now+367*DAY_MS)throw Error('Invalid analytics token expiry: use the date shown when you generated it, within a year');
  const adapter=this.adapterFactory('upstox');
  try{const r=await adapter.request('/v2/market/holidays',{headers:adapter.headers({},token)});if(r?.status!=='success')throw Error('x');}
  catch{throw Error('Invalid operation: Upstox did not accept this analytics token for market data');}
  const id=randomUUID(),expires=Date.parse(expiresOn+'T03:30:00+05:30');
  await this.pool.execute("INSERT INTO broker_analytics_tokens (provider,token_id,encrypted_token,expires_ms) VALUES ('upstox',?,?,?) ON DUPLICATE KEY UPDATE token_id=VALUES(token_id),encrypted_token=VALUES(encrypted_token),expires_ms=VALUES(expires_ms),added_at=CURRENT_TIMESTAMP(3),last_error=NULL",[id,seal(token,this.key,'upstox:analytics:'+id),String(expires)]);
  return this.status();
 }
 async removeAnalyticsToken(){await this.pool.execute("DELETE FROM broker_analytics_tokens WHERE provider='upstox'");return this.status();}
 async access(provider,operation,input){
  providerCheck(provider);if(this.inflight.has(provider)||this.clock()-(this.lastRead.get(provider)??0)<1000)throw Error('Invalid operation: broker request limited');
  this.inflight.add(provider);this.lastRead.set(provider,this.clock());
  try{
   const c=await this.credentialsFor(provider,operation),{config,token}=c;
   const adapter=this.adapterFactory(provider);
   try{return operation==='historical'?await adapter.historical(config,token,input):operation==='news'?await adapter.news(config,token,input):operation==='searchInstruments'?await adapter.searchInstruments(config,token,input):operation==='depth'?await adapter.depth(config,token,input):operation==='optionChain'?await adapter.optionChain(config,token,input):operation==='paperContext'?await adapter.paperContext(config,token,input):operation==='holidays'?await adapter.holidays(config,token,input):await adapter.read(config,token,operation);}
   catch(e){await this.rejected(c,e);throw e;}
  }finally{this.inflight.delete(provider);}
 }
}
