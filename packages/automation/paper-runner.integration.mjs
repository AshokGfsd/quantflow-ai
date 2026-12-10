import {test,before,after} from 'node:test';import assert from 'node:assert/strict';import {createPaperPool} from '../paper-store/pool.mjs';import {migratePaper} from '../paper-store/migrate.mjs';import {MysqlPaperStore} from '../paper-store/index.mjs';import {StrategyStore} from '../strategy-store/index.mjs';import {PaperRunner} from './paper-runner.mjs';
const pool=createPaperPool(),start=Date.parse('2026-12-09T09:15:00+05:30'),instrument='NSE_EQ|INE848E01016',second='NSE_EQ|INE002A01018';let now=start+2*60000+1000;
const store=new MysqlPaperStore(pool,{clock:()=>now}),strategies=new StrategyStore(pool);const candles=[100,120,130,999].map((p,i)=>({timestamp:start+i*60000,open:p,high:p,low:p,close:p,volume:100}));
const broker={status:async()=>[{provider:'upstox',authorized:true}],access:async()=>({timing:{start,end:start+375*60000},candles})};
const market={snapshot:()=>({state:'CONNECTED',marketStatus:'NORMAL_OPEN',quotes:[instrument,second].map(instrument=>({instrument,pricePaise:'130',lastTradeAt:now-500,receivedAt:now-100,stale:false}))})};
const runner=new PaperRunner({pool,store,strategies,broker,market,clock:()=>now});
before(async()=>{await migratePaper(pool);await store.createAccount('owner',10000n,{maxOrderValue:5000n,maxPositionQuantity:100n,maxQuoteAgeMs:10000});await store.setRisk('owner',{maxDailyOrders:20,maxOpenPositions:10,maxGrossCost:'5000',maxDailyBuyValue:'5000',maxDailyRealizedLoss:'100'});});after(async()=>{await runner.disarm();await pool.end();});
test('explicit arm, bounded basket with two durable simulated fills, restart no automatic rearm, disarm does not liquidate',async()=>{
 const cond={left:{kind:'close'},op:'gt',right:{kind:'constant',value:110}};const s=await strategies.create('Automation CI',{entry:cond,exit:{...cond,op:'lt'},quantity:1,maxOrderValue:1000,feeBps:10,slippageBps:0});await strategies.publish(s.id,1);const t=await strategies.create('Independent strategy CI',{entry:cond,exit:{...cond,op:'lt'},quantity:2,maxOrderValue:1000,feeBps:10,slippageBps:0});await strategies.publish(t.id,1);
 await runner.arm({assignments:[{instrument,strategyId:s.id,version:1,protection:{stopLossBps:null,targetProfitBps:1000,trailingStopBps:null,cooldownBars:2}},{instrument:second,strategyId:t.id,version:1}],confirmation:'ENABLE_PAPER_ONLY'});assert.equal((await runner.status()).assignments[1].strategyId,t.id);now=start+3*60000+8000;
 await assert.rejects(store.execute('owner',{id:'manual-ci',instrument,side:'BUY',quantity:1n,mode:'PAPER'},{instrument,price:130n,timestampMs:now}),/disarm/);
 await assert.rejects(store.execute('owner',{id:'manual-second',instrument:second,side:'BUY',quantity:1n,mode:'PAPER'},{instrument:second,price:130n,timestampMs:now}),/disarm/);
 await runner.tick();const r=(await runner.list()).find(x=>x.strategyId===s.id);assert.equal(r?.state,'FILLED');assert.equal((await store.snapshot('owner')).positions.find(p=>p.instrument===instrument).quantity,'1');now+=5000;await runner.tick();assert.equal((await runner.list()).filter(x=>[s.id,t.id].includes(x.strategyId)).length,2);await runner.tick();assert.equal((await runner.list()).filter(x=>x.strategyId===s.id).length,1);assert.equal((await runner.list()).filter(x=>x.strategyId===t.id).length,1);assert.equal((await store.snapshot('owner')).positions.find(p=>p.instrument===second).quantity,'2');assert.equal((await store.snapshot('owner')).cash,'9608');assert.equal((await store.accounting('owner')).totalFeesPaise,'2');
 now=start+4*60000+8000;await runner.tick();const exit=(await runner.list()).find(x=>x.strategyId===s.id&&x.decision==='EXIT');assert.equal(exit?.state,'FILLED');assert.equal(exit.report.reason,'Completed-close target profit');assert.equal((await store.snapshot('owner')).positions.some(p=>p.instrument===instrument),false);
 const restarted=new PaperRunner({pool,store,strategies,broker,market,clock:()=>now});assert.equal((await restarted.status()).requiresRearm,true);await runner.disarm();assert.equal((await store.snapshot('owner')).positions.find(p=>p.instrument===second).quantity,'2');
});

import {ArchiveScheduler} from './archive-scheduler.mjs';

test('daily archive synchronization claims persist in MySQL and repeated/restarted attempts do not duplicate',async()=>{
 const key='NSE_EQ|INE002A01018',series={provider:'upstox',instrument:key,interval:'1m'};
 let fetches=0,sends=0;const time=Date.parse('2026-12-09T18:30:00+05:30');
 const config={enabled:true,time:'18:00',series:[series],confirmation:'AUTHORIZE_DAILY_PRIVATE_ARCHIVE'};
 const options={pool,clock:()=>time,withArchiveLock:f=>f(),broker:{access:async(provider,operation,input)=>{fetches++;assert.equal(operation,'historical');assert.equal(input.from,'2026-12-09');return {...series,from:input.from,to:input.to,retrievedAt:new Date(time).toISOString(),dataSource:'AUTHORIZED_HISTORICAL',candles:[{timestamp:start,open:100,high:100,low:100,close:100,volume:1}]};}},ai:{archiveStatus:async()=>({available:true}),archiveImport:async()=>{sends++;return {received:1,added:1,replayed:false};}}};
 const a=new ArchiveScheduler(options);a.start();
 try{await a.configure(config);await a.tick();await a.tick();assert.equal(fetches,1);assert.equal(sends,1);const run=(await a.status()).runs[0];assert.equal(run.state,'COMPLETE');assert.equal(run.day,'2026-12-09');assert.equal(run.confirmedRows,1);}finally{a.stop();}
 const b=new ArchiveScheduler(options);b.start();
 try{assert.equal((await b.status()).requiresRearm,true);await b.tick();await b.configure(config);await b.tick();assert.equal(fetches,1);assert.equal(sends,1);}finally{b.stop();}
});
