import {decisionColumns} from '../decision-engine/record.mjs';
import {markDay} from './valuation.mjs';
import {optionalRiskAmount,checkPortfolioEntry,validateEntryControls,controlsView,controlsRow,checkEntryControls,checkPriceBand,ENTRY_CONTROL_KEYS} from './portfolio-risk.mjs';
import {validatePending,pendingId,pendingView,pendingFillId,evaluatePending,observedQuote,terminal} from './pending.mjs';
import {reconcileAccount} from './accounting.mjs';
import {validateRiskLimits,indiaDayBounds,checkEntryRisk} from '../decision-engine/risk.mjs';
import {executePaper,paperFee} from '../paper-engine/index.ts';
import {equityCharges,validateCostModel,chargesView} from '../paper-engine/charges.mjs';
const MAX=18446744073709551615n;
function identifier(v,max){if(typeof v!=='string'||!v.length||v.length>max||!/^[A-Za-z0-9_.:-]+$/.test(v))throw new Error('Invalid identifier');return v;}
function amount(v,allowZero=false){if(typeof v!=='bigint'||v<(allowZero?0n:1n)||v>MAX)throw new Error('Invalid amount');return v.toString();}
function positiveMs(v){if(!Number.isSafeInteger(v)||v<1||v>86400000)throw new Error('Invalid quote age');return v;}
function safeOrder(order){
 if(!order||order.mode!=='PAPER')throw new Error('Live execution unavailable');
 identifier(order.id,64);if(typeof order.instrument!=='string'||!/^[A-Za-z0-9_.:|-]{1,128}$/.test(order.instrument))throw Error('Invalid instrument');amount(order.quantity);
 if(!['BUY','SELL'].includes(order.side))throw new Error('Invalid side');
 const feeBps=order.feeBps??0;if(!Number.isInteger(feeBps)||feeBps<0||feeBps>1000)throw Error('Invalid simulated fee');
 return {...order,feeBps};
}
function receipt(r,replayed=false){return {mode:'PAPER',orderId:r.order_id,instrument:r.instrument,side:r.side,quantity:String(r.quantity),price:String(r.price),cashAfter:String(r.cash_after),positionAfter:String(r.position_after),quoteTimestampMs:String(r.quote_timestamp_ms),executedAtMs:String(r.executed_at_ms),feeBps:Number(r.fee_bps??0),feePaise:String(r.fee_paise??0),dataSource:r.pending_id?'PENDING_OBSERVED_LTPC':r.auto_decision_id?'AUTOMATED_OBSERVED_LTPC':'MANUAL_SIMULATION',pendingOrderId:r.pending_id??null,charges:r.charges==null?null:(()=>{const c=typeof r.charges==='string'?JSON.parse(r.charges):r.charges;const {model,...rest}=c;return rest;})(),replayed};}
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
 #marketSnapshot=()=>null;
 constructor(pool,{clock=Date.now,marketSnapshot=()=>null}={}){this.pool=pool;this.clock=clock;this.bindMarketSnapshot(marketSnapshot);}
 bindMarketSnapshot(fn){if(typeof fn!=='function')throw Error('Invalid market snapshot provider');this.#marketSnapshot=fn;}
 async createAccount(id,cash,limits){
  identifier(id,64);const money=amount(cash,true);
  await this.pool.execute('INSERT INTO paper_accounts (id,initial_cash,cash,max_order_value,max_position_quantity,max_quote_age_ms) VALUES (?,?,?,?,?,?)',[id,money,money,amount(limits.maxOrderValue),amount(limits.maxPositionQuantity),positiveMs(limits.maxQuoteAgeMs)]);
 }
 async setHalted(id,halted){
  identifier(id,64);if(typeof halted!=='boolean')throw new Error('Invalid halt flag');
  return transaction(this.pool,async c=>{await lockedAccount(c,id);await c.execute('UPDATE paper_accounts SET halted = ? WHERE id = ?',[halted?1:0,id]);});
 }
 // Blocks new buys while leaving sells, exits and pending cancellations available.
 async getCostModel(id){
  identifier(id,64);const [[r]]=await this.pool.execute('SELECT model FROM paper_cost_models WHERE account_id=?',[id]);
  return r?(typeof r.model==='string'?JSON.parse(r.model):r.model):null;
 }
 // null returns paper fills to flat feeBps. Applies to fills recorded after the change only.
 async setCostModel(id,model){
  identifier(id,64);const m=model===null?null:validateCostModel(model);
  await transaction(this.pool,async c=>{await lockedAccount(c,id);if(m)await c.execute('INSERT INTO paper_cost_models(account_id,model) VALUES (?,?) ON DUPLICATE KEY UPDATE model=?',[id,JSON.stringify(m),JSON.stringify(m)]);else await c.execute('DELETE FROM paper_cost_models WHERE account_id=?',[id]);});
  return this.getCostModel(id);
 }
 async setEntriesStopped(id,stopped){
  identifier(id,64);if(typeof stopped!=='boolean')throw new Error('Invalid entry stop flag');
  return transaction(this.pool,async c=>{await lockedAccount(c,id);if(stopped)await c.execute('INSERT IGNORE INTO paper_entry_stops(account_id) VALUES (?)',[id]);else await c.execute('DELETE FROM paper_entry_stops WHERE account_id=?',[id]);});
 }
 async snapshot(id){
  identifier(id,64);
  return transaction(this.pool,async c=>{
   const a=await lockedAccount(c,id);
   const [positions]=await c.execute('SELECT instrument,quantity FROM paper_positions WHERE account_id = ? ORDER BY instrument',[id]);
   const [[stop]]=await c.execute('SELECT stopped_at FROM paper_entry_stops WHERE account_id=?',[id]);
   return {mode:'PAPER',id,cash:String(a.cash),initialCash:String(a.initial_cash),halted:Boolean(a.halted),entriesStopped:Boolean(stop),positions:positions.map(p=>({instrument:p.instrument,quantity:String(p.quantity)}))};
  });
 }
 async accounting(id){
  identifier(id,64);return transaction(this.pool,async c=>{const a=await lockedAccount(c,id);return reconcileAccount(c,id,a,this.clock());});
 }
 async getRisk(id){
  identifier(id,64);
  return transaction(this.pool,async c=>{
   await lockedAccount(c,id);
   const [[r]]=await c.execute('SELECT * FROM paper_risk_limits WHERE account_id=?',[id]);
   const [[loss]]=await c.execute('SELECT max_realized_loss FROM paper_daily_loss_limits WHERE account_id=?',[id]);
   const [[extra]]=await c.execute('SELECT max_instrument_cost,max_open_loss FROM paper_portfolio_limits WHERE account_id=?',[id]);
   const [[marked]]=await c.execute('SELECT max_marked_loss FROM paper_daily_marked_loss_limits WHERE account_id=?',[id]);
   const [[controls]]=await c.execute('SELECT * FROM paper_entry_controls WHERE account_id=?',[id]);
   return r?{...controlsView(controls),maxDailyMarkedLoss:marked?String(marked.max_marked_loss):null,maxInstrumentCost:extra?.max_instrument_cost==null?null:String(extra.max_instrument_cost),maxOpenUnrealizedLoss:extra?.max_open_loss==null?null:String(extra.max_open_loss),maxDailyRealizedLoss:loss?String(loss.max_realized_loss):null,maxDailyOrders:Number(r.max_daily_orders),maxOpenPositions:Number(r.max_open_positions),maxGrossCost:String(r.max_gross_cost),maxDailyBuyValue:String(r.max_daily_buy_value)}:null;
  });
 }
 async setRisk(id,raw){
  identifier(id,64);const {maxDailyRealizedLoss,maxDailyMarkedLoss,maxInstrumentCost,maxOpenUnrealizedLoss,maxRiskPerTrade,maxOrdersPerMinute,maxPriceDeviationBps,maxConsecutiveLosses,...base}=raw??{};optionalRiskAmount(maxDailyMarkedLoss);const controls=validateEntryControls({maxRiskPerTrade,maxOrdersPerMinute,maxPriceDeviationBps,maxConsecutiveLosses});optionalRiskAmount(maxInstrumentCost);optionalRiskAmount(maxOpenUnrealizedLoss);const v=validateRiskLimits(base);
  if(maxDailyRealizedLoss!==undefined&&maxDailyRealizedLoss!==null&&(typeof maxDailyRealizedLoss!=='string'||!/^[1-9][0-9]{0,17}$/.test(maxDailyRealizedLoss)))throw Error('Invalid daily realized loss limit');
  await transaction(this.pool,async c=>{
   await lockedAccount(c,id);
   const args=[v.maxDailyOrders,v.maxOpenPositions,v.maxGrossCost,v.maxDailyBuyValue];
   await c.execute('INSERT INTO paper_risk_limits (account_id,max_daily_orders,max_open_positions,max_gross_cost,max_daily_buy_value) VALUES (?,?,?,?,?) ON DUPLICATE KEY UPDATE max_daily_orders=?,max_open_positions=?,max_gross_cost=?,max_daily_buy_value=?',[id,...args,...args]);
   if(ENTRY_CONTROL_KEYS.some(k=>controls[k]!==undefined)){
    const [[prior]]=await c.execute('SELECT * FROM paper_entry_controls WHERE account_id=?',[id]);
    const row=controlsRow(prior,controls),values=Object.values(row);
    if(values.every(v=>v===null))await c.execute('DELETE FROM paper_entry_controls WHERE account_id=?',[id]);
    else await c.execute('INSERT INTO paper_entry_controls(account_id,max_risk_per_trade,max_orders_per_minute,max_price_deviation_bps,max_consecutive_losses) VALUES (?,?,?,?,?) ON DUPLICATE KEY UPDATE max_risk_per_trade=?,max_orders_per_minute=?,max_price_deviation_bps=?,max_consecutive_losses=?',[id,...values,...values]);
   }
   if(maxDailyMarkedLoss===null)await c.execute('DELETE FROM paper_daily_marked_loss_limits WHERE account_id=?',[id]);
   else if(maxDailyMarkedLoss!==undefined)await c.execute('INSERT INTO paper_daily_marked_loss_limits(account_id,max_marked_loss) VALUES (?,?) ON DUPLICATE KEY UPDATE max_marked_loss=?',[id,maxDailyMarkedLoss,maxDailyMarkedLoss]);
   if(maxDailyRealizedLoss===null)await c.execute('DELETE FROM paper_daily_loss_limits WHERE account_id=?',[id]);
   else if(maxDailyRealizedLoss!==undefined)await c.execute('INSERT INTO paper_daily_loss_limits(account_id,max_realized_loss) VALUES (?,?) ON DUPLICATE KEY UPDATE max_realized_loss=?',[id,maxDailyRealizedLoss,maxDailyRealizedLoss]);
   if(maxInstrumentCost!==undefined||maxOpenUnrealizedLoss!==undefined){
    const [[prior]]=await c.execute('SELECT max_instrument_cost,max_open_loss FROM paper_portfolio_limits WHERE account_id=?',[id]);
    const cost=maxInstrumentCost===undefined?prior?.max_instrument_cost??null:maxInstrumentCost,loss=maxOpenUnrealizedLoss===undefined?prior?.max_open_loss??null:maxOpenUnrealizedLoss;
    if(cost===null&&loss===null)await c.execute('DELETE FROM paper_portfolio_limits WHERE account_id=?',[id]);
    else await c.execute('INSERT INTO paper_portfolio_limits(account_id,max_instrument_cost,max_open_loss) VALUES (?,?,?) ON DUPLICATE KEY UPDATE max_instrument_cost=?,max_open_loss=?',[id,cost,loss,cost,loss]);
   }
  });return this.getRisk(id);
 }
 async history(id,{all=false}={}){
  identifier(id,64);
  return transaction(this.pool,async c=>{
   await lockedAccount(c,id);
   const limit=all?20001:200;
   const [rows]=await c.execute("SELECT f.*,d.id AS auto_decision_id,s.seq,k.fee_bps,k.fee_paise,p.pending_id,ch.charges FROM paper_fills f LEFT JOIN paper_fill_charges ch ON ch.account_id=f.account_id AND ch.order_id=f.order_id LEFT JOIN paper_pending_fills p ON f.account_id=p.account_id AND f.order_id=p.order_id LEFT JOIN paper_fill_costs k ON f.account_id=k.account_id AND f.order_id=k.order_id LEFT JOIN paper_auto_decisions d ON f.account_id='owner' AND f.order_id=d.id AND d.state='FILLED' LEFT JOIN paper_fill_sequence s ON f.account_id=s.account_id AND f.order_id=s.order_id WHERE f.account_id=? ORDER BY (s.seq IS NOT NULL) DESC,CASE WHEN s.seq IS NULL THEN f.executed_at_ms ELSE s.seq END DESC,f.order_id DESC LIMIT "+limit,[id]);
   if(all&&rows.length>20000)throw Error('Invalid operation: ledger export exceeds 20,000 fill limit');
   return rows.map(r=>receipt(r));
  });
 }
 async execute(id,input,quote,auto=null){
  identifier(id,64);const order=safeOrder(input);
  if(order.id.startsWith('auto-')!==Boolean(auto)||order.id.startsWith('pend-'))throw Error('Invalid reserved paper order ID');
  return transaction(this.pool,async c=>this.#executeLocked(c,id,await lockedAccount(c,id),order,quote?{...quote}:null,auto,null));
 }
 async #executeLocked(c,id,a,order,q,auto,pending){
   const [existing]=await c.execute('SELECT f.*,k.fee_bps,k.fee_paise FROM paper_fills f LEFT JOIN paper_fill_costs k ON f.account_id=k.account_id AND f.order_id=k.order_id WHERE f.account_id = ? AND f.order_id = ?',[id,order.id]);
   if(existing.length){
    const old=existing[0];
    if(old.instrument!==order.instrument||old.side!==order.side||BigInt(old.quantity)!==order.quantity||Number(old.fee_bps??0)!==order.feeBps||(!auto&&q&&q.price!==BigInt(old.price)))throw new Error('Order ID conflict');
    return receipt({...old,auto_decision_id:auto?order.id:null},true);
   }
   if(!q)throw new Error('Quote required');
   amount(q.price);
   // With an account cost model, the fee is the statutory charge schedule; otherwise flat feeBps.
   const [[costRow]]=await c.execute('SELECT model FROM paper_cost_models WHERE account_id=?',[id]);
   const costModel=costRow?validateCostModel(typeof costRow.model==='string'?JSON.parse(costRow.model):costRow.model):null;
   const breakdown=costModel?equityCharges({side:order.side,valuePaise:q.price*order.quantity,model:costModel}):null;
   const fee=breakdown?breakdown.total:paperFee(q.price*order.quantity,order.feeBps);amount(fee,true);q.feePaise=fee;
   if(fee>q.price*order.quantity)throw Error('Invalid operation: charges exceed order value; increase the quantity');
   const [positions]=await c.execute('SELECT quantity FROM paper_positions WHERE account_id = ? AND instrument = ?',[id,order.instrument]);
   const held=positions.length?BigInt(positions[0].quantity):0n;
   let now=this.clock();
   if(id==='owner'){
    const [[job]]=await c.execute('SELECT * FROM paper_auto_config WHERE id=1 FOR UPDATE');
    const [members]=job?.enabled?await c.execute('SELECT instrument FROM paper_auto_instruments WHERE config_id=1'): [[]];
    const member=Boolean(job?.enabled&&(members.length?members.some(r=>r.instrument===order.instrument):job.instrument===order.instrument));
    if(auto){
     const [[assignment]]=member?await c.execute('SELECT strategy_id,version FROM paper_auto_assignments WHERE config_id=1 AND instrument=?',[order.instrument]):[[]];
     if(!member||job.generation!==auto.generation||(assignment?.strategy_id??job.strategy_id)!==auto.strategyId||Number(assignment?.version??job.version)!==auto.version||held!==auto.expectedHeld||typeof auto.check!=='function')throw Error('Invalid operation: paper automation disarmed or changed');
     const [[s]]=await c.execute("SELECT l.current_version,l.archived,r.state,r.config FROM strategy_library l JOIN strategy_revisions r ON r.strategy_id=l.id AND r.version=? WHERE l.id=? FOR UPDATE",[auto.version,auto.strategyId]);
     if(!s||s.archived||Number(s.current_version)!==auto.version||s.state!=='PUBLISHED_PAPER'||(typeof s.config==='string'?JSON.parse(s.config):s.config).feeBps!==order.feeBps)throw Error('Invalid operation: strategy revision changed');
     const [[risk]]=await c.execute("SELECT account_id FROM paper_risk_limits WHERE account_id='owner'");
     const [[loss]]=await c.execute("SELECT account_id FROM paper_daily_loss_limits WHERE account_id='owner'");
     if(!risk||!loss)throw Error('Invalid operation: complete paper risk required');
    }else if(member)throw Error('Invalid operation: disarm paper strategy before manually trading its instrument');
   }else if(auto)throw Error('Invalid automatic paper account');
   let portfolioGuard=null,markedGuard=null,bandGuard=null;
   if(order.side==='BUY'){
    const [[stop]]=await c.execute('SELECT account_id FROM paper_entry_stops WHERE account_id=?',[id]);
    if(stop)throw Error('Invalid operation: new entries stopped by owner');
    const [[r]]=await c.execute('SELECT * FROM paper_risk_limits WHERE account_id=?',[id]);
    if(r){
     const [start,end]=indiaDayBounds(now);
     const [[daily]]=await c.execute("SELECT COUNT(*) AS orders,COALESCE(SUM(CASE WHEN side='BUY' THEN CAST(quantity AS DECIMAL(40,0))*price ELSE 0 END),0) AS buy_value FROM paper_fills WHERE account_id=? AND executed_at_ms>=? AND executed_at_ms<?",[id,String(Math.max(0,start)),String(end)]);
     const [[count]]=await c.execute('SELECT COUNT(*) AS positions FROM paper_positions WHERE account_id=?',[id]);
     const book=await reconcileAccount(c,id,a,now);
     const [[loss]]=await c.execute('SELECT max_realized_loss FROM paper_daily_loss_limits WHERE account_id=?',[id]);
     if(loss&&BigInt(book.dailyRealizedPnlPaise)<=-BigInt(loss.max_realized_loss))throw Error('Invalid operation: daily realized loss limit reached');
     const [[extra]]=await c.execute('SELECT max_instrument_cost,max_open_loss FROM paper_portfolio_limits WHERE account_id=?',[id]);
     if(extra)portfolioGuard={limits:extra,book,instrument:order.instrument,quantity:order.quantity,price:q.price,fee};
     const [[marked]]=await c.execute('SELECT max_marked_loss FROM paper_daily_marked_loss_limits WHERE account_id=?',[id]);
     if(marked)markedGuard={limit:BigInt(marked.max_marked_loss),book};
     const [[controls]]=await c.execute('SELECT * FROM paper_entry_controls WHERE account_id=?',[id]);
     if(controls){
      const [[protection]]=auto?await c.execute('SELECT stop_loss_bps FROM paper_auto_protection WHERE config_id=1 AND instrument=?',[order.instrument]):[[]];
      const [[recent]]=await c.execute('SELECT COUNT(*) AS n FROM paper_fills WHERE account_id=? AND executed_at_ms>=?',[id,String(Math.max(0,now-60000))]);
      checkEntryControls({controls,value:q.price*order.quantity,fee,stopLossBps:protection?.stop_loss_bps??null,recentOrders:Number(recent.n),consecutiveLosses:book.consecutiveLossesToday});
      bandGuard=controls;
     }
     checkEntryRisk({limits:{maxDailyOrders:Number(r.max_daily_orders),maxOpenPositions:Number(r.max_open_positions),maxGrossCost:String(r.max_gross_cost),maxDailyBuyValue:String(r.max_daily_buy_value)},side:order.side,orderValue:q.price*order.quantity,held,openPositions:Number(count.positions),grossCost:BigInt(book.openCostPaise)+fee,dailyOrders:Number(daily.orders),dailyBuyValue:BigInt(daily.buy_value)});
    }
   }
   if(auto||pending){(auto??pending).check();now=this.clock();}
   if(portfolioGuard)checkPortfolioEntry({...portfolioGuard,feed:this.#marketSnapshot(),now:this.clock()});
   if(bandGuard)checkPriceBand({controls:bandGuard,instrument:order.instrument,price:q.price,feed:this.#marketSnapshot(),now:this.clock()});
   if(markedGuard){
    const day=markDay(markedGuard.book,this.#marketSnapshot(),this.clock());
    if(!day.available)throw Error('Invalid operation: daily marked loss limit needs fresh prices and previous closes'+(day.missing.length?' for '+day.missing.join(', '):''));
    if(BigInt(day.dayPnlPaise)<=-markedGuard.limit)throw Error('Invalid operation: daily marked loss limit reached');
   }
   const next=executePaper({cash:BigInt(a.cash),positions:new Map([[order.instrument,held]]),processed:new Set(),halted:Boolean(a.halted)},order,q,{maxOrderValue:BigInt(a.max_order_value),maxPositionQuantity:BigInt(a.max_position_quantity),maxQuoteAgeMs:Number(a.max_quote_age_ms)},now);
   const after=next.positions.get(order.instrument)??0n;
   const cashAfter=amount(next.cash,true),positionAfter=amount(after,true);
   await c.execute('UPDATE paper_accounts SET cash = ? WHERE id = ?',[cashAfter,id]);
   if(after===0n)await c.execute('DELETE FROM paper_positions WHERE account_id = ? AND instrument = ?',[id,order.instrument]);
   else if(positions.length)await c.execute('UPDATE paper_positions SET quantity = ? WHERE account_id = ? AND instrument = ?',[positionAfter,id,order.instrument]);
   else await c.execute('INSERT INTO paper_positions (account_id,instrument,quantity) VALUES (?,?,?)',[id,order.instrument,positionAfter]);
   const row={order_id:order.id,instrument:order.instrument,side:order.side,quantity:order.quantity.toString(),price:q.price.toString(),cash_after:cashAfter,position_after:positionAfter,quote_timestamp_ms:String(q.timestampMs),executed_at_ms:String(now)};
   await c.execute('INSERT INTO paper_fills (account_id,order_id,instrument,side,quantity,price,cash_after,position_after,quote_timestamp_ms,executed_at_ms) VALUES (?,?,?,?,?,?,?,?,?,?)',[id,...Object.values(row)]);
   await c.execute('INSERT INTO paper_fill_sequence(account_id,order_id) VALUES (?,?)',[id,order.id]);
   await c.execute('INSERT INTO paper_fill_costs(account_id,order_id,fee_bps,fee_paise) VALUES (?,?,?,?)',[id,order.id,order.feeBps,String(fee)]);
   if(breakdown)await c.execute('INSERT INTO paper_fill_charges(account_id,order_id,charges) VALUES (?,?,?)',[id,order.id,JSON.stringify({model:costModel,...chargesView(breakdown)})]);
   if(auto){
    if(order.side==='BUY')await c.execute('UPDATE paper_auto_protection SET entry_price=?,entry_executed_ms=?,peak_close=? WHERE config_id=1 AND instrument=?',[String(q.price),String(now),String(q.price),order.instrument]);
    else await c.execute('UPDATE paper_auto_protection SET entry_price=NULL,entry_executed_ms=NULL,peak_close=NULL,last_exit_candle_ms=? WHERE config_id=1 AND instrument=?',[String(auto.report.candleTimestamp),order.instrument]);
   }
   if(auto)await c.execute("INSERT INTO paper_auto_decisions(id,strategy_id,version,instrument,candle_timestamp_ms,decision,state,report,model_id,probability,risk_result,processing_ms) VALUES (?,?,?,?,?,?,'FILLED',?,?,?,?,?)",[order.id,auto.strategyId,auto.version,order.instrument,String(auto.report.candleTimestamp),auto.report.decision,JSON.stringify({...auto.report,simulatedFillRecorded:true}),...decisionColumns(auto.report)]);
   if(pending)await c.execute('INSERT INTO paper_pending_fills(account_id,order_id,pending_id) VALUES (?,?,?)',[id,order.id,pending.id]);
   return receipt({...row,fee_bps:order.feeBps,fee_paise:String(fee),charges:breakdown?chargesView(breakdown):null,auto_decision_id:auto?order.id:null,pending_id:pending?.id});
 }
 async createPending(id,input){
  identifier(id,64);const v=validatePending(input);
  return transaction(this.pool,async c=>{
   const a=await lockedAccount(c,id);
   const [[existing]]=await c.execute('SELECT * FROM paper_pending_orders WHERE account_id=? AND id=?',[id,v.id]);
   if(existing){const old=pendingView(existing);for(const k of Object.keys(v))if(old[k]!==v[k])throw Error('Order ID conflict');return old;}
   if(a.halted)throw Error('Paper execution paused');
   const now=this.clock();
   const [[total]]=await c.execute('SELECT COUNT(*) AS n FROM paper_pending_orders WHERE account_id=?',[id]);
   if(Number(total.n)>=5000)throw Error('Invalid operation: pending order history limit reached');
   await c.execute("UPDATE paper_pending_orders SET state='EXPIRED' WHERE account_id=? AND state IN ('OPEN','TRIGGERED','PARTIALLY_FILLED') AND expires_ms<=?",[id,String(now)]);
   const [[count]]=await c.execute("SELECT COUNT(*) AS n FROM paper_pending_orders WHERE account_id=? AND state IN ('OPEN','TRIGGERED','PARTIALLY_FILLED')",[id]);
   if(Number(count.n)>=20)throw Error('Invalid operation: maximum 20 pending orders');
   if(id==='owner'){
    const [[job]]=await c.execute('SELECT * FROM paper_auto_config WHERE id=1 FOR UPDATE');
    const [members]=job?.enabled?await c.execute('SELECT instrument FROM paper_auto_instruments WHERE config_id=1'):[[]];
    if(job?.enabled&&(members.length?members.some(r=>r.instrument===v.instrument):job.instrument===v.instrument))throw Error('Invalid operation: disarm paper strategy before creating a pending order for its instrument');
   }
   await c.execute('INSERT INTO paper_pending_orders(account_id,id,instrument,side,order_type,quantity,max_slice,threshold_price,fee_bps,slippage_bps,ttl_minutes,created_ms,expires_ms) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)',[id,v.id,v.instrument,v.side,v.type,v.quantity,v.maxSlice,v.thresholdPrice,v.feeBps,v.slippageBps,v.ttlMinutes,String(now),String(now+v.ttlMinutes*60000)]);
   const [[r]]=await c.execute('SELECT * FROM paper_pending_orders WHERE account_id=? AND id=?',[id,v.id]);return pendingView(r);
  });
 }
 async listPending(id){
  identifier(id,64);return transaction(this.pool,async c=>{
   await lockedAccount(c,id);
   await c.execute("UPDATE paper_pending_orders SET state='EXPIRED' WHERE account_id=? AND state IN ('OPEN','TRIGGERED','PARTIALLY_FILLED') AND expires_ms<=?",[id,String(this.clock())]);
   const [rows]=await c.execute("SELECT * FROM paper_pending_orders WHERE account_id=? ORDER BY (state IN ('OPEN','TRIGGERED','PARTIALLY_FILLED')) DESC,created_ms DESC,id LIMIT 200",[id]);
   return rows.map(pendingView);
  });
 }
 async cancelPending(id,orderId){
  identifier(id,64);pendingId(orderId);
  return transaction(this.pool,async c=>{
   await lockedAccount(c,id);const [[r]]=await c.execute('SELECT * FROM paper_pending_orders WHERE account_id=? AND id=? FOR UPDATE',[id,orderId]);
   if(!r)throw Error('Invalid pending order ID');
   if(!terminal(r.state)){r.state=this.clock()>=Number(r.expires_ms)?'EXPIRED':'CANCELLED';await c.execute('UPDATE paper_pending_orders SET state=? WHERE account_id=? AND id=?',[r.state,id,orderId]);}
   return pendingView(r);
  });
 }
 async evaluatePending(id,orderId,feed,automaticGuard=null){
  identifier(id,64);pendingId(orderId);
  if(typeof feed!=='function'||automaticGuard!==null&&typeof automaticGuard!=='function')throw Error('Invalid observed feed');
  return transaction(this.pool,async c=>{
   const a=await lockedAccount(c,id),[[r]]=await c.execute('SELECT * FROM paper_pending_orders WHERE account_id=? AND id=? FOR UPDATE',[id,orderId]);
   if(!r)throw Error('Invalid pending order ID');
   if(automaticGuard){
    automaticGuard();
    const [[risk]]=await c.execute('SELECT account_id FROM paper_risk_limits WHERE account_id=?',[id]);
    const [[loss]]=await c.execute('SELECT account_id FROM paper_daily_loss_limits WHERE account_id=?',[id]);
    if(!risk||!loss)throw Error('Invalid operation: complete paper risk required');
    automaticGuard();
   }
   const order=pendingView(r),now=this.clock();
   const d=evaluatePending(order,feed(),now);
   if(d.action==='NONE')return {order,reason:d.reason,fill:null};
   if(d.action==='EXPIRE'){r.state='EXPIRED';await c.execute("UPDATE paper_pending_orders SET state='EXPIRED' WHERE account_id=? AND id=?",[id,orderId]);return {order:pendingView(r),reason:d.reason,fill:null};}
   if(a.halted)throw Error('Paper execution paused');
   if(d.action==='TRIGGER'||d.action==='WAIT'){
    automaticGuard?.();r.last_observed_ms=String(d.quote.lastTradeAt);if(d.action==='TRIGGER')r.state='TRIGGERED';
    await c.execute('UPDATE paper_pending_orders SET state=?,last_observed_ms=? WHERE account_id=? AND id=?',[r.state,r.last_observed_ms,id,orderId]);
    return {order:pendingView(r),reason:d.reason,fill:null};
   }
   const sequence=order.fillCount+1;
   const input=safeOrder({id:pendingFillId(orderId,sequence),instrument:order.instrument,side:order.side,quantity:d.quantity,feeBps:order.feeBps,mode:'PAPER'});
   const quote={instrument:order.instrument,price:d.price,timestampMs:d.quote.lastTradeAt};
   const fill=await this.#executeLocked(c,id,a,input,quote,null,{id:orderId,check:()=>{
    automaticGuard?.();const current=this.clock(),q=observedQuote(feed(),order.instrument,current);
    if(current>=order.expiresAt||!q||q.lastTradeAt!==d.quote.lastTradeAt||q.pricePaise!==d.quote.pricePaise)throw Error('Invalid operation: observed trade changed or expired; evaluate again');
   }});
   if(fill.replayed)throw Error('Invalid operation: pending order reconciliation required');
   r.filled_quantity=String(BigInt(order.filledQuantity)+d.quantity);r.fill_count=sequence;r.last_observed_ms=String(d.quote.lastTradeAt);r.state=r.filled_quantity===order.quantity?'FILLED':'PARTIALLY_FILLED';
   await c.execute('UPDATE paper_pending_orders SET filled_quantity=?,fill_count=?,last_observed_ms=?,state=? WHERE account_id=? AND id=?',[r.filled_quantity,sequence,r.last_observed_ms,r.state,id,orderId]);
   return {order:pendingView(r),reason:d.reason,fill};
  });
 }
}
