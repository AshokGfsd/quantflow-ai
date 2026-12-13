import {validateCandidate} from './candidate.mjs';
import {createCipheriv,createDecipheriv,randomBytes} from 'node:crypto';
import {signAIRequest} from './index.mjs';
export function validateOrigin(raw){
 const url=new URL(raw);
 if(url.protocol!=='https:'||url.origin!==raw||url.username||url.password||url.pathname!=='/'||url.search||url.hash||url.hostname==='localhost'||!url.hostname.includes('.'))throw Error('Invalid configured AI HTTPS origin');
 return url.origin;
}
function checkKey(key){if(typeof key!=='string'||!/^[a-f0-9]{64}$/.test(key))throw Error('Invalid AI key');}
export function encryptKey(key,master,origin){
 checkKey(key);if(!Buffer.isBuffer(master)||master.length!==32)throw Error('Invalid AI encryption key');
 const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',master,iv);
 cipher.setAAD(Buffer.from(origin));
 const ciphertext=Buffer.concat([cipher.update(key,'utf8'),cipher.final()]);
 return Buffer.concat([iv,cipher.getAuthTag(),ciphertext]);
}
export function decryptKey(blob,master,origin){
 if(!Buffer.isBuffer(blob)||blob.length!==92||!Buffer.isBuffer(master)||master.length!==32)throw Error('Invalid encrypted AI key');
 const decipher=createDecipheriv('aes-256-gcm',master,blob.subarray(0,12));
 decipher.setAAD(Buffer.from(origin));decipher.setAuthTag(blob.subarray(12,28));
 const key=Buffer.concat([decipher.update(blob.subarray(28)),decipher.final()]).toString('utf8');checkKey(key);return key;
}
function fallbackFields(model,fallbackModel){
 if(fallbackModel===undefined||fallbackModel===null)return {};
 if(typeof fallbackModel!=='string'||!fallbackModel.length||fallbackModel.length>128||fallbackModel===model)throw Error('Invalid fallback model');
 return {fallbackModel};
}
function validateChatModel(r,model,fallbackModel){
 const used=r.model!==model;
 if(used&&(r.model!==fallbackModel||r.fallbackUsed!==true||r.requestedModel!==model))throw Error('Invalid AI response model');
 if(!used&&(r.fallbackUsed===true||r.requestedModel!==undefined&&r.requestedModel!==model))throw Error('Invalid AI response model');
 return {requestedModel:model,model:r.model,fallbackUsed:used};
}
// Earlier turns of one chat, oldest first. Mirrors the gateway's bounds.
export function validateHistory(history){
 if(history===undefined||history===null)return [];
 if(!Array.isArray(history)||history.length>12)throw Error('Invalid chat history');
 let bytes=0;
 const turns=history.map(t=>{
  if(!t||typeof t!=='object'||Array.isArray(t)||Object.keys(t).sort().join(',')!=='content,role'||!['user','assistant'].includes(t.role)||typeof t.content!=='string'||!t.content.length||t.content.length>4000)throw Error('Invalid chat history');
  bytes+=Buffer.byteLength(t.content);return {role:t.role,content:t.content};
 });
 if(bytes>16000)throw Error('Invalid chat history: too long');
 return turns;
}
const WARNINGS=['CLAIMS_TRADE_ACTION'];
// Safety flags from the gateway; anything unexpected is dropped rather than trusted.
export function safetyFlags(r){
 const outputWarnings=Array.isArray(r.outputWarnings)?r.outputWarnings.filter(w=>WARNINGS.includes(w)):[];
 const detected=Number.isSafeInteger(r.untrustedInstructionsDetected)&&r.untrustedInstructionsDetected>=0&&r.untrustedInstructionsDetected<=1000?r.untrustedInstructionsDetected:0;
 return {outputWarnings,untrustedInstructionsDetected:detected};
}
// Validates one streamed event from the gateway; anything else ends the stream.
export function streamEvent(e,expectedModels){
 if(!e||typeof e!=='object'||Array.isArray(e))throw Error('Invalid AI stream event');
 if(e.type==='meta'){if(!expectedModels.includes(e.model)||typeof e.fallbackUsed!=='boolean')throw Error('Invalid AI stream event');return {type:'meta',model:e.model,requestedModel:expectedModels[0],fallbackUsed:e.fallbackUsed,scope:'research-only',verifiedMarketData:false};}
 if(e.type==='delta'){if(typeof e.text!=='string'||e.text.length>65536)throw Error('Invalid AI stream event');return {type:'delta',text:e.text};}
 if(e.type==='done')return {type:'done',...safetyFlags(e),...(e.contextUsed===true?{contextUsed:true}:{})};
 if(e.type==='error')return {type:'error',error:typeof e.error==='string'?e.error.slice(0,200):'AI answer failed'};
 throw Error('Invalid AI stream event');
}
class WorkerNotRunning extends Error{constructor(worker){super('worker not running');this.worker=worker;}}
// Two more causes the owner can act on: the server cannot be reached at all, or it refused this Core's signature.
class Named extends Error{constructor(message){super(message);}}
const UNREACHABLE='Invalid operation: the AI server could not be reached (network error or timeout). Check that it is running and that its HTTPS address works from Core.';
const REFUSED_KEY='Invalid operation: the AI server rejected this Core\'s pairing key. Pair again in AI Workspace.';
export class AiRemote {
 constructor({origin,fetcher=fetch}){this.origin=validateOrigin(origin);this.fetcher=fetcher;}
 async request(path,method,body,key){
  if(!['/v1/pair','/v1/pairing/rotate','/v1/pairing/confirm','/v1/pairing/events','/v1/models','/v1/chat','/v1/model-status','/v1/model-control','/v1/model-settings','/v1/strategy','/v1/context-chat','/v1/archive/status','/v1/archive/import','/v1/archive/candles','/v1/ml/status','/v1/ml/train','/v1/ml/candidate','/v1/ml/promote','/v1/ml/revoke','/v1/ml/predict','/v1/ml/monitor','/v1/ml/export','/v1/sentiment/status','/v1/sentiment/classify','/v1/node-status','/v1/node-control'].includes(path))throw Error('Invalid AI endpoint');
  const bytes=body===undefined?Buffer.alloc(0):Buffer.from(JSON.stringify(body));
  const headers=body===undefined?{}:{'Content-Type':'application/json'};
  if(key){checkKey(key);Object.assign(headers,signAIRequest({key:Buffer.from(key),method,path,body:bytes}));}
  try{
   let response;try{response=await this.fetcher(this.origin+path,{method,headers,body:body===undefined?undefined:bytes,redirect:'error',signal:AbortSignal.timeout(['/v1/chat','/v1/strategy','/v1/model-control','/v1/context-chat','/v1/sentiment/classify','/v1/sentiment/status'].includes(path)?70000:['/v1/archive/status','/v1/archive/import','/v1/archive/candles','/v1/ml/status','/v1/ml/train','/v1/ml/candidate','/v1/ml/promote','/v1/ml/revoke','/v1/ml/predict','/v1/ml/monitor','/v1/ml/export'].includes(path)?15000:10000)});}catch{throw new Named(UNREACHABLE);}
   if(!response.ok){
    if(response.status===401||response.status===403){await response.body?.cancel();throw new Named(REFUSED_KEY);}
    // The gateway names the one case worth telling the owner about: an optional worker that is not running.
    let detail=null;if(response.status===503){try{detail=JSON.parse(await response.text().then(t=>t.slice(0,2000))).detail;}catch{}}else await response.body?.cancel();
    if(detail==='Local research worker is not running')throw new WorkerNotRunning('research');
    if(detail==='Local sentiment worker is not running')throw new WorkerNotRunning('sentiment');
    throw Error('AI gateway rejected request');
   }
   const chunks=[];let size=0;
   for await(const chunk of response.body){size+=chunk.length;if(size>2*1024*1024)throw Error('Oversized AI response');chunks.push(Buffer.from(chunk));}
   return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  }catch(e){if(e instanceof Named)throw Error(e.message);if(e instanceof WorkerNotRunning)throw Error('Invalid operation: the '+e.worker+' worker is not running on the AI server; run ./deploy.sh '+e.worker+'-enable there');throw Error('AI gateway unavailable or rejected request');}
 }
 async pair(code){if(typeof code!=='string'||!/^[A-Za-z0-9_-]{43}$/.test(code))throw Error('Invalid pairing code');const r=await this.request('/v1/pair','POST',{code});if(r.protocol!==1||r.scope!=='research-only')throw Error('Invalid AI pairing response');checkKey(r.key);return r.key;}
 async rotateKey(key){const r=await this.request('/v1/pairing/rotate','POST',{},key);if(r.protocol!==1||r.scope!=='research-only')throw Error('Invalid rotation response');checkKey(r.key);return r.key;}
 async confirmRotation(key){const r=await this.request('/v1/pairing/confirm','POST',{},key);if(r.rotated!==true)throw Error('Invalid rotation confirmation');return r;}
 async pairingEvents(key){const r=await this.request('/v1/pairing/events','GET',undefined,key);if(!r||!Array.isArray(r.events)||r.events.length>100||typeof r.key!=='object')throw Error('Invalid pairing events response');
  return {key:{paired:r.key.paired===true,keyCreatedAt:Number.isSafeInteger(r.key.keyCreatedAt)?r.key.keyCreatedAt:null,rotationPending:r.key.rotationPending===true},events:r.events.filter(e=>e&&Number.isSafeInteger(e.at)&&typeof e.event==='string'&&/^[A-Z_]{3,32}$/.test(e.event)).map(e=>({at:e.at*1000,event:e.event,detail:typeof e.detail==='string'?e.detail.slice(0,120):null}))};}
 async models(key){const r=await this.request('/v1/models','GET',undefined,key);if(!Array.isArray(r.models)||r.models.length>1000||r.models.some(m=>typeof m!=='string'||m.length>128))throw Error('Invalid AI model response');return r.models;}
 async sentimentStatus(key){const r=await this.request('/v1/sentiment/status','GET',undefined,key);if(r.executionAllowed!==false||typeof r.available!=='boolean'||typeof r.loaded!=='boolean')throw Error('Invalid sentiment status');return r;}
 async sentiment(key,rows){if(!Array.isArray(rows)||rows.length<1||rows.length>5||Buffer.byteLength(JSON.stringify(rows))>32768)throw Error('Invalid sentiment batch');return this.request('/v1/sentiment/classify','POST',rows,key);}
 async nodeControl(key,action,confirmation){const phrases={'unload-models':'FREE_AI_MODEL_MEMORY','restart-gateway':'RESTART_AI_GATEWAY'};if(!Object.hasOwn(phrases,action)||confirmation!==phrases[action])throw Error('Invalid AI server action or confirmation');const r=await this.request('/v1/node-control','POST',{action,confirmation},key);if(r?.action!==action||r.executionAllowed!==false)throw Error('Invalid AI server control response');return r;}
 async nodeStatus(key){const r=await this.request('/v1/node-status','GET',undefined,key);if(!r||r.node!=='ai'||r.executionAllowed!==false||typeof r.version!=='object'||typeof r.cpu!=='object'||typeof r.memory!=='object'||typeof r.jobs!=='object')throw Error('Invalid node status');return r;}
 async mlExport(key){const r=await this.request('/v1/ml/export','GET',undefined,key);if(!r||r.executionAllowed!==false||r.eligibleForLive!==false||r.scope!=='APPROVED_RESEARCH_ONLY'||typeof r.modelText!=='string'||!/^[a-f0-9]{64}$/.test(r.modelSha256??''))throw Error('Invalid model export');return r;}
 async modelSettings(key,v){
  const ok=(x,min,max)=>x===null||Number.isInteger(x)&&x>=min&&x<=max;
  if(!v||typeof v.model!=='string'||!v.model.length||v.model.length>128||Object.keys(v).sort().join()!=='contextLength,maxTokens,model,timeoutSeconds'||!ok(v.contextLength,1024,32768)||!ok(v.maxTokens,64,2048)||!ok(v.timeoutSeconds,10,60))throw Error('Invalid model settings');
  const r=await this.request('/v1/model-settings','POST',v,key);if(r.model!==v.model)throw Error('Invalid model settings response');return r;
 }
 async ml(key,action,body){
  if(!['status','train','promote','revoke','predict','monitor','candidate'].includes(action))throw Error('Invalid ML operation');
  const r=await this.request('/v1/ml/'+action,action==='status'?'GET':'POST',action==='status'?undefined:body,key);
  if(!r||r.executionAllowed!==false)throw Error('Invalid ML research response');
  if(action==='status'&&(!Array.isArray(r.jobs)||r.jobs.length>30||typeof r.busy!=='boolean'))throw Error('Invalid ML status');
  return r;
 }
 async archiveStatus(key){const r=await this.request('/v1/archive/status','GET',undefined,key);if(r.available!==true||r.executionAllowed!==false||!Number.isSafeInteger(r.rows)||r.rows<0||!Number.isSafeInteger(r.seriesCount)||!Array.isArray(r.series)||r.series.length>200)throw Error('Invalid archive status');return r;}
 async archiveCandles(key,q){
  const r=await this.request('/v1/archive/candles','POST',q,key);
  if(r.executionAllowed!==false||r.provenance!=='OWNER_IMPORTED_UNVERIFIED'||!Array.isArray(r.candles)||r.candles.length>5000||r.count!==r.candles.length)throw Error('Invalid archive candle response');
  return r;
 }
 async archiveImport(key,batch){if(!batch||!Array.isArray(batch.candles)||batch.candles.length<1||batch.candles.length>150)throw Error('Invalid archive batch');const r=await this.request('/v1/archive/import','POST',batch,key);if(r.executionAllowed!==false||typeof r.digest!=='string'||!/^[a-f0-9]{64}$/.test(r.digest)||r.received!==batch.candles.length||!Number.isSafeInteger(r.added)||r.added<0||r.added>r.received||typeof r.replayed!=='boolean')throw Error('Invalid archive receipt');return r;}
 async modelStatus(key){const r=await this.request('/v1/model-status','GET',undefined,key);if(!Array.isArray(r.installed)||!Array.isArray(r.running)||!Array.isArray(r.allowlist))throw Error('Invalid inventory response');return r;}
 async control(key,model,action){if(typeof model!=='string'||!model.length||model.length>128||!['load','unload','benchmark','pull','remove'].includes(action))throw Error('Invalid model operation');return this.request('/v1/model-control','POST',{model,action},key);}
 async strategy(key,model,prompt){if(typeof model!=='string'||!model.length||model.length>128||typeof prompt!=='string'||!prompt.trim()||prompt.length>8000)throw Error('Invalid strategy request');const r=await this.request('/v1/strategy','POST',{model,prompt},key);if(r.model!==model||r.scope!=='research-only')throw Error('Invalid strategy response');return {model,candidate:validateCandidate(r.candidate),scope:r.scope};}
 async contextChat(key,model,prompt,context,fallbackModel,history){
  if(typeof model!=='string'||!model.length||model.length>128||typeof prompt!=='string'||!prompt.trim()||prompt.length>2000||!context||context.executionAllowed!==false||Buffer.byteLength(JSON.stringify(context))>10000)throw Error('Invalid context chat');
  const turns=validateHistory(history);
  const r=await this.request('/v1/context-chat','POST',{model,prompt,context,...fallbackFields(model,fallbackModel),...(turns.length?{history:turns}:{})},key);
  if(r.scope!=='research-only'||r.verifiedMarketData!==false||r.contextUsed!==true||typeof r.text!=='string'||r.text.length>100000)throw Error('Invalid AI context response');
  return {text:r.text,...validateChatModel(r,model,fallbackModel),...safetyFlags(r),scope:r.scope,verifiedMarketData:false,contextUsed:true};
 }
 // Streams a chat answer as validated events. context, when given, is a read-only snapshot.
 async *chatStream(key,{model,prompt,fallbackModel=null,history=[],context=null,signal}){
  if(typeof model!=='string'||!model.length||model.length>128||typeof prompt!=='string'||!prompt.trim()||prompt.length>(context?2000:8000))throw Error('Invalid AI chat');
  if(context&&(context.executionAllowed!==false||Buffer.byteLength(JSON.stringify(context))>10000))throw Error('Invalid context chat');
  checkKey(key);const turns=validateHistory(history),path=context?'/v1/context-chat':'/v1/chat';
  const bytes=Buffer.from(JSON.stringify({model,prompt,...(context?{context}:{}),...fallbackFields(model,fallbackModel),...(turns.length?{history:turns}:{}),stream:true}));
  const headers={'Content-Type':'application/json',...signAIRequest({key:Buffer.from(key),method:'POST',path,body:bytes})};
  let response;
  try{response=await this.fetcher(this.origin+path,{method:'POST',headers,body:bytes,redirect:'error',signal:AbortSignal.any([AbortSignal.timeout(75000),...(signal?[signal]:[])])});}
  catch{throw Error('AI gateway unavailable or rejected request');}
  if(!response.ok||!(response.headers.get('content-type')||'').startsWith('application/x-ndjson')){await response.body?.cancel();throw Error(response.status===429?'AI worker busy':'AI gateway unavailable or rejected request');}
  const models=[model,...(fallbackModel?[fallbackModel]:[])],decoder=new TextDecoder();let buffer='',total=0,ended=false;
  try{
   for await(const chunk of response.body){
    total+=chunk.length;if(total>400000)throw Error('Oversized AI response');
    buffer+=decoder.decode(chunk,{stream:true});
    if(buffer.length>70000&&!buffer.includes('\n'))throw Error('Oversized AI stream line');
    let n;while((n=buffer.indexOf('\n'))>=0){const line=buffer.slice(0,n);buffer=buffer.slice(n+1);if(!line.trim())continue;const e=streamEvent(JSON.parse(line),models);yield e;if(e.type==='done'||e.type==='error'){ended=true;return;}}
   }
  }catch(e){if(signal?.aborted)return;yield {type:'error',error:/^(Oversized|Invalid AI stream)/.test(e.message)?e.message:'AI answer interrupted'};return;}
  finally{if(!ended)await response.body?.cancel().catch(()=>{});}
  yield {type:'error',error:'AI answer ended without completion'};
 }
 async chat(key,model,prompt,fallbackModel,history){if(typeof model!=='string'||!model.length||model.length>128||typeof prompt!=='string'||!prompt.trim()||prompt.length>8000)throw Error('Invalid AI chat');const turns=validateHistory(history);const r=await this.request('/v1/chat','POST',{model,prompt,...fallbackFields(model,fallbackModel),...(turns.length?{history:turns}:{})},key);if(r.scope!=='research-only'||r.verifiedMarketData!==false||typeof r.text!=='string'||r.text.length>100000 )throw Error('Invalid AI response');return {text:r.text,...validateChatModel(r,model,fallbackModel),...safetyFlags(r),verifiedMarketData:false,scope:r.scope};}
}
export class AiConnection {
 #busy=false;
 constructor({pool,origin,master,remote}){this.pool=pool;this.origin=validateOrigin(origin);this.master=master;this.remote=remote??new AiRemote({origin});if(!Buffer.isBuffer(master)||master.length!==32)throw Error('Invalid AI encryption key');}
 async key(){
  const [rows]=await this.pool.execute('SELECT origin,encrypted_key FROM ai_connections WHERE id=1');
  if(!rows.length||rows[0].origin!==this.origin)return null;
  return decryptKey(rows[0].encrypted_key,this.master,this.origin);
 }
 async status(){
  const key=await this.key();
  if(!key)return {origin:this.origin,paired:false,reachable:false,models:[]};
  const start=performance.now();
  try{const models=await this.remote.models(key);return {origin:this.origin,paired:true,reachable:true,models,latencyMs:Math.round(performance.now()-start)};}
  catch{return {origin:this.origin,paired:true,reachable:false,models:[]};}
 }
 async pair(code){
  if(this.#busy)throw Error('Invalid operation: pairing busy');
  this.#busy=true;
  try{
   const key=await this.remote.pair(code),encrypted=encryptKey(key,this.master,this.origin);
   await this.pool.execute('INSERT INTO ai_connections (id,origin,encrypted_key) VALUES (1,?,?) ON DUPLICATE KEY UPDATE origin=?,encrypted_key=?,connected_at=CURRENT_TIMESTAMP(3)',[this.origin,encrypted,this.origin,encrypted]);
   return this.status();
  }finally{this.#busy=false;}
 }
 // Credential rotation: the gateway issues a new key and keeps accepting the old one until the
 // new key confirms. Core saves the new key before confirming, so a failure never locks it out.
 async rotate(){
  if(this.#busy)throw Error('Invalid operation: pairing busy');
  this.#busy=true;
  try{
   const old=await this.key();if(!old)throw Error('Invalid operation: AI not paired');
   const next=await this.remote.rotateKey(old);
   await this.pool.execute('UPDATE ai_connections SET encrypted_key=?,rotated_at=CURRENT_TIMESTAMP(3),confirm_pending=TRUE WHERE id=1 AND origin=?',[encryptKey(next,this.master,this.origin),this.origin]);
   try{await this.remote.confirmRotation(next);}catch{return {rotated:false,confirmPending:true};}
   await this.pool.execute('UPDATE ai_connections SET confirm_pending=FALSE WHERE id=1');
   return {rotated:true,confirmPending:false};
  }finally{this.#busy=false;}
 }
 async confirmRotation(){
  const key=await this.key();if(!key)throw Error('Invalid operation: AI not paired');
  await this.remote.confirmRotation(key);
  await this.pool.execute('UPDATE ai_connections SET confirm_pending=FALSE WHERE id=1');
  return {rotated:true,confirmPending:false};
 }
 // Key age from Core's record, plus the gateway's pairing audit trail.
 async pairingAudit(){
  const [[row]]=await this.pool.execute('SELECT connected_at,rotated_at,confirm_pending FROM ai_connections WHERE id=1 AND origin=?',[this.origin]);
  if(!row)return {paired:false,events:[],gateway:null};
  const since=new Date(row.rotated_at??row.connected_at).getTime();
  let gateway=null,error=null;
  try{const key=await this.key();gateway=await this.remote.pairingEvents(key);}catch{error='The AI server did not return its pairing log.';}
  return {paired:true,keySince:since,keyAgeDays:Math.floor((Date.now()-since)/86400000),rotationDue:Date.now()-since>90*86400000,confirmPending:Boolean(row.confirm_pending),gateway,error};
 }
 async disconnect(){if(this.#busy)throw Error('Invalid operation: pairing busy');await this.pool.execute('DELETE FROM ai_connections WHERE id=1');return this.status();}
 async sentimentStatus(){const key=await this.key();if(!key)throw Error('Invalid operation: AI not paired');return this.remote.sentimentStatus(key);}
 async sentiment(rows){const key=await this.key();if(!key)throw Error('Invalid operation: AI not paired');return this.remote.sentiment(key,rows);}
 async nodeControl(action,confirmation){const key=await this.key();if(!key)throw Error('Invalid operation: AI not paired');return this.remote.nodeControl(key,action,confirmation);}
 async nodeStatus(){const key=await this.key();if(!key)throw Error('Invalid operation: AI not paired');return this.remote.nodeStatus(key);}
 async mlExport(){const key=await this.key();if(!key)throw Error('Invalid operation: AI not paired');return this.remote.mlExport(key);}
 async modelSettings(v){const key=await this.key();if(!key)throw Error('Invalid operation: AI not paired');return this.remote.modelSettings(key,v);}
 async ml(action,body){const key=await this.key();if(!key)throw Error('Invalid operation: AI not paired');return this.remote.ml(key,action,body);}
 async archiveStatus(){const key=await this.key();if(!key)throw Error('Invalid operation: AI not paired');return this.remote.archiveStatus(key);}
 async archiveCandles(q){const key=await this.key();if(!key)throw Error('Invalid operation: AI not paired');return this.remote.archiveCandles(key,q);}
 async archiveImport(batch){const key=await this.key();if(!key)throw Error('Invalid operation: AI not paired');return this.remote.archiveImport(key,batch);}
 async modelStatus(){const key=await this.key();if(!key)throw Error('Invalid operation: AI not paired');return this.remote.modelStatus(key);}
 async control(model,action){const key=await this.key();if(!key)throw Error('Invalid operation: AI not paired');return this.remote.control(key,model,action);}
 async strategy(model,prompt){const key=await this.key();if(!key)throw Error('Invalid operation: AI not paired');return this.remote.strategy(key,model,prompt);}
 async contextChat(model,prompt,context,fallbackModel,history){const key=await this.key();if(!key)throw Error('Invalid operation: AI not paired');return this.remote.contextChat(key,model,prompt,context,fallbackModel,history);}
 async *chatStream(options){const key=await this.key();if(!key)throw Error('Invalid operation: AI not paired');yield* this.remote.chatStream(key,options);}
 async chat(model,prompt,fallbackModel,history){const key=await this.key();if(!key)throw Error('Invalid operation: AI not paired');return this.remote.chat(key,model,prompt,fallbackModel,history);}
}
