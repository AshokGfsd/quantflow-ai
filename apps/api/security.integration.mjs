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
