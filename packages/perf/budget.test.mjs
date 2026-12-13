import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {summarize,measure,candles,BUDGET,BENCH_STRATEGY,BENCH_OPERANDS,MIN} from './measure.mjs';
import {indicatorSeries} from '../strategy-engine/indicators.mjs';
import {decidePaper} from '../automation/paper-runner.mjs';
import {parseLightGBM,predictRaw,calibrate,researchFeatures,RESEARCH_FEATURES} from '../ml/lightgbm.mjs';
import {executePaper,createAccount} from '../paper-engine/index.ts';

test('percentiles use the nearest rank and reject empty input',()=>{
 const s=summarize(Array.from({length:100},(_,i)=>i+1));
 assert.deepEqual([s.n,s.p50,s.p95,s.p99,s.max],[100,50,95,99,100]);
 assert.deepEqual(summarize([5]),{n:1,p50:5,p95:5,p99:5,max:5});
 assert.throws(()=>summarize([]),/Invalid samples/);
 assert.throws(()=>summarize('x'),/Invalid samples/);
});
test('the candle generator is repeatable and valid',()=>{
 const a=candles(50),b=candles(50);
 assert.deepEqual(a,b);assert.notDeepEqual(a,candles(50,7));
 for(const [i,c] of a.entries()){assert.equal(c.timestamp,a[0].timestamp+i*MIN);assert.ok(c.low>=1&&c.low<=Math.min(c.open,c.close)&&c.high>=Math.max(c.open,c.close)&&c.volume>0&&Number.isInteger(c.close));}
});
test('measure times every run after a warm-up',async()=>{
 let calls=0;const s=await measure(()=>{calls++;},{runs:50,warmup:10});
 assert.equal(calls,60);assert.equal(s.n,50);assert.ok(s.p50>=0&&s.max>=s.p99&&s.p99>=s.p95&&s.p95>=s.p50);
});

// The budgets are the plan's p95 targets. These operations take microseconds to a fraction of a millisecond, so a
// failure means a real slowdown (such as work moved into a loop), not noise from a busy CI machine. The full set of
// measurements, including the database and HTTP ones, is in scripts/benchmark.mjs and docs/PERFORMANCE_REPORT.md.
test('indicator calculation for one session stays inside its budget',async()=>{
 const rows=candles(375);
 const s=await measure(()=>{for(const v of BENCH_OPERANDS)indicatorSeries(v,rows);},{runs:300});
 assert.ok(s.p95<BUDGET.indicators,`p95 ${s.p95} ms`);
});
test('a paper decision stays inside the rule evaluation budget',async()=>{
 const rows=candles(375),now=rows.at(-1).timestamp+MIN+1000,quote={pricePaise:String(rows.at(-1).close)};
 const s=await measure(()=>decidePaper({strategy:BENCH_STRATEGY,candles:rows,held:0n,quote,now}),{runs:300});
 assert.ok(s.p95<BUDGET.rules,`p95 ${s.p95} ms`);
});
test('model inference stays inside its budget',async()=>{
 const rows=candles(60),model=parseLightGBM(readFileSync(new URL('../ml/fixtures/model.txt',import.meta.url),'utf8'),RESEARCH_FEATURES);
 const cal=JSON.parse(readFileSync(new URL('../ml/fixtures/expected.json',import.meta.url),'utf8')).calibration;
 const s=await measure(i=>{calibrate(predictRaw(model,researchFeatures(rows,20+(i%39))),cal);},{runs:500});
 assert.ok(s.p95<BUDGET.inference,`p95 ${s.p95} ms`);
});
test('paper risk validation stays inside its budget',async()=>{
 const limits={maxOrderValue:10_000_000_000n,maxPositionQuantity:1_000_000n,maxQuoteAgeMs:5000},now=Date.now(),quote={instrument:'TEST',price:250000n,timestampMs:now},acct=createAccount(10_000_000_000_000n);let n=0;
 const s=await measure(()=>executePaper(acct,{id:'o'+n++,instrument:'TEST',side:'BUY',quantity:10n,mode:'PAPER'},quote,limits,now),{runs:500});
 assert.ok(s.p95<BUDGET.risk,`p95 ${s.p95} ms`);
});
