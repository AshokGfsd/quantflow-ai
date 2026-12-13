// The whole API against a Redis that is killed and started again. Sessions live in Redis, so the checks are:
// readiness drops, nobody can sign in or use an old session while it is down, no connection detail leaks,
// and everything works again once Redis is back, without restarting Core.
import {test,after} from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import net from 'node:net';
import {createApp,hashPassword} from './app.mjs';
import {createRedisSessions} from './sessions.mjs';
import {createPaperPool} from '../../packages/paper-store/pool.mjs';
import {MysqlPaperStore} from '../../packages/paper-store/index.mjs';
import {readinessProbe} from '../../packages/security/runtime.mjs';

const REDIS_PASSWORD='ephemeral-api-outage-only',origin='http://127.0.0.1:4000',password='redis-outage-test-password';
const freePort=()=>new Promise((res,rej)=>{const s=net.createServer();s.listen(0,'127.0.0.1',()=>{const {port}=s.address();s.close(()=>res(port));});s.on('error',rej);});
function startRedis(port){
 const child=spawn('redis-server',['--port',String(port),'--bind','127.0.0.1','--requirepass',REDIS_PASSWORD,'--save','','--appendonly','no'],{stdio:'ignore'});
 return new Promise((resolve,reject)=>{child.on('error',reject);const t=Date.now();(function probe(){const s=net.connect(port,'127.0.0.1');s.on('connect',()=>{s.destroy();resolve(child);});s.on('error',()=>{s.destroy();Date.now()-t>10000?reject(new Error('redis did not start')):setTimeout(probe,50);});})();});
}
const stop=child=>new Promise(resolve=>{if(child.exitCode!==null)return resolve();child.once('exit',resolve);child.kill('SIGKILL');});

const port=await freePort();
let redis=await startRedis(port);
const {client,sessions}=await createRedisSessions({QF_REDIS_HOST:'127.0.0.1',QF_REDIS_PORT:String(port),QF_REDIS_PASSWORD:REDIS_PASSWORD});
const pool=createPaperPool(process.env);
const app=createApp({store:new MysqlPaperStore(pool),brokerPool:pool,sessionStore:sessions,readiness:readinessProbe({pool,redis:client,deadlineMs:1500}),passwordHash:await hashPassword(password),origin});
const server=app.listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));
const base='http://127.0.0.1:'+server.address().port;
after(async()=>{await new Promise(r=>server.close(r));client.destroy();await pool.end().catch(()=>{});await stop(redis);});

const get=async(path,cookie)=>{const t=Date.now(),r=await fetch(base+path,{headers:cookie?{cookie}:{}});return {status:r.status,body:await r.json().catch(()=>null),ms:Date.now()-t};};
const login=()=>fetch(base+'/api/login',{method:'POST',headers:{origin,'content-type':'application/json'},body:JSON.stringify({password})});
const until=async(fn,ms=15000)=>{const end=Date.now()+ms;let last;while(Date.now()<end){last=await fn();if(last.ok)return last;await new Promise(r=>setTimeout(r,250));}return last;};
const LEAK=/ECONN|redis|127\.0\.0\.1|socket|NOAUTH|WRONGPASS|ClientClosed|ER_/i;

test('with Redis gone the API refuses sign-in and old sessions, leaks nothing, and recovers when Redis returns',async()=>{
 const first=await login();assert.equal(first.status,200);const cookie=first.headers.get('set-cookie').split(';')[0];
 let acct=await get('/api/paper/account',cookie);
 if(acct.status!==200){const c=await fetch(base+'/api/paper/account',{method:'POST',headers:{origin,'content-type':'application/json',cookie},body:JSON.stringify({cash:'10000',maxOrderValue:'5000',maxPositionQuantity:'10',maxQuoteAgeMs:5000})});assert.equal(c.status,201);acct=await get('/api/paper/account',cookie);}
 assert.equal(acct.status,200);assert.equal((await get('/api/ready')).status,200);

 await stop(redis);
 const down=await until(async()=>{const r=await get('/api/ready');return {ok:r.status===503,r};},10000);
 assert.equal(down.r.status,503,'readiness fails while Redis is unreachable');
 assert.ok(down.r.ms<3000,'readiness answers within its deadline ('+down.r.ms+' ms)');
 assert.deepEqual(down.r.body,{ready:false,mode:'PAPER',liveExecution:false},'no dependency detail is disclosed');
 assert.equal((await get('/api/health')).status,200,'liveness does not depend on Redis');

 const session=await get('/api/paper/account',cookie);
 assert.notEqual(session.status,200,'an existing session cannot be used while its store is down');
 assert.ok([401,503].includes(session.status),'refused with 401 or a generic 503, got '+session.status);
 assert.doesNotMatch(JSON.stringify(session.body),LEAK);
 const attempt=await login();
 assert.notEqual(attempt.status,200,'nobody can sign in while the throttle and session store are down');
 assert.equal(attempt.headers.get('set-cookie'),null,'and no session cookie is issued');
 assert.doesNotMatch(JSON.stringify(await attempt.json().catch(()=>null)),LEAK);
 assert.ok(session.ms<10000,'and requests do not hang ('+session.ms+' ms)');

 redis=await startRedis(port);
 const back=await until(async()=>{const r=await get('/api/ready');return {ok:r.status===200,r};},20000);
 assert.equal(back.r.status,200,'readiness recovers without restarting Core');
 assert.equal((await get('/api/paper/account',cookie)).status,401,'this Redis kept nothing, so the old session is gone and the owner signs in again');
 const again=await until(async()=>{const r=await login();return {ok:r.status===200,r};},20000);
 assert.equal(again.r.status,200,'sign-in works again');
 const fresh=again.r.headers.get('set-cookie').split(';')[0];
 assert.equal((await get('/api/paper/account',fresh)).status,200,'and the new session can read the account');
});
