import {test} from 'node:test';
import assert from 'node:assert/strict';
import {AiRemote,encryptKey,decryptKey,validateOrigin} from './remote.mjs';
const origin='https://ai.example.test',key='a'.repeat(64);
test('encrypted AI credentials bind to origin and reject tampering',()=>{const master=Buffer.alloc(32,7),blob=encryptKey(key,master,origin);assert.equal(decryptKey(blob,master,origin),key);assert.throws(()=>decryptKey(blob,master,'https://other.example.test'));blob[30]^=1;assert.throws(()=>decryptKey(blob,master,origin));});
test('reject non-HTTPS and arbitrary paths',()=>{assert.throws(()=>validateOrigin('http://ai.example.test'));assert.throws(()=>validateOrigin(origin+'/extra'));assert.throws(()=>validateOrigin('https://localhost'));});
test('pair and signed models requests use fixed origin and reject redirects',async()=>{let count=0;const remote=new AiRemote({origin,fetcher:async(url,opts)=>{count++;assert.equal(opts.redirect,'error');if(count===1){assert.equal(url,origin+'/v1/pair');return Response.json({protocol:1,scope:'research-only',key});}assert.equal(url,origin+'/v1/models');assert.match(opts.headers['x-qf-signature'],/^[a-f0-9]{64}$/);return Response.json({models:['model:1b']});}});assert.equal(await remote.pair('x'.repeat(43)),key);assert.deepEqual(await remote.models(key),['model:1b']);});
test('malformed response and unsupported endpoint rejected',async()=>{const remote=new AiRemote({origin,fetcher:async()=>Response.json({models:42})});await assert.rejects(remote.models(key));await assert.rejects(remote.request('/orders','POST',{},key));});

test('context chat uses fixed signed research endpoint and rejects non-research responses',async()=>{const remote=new AiRemote({origin,fetcher:async(url,opts)=>{assert.equal(url,origin+'/v1/context-chat');assert.match(opts.headers['x-qf-signature'],/^[a-f0-9]{64}$/);assert.equal(JSON.parse(opts.body).context.executionAllowed,false);return Response.json({model:'model:1b',text:'Explanation',scope:'research-only',verifiedMarketData:false,contextUsed:true});}});assert.equal((await remote.contextChat(key,'model:1b','Explain',{executionAllowed:false})).contextUsed,true);await assert.rejects(remote.contextChat(key,'model:1b','Explain',{executionAllowed:true}),/Invalid/);});

test('fallback response must name the explicitly selected model and disclose the switch',async()=>{let mode='backup:1b';const remote=new AiRemote({origin,fetcher:async(url,opts)=>{assert.equal(JSON.parse(opts.body).fallbackModel,'backup:1b');return Response.json({model:mode,requestedModel:'primary:4b',fallbackUsed:true,text:'Research',scope:'research-only',verifiedMarketData:false});}});const result=await remote.chat(key,'primary:4b','Explain','backup:1b');assert.equal(result.model,'backup:1b');assert.equal(result.fallbackUsed,true);mode='unapproved:1b';await assert.rejects(remote.chat(key,'primary:4b','Explain','backup:1b'),/Invalid AI response model/);await assert.rejects(remote.chat(key,'primary:4b','Explain','primary:4b'),/Invalid fallback/);});
test('approved model export goes through the signed client and is checked',async()=>{
 const body={modelId:'6f1c0a52-3d5e-4b8a-9a5e-0d7c4b2b9f11',modelSha256:'a'.repeat(64),modelText:'tree\n',scope:'APPROVED_RESEARCH_ONLY',eligibleForLive:false,executionAllowed:false};
 let seen=null;const remote=new AiRemote({origin,fetcher:async(url,opts)=>{seen=[url,opts.method,opts.headers['x-qf-signature']?.length];return Response.json(body);}});
 assert.deepEqual(await remote.mlExport(key),body);
 assert.deepEqual(seen,[origin+'/v1/ml/export','GET',64]);
 const bad=new AiRemote({origin,fetcher:async()=>Response.json({...body,eligibleForLive:true})});
 await assert.rejects(bad.mlExport(key),/Invalid model export/);
});
