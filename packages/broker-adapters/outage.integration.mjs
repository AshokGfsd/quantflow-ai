// A broker (Upstox) that fails or rejects the token, against a real MySQL. The adapter is replaced by a switchable
// fake; the service, its sealed token storage and its rules are real.
import {test,after} from 'node:test';
import assert from 'node:assert/strict';
import {BrokerService} from './service.mjs';
import {createPaperPool} from '../paper-store/pool.mjs';

const pool=createPaperPool(process.env);
let now=Date.parse('2026-12-14T10:00:00+05:30'),mode='ok';
const calls=[];
const adapter={
 headers:(h,token)=>({...h,authorization:'Bearer '+token}),
 request:async()=>({status:'success'}),
 historical:async()=>{calls.push(mode);
  if(mode==='network')throw new TypeError('fetch failed: connect ETIMEDOUT');
  if(mode==='server')throw Object.assign(new Error('Upstox returned 503'),{brokerStatus:503});
  if(mode==='rejected')throw Object.assign(new Error('Upstox returned 401'),{brokerStatus:401});
  return {candles:[]};},
};
const svc=new BrokerService({pool,key:Buffer.alloc(32,9),origin:'https://core.outage-test.example',sessionStore:{},clock:()=>now,adapterFactory:()=>adapter});
const tokenRow=async()=>(await pool.execute("SELECT expires_ms,last_error FROM broker_analytics_tokens WHERE provider='upstox'"))[0][0];
const read=async()=>{now+=2000;return svc.access('upstox','historical',{});};   // two seconds apart: the service limits reads to one a second
after(async()=>{await pool.execute("DELETE FROM broker_analytics_tokens WHERE provider='upstox'").catch(()=>{});await pool.end().catch(()=>{});});

test('a broker outage is reported, never loses the stored token, and reads work again when it ends',async()=>{
 await pool.execute("UPDATE broker_connections SET encrypted_token=NULL,token_expiry_ms=NULL WHERE provider='upstox'");   // a login token left by an earlier test would be used before the analytics token
 await pool.execute("DELETE FROM broker_analytics_tokens WHERE provider='upstox'");
 await svc.setAnalyticsToken('analytics-token-'+'x'.repeat(30),'2027-06-30');
 const stored=Number((await tokenRow()).expires_ms);assert.ok(stored>now);

 mode='ok';assert.deepEqual(await read(),{candles:[]});
 for(const failure of ['network','server']){
  mode=failure;
  await assert.rejects(read(),e=>!/Bearer|analytics-token/.test(e.message),failure+': the call fails and the error does not contain the token');
  const row=await tokenRow();
  assert.equal(Number(row.expires_ms),stored,failure+': a network or server failure does not invalidate the token');
  assert.equal(row.last_error??null,null);
  assert.equal(svc.inflight.size,0,failure+': nothing is left marked in flight, so the next read is not blocked');
 }
 mode='ok';assert.deepEqual(await read(),{candles:[]},'reads work again as soon as the broker does, with no re-authorization');

 mode='rejected';
 await assert.rejects(read(),e=>e.brokerStatus===401);
 const row=await tokenRow();
 assert.equal(Number(row.expires_ms),0,'a 401 marks the token as rejected');
 assert.match(row.last_error,/generate a new one/);
 mode='ok';
 await assert.rejects(read(),/broker authorization required/,'and nothing is read with a rejected token until the owner replaces it');
 assert.deepEqual(calls,['ok','network','server','ok','rejected']);
});

test('requests are limited to one a second, so an outage cannot be turned into a request storm',async()=>{
 await pool.execute("UPDATE broker_connections SET encrypted_token=NULL,token_expiry_ms=NULL WHERE provider='upstox'");   // a login token left by an earlier test would be used before the analytics token
 await pool.execute("DELETE FROM broker_analytics_tokens WHERE provider='upstox'");
 await svc.setAnalyticsToken('analytics-token-'+'y'.repeat(30),'2027-06-30');
 mode='network';calls.length=0;
 now+=5000;await assert.rejects(svc.access('upstox','historical',{}));
 await assert.rejects(svc.access('upstox','historical',{}),/broker request limited/);
 assert.equal(calls.length,1,'the second call never reached the broker');
});
