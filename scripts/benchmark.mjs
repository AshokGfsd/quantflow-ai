// Measures the operations in the plan's performance budgets (section 35) that can be measured on one machine.
// Run with: node --experimental-strip-types scripts/benchmark.mjs [--json] [--model path/to/model.txt] [--runs N]
// Database and HTTP measurements need the QF_DB_* settings and a migrated database named *_test or *_bench; they are skipped without them.
import {readFileSync} from 'node:fs';
import os from 'node:os';
import {randomUUID} from 'node:crypto';
import {indicatorSeries} from '../packages/strategy-engine/indicators.mjs';
import {decidePaper} from '../packages/automation/paper-runner.mjs';
import {parseLightGBM,predictRaw,calibrate,researchFeatures,RESEARCH_FEATURES} from '../packages/ml/lightgbm.mjs';
import {executePaper,createAccount} from '../packages/paper-engine/index.ts';
import {equityCharges} from '../packages/paper-engine/charges.mjs';
import {BUDGET,MIN,measure as measureWith,candles,BENCH_STRATEGY,BENCH_OPERANDS} from '../packages/perf/measure.mjs';

const args=process.argv.slice(2),flag=n=>args.includes(n),opt=(n,d)=>args.includes(n)?args[args.indexOf(n)+1]:d;
const RUNS=Number(opt('--runs',2000));
const measure=(fn,o={})=>measureWith(fn,{runs:RUNS,...o});

const results=[];
const add=(group,name,stats,extra={})=>results.push({group,name,...stats,...extra});

// 1. Indicators: all six series a typical strategy uses, recomputed from the candles on every call.
for(const n of [375,5000]){
 const rows=candles(n);
 add('indicators',`6 indicators over ${n} one-minute candles`,await measure(()=>{for(const v of BENCH_OPERANDS)indicatorSeries(v,rows);},{runs:n>1000?300:RUNS}),{budget:n===375?BUDGET.indicators:null});
}

// 2. Rule evaluation: one full paper decision for an EMA crossover strategy with a volume filter and a stop.
{
 const rows=candles(375),last=rows.at(-1),now=last.timestamp+MIN+1000;
 const strategy=BENCH_STRATEGY;
 const quote={pricePaise:String(last.close)};
 add('rules','decidePaper, EMA crossover + volume filter, 375 candles',await measure(()=>decidePaper({strategy,candles:rows,held:0n,quote,now})),{budget:BUDGET.rules});
}

// 3. LightGBM inference: features from 21 candles, the raw score and the calibration.
{
 const rows=candles(60),path=opt('--model',new URL('../packages/ml/fixtures/model.txt',import.meta.url).pathname);
 const model=parseLightGBM(readFileSync(path,'utf8'),RESEARCH_FEATURES),cal=JSON.parse(readFileSync(new URL('../packages/ml/fixtures/expected.json',import.meta.url),'utf8')).calibration;
 add('inference',`features + predict + calibrate, ${model.trees.length}-tree model`,await measure(i=>{const x=researchFeatures(rows,20+(i%39));calibrate(predictRaw(model,x),cal);}),{budget:BUDGET.inference,trees:model.trees.length});
}

// 4. Risk validation and fill arithmetic in the paper engine, and the statutory charges for the fill.
{
 const limits={maxOrderValue:10_000_000_000n,maxPositionQuantity:1_000_000n,maxQuoteAgeMs:5000},now=Date.now();
 const quote={instrument:'TEST',price:250000n,timestampMs:now};let ids=0;
 const acct=createAccount(10_000_000_000_000n);
 add('risk','executePaper limit checks + fill (in memory)',await measure(()=>executePaper(acct,{id:'o'+ids++,instrument:'TEST',side:'BUY',quantity:10n,mode:'PAPER'},quote,limits,now)),{budget:BUDGET.risk});
 add('risk','equityCharges for one fill',await measure(()=>equityCharges({side:'BUY',valuePaise:2500000n,model:{kind:'NSE_EQ_STATUTORY',product:'INTRADAY',brokerage:{bps:3,minPaise:0,maxPaise:2000},dpSellPaise:0}})),{budget:null});
}

// 5. Database-backed measurements.
// The database part writes paper orders and leaves a 'bench-' account behind, so it runs only on a database whose name ends in _test or _bench.
const haveDb=Boolean(process.env.QF_DB_HOST&&process.env.QF_DB_USER&&process.env.QF_DB_PASSWORD&&/_(test|bench)$/.test(process.env.QF_DB_NAME??'')&&process.env.QF_DB_CA_FILE);
const skipped=[];
if(haveDb){
 const {createPaperPool}=await import('../packages/paper-store/pool.mjs');
 const {MysqlPaperStore}=await import('../packages/paper-store/index.mjs');
 const {createApp,hashPassword}=await import('../apps/api/app.mjs');
 const pool=createPaperPool(),store=new MysqlPaperStore(pool);
 try{
  const limits={maxOrderValue:10_000_000_000n,maxPositionQuantity:1_000_000n,maxQuoteAgeMs:60000},id='bench-'+randomUUID();
  try{await store.createAccount(id,10_000_000_000_000n,limits);}catch(e){if(e.code==='ER_NO_SUCH_TABLE'){skipped.push('The database is not migrated; run the migrations (npm run test:mysql does) and try again');throw e;}throw e;}
  const now=Date.now();let k=0;
  add('orderPrep','durable paper order: validate, price, charge and commit to MySQL',await measure(()=>store.execute(id,{id:'b'+randomUUID(),instrument:'TEST',side:'BUY',quantity:1n,mode:'PAPER'},{instrument:'TEST',price:100n,timestampMs:now}),{runs:Math.min(RUNS,500),warmup:20}),{budget:BUDGET.orderPrep});
  await store.snapshot('owner').catch(()=>store.createAccount('owner',1_000_000_000n,limits));
  const origin='http://127.0.0.1:4000',password='benchmark-password-only';
  const app=createApp({store,brokerPool:pool,passwordHash:await hashPassword(password),origin,readiness:async()=>true});
  const server=app.listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));
  const base='http://127.0.0.1:'+server.address().port;
  try{
   const login=await fetch(base+'/api/login',{method:'POST',headers:{origin,'content-type':'application/json'},body:JSON.stringify({password})});
   const cookie=login.headers.get('set-cookie').split(';')[0];
   for(const path of ['/api/health','/api/paper/account','/api/paper/accounting']){
    add('dashboardApi',`GET ${path} over loopback HTTP`,await measure(async()=>{const r=await fetch(base+path,{headers:{cookie}});await r.arrayBuffer();if(!r.ok)throw Error(path+' '+r.status);},{runs:Math.min(RUNS,500),warmup:20}),{budget:BUDGET.dashboardApi});
   }
  }finally{await new Promise(r=>server.close(r));}
 }catch(e){if(e.code!=='ER_NO_SUCH_TABLE')throw e;}finally{await pool.end();}
}else skipped.push('Database and HTTP measurements need the QF_DB_* settings and a database named *_test or *_bench; they were skipped');
skipped.push('Dashboard event propagation: the dashboard polls and has no push channel, so there is nothing to time');
skipped.push('Market feed, server-to-server, broker request and acknowledgement, exchange execution and AI inference latency need the real servers and accounts');

const report={measuredAt:new Date().toISOString(),machine:{cpus:os.cpus().length,model:os.cpus()[0]?.model,memoryGB:Math.round(os.totalmem()/2**30*10)/10,node:process.version,platform:process.platform},runs:RUNS,results,notMeasured:skipped};
if(flag('--json'))console.log(JSON.stringify(report,null,1));
else{
 const f=v=>v<10?v.toFixed(3):v.toFixed(1);
 console.log(`${report.machine.cpus} CPUs (${report.machine.model}), Node ${report.machine.node}, ${report.runs} runs`);
 for(const r of results)console.log(`${r.group.padEnd(13)} ${r.name.padEnd(72)} p50 ${f(r.p50).padStart(8)}  p95 ${f(r.p95).padStart(8)}  p99 ${f(r.p99).padStart(8)} ms  ${r.budget==null?'':(r.p95<=r.budget?'within ':'OVER   ')+'budget '+r.budget+' ms'}`);
 for(const s of skipped)console.log('Not measured: '+s);
}
