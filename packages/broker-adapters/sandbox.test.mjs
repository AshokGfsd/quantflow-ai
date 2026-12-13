import {test} from 'node:test';
import assert from 'node:assert/strict';
import {SandboxAdapter,buildSandboxRequest} from './sandbox.mjs';
const input={instrument:'NSE_EQ|INE848E01016',side:'BUY',quantity:1,pricePaise:12345};
test('sandbox adapter uses fixed sandbox host and limited order schema',async()=>{const request=buildSandboxRequest('PLACE',input);const adapter=new SandboxAdapter(async(url,opts)=>{assert.equal(url,'https://api-sandbox.upstox.com/v3/order/place');assert.equal(opts.redirect,'error');const body=JSON.parse(opts.body);assert.equal(body.price,123.45);assert.equal(body.order_type,'LIMIT');assert.equal(body.slice,false);return Response.json({status:'success',data:{order_ids:['test-order']}});});assert.deepEqual(await adapter.send('sandbox-token',request,'test'),{state:'ACKNOWLEDGED',brokerOrderId:'test-order'});});
test('sandbox never accepts arbitrary endpoint, invalid quantity or live mode',async()=>{assert.throws(()=>buildSandboxRequest('PLACE',{...input,mode:'LIVE'}));assert.throws(()=>buildSandboxRequest('PLACE',{...input,quantity:0}));await assert.rejects(new SandboxAdapter(()=>{throw Error('should not call');}).send('token',{method:'POST',path:'https://api-hft.upstox.com/v3/order/place'}),/endpoint/);});
test('network timeout and malformed success stay unknown, never retry',async()=>{let calls=0;const a=new SandboxAdapter(async()=>{calls++;throw Error('timeout');});assert.equal((await a.send('sandbox-token',buildSandboxRequest('PLACE',input),'test')).state,'UNKNOWN');assert.equal(calls,1);const b=new SandboxAdapter(async()=>Response.json({status:'success',data:{order_ids:[]}}));assert.equal((await b.send('token',buildSandboxRequest('PLACE',input),'test')).state,'UNKNOWN');});
test('modify and cancel use known sandbox references',()=>{assert.equal(buildSandboxRequest('MODIFY',{quantity:2,pricePaise:100},'id').body.order_id,'id');assert.equal(buildSandboxRequest('CANCEL',{},'id').path,'/v3/order/cancel?order_id=id');assert.throws(()=>buildSandboxRequest('CANCEL',{},'bad&path'));});
test('the compliance order tag is sent with PLACE only when it is set',async()=>{
 const {buildSandboxRequest}=await import('./sandbox.mjs');
 const input={instrument:'NSE_EQ|INE002A01018',side:'BUY',quantity:1,pricePaise:250000};
 assert.equal('tag' in buildSandboxRequest('PLACE',input,undefined).body,false);
 assert.equal(buildSandboxRequest('PLACE',input,undefined,'QF1').body.tag,'QF1');
 assert.equal(buildSandboxRequest('PLACE',input,undefined,'QF1').body.order_type,'LIMIT','limit orders only');
 assert.equal('tag' in buildSandboxRequest('MODIFY',{quantity:1,pricePaise:250100},'ORD-1','QF1').body,false);
});
