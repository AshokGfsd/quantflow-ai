import {test} from 'node:test';import assert from 'node:assert/strict';
import {validateRuntime,readinessProbe} from './runtime.mjs';
import {expectedMigrations,verifySchema} from '../paper-store/migrate.mjs';
const production={NODE_ENV:'production',QF_DB_USER:'quantflow_runtime',QF_MIGRATE_ON_START:'0',QF_REDIS_HOST:'redis',QF_REDIS_PASSWORD:'test'};
test('deployed core refuses in-memory sessions, migration privileges and CI TLS bypass',()=>{
 assert.equal(validateRuntime(production).deployed,true);assert.equal(validateRuntime({}).deployed,false);
 for(const override of [{QF_REDIS_HOST:''},{QF_REDIS_PASSWORD:''},{QF_DB_USER:'quantflow'},{QF_MIGRATE_ON_START:'1'},{QF_DB_CI_DEDICATED_CA:'1'}])assert.throws(()=>validateRuntime({...production,...override}));
});
test('schema verification rejects missing, newer and changed migrations',async()=>{
 const rows=await expectedMigrations();const pool=r=>({query:async()=>[r]});
 assert.equal((await verifySchema(pool(rows))).appliedMigrations,rows.length);
 await assert.rejects(verifySchema(pool(rows.slice(1))),/migration set/);
 await assert.rejects(verifySchema(pool([...rows,{name:'future',checksum:'a'.repeat(64)}])),/migration set/);
 await assert.rejects(verifySchema(pool([{...rows[0],checksum:'0'.repeat(64)},...rows.slice(1)])),/checksum/);
});
test('readiness is bounded, coalesces probes and recovers after dependencies return',async()=>{
 let calls=0,release;let wait=new Promise(r=>release=r);
 const probe=readinessProbe({pool:{query:()=>{calls++;return wait;}},redis:{ping:async()=>'PONG'},deadlineMs:20});
 const hold=setInterval(()=>{},100);
 try{assert.deepEqual(await Promise.all([probe(),probe()]),[false,false]);assert.equal(await probe(),false);assert.equal(calls,1);release([]);await new Promise(r=>setImmediate(r));wait=Promise.resolve([]);assert.equal(await probe(),true);assert.equal(calls,2);}
 finally{clearInterval(hold);}
 const failed=readinessProbe({pool:{query:async()=>[]},redis:{ping:async()=>{throw Error('down');}}});assert.equal(await failed(),false);
});
