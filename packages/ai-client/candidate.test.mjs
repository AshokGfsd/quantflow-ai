import test from 'node:test';import assert from 'node:assert/strict';import {validateCandidate} from './candidate.mjs';import {signAIRequest} from './index.mjs';
const condition={left:{kind:'close'},op:'gt',right:{kind:'sma',period:20}};
const config={entry:condition,exit:{...condition,op:'lt'},quantity:1,maxOrderValue:100000,feeBps:10,slippageBps:5};
test('valid AI candidate is schema checked',()=>assert.deepEqual(validateCandidate({name:' Test ',config,explanation:'research',missing:[]}).config,config));
test('rejects executable or incomplete candidate',()=>{for(const v of [{name:'x',config:{...config,code:'eval()'},explanation:'x',missing:[]},{name:'x',config,explanation:'x',missing:['quantity']},{name:'x',config,explanation:'x',missing:[],execute:true}])assert.throws(()=>validateCandidate(v));});
test('missing candidate has no config',()=>assert.equal(validateCandidate({name:'x',config:null,explanation:'x',missing:['quantity']}).config,null));
test('new signed routes are narrowly allowlisted',()=>{const key=Buffer.alloc(32);for(const path of ['/v1/model-control','/v1/strategy'])assert.ok(signAIRequest({key,method:'POST',path})['x-qf-signature']);assert.throws(()=>signAIRequest({key,method:'POST',path:'/api/delete'}));});
