import {test} from 'node:test';
import assert from 'node:assert/strict';
import {AiRemote,encryptKey,decryptKey,validateOrigin} from './remote.mjs';
const origin='https://ai.example.test',key='a'.repeat(64);
test('encrypted AI credentials bind to origin and reject tampering',()=>{const master=Buffer.alloc(32,7),blob=encryptKey(key,master,origin);assert.equal(decryptKey(blob,master,origin),key);assert.throws(()=>decryptKey(blob,master,'https://other.example.test'));blob[30]^=1;assert.throws(()=>decryptKey(blob,master,origin));});
test('reject non-HTTPS and arbitrary paths',()=>{assert.throws(()=>validateOrigin('http://ai.example.test'));assert.throws(()=>validateOrigin(origin+'/extra'));assert.throws(()=>validateOrigin('https://localhost'));});
test('pair and signed models requests use fixed origin and reject redirects',async()=>{let count=0;const remote=new AiRemote({origin,fetcher:async(url,opts)=>{count++;assert.equal(opts.redirect,'error');if(count===1){assert.equal(url,origin+'/v1/pair');return Response.json({protocol:1,scope:'research-only',key});}assert.equal(url,origin+'/v1/models');assert.match(opts.headers['x-qf-signature'],/^[a-f0-9]{64}$/);return Response.json({models:['model:1b']});}});assert.equal(await remote.pair('x'.repeat(43)),key);assert.deepEqual(await remote.models(key),['model:1b']);});
test('malformed response and unsupported endpoint rejected',async()=>{const remote=new AiRemote({origin,fetcher:async()=>Response.json({models:42})});await assert.rejects(remote.models(key));await assert.rejects(remote.request('/orders','POST',{},key));});
