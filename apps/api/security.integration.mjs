import {test} from 'node:test';import assert from 'node:assert/strict';import {createApp,hashPassword} from './app.mjs';import {codeAt,decodeTotpSecret} from '../../packages/security/totp.mjs';import {MemorySessions} from './sessions.mjs';
test('TOTP is optional but mandatory when configured; replay rejected; secure cookie',async()=>{
 const secret='GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ',now=Date.now(),password='security-ci-password-only',origin='https://terminal.example.test',sessions=new MemorySessions();
 const app=createApp({store:{},passwordHash:await hashPassword(password),origin,totpSecret:secret,sessionStore:sessions,clock:()=>now});
 const server=app.listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));const base='http://127.0.0.1:'+server.address().port;
 try{
  const send=body=>fetch(base+'/api/login',{method:'POST',headers:{origin,'content-type':'application/json'},body:JSON.stringify(body)});
  assert.equal((await (await fetch(base+'/api/health')).json()).totpRequired,true);
  assert.equal((await send({password})).status,401);
  const totp=codeAt(decodeTotpSecret(secret),Math.floor(now/30000)),valid=await send({password,totp});
  assert.equal(valid.status,200);assert.match(valid.headers.get('set-cookie'),/__Host-qf=/);assert.match(valid.headers.get('set-cookie'),/Secure/);assert.equal(valid.headers.get('strict-transport-security'),'max-age=31536000');
  assert.equal((await send({password,totp})).status,401);
  for(let i=0;i<4;i++)assert.equal((await send({password:'wrong'})).status,401);
  assert.equal((await send({password,totp})).status,429);
 }finally{await new Promise(r=>server.close(r));}
});

test('readiness is separate from liveness and does not disclose dependency details',async()=>{
 let ready=false;
 const app=createApp({store:{},passwordHash:await hashPassword('readiness-test-password'),origin:'http://127.0.0.1:4000',readiness:async()=>ready});
 const server=app.listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));const base='http://127.0.0.1:'+server.address().port;
 try{assert.equal((await fetch(base+'/api/health')).status,200);const before=await fetch(base+'/api/ready');assert.equal(before.status,503);assert.deepEqual(await before.json(),{ready:false,mode:'PAPER',liveExecution:false});ready=true;const after=await fetch(base+'/api/ready');assert.equal(after.status,200);assert.equal(after.headers.get('cache-control'),'no-store');}
 finally{await new Promise(r=>server.close(r));}
});

test('AI chat stream passes validated events and errors before streaming stay JSON',async()=>{
 const origin='http://127.0.0.1:4000',password='stream-test-password',seen=[];let mode='ok';
 const aiConnection={async *chatStream(o){seen.push(o);if(mode==='busy')throw Error('Invalid operation: AI worker busy');yield {type:'meta',model:o.model,requestedModel:o.model,fallbackUsed:false};yield {type:'delta',text:'Hi'};yield {type:'done',outputWarnings:[],untrustedInstructionsDetected:0};}};
 const app=createApp({store:{},aiConnection,passwordHash:await hashPassword(password),origin});
 const server=app.listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));const base='http://127.0.0.1:'+server.address().port;
 try{
  const login=await fetch(base+'/api/login',{method:'POST',headers:{origin,'content-type':'application/json'},body:JSON.stringify({password})});
  const cookie=login.headers.get('set-cookie').split(';')[0];
  const post=body=>fetch(base+'/api/ai/chat-stream',{method:'POST',headers:{origin,cookie,'content-type':'application/json'},body:JSON.stringify(body)});
  const r=await post({model:'qwen3.5:4b',prompt:'hello'});
  assert.equal(r.status,200);assert.match(r.headers.get('content-type'),/application\/x-ndjson/);
  assert.deepEqual((await r.text()).trim().split('\n').map(l=>JSON.parse(l).type),['meta','delta','done']);
  assert.deepEqual([seen[0].context,seen[0].fallbackModel,seen[0].history],[null,null,[]]);
  assert.equal((await post({model:'qwen3.5:4b',prompt:'hello',confirmation:'SEND_PRIVATE_RESEARCH_CONTEXT'})).status,400,'a confirmation without a scope is refused');
  assert.equal((await post({model:'qwen3.5:4b',prompt:'hello',contextScope:'portfolio'})).status,400,'context without approval is refused');
  assert.equal((await post({model:'qwen3.5:4b',prompt:'hello',extra:1})).status,400);
  mode='busy';const busy=await post({model:'qwen3.5:4b',prompt:'hello'});
  assert.match(busy.headers.get('content-type'),/application\/json/);assert.notEqual(busy.status,200);
 }finally{await new Promise(r=>server.close(r));}
});
test('model training waits for the market to close unless the owner overrides it',async()=>{
 const origin='http://127.0.0.1:4000',password='training-hours-password',sent=[];let now=Date.parse('2026-12-14T10:00:00+05:30');
 const aiConnection={ml:async(action,body)=>{sent.push([action,body]);return {started:true,executionAllowed:false};}};
 const app=createApp({store:{},aiConnection,passwordHash:await hashPassword(password),origin,clock:()=>now});
 const server=app.listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));const base='http://127.0.0.1:'+server.address().port;
 try{
  const login=await fetch(base+'/api/login',{method:'POST',headers:{origin,'content-type':'application/json'},body:JSON.stringify({password})});
  const cookie=login.headers.get('set-cookie').split(';')[0];
  const train=body=>fetch(base+'/api/ai/ml/train',{method:'POST',headers:{origin,cookie,'content-type':'application/json'},body:JSON.stringify(body)});
  const job={id:'6f1c0a52-3d5e-4b8a-9a5e-0d7c4b2b9f11',series:{provider:'upstox',instrument:'NSE_EQ|INE002A01018',interval:'1m',from:'2026-11-01',to:'2026-11-30'},costBps:10};
  const refused=await train(job);assert.equal(refused.status,400);assert.match((await refused.json()).error,/waits until the market closes/);
  assert.equal((await train({...job,duringMarketHours:'yes'})).status,400,'the override must be a boolean');
  assert.equal((await train({...job,duringMarketHours:true})).status,200);
  assert.deepEqual(sent,[['train',job]],'the override is not forwarded to the AI server');
  now=Date.parse('2026-12-14T16:00:00+05:30');assert.equal((await train(job)).status,200,'after the close training runs');
  now=Date.parse('2026-12-13T11:00:00+05:30');assert.equal((await train(job)).status,200,'weekends are not market hours');
 }finally{server.close();}
});

test('archive candle ranges are validated, labeled and bounded before the archive is read',async()=>{
 const origin='http://127.0.0.1:4000',password='archive-range-test',asked=[];
 const first=Date.parse('2026-11-20T09:15:00+05:30'),last=Date.parse('2026-12-10T15:29:00+05:30');
 const series=[{provider:'upstox',instrument:'NSE_EQ|INE848E01016',interval:'1m',rows:2,firstTimestamp:first,lastTimestamp:last}];
 const aiConnection={async archiveStatus(){return {series};},async archiveCandles(q){asked.push(q);return {count:2,candles:[{timestamp:first,open:100,high:101,low:99,close:100,volume:5},{timestamp:first+60000,open:100,high:102,low:99,close:101,volume:6}]};}};
 const app=createApp({store:{},aiConnection,passwordHash:await hashPassword(password),origin});
 const server=app.listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));const base='http://127.0.0.1:'+server.address().port;
 try{
  const login=await fetch(base+'/api/login',{method:'POST',headers:{origin,'content-type':'application/json'},body:JSON.stringify({password})});
  const cookie=login.headers.get('set-cookie').split(';')[0];
  const post=(path,body)=>fetch(base+path,{method:'POST',headers:{origin,cookie,'content-type':'application/json'},body:JSON.stringify(body)});
  const range={provider:'upstox',instrument:'NSE_EQ|INE848E01016',interval:'1m',first:'2026-12-01',last:'2026-12-02'};
  const ok=await post('/api/ai/archive/candles',range),body=await ok.json();
  assert.equal(ok.status,200);assert.deepEqual([body.candles.length,body.source.kind,body.source.provenance],[2,'OWNER_ARCHIVE','OWNER_IMPORTED_UNVERIFIED']);
  assert.deepEqual(asked,[range]);
  for(const bad of [{...range,instrument:'NSE_FO|1'},{...range,first:'2026-12-20',last:'2026-12-21'},{...range,interval:'5m'},{...range,extra:1}]){
   const r=await post('/api/ai/archive/candles',bad);assert.equal(r.status,400,JSON.stringify(bad));assert.match((await r.json()).error,/^Invalid /);
  }
  assert.equal(asked.length,1,'refused requests never reach the archive');
  const both=await post('/api/research/backtest',{strategy:{},initialCapital:'1000000',candles:[],archive:range});
  assert.equal(both.status,400);assert.match((await both.json()).error,/^Invalid backtest data: give candles or an archive range, not both/);
  const none=await post('/api/research/backtest',{strategy:{},initialCapital:'1000000'});
  assert.equal(none.status,400);
  const noStore=await post('/api/research/backtest',{strategy:{},initialCapital:'1000000',archive:range});
  assert.equal(noStore.status,503,'without a database the backtest store is unavailable, so an archive run is refused');
  assert.equal(asked.length,1);
 }finally{await new Promise(r=>server.close(r));}
});
