import {test} from 'node:test';import assert from 'node:assert/strict';import {PaperRunner,completedCandles,freshQuote,decidePaper,decisionId,sessionGuard,validateBasket,normalizeAssignments} from './paper-runner.mjs';
const now=Date.parse('2026-12-09T09:18:08+05:30'),start=Date.parse('2026-12-09T09:15:00+05:30'),timing={start,end:Date.parse('2026-12-09T15:30:00+05:30')};
const rows=[100,110,120,999].map((p,i)=>({timestamp:start+i*60000,open:p,high:p,low:p,close:p,volume:100}));
const strategy={entry:{left:{kind:'close'},op:'gt',right:{kind:'constant',value:110}},exit:{left:{kind:'close'},op:'lt',right:{kind:'constant',value:110}},quantity:2,maxOrderValue:1000,feeBps:0,slippageBps:10};
test('completed candle window rejects gaps and excludes incomplete future candle',()=>{assert.equal(completedCandles(rows,timing,now).at(-1).close,120);assert.throws(()=>completedCandles([rows[0],rows[2]],timing,now));assert.throws(()=>sessionGuard(timing,Date.parse('2026-12-09T15:01:00+05:30')));});
test('fresh feed requires normal session, nonfuture times and valid price',()=>{const q={instrument:'A',pricePaise:'120',lastTradeAt:now-1000,receivedAt:now-500,stale:false};const f={state:'CONNECTED',marketStatus:'NORMAL_OPEN',quotes:[q]};assert.equal(freshQuote(f,'A',now),q);assert.throws(()=>freshQuote({...f,marketStatus:'UNKNOWN'},'A',now));assert.throws(()=>freshQuote(f,'A',now+20000));});
test('paper-only signal applies conservative slippage and liquidity bound',()=>{const candles=completedCandles(rows,timing,now),quote={pricePaise:'120'};const d=decidePaper({strategy,candles,held:0n,quote,now});assert.equal(d.decision,'BUY');assert.equal(d.order.price,121n);assert.equal(d.executionAllowed,false);assert.equal(decidePaper({strategy:{...strategy,quantity:200},candles,held:0n,quote,now}).decision,'REJECT');assert.equal(decidePaper({strategy:{...strategy,feeBps:1},candles,held:0n,quote,now}).simulatedFeePaise,'1');assert.equal(decisionId('a',1,'A',now),decisionId('a',1,'A',now));assert.notEqual(decisionId('a',1,'A',now),decisionId('a',2,'A',now));});

test('basket is bounded, distinct and cash-equity only',()=>{const a='NSE_EQ|INE848E01016',b='NSE_EQ|INE002A01018';assert.deepEqual(validateBasket([a,b]),[a,b]);for(const v of [[],[a,a],['NSE_FO|1'],Array.from({length:6},(_,i)=>'NSE_EQ|'+String(i).padStart(12,'0'))])assert.throws(()=>validateBasket(v));});

test('independent assignments are bounded and legacy baskets remain compatible',()=>{const a='NSE_EQ|INE848E01016',b='NSE_EQ|INE002A01018',s='12345678-1234-1234-1234-123456789abc',t='22345678-1234-1234-1234-123456789abc';assert.deepEqual(normalizeAssignments({strategyId:s,version:1,instruments:[a,b]}),[{instrument:a,strategyId:s,version:1},{instrument:b,strategyId:s,version:1}]);const assignments=[{instrument:a,strategyId:s,version:1},{instrument:b,strategyId:t,version:2}];assert.deepEqual(normalizeAssignments({assignments}),assignments);assert.throws(()=>normalizeAssignments({assignments:[assignments[0],{...assignments[1],instrument:a}]}));assert.throws(()=>normalizeAssignments({assignments,strategyId:s}));});

test('signal expiry is tied to the completed candle, not delayed decision processing',()=>{const candles=completedCandles(rows,timing,now),quote={pricePaise:'120'};const d=decidePaper({strategy,candles,held:0n,quote,now});assert.equal(d.expiresAt,candles.at(-1).timestamp+120000);assert.throws(()=>decidePaper({strategy,candles,held:0n,quote,now:d.expiresAt}),/signal candle expired/);assert.throws(()=>decidePaper({strategy,candles:rows,held:0n,quote,now}),/signal candle expired/);});

test('every evaluation offers its candles for shadow scoring, even without an active model, and a failing check cannot change the result',async()=>{
 const calls=[],runner=Object.create(PaperRunner.prototype);
 runner.model={observe:async(i,c)=>{calls.push([i,c.length]);},load:async()=>null};
 assert.deepEqual(await runner.modelScore('NSE_EQ|INE848E01016',rows),{status:'NO_MODEL',modelId:null});
 assert.deepEqual(calls,[['NSE_EQ|INE848E01016',rows.length]]);
 runner.model={observe:async()=>{throw Error('database down');},load:async()=>null};
 assert.equal((await runner.modelScore('NSE_EQ|INE848E01016',rows)).status,'NO_MODEL','observe errors are ignored');
 runner.model=null;assert.equal((await runner.modelScore('x',rows)).status,'NOT_CONFIGURED');
});
