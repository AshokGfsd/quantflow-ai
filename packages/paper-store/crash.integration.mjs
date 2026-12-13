// The database connection dying in the middle of a paper order, at every statement, against a real MySQL.
// A connection that disappears must leave the account exactly as it was, and the retry must fill once.
import {test,after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {createPaperPool} from './pool.mjs';
import {MysqlPaperStore} from './index.mjs';

const pool=createPaperPool();
const limits={maxOrderValue:100000n,maxPositionQuantity:100n,maxQuoteAgeMs:100};
const now=10000,quote={instrument:'TEST',price:100n,timestampMs:now};
const order=(id='order')=>({id,instrument:'TEST',side:'BUY',quantity:1n,mode:'PAPER'});
const good=new MysqlPaperStore(pool,{clock:()=>now});
after(async()=>pool.end());

// A pool whose connections can be made to die: `plan.at` is the 1-based statement (after BEGIN) at which the real
// connection is destroyed, as if MySQL or the network had gone. `plan.commitLost` runs COMMIT and then reports an error.
function flaky(plan){
 return {getConnection:async()=>{
  const c=await pool.getConnection();let n=0;
  return {
   beginTransaction:()=>c.beginTransaction(),
   execute:async(...a)=>{n++;plan.statements=n;if(n===plan.at){c.destroy();throw Object.assign(new Error('Lost connection to MySQL server during query'),{code:'PROTOCOL_CONNECTION_LOST'});}return c.execute(...a);},
   commit:async()=>{await c.commit();if(plan.commitLost)throw Object.assign(new Error('Lost connection after commit'),{code:'PROTOCOL_CONNECTION_LOST'});},
   rollback:()=>c.rollback(),destroy:()=>c.destroy(),release:()=>{try{c.release();}catch{}},
  };
 }};
}
async function account(){const id=randomUUID();await good.createAccount(id,10000n,limits);return id;}
const counts=async id=>{
 const [[f]]=await pool.execute('SELECT COUNT(*) AS n FROM paper_fills WHERE account_id=?',[id]);
 const [[s]]=await pool.execute('SELECT COUNT(*) AS n FROM paper_fill_sequence WHERE account_id=?',[id]);
 const [[k]]=await pool.execute('SELECT COUNT(*) AS n FROM paper_fill_costs WHERE account_id=?',[id]);
 const snap=await good.snapshot(id);
 return {fills:Number(f.n),sequence:Number(s.n),costs:Number(k.n),cash:snap.cash,positions:snap.positions.length};
};
const untouched={fills:0,sequence:0,costs:0,cash:'10000',positions:0};

test('the connection dying at any statement leaves the account untouched and the retry fills exactly once',async()=>{
 // Count the statements of a healthy order first, so every one of them is tried.
 const probe={at:0},id0=await account();
 await new MysqlPaperStore(flaky(probe),{clock:()=>now}).execute(id0,order('probe'),quote);
 const total=probe.statements;assert.ok(total>=8,'an order is several statements ('+total+')');
 for(let at=1;at<=total;at++){
  const id=await account(),plan={at};
  await assert.rejects(new MysqlPaperStore(flaky(plan),{clock:()=>now}).execute(id,order(),quote),/Lost connection/,'statement '+at+' of '+total);
  assert.deepEqual(await counts(id),untouched,'nothing of the order survives a loss at statement '+at);
  const retry=await good.execute(id,order(),quote);
  assert.equal(retry.replayed??false,false);
  const after=await counts(id);
  assert.deepEqual([after.fills,after.sequence,after.costs,after.cash,after.positions],[1,1,1,'9900',1],'the retry after a loss at statement '+at+' fills once');
 }
});

test('a lost COMMIT acknowledgement is safe to retry: the order is already there and is not filled twice',async()=>{
 const id=await account();
 await assert.rejects(new MysqlPaperStore(flaky({commitLost:true}),{clock:()=>now}).execute(id,order(),quote),/Lost connection after commit/);
 assert.deepEqual(await counts(id),{fills:1,sequence:1,costs:1,cash:'9900',positions:1},'the order did commit');
 const retry=await good.execute(id,order(),quote);
 assert.equal(retry.replayed,true,'the retry is recognised as the same order');
 assert.deepEqual(await counts(id),{fills:1,sequence:1,costs:1,cash:'9900',positions:1},'and nothing is filled again');
});
