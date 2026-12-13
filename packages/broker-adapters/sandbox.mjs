import {createHash,randomUUID} from 'node:crypto';
import {seal,unseal} from './service.mjs';
const HOST='https://api-sandbox.upstox.com';
function idCheck(v){if(typeof v!=='string'||!/^[A-Za-z0-9-]{1,64}$/.test(v))throw Error('Invalid sandbox command ID');return v;}
const tokenCheck=v=>{if(typeof v!=='string'||v.length<1||v.length>4096||/[\u0000-\u0020]/.test(v))throw Error('Invalid sandbox credential');return v;};
const fields=(v,keys)=>{if(!v||typeof v!=='object'||Object.keys(v).length!==keys.length||!keys.every(k=>Object.hasOwn(v,k)))throw Error('Invalid sandbox fields');};
const qty=v=>{if(!Number.isInteger(v)||v<1||v>100000)throw Error('Invalid sandbox quantity');return v;};
const price=v=>{if(!Number.isSafeInteger(v)||v<1||v>1000000000)throw Error('Invalid sandbox price');return v/100;};
// tag: the owner's order tag from the compliance settings, sent with PLACE when set.
export function buildSandboxRequest(action,input,brokerId,tag=null){
 if(action==='PLACE'){
  fields(input,['instrument','side','quantity','pricePaise']);
  if(typeof input.instrument!=='string'||!/^NSE_EQ\|[A-Z0-9]{12}$/.test(input.instrument)||!['BUY','SELL'].includes(input.side))throw Error('Invalid sandbox instrument or side');
  return {method:'POST',path:'/v3/order/place',body:{quantity:qty(input.quantity),product:'D',validity:'DAY',price:price(input.pricePaise),instrument_token:input.instrument,order_type:'LIMIT',transaction_type:input.side,disclosed_quantity:0,trigger_price:0,is_amo:false,slice:false,...(tag?{tag}:{})}};
 }
 if(typeof brokerId!=='string'||!/^[A-Za-z0-9-]{1,128}$/.test(brokerId))throw Error('Invalid sandbox order reference');
 if(action==='MODIFY'){
  fields(input,['quantity','pricePaise']);
  return {method:'PUT',path:'/v3/order/modify',body:{order_id:brokerId,quantity:qty(input.quantity),validity:'DAY',price:price(input.pricePaise),order_type:'LIMIT',disclosed_quantity:0,trigger_price:0}};
 }
 if(action==='CANCEL'){fields(input,[]);return {method:'DELETE',path:'/v3/order/cancel?'+new URLSearchParams({order_id:brokerId})};}
 throw Error('Invalid sandbox action');
}
export class SandboxAdapter {
 constructor(fetcher=fetch){this.fetcher=fetcher;}
 async send(token,request,tag){
  tokenCheck(token);
  // Only the fixed sandbox origin can be called; no live host fallback.
  const body=request.body?{...request.body,...(request.method==='POST'?{tag}: {})}:undefined;
  if(!((request.method==='POST'&&request.path==='/v3/order/place')||(request.method==='PUT'&&request.path==='/v3/order/modify')||(request.method==='DELETE'&&/^\/v3\/order\/cancel\?order_id=[A-Za-z0-9-]{1,128}$/.test(request.path))))throw Error('Invalid sandbox endpoint');
  try{
   const r=await this.fetcher(HOST+request.path,{method:request.method,headers:{Authorization:'Bearer '+token,Accept:'application/json',...(body?{'Content-Type':'application/json'}:{})},body:body?JSON.stringify(body):undefined,redirect:'error',signal:AbortSignal.timeout(12000)});
   if(!r.ok){await r.body?.cancel();return {state:[400,401,403,404,422,429].includes(r.status)?'REJECTED':'UNKNOWN',note:'Sandbox HTTP '+r.status};}
   const chunks=[];let n=0;for await(const chunk of r.body){n+=chunk.length;if(n>65536)throw Error('Oversized response');chunks.push(Buffer.from(chunk));}
   const data=JSON.parse(Buffer.concat(chunks).toString('utf8'));
   if(data.status!=='success')return {state:'UNKNOWN',note:'Sandbox response not confirmed'};
   const ids=Array.isArray(data.data?.order_ids)?data.data.order_ids:[data.data?.order_id];
   if(ids.length!==1||typeof ids[0]!=='string'||!/^[A-Za-z0-9-]{1,128}$/.test(ids[0]))return {state:'UNKNOWN',note:'Unexpected broker response; review manually'};
   return {state:'ACKNOWLEDGED',brokerOrderId:ids[0]};
  }catch{return {state:'UNKNOWN',note:'Network or response uncertainty; do not retry blindly'};}
 }
}
async function tx(pool,fn){const c=await pool.getConnection();try{await c.beginTransaction();const r=await fn(c);await c.commit();return r;}catch(e){try{await c.rollback();}catch{c.destroy();}throw e;}finally{c.release();}}
const parse=v=>typeof v==='string'?JSON.parse(v):v;
const digest=v=>createHash('sha256').update(JSON.stringify(v)).digest('hex');
function view(r){return {id:r.id,action:r.action,targetId:r.target_id,payload:parse(r.payload),state:r.state,brokerOrderId:r.broker_order_id,note:r.note,createdAt:Number(r.created_ms),mode:'SANDBOX',liveExecution:false};}
export class SandboxService {
 constructor(pool,key,{adapter=new SandboxAdapter(),clock=Date.now,compliance=null}={}){this.pool=pool;this.key=key;this.adapter=adapter;this.clock=clock;this.compliance=compliance;if(!Buffer.isBuffer(key)||key.length!==32)throw Error('Invalid sandbox encryption key');}
 async setup(token){
  tokenCheck(token);const generation=randomUUID(),blob=seal(token,this.key,'upstox:sandbox:'+generation);
  await tx(this.pool,async c=>{
   const [[old]]=await c.execute('SELECT generation FROM sandbox_credentials WHERE id=1 FOR UPDATE');
   if(old){const [[p]]=await c.execute("SELECT COUNT(*) AS n FROM sandbox_commands WHERE generation=? AND state IN ('SUBMITTING','UNKNOWN')",[old.generation]);if(Number(p.n)>0)throw Error('Invalid operation: review uncertain sandbox commands first');}
   await c.execute('INSERT INTO sandbox_credentials (id,encrypted_token,generation) VALUES (1,?,?) ON DUPLICATE KEY UPDATE encrypted_token=?,generation=?,last_request_ms=0',[blob,generation,blob,generation]);
  });return this.status();
 }
 async status(){
  const [[r]]=await this.pool.execute('SELECT generation FROM sandbox_credentials WHERE id=1');
  return {configured:Boolean(r),mode:'SANDBOX',liveExecution:false};
 }
 async list(){
  const [rows]=await this.pool.execute('SELECT * FROM sandbox_commands ORDER BY created_ms DESC,id LIMIT 100');return rows.map(view);
 }
 async submit({id,action,targetId,input}){
  idCheck(id);if(!['PLACE','MODIFY','CANCEL'].includes(action))throw Error('Invalid sandbox action');
  if(action==='PLACE'&&targetId!==null)throw Error('Invalid sandbox target');
  if(action!=='PLACE')idCheck(targetId);
  const canonical=action==='PLACE'?{instrument:input?.instrument,side:input?.side,quantity:input?.quantity,pricePaise:input?.pricePaise}:action==='MODIFY'?{quantity:input?.quantity,pricePaise:input?.pricePaise}:{};
  const payloadHash=digest({action,targetId,input:canonical});
  // Compliance: order actions count against the per-second cap, and PLACE carries the owner's order tag.
  const tag=this.compliance?await this.compliance.orderTag():null;
  if(this.compliance)await this.compliance.takeOrderSlot();
  const ctx=await tx(this.pool,async c=>{
   const [[cred]]=await c.execute('SELECT * FROM sandbox_credentials WHERE id=1 FOR UPDATE');
   if(!cred)throw Error('Invalid operation: sandbox token required');
   const [[prior]]=await c.execute('SELECT * FROM sandbox_commands WHERE id=?',[id]);
   if(prior){if(prior.payload_hash!==payloadHash)throw Error('Order ID conflict');return {prior:view(prior)};}
   const [[pending]]=await c.execute("SELECT COUNT(*) AS n FROM sandbox_commands WHERE generation=? AND state IN ('SUBMITTING','UNKNOWN')",[cred.generation]);
   if(Number(pending.n)>0)throw Error('Invalid operation: resolve uncertain sandbox request first');
   let brokerId;
   if(action!=='PLACE'){
    const [[target]]=await c.execute("SELECT * FROM sandbox_commands WHERE id=? AND action='PLACE' AND state='ACKNOWLEDGED' AND generation=?",[targetId,cred.generation]);
    if(!target)throw Error('Invalid sandbox target');
    const [[cancelled]]=await c.execute("SELECT COUNT(*) AS n FROM sandbox_commands WHERE target_id=? AND action='CANCEL' AND state='ACKNOWLEDGED'",[targetId]);
    if(Number(cancelled.n)>0)throw Error('Invalid operation: cancel already acknowledged');
    brokerId=target.broker_order_id;
   }
   const request=buildSandboxRequest(action,input,brokerId,tag),now=this.clock();
   if(now-Number(cred.last_request_ms)<1000)throw Error('Invalid operation: sandbox rate limit');
   const token=unseal(cred.encrypted_token,this.key,'upstox:sandbox:'+cred.generation);
   await c.execute('INSERT INTO sandbox_commands (id,generation,action,target_id,payload,payload_hash,state,created_ms,updated_ms) VALUES (?,?,?,?,?,?,"SUBMITTING",?,?)',[id,cred.generation,action,targetId,JSON.stringify(canonical),payloadHash,String(now),String(now)]);
   await c.execute('UPDATE sandbox_credentials SET last_request_ms=? WHERE id=1',[String(now)]);
   return {request,token};
  });
  if(ctx.prior)return {...ctx.prior,replayed:true};
  const result=await this.adapter.send(ctx.token,ctx.request,'qf'+digest(id).slice(0,32));
  await this.pool.execute('UPDATE sandbox_commands SET state=?,broker_order_id=?,note=?,updated_ms=? WHERE id=? AND state="SUBMITTING"',[result.state,result.brokerOrderId??null,result.note??null,String(this.clock()),id]);
  const [[r]]=await this.pool.execute('SELECT * FROM sandbox_commands WHERE id=?',[id]);return view(r);
 }
 async review(id,confirmation){
  idCheck(id);if(confirmation!=='I reviewed the sandbox provider records')throw Error('Invalid review confirmation');
  const [result]=await this.pool.execute("UPDATE sandbox_commands SET state='MANUALLY_REVIEWED',note='Owner reviewed provider records; actual fill status not verified',updated_ms=? WHERE id=? AND (state='UNKNOWN' OR (state='SUBMITTING' AND updated_ms<?))",[String(this.clock()),id,String(Math.max(0,this.clock()-60000))]);
  if(result.affectedRows!==1)throw Error('Invalid operation: request not eligible for manual review');
  return this.list();
 }
}
