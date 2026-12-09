import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {createPaperPool} from './pool.mjs';
import {migratePaper} from './migrate.mjs';
import {MysqlPaperStore} from './index.mjs';
const pool=createPaperPool();
const limits={maxOrderValue:100000n,maxPositionQuantity:100n,maxQuoteAgeMs:100};
const now=10000, store=new MysqlPaperStore(pool,{clock:()=>now});
const quote={instrument:'TEST',price:100n,timestampMs:now};
const order=(id='order',quantity=1n,side='BUY')=>({id,instrument:'TEST',side,quantity,mode:'PAPER'});
async function account(cash=10000n){const id=randomUUID();await store.createAccount(id,cash,limits);return id;}
before(async()=>{await migratePaper(pool);await migratePaper(pool);});
after(async()=>pool.end());
test('exact balances and durable restart/retry',async()=>{const id=await account(9007199254740993n);const first=await store.execute(id,order(),quote);assert.equal(first.cashAfter,'9007199254740893');const secondPool=createPaperPool();try{const second=new MysqlPaperStore(secondPool);const replay=await second.execute(id,order(),null);assert.equal(replay.replayed,true);assert.equal(replay.cashAfter,first.cashAfter);assert.equal((await second.snapshot(id)).cash,first.cashAfter);}finally{await secondPool.end();}});
test('concurrent duplicate commits only once',async()=>{const id=await account();const r=await Promise.all(Array.from({length:8},()=>store.execute(id,order(),quote)));assert.equal(r.filter(x=>!x.replayed).length,1);assert.equal((await store.snapshot(id)).cash,'9900');});
test('competing orders cannot overdraw',async()=>{const id=await account(100n);const r=await Promise.allSettled([store.execute(id,order('one'),quote),store.execute(id,order('two'),quote)]);assert.equal(r.filter(x=>x.status==='fulfilled').length,1);assert.equal((await store.snapshot(id)).cash,'0');});
test('conflicting order ID rejected',async()=>{const id=await account();await store.execute(id,order(),quote);await assert.rejects(store.execute(id,order('order',2n),quote),/conflict/);});
test('sell closes position and restores cash',async()=>{const id=await account();await store.execute(id,order(),quote);await store.execute(id,order('sell',1n,'SELL'),quote);assert.deepEqual((await store.snapshot(id)).positions,[]);assert.equal((await store.snapshot(id)).cash,'10000');});
test('halt persists, stale and live orders rejected',async()=>{const id=await account();await store.setHalted(id,true);await assert.rejects(store.execute(id,order(),quote),/paused/);await store.setHalted(id,false);await assert.rejects(store.execute(id,order(),{...quote,timestampMs:0}),/stale/);await assert.rejects(store.execute(id,{...order(),mode:'LIVE'},quote),/Live/);assert.equal((await store.snapshot(id)).cash,'10000');});
test('forced fill insertion failure rolls back cash and position',async()=>{const id=await account();const wrapped={getConnection:async()=>{const c=await pool.getConnection();return {beginTransaction:()=>c.beginTransaction(),commit:()=>c.commit(),rollback:()=>c.rollback(),release:()=>c.release(),destroy:()=>c.destroy(),execute:(sql,params)=>{if(sql.startsWith('INSERT INTO paper_fills'))throw Error('Injected failure');return c.execute(sql,params);}};}};
 const bad=new MysqlPaperStore(wrapped,{clock:()=>now});await assert.rejects(bad.execute(id,order(),quote),/Injected/);const s=await store.snapshot(id);assert.equal(s.cash,'10000');assert.deepEqual(s.positions,[]);await store.execute(id,order(),quote);});

test('persistent daily buy limits block entries without blocking exits',async()=>{const id=await account();await store.setRisk(id,{maxDailyOrders:2,maxOpenPositions:1,maxGrossCost:'500',maxDailyBuyValue:'200'});await store.execute(id,order('risk-first',2n),quote);await assert.rejects(store.execute(id,order('risk-second'),quote),/daily buy value/);await store.execute(id,order('risk-exit',2n,'SELL'),quote);assert.equal((await store.snapshot(id)).cash,'10000');assert.equal((await store.getRisk(id)).maxDailyOrders,2);});

test('FIFO cost and daily realized loss limits reconcile exact fills under account lock',async()=>{const id=await account();await store.setRisk(id,{maxDailyOrders:20,maxOpenPositions:2,maxGrossCost:'1000',maxDailyBuyValue:'5000',maxDailyRealizedLoss:'50'});await store.execute(id,order('fifo-buy',2n),quote);await store.execute(id,order('fifo-sell',1n,'SELL'),{...quote,price:40n});const book=await store.accounting(id);assert.equal(book.openCostPaise,'100');assert.equal(book.realizedPnlPaise,'-60');assert.equal(book.dailyRealizedPnlPaise,'-60');await assert.rejects(store.execute(id,order('blocked'),quote),/daily realized loss/);await store.execute(id,order('exit-rest',1n,'SELL'),quote);assert.equal((await store.accounting(id)).openCostPaise,'0');});
