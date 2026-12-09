import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createRedisSessions} from './sessions.mjs';
test('Redis single-owner sessions survive reconnect and revoke only matching token',async()=>{
 const a=await createRedisSessions();const b=await createRedisSessions();
 try{await a.sessions.replace('first-test-hash',60);assert.equal(await b.sessions.valid('first-test-hash'),true);await b.sessions.replace('second-test-hash',60);assert.equal(await a.sessions.valid('first-test-hash'),false);await a.sessions.revoke('first-test-hash');assert.equal(await b.sessions.valid('second-test-hash'),true);await b.sessions.revoke('second-test-hash');assert.equal(await a.sessions.valid('second-test-hash'),false);}finally{a.client.destroy();b.client.destroy();}
});
