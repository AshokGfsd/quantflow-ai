import {test} from 'node:test';import assert from 'node:assert/strict';import {CandidateRunner,candidatePolicy} from './candidate-runner.mjs';
const p={provider:'upstox',instrument:'NSE_EQ|INE002A01018',interval:'1m',windowRows:900,minNewRows:100,costBps:10,confirmation:'AUTHORIZE_CANDIDATE_RETRAINING'};
test('only explicit bounded candidate policy allowed',()=>{assert.equal(candidatePolicy(p).windowRows,900);for(const x of [{...p,confirmation:'LIVE'},{...p,minNewRows:1},{...p,windowRows:10001},{...p,token:'x'}])assert.throws(()=>candidatePolicy(x));});
test('candidate checks are serialized, restart disarmed and no promotion route',async()=>{let calls=0;const r=new CandidateRunner({ai:{ml:async(action,payload)=>{calls++;assert.equal(action,'candidate');assert.equal(payload.confirmation,undefined);return {state:'WAIT_NEW_DATA',executionAllowed:false};}}});r.start();try{await r.tick();assert.equal(calls,0);r.arm(p);await Promise.all([r.tick(),r.tick()]);assert.equal(calls,1);assert.equal(r.status().last.state,'WAIT_NEW_DATA');r.disable();await r.tick();assert.equal(calls,1);assert.equal(new CandidateRunner({ai:{}}).status().enabled,false);}finally{r.stop();}});
test('disarm during in-flight result cannot change state or trigger more requests',async()=>{let release;const gate=new Promise(r=>release=r);const r=new CandidateRunner({ai:{ml:()=>gate}});r.start();try{r.arm(p);const promise=r.tick();r.disable();release({state:'STARTED',executionAllowed:false});await promise;assert.equal(r.status().enabled,false);assert.equal(r.status().last,null);}finally{r.stop();}});
test('candidate training waits for the market to close',async()=>{
 const {CandidateRunner}=await import('./candidate-runner.mjs');
 let open=true,calls=0;
 const r=new CandidateRunner({ai:{ml:async()=>{calls++;return {state:'STARTED',executionAllowed:false};}},clock:()=>5,inSession:()=>open});
 r.timer=1;r.policy={x:1};
 await r.tick();assert.equal(calls,0);assert.equal(r.status().last.state,'DEFERRED_MARKET_HOURS');
 open=false;await r.tick();assert.equal(calls,1);assert.equal(r.status().last.state,'STARTED');
});
