// Database outage and recovery against a real MySQL. A TCP proxy sits between Core and MySQL so the
// connection can be cut and restored without touching the database server.
import {test,after} from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import {createApp,hashPassword} from './app.mjs';
import {createPaperPool} from '../../packages/paper-store/pool.mjs';
import {MysqlPaperStore} from '../../packages/paper-store/index.mjs';
import {readinessProbe} from '../../packages/security/runtime.mjs';

class Proxy {
 constructor(target){this.target=target;this.sockets=new Set();this.server=null;this.port=0;this.passed=0;}
 async start(port=0){
  this.server=net.createServer(client=>{
   const upstream=net.connect(this.target.port,this.target.host);this.passed++;
   for(const s of [client,upstream]){this.sockets.add(s);s.on('close',()=>this.sockets.delete(s));s.on('error',()=>s.destroy());}
   client.pipe(upstream);upstream.pipe(client);
  });
  await new Promise((resolve,reject)=>{this.server.once('error',reject);this.server.listen(port,'127.0.0.1',resolve);});
  this.port=this.server.address().port;
 }
 // Stops accepting and drops every open connection, as a database restart or network cut would.
 async cut(){const closed=new Promise(r=>this.server.close(r));for(const s of this.sockets)s.destroy();this.sockets.clear();await closed;}
}

const origin='http://127.0.0.1:4000',password='outage-test-password-only';
const proxy=new Proxy({host:process.env.QF_DB_HOST,port:Number(process.env.QF_DB_PORT||3306)});
await proxy.start();
const pool=createPaperPool({...process.env,QF_DB_PORT:String(proxy.port)});
const app=createApp({store:new MysqlPaperStore(pool),brokerPool:pool,readiness:readinessProbe({pool,deadlineMs:1500}),passwordHash:await hashPassword(password),origin});
const server=app.listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));
const base='http://127.0.0.1:'+server.address().port;
after(async()=>{await new Promise(r=>server.close(r));await pool.end().catch(()=>{});await proxy.cut().catch(()=>{});});

const get=async(path,cookie)=>{const t=Date.now(),r=await fetch(base+path,{headers:cookie?{cookie}:{}});return {status:r.status,body:await r.json().catch(()=>null),ms:Date.now()-t};};
const until=async(fn,ms=15000)=>{const end=Date.now()+ms;let last;while(Date.now()<end){last=await fn();if(last.ok)return last;await new Promise(r=>setTimeout(r,250));}return last;};

test('Core reports a database outage quickly, stays alive, and recovers on its own when the database is back',async()=>{
 const login=await fetch(base+'/api/login',{method:'POST',headers:{origin,'content-type':'application/json'},body:JSON.stringify({password})});
 assert.equal(login.status,200);const cookie=login.headers.get('set-cookie').split(';')[0];
 const before=await get('/api/paper/account',cookie);
 assert.equal(before.status,200);assert.equal((await get('/api/ready')).status,200);
 const owner=before.body.id,cash=before.body.cash;
 assert.ok(owner&&/^\d+$/.test(cash),'the account has an id and a cash balance to compare after the outage');

 const port=proxy.port;await proxy.cut();
 const ready=await until(async()=>{const r=await get('/api/ready');return {ok:r.status===503,r};},10000);
 assert.equal(ready.r.status,503,'readiness fails while the database is unreachable');
 assert.ok(ready.r.ms<3000,'readiness answers within its deadline, not after a hang ('+ready.r.ms+' ms)');
 assert.deepEqual(ready.r.body,{ready:false,mode:'PAPER',liveExecution:false},'no dependency detail is disclosed');
 const live=await get('/api/health');
 assert.equal(live.status,200,'liveness does not depend on the database');
 const during=await get('/api/paper/account',cookie);
 assert.equal(during.status,503,'a data request fails with a generic 503');
 assert.ok(during.ms<15000,'and does not hang ('+during.ms+' ms)');
 assert.doesNotMatch(JSON.stringify(during.body),/ECONN|mysql|127\.0\.0\.1|socket|ER_/i,'no connection detail reaches the client');
 assert.equal((await get('/api/health')).status,200,'still alive after a failed request');

 await proxy.start(port);
 const back=await until(async()=>{const r=await get('/api/ready');return {ok:r.status===200,r};},20000);
 assert.equal(back.r.status,200,'readiness recovers without restarting Core');
 const after=await until(async()=>{const r=await get('/api/paper/account',cookie);return {ok:r.status===200,r};},20000);
 assert.equal(after.r.status,200,'data requests recover and the session is still valid');
 assert.equal(after.r.body.id,owner);
 assert.equal(after.r.body.cash,cash,'the account is exactly as it was before the outage');
});
