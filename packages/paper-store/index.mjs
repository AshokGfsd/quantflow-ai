import {executePaper} from '../paper-engine/index.ts';
const MAX=18446744073709551615n;
function identifier(v,max){if(typeof v!=='string'||!v.length||v.length>max||!/^[A-Za-z0-9_.:-]+$/.test(v))throw new Error('Invalid identifier');return v;}
function amount(v,allowZero=false){if(typeof v!=='bigint'||v<(allowZero?0n:1n)||v>MAX)throw new Error('Invalid amount');return v.toString();}
function positiveMs(v){if(!Number.isSafeInteger(v)||v<1||v>86400000)throw new Error('Invalid quote age');return v;}
function safeOrder(order){
 if(!order||order.mode!=='PAPER')throw new Error('Live execution unavailable');
 identifier(order.id,64);identifier(order.instrument,128);amount(order.quantity);
 if(!['BUY','SELL'].includes(order.side))throw new Error('Invalid side');
 return {...order};
}
function receipt(r,replayed=false){return {mode:'PAPER',orderId:r.order_id,instrument:r.instrument,side:r.side,quantity:String(r.quantity),price:String(r.price),cashAfter:String(r.cash_after),positionAfter:String(r.position_after),quoteTimestampMs:String(r.quote_timestamp_ms),executedAtMs:String(r.executed_at_ms),replayed};}
async function transaction(pool,fn){
 const c=await pool.getConnection();
 try{await c.beginTransaction();const result=await fn(c);await c.commit();return result;}
 catch(e){try{await c.rollback();}catch{c.destroy();}throw e;}finally{c.release();}
}
async function lockedAccount(c,id){
 const [rows]=await c.execute('SELECT * FROM paper_accounts WHERE id = ? FOR UPDATE',[id]);
 if(rows.length!==1)throw new Error('Unknown paper account');
 return rows[0];
}
export class MysqlPaperStore {
 constructor(pool,{clock=Date.now}={}){this.pool=pool;this.clock=clock;}
 async createAccount(id,cash,limits){
  identifier(id,64);const money=amount(cash,true);
  await this.pool.execute('INSERT INTO paper_accounts (id,initial_cash,cash,max_order_value,max_position_quantity,max_quote_age_ms) VALUES (?,?,?,?,?,?)',[id,money,money,amount(limits.maxOrderValue),amount(limits.maxPositionQuantity),positiveMs(limits.maxQuoteAgeMs)]);
 }
 async setHalted(id,halted){
  identifier(id,64);if(typeof halted!=='boolean')throw new Error('Invalid halt flag');
  return transaction(this.pool,async c=>{await lockedAccount(c,id);await c.execute('UPDATE paper_accounts SET halted = ? WHERE id = ?',[halted?1:0,id]);});
 }
 async snapshot(id){
  identifier(id,64);
  return transaction(this.pool,async c=>{
   const a=await lockedAccount(c,id);
   const [positions]=await c.execute('SELECT instrument,quantity FROM paper_positions WHERE account_id = ? ORDER BY instrument',[id]);
   return {mode:'PAPER',id,cash:String(a.cash),initialCash:String(a.initial_cash),halted:Boolean(a.halted),positions:positions.map(p=>({instrument:p.instrument,quantity:String(p.quantity)}))};
  });
 }
 async history(id){
  identifier(id,64);
  return transaction(this.pool,async c=>{
   await lockedAccount(c,id);
   const [rows]=await c.execute('SELECT * FROM paper_fills WHERE account_id=? ORDER BY executed_at_ms DESC,order_id DESC LIMIT 200',[id]);
   return rows.map(r=>receipt(r));
  });
 }
 async execute(id,input,quote){
  identifier(id,64);const order=safeOrder(input);const q=quote?{...quote}:null;
  return transaction(this.pool,async c=>{
   const a=await lockedAccount(c,id);
   const [existing]=await c.execute('SELECT * FROM paper_fills WHERE account_id = ? AND order_id = ?',[id,order.id]);
   if(existing.length){
    const old=existing[0];
    if(old.instrument!==order.instrument||old.side!==order.side||BigInt(old.quantity)!==order.quantity)throw new Error('Order ID conflict');
    return receipt(old,true);
   }
   if(!q)throw new Error('Quote required');
   amount(q.price);
   const [positions]=await c.execute('SELECT quantity FROM paper_positions WHERE account_id = ? AND instrument = ?',[id,order.instrument]);
   const held=positions.length?BigInt(positions[0].quantity):0n;
   const now=this.clock();
   const next=executePaper({cash:BigInt(a.cash),positions:new Map([[order.instrument,held]]),processed:new Set(),halted:Boolean(a.halted)},order,q,{maxOrderValue:BigInt(a.max_order_value),maxPositionQuantity:BigInt(a.max_position_quantity),maxQuoteAgeMs:Number(a.max_quote_age_ms)},now);
   const after=next.positions.get(order.instrument)??0n;
   const cashAfter=amount(next.cash,true),positionAfter=amount(after,true);
   await c.execute('UPDATE paper_accounts SET cash = ? WHERE id = ?',[cashAfter,id]);
   if(after===0n)await c.execute('DELETE FROM paper_positions WHERE account_id = ? AND instrument = ?',[id,order.instrument]);
   else if(positions.length)await c.execute('UPDATE paper_positions SET quantity = ? WHERE account_id = ? AND instrument = ?',[positionAfter,id,order.instrument]);
   else await c.execute('INSERT INTO paper_positions (account_id,instrument,quantity) VALUES (?,?,?)',[id,order.instrument,positionAfter]);
   const row={order_id:order.id,instrument:order.instrument,side:order.side,quantity:order.quantity.toString(),price:q.price.toString(),cash_after:cashAfter,position_after:positionAfter,quote_timestamp_ms:String(q.timestampMs),executed_at_ms:String(now)};
   await c.execute('INSERT INTO paper_fills (account_id,order_id,instrument,side,quantity,price,cash_after,position_after,quote_timestamp_ms,executed_at_ms) VALUES (?,?,?,?,?,?,?,?,?,?)',[id,...Object.values(row)]);
   return receipt(row);
  });
 }
}
