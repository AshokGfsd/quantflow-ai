import {test} from 'node:test';
import assert from 'node:assert/strict';
import {signAIRequest} from './index.mjs';
const input={key:Buffer.alloc(32,'k'),method:'GET',path:'/v1/models',timestamp:123456,nonce:'0'.repeat(32)};
test('matches Python HMAC verification vector',()=>assert.equal(signAIRequest(input)['x-qf-signature'],'94df4b50a758578e1c2a3aecc975db0999a444bd99522ce35459d2a2a02fbc05'));
test('rejects arbitrary paths and methods',()=>{assert.throws(()=>signAIRequest({...input,path:'/orders'}));assert.throws(()=>signAIRequest({...input,method:'POST'}));});
test('rejects short key and oversized body',()=>{assert.throws(()=>signAIRequest({...input,key:Buffer.alloc(8)}));assert.throws(()=>signAIRequest({...input,method:'POST',path:'/v1/chat',body:Buffer.alloc(32769)}));});
