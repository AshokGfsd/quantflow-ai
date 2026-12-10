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
