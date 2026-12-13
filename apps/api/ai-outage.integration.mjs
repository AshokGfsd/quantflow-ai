// The AI server going away while Core keeps running. The AI client is real; only the network call under it
// is switched between "answering", "refusing connections" and "returning a server error".
import {test,after} from 'node:test';
import assert from 'node:assert/strict';
import {createApp,hashPassword} from './app.mjs';
import {createPaperPool} from '../../packages/paper-store/pool.mjs';
import {MysqlPaperStore} from '../../packages/paper-store/index.mjs';
import {readinessProbe} from '../../packages/security/runtime.mjs';
import {AiRemote,AiConnection} from '../../packages/ai-client/remote.mjs';

const origin='http://127.0.0.1:4000',aiOrigin='https://ai.outage-test.example',password='ai-outage-test-password';
const pairingKey='ab'.repeat(32);
let mode='up';const calls=[];
const fetcher=async(url,opts)=>{
 calls.push([opts.method,new URL(url).pathname,mode]);
 if(mode==='down')throw new TypeError('fetch failed: connect ECONNREFUSED 10.0.0.9:443');
 if(mode==='error')return Response.json({detail:'internal'},{status:500});
 const path=new URL(url).pathname;
 if(path==='/v1/pair')return Response.json({protocol:1,scope:'research-only',key:pairingKey});
 if(path==='/v1/models')return Response.json({models:['qwen3.5:4b']});
 if(path==='/v1/ml/status')return Response.json({available:true,busy:false,jobs:[],active:null,reviewError:null,monitoring:null,executionAllowed:false});
 return Response.json({detail:'not found'},{status:404});
};
const pool=createPaperPool(process.env);
const ai=new AiConnection({pool,origin:aiOrigin,master:Buffer.alloc(32,7),remote:new AiRemote({origin:aiOrigin,fetcher})});
const app=createApp({store:new MysqlPaperStore(pool),brokerPool:pool,aiConnection:ai,readiness:readinessProbe({pool,deadlineMs:1500}),passwordHash:await hashPassword(password),origin});
const server=app.listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));
const base='http://127.0.0.1:'+server.address().port;
after(async()=>{await new Promise(r=>server.close(r));await pool.end().catch(()=>{});});

const get=async(path,cookie)=>{const t=Date.now(),r=await fetch(base+path,{headers:{cookie}});return {status:r.status,body:await r.json().catch(()=>null),ms:Date.now()-t};};
const post=async(path,cookie,body)=>{const r=await fetch(base+path,{method:'POST',headers:{origin,'content-type':'application/json',cookie},body:JSON.stringify(body)});return {status:r.status,body:await r.json().catch(()=>null)};};
const LEAK=/ECONN|10\.0\.0\.9|fetch failed|ai\.outage-test|internal|stack/i;

test('Core stays up and keeps its own work when the AI server is down, and uses it again when it returns',async()=>{
 const login=await fetch(base+'/api/login',{method:'POST',headers:{origin,'content-type':'application/json'},body:JSON.stringify({password})});
 assert.equal(login.status,200);const cookie=login.headers.get('set-cookie').split(';')[0];
 if((await get('/api/paper/account',cookie)).status!==200)assert.equal((await post('/api/paper/account',cookie,{cash:'10000',maxOrderValue:'5000',maxPositionQuantity:'10',maxQuoteAgeMs:5000})).status,201);
 const cash=(await get('/api/paper/account',cookie)).body.cash;

 mode='up';
 assert.equal((await post('/api/ai/pair',cookie,{code:'x'.repeat(43)})).status,200,'paired while the AI server answers');
 const up=await get('/api/ai/status',cookie);
 assert.deepEqual([up.body.paired,up.body.reachable],[true,true]);
 assert.equal((await get('/api/ai/ml/status',cookie)).status,200);

 for(const failure of ['down','error']){
  mode=failure;
  const status=await get('/api/ai/status',cookie);
  assert.equal(status.status,200,failure+': the status page still loads');
  assert.deepEqual([status.body.paired,status.body.reachable],[true,false],failure+': it stays paired but reports unreachable');
  const ml=await get('/api/ai/ml/status',cookie);
  if(failure==='down'){
   assert.equal(ml.status,400,failure+': an unreachable AI server fails with a plain, user-facing message');
   assert.match(String(ml.body.error),/^Invalid operation: the AI server could not be reached/,failure+': and it says the AI server could not be reached');
  }else assert.equal(ml.status,503,failure+': an AI server error fails with a generic 503');
  assert.doesNotMatch(JSON.stringify(ml.body),LEAK,failure+': no address or error text reaches the browser');
  assert.ok(ml.ms<5000,failure+': and it does not hang ('+ml.ms+' ms)');
  assert.equal((await get('/api/ready')).status,200,failure+': Core is still ready, the AI server is not one of its dependencies');
  assert.equal((await get('/api/health')).status,200);
  const account=await get('/api/paper/account',cookie);
  assert.deepEqual([account.status,account.body.cash],[200,cash],failure+': paper trading is untouched');
 }

 mode='up';
 const back=await get('/api/ai/status',cookie);
 assert.deepEqual([back.body.paired,back.body.reachable],[true,true],'reachable again without restarting Core or pairing again');
 assert.equal((await get('/api/ai/ml/status',cookie)).status,200);
 assert.ok(calls.some(c=>c[2]==='down')&&calls.some(c=>c[2]==='error'),'the failures were really exercised');
});
