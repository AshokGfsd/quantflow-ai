import {test,before,after} from 'node:test';import assert from 'node:assert/strict';import {createPaperPool} from '../paper-store/pool.mjs';import {migratePaper} from '../paper-store/migrate.mjs';import {MysqlPaperStore} from '../paper-store/index.mjs';import {StrategyStore} from '../strategy-store/index.mjs';import {PaperRunner} from './paper-runner.mjs';
const pool=createPaperPool(),start=Date.parse('2026-12-09T09:15:00+05:30'),instrument='NSE_EQ|INE848E01016';let now=start+2*60000+1000;
const store=new MysqlPaperStore(pool,{clock:()=>now}),strategies=new StrategyStore(pool);const candles=[100,120,130,999].map((p,i)=>({timestamp:start+i*60000,open:p,high:p,low:p,close:p,volume:100}));
const broker={status:async()=>[{provider:'upstox',authorized:true}],access:async()=>({timing:{start,end:start+375*60000},candles})};
const market={snapshot:()=>({state:'CONNECTED',marketStatus:'NORMAL_OPEN',quotes:[{instrument,pricePaise:'130',lastTradeAt:now-500,receivedAt:now-100,stale:false}]})};
const runner=new PaperRunner({pool,store,strategies,broker,market,clock:()=>now});
before(async()=>{await migratePaper(pool);await store.createAccount('owner',10000n,{maxOrderValue:5000n,maxPositionQuantity:100n,maxQuoteAgeMs:10000});await store.setRisk('owner',{maxDailyOrders:20,maxOpenPositions:10,maxGrossCost:'5000',maxDailyBuyValue:'5000',maxDailyRealizedLoss:'100'});});after(async()=>{await runner.disarm();await pool.end();});
test('explicit arm, one durable simulated fill, restart no automatic rearm, disarm does not liquidate',async()=>{
 const cond={left:{kind:'close'},op:'gt',right:{kind:'constant',value:110}};const s=await strategies.create('Automation CI',{entry:cond,exit:{...cond,op:'lt'},quantity:1,maxOrderValue:1000,feeBps:0,slippageBps:0});await strategies.publish(s.id,1);
 await runner.arm({strategyId:s.id,version:1,instrument,confirmation:'ENABLE_PAPER_ONLY'});now=start+3*60000+8000;
 await assert.rejects(store.execute('owner',{id:'manual-ci',instrument,side:'BUY',quantity:1n,mode:'PAPER'},{instrument,price:130n,timestampMs:now}),/disarm/);
 await runner.tick();const r=(await runner.list()).find(x=>x.strategyId===s.id);assert.equal(r?.state,'FILLED');assert.equal((await store.snapshot('owner')).positions.find(p=>p.instrument===instrument).quantity,'1');await runner.tick();assert.equal((await runner.list()).filter(x=>x.strategyId===s.id).length,1);
 const restarted=new PaperRunner({pool,store,strategies,broker,market,clock:()=>now});assert.equal((await restarted.status()).requiresRearm,true);await runner.disarm();assert.equal((await store.snapshot('owner')).positions.find(p=>p.instrument===instrument).quantity,'1');
});
