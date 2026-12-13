import {defaultProtection,validateProtection,protectionDecision} from './protection.mjs';
import {paperFee} from '../paper-engine/index.ts';
import {randomUUID,createHash} from 'node:crypto';
import {compileStrategy,validateCandles,validateStrategy} from '../strategy-engine/index.mjs';
import {timeframeMinutes,closesBucket,aggregateCandles,entryQuantity} from '../strategy-engine/profile.mjs';
import {indiaDayBounds} from '../decision-engine/risk.mjs';
import {nseCalendar,istDate} from '../market-data/calendar.mjs';
import {recordRiskLimit,riskLimitFrom} from './events.mjs';
import {decisionColumns,riskOutcome} from '../decision-engine/record.mjs';
const MIN=60000;
const validInstrument=k=>typeof k==='string'&&/^NSE_EQ\|[A-Z0-9]{12}$/.test(k);
export function validateBasket(instruments){
 if(!Array.isArray(instruments)||instruments.length<1||instruments.length>5||!instruments.every(validInstrument)||new Set(instruments).size!==instruments.length)throw Error('Invalid paper automation basket: use 1–5 distinct NSE equity keys');
 return [...instruments];
}
const validStrategy=(id,version)=>typeof id==='string'&&/^[a-f0-9-]{36}$/.test(id)&&Number.isInteger(version)&&version>=1&&version<=4294967295;
export function normalizeAssignments(v){
 if(!v||typeof v!=='object')throw Error('Invalid paper assignments');
 let rows;
 if(v.assignments!==undefined){
  if(v.strategyId!==undefined||v.version!==undefined||v.instrument!==undefined||v.instruments!==undefined||v.protection!==undefined||!Array.isArray(v.assignments))throw Error('Invalid conflicting assignment fields');
  rows=v.assignments;
 }else{
  if(v.instrument!==undefined&&v.instruments!==undefined)throw Error('Invalid conflicting instrument fields');
  rows=validateBasket(v.instruments??[v.instrument]).map(instrument=>({instrument,strategyId:v.strategyId,version:v.version,...(v.protection===undefined?{}:{protection:v.protection})}));
 }
 validateBasket(rows.map(x=>x?.instrument));
 if(rows.some(x=>!x||!['instrument,strategyId,version','instrument,protection,strategyId,version'].includes(Object.keys(x).sort().join(','))||!validStrategy(x.strategyId,x.version)))throw Error('Invalid strategy assignment');
 return rows.map(x=>({...x,...(x.protection===undefined?{}:{protection:validateProtection(x.protection)})}));
}
const localDate=t=>new Date(t+19800000).toISOString().slice(0,10);
export function sessionGuard(timing,now,calendar=nseCalendar){
 const [day,endDay]=indiaDayBounds(now),weekday=new Date(day+19800000).getUTCDay();
 if(weekday===0||weekday===6||!calendar.isTradingDay(istDate(now))||!timing||!Number.isSafeInteger(timing.start)||!Number.isSafeInteger(timing.end)||timing.start!==day+555*MIN||timing.end<day+900*MIN||timing.end>endDay||now<timing.start+2*MIN||now>=Math.min(timing.end,day+900*MIN))throw Error('Invalid operation: regular continuous paper session unavailable');
 return {start:timing.start,end:Math.min(timing.end,day+900*MIN)};
}
export function completedCandles(rows,timing,now,calendar=nseCalendar){
 const session=sessionGuard(timing,now,calendar),expected=Math.floor(now/MIN)*MIN-MIN;
 if(!Array.isArray(rows)||rows.length>500)throw Error('Invalid intraday candles');
 // Exclude pre-open and incomplete candle. Missing intervals are never invented.
 const candles=rows.filter(c=>c.timestamp>=session.start&&c.timestamp<=expected);
 validateCandles(candles);
 if(candles[0].timestamp!==session.start||candles.at(-1).timestamp!==expected||candles.some((c,i)=>i>0&&c.timestamp-candles[i-1].timestamp!==MIN))throw Error('Invalid operation: incomplete intraday candle sequence');
 return candles;
}
export function freshQuote(feed,instrument,now){
 if(feed?.state!=='CONNECTED'||feed.marketStatus!=='NORMAL_OPEN')throw Error('Invalid operation: normal market feed unavailable');
 const q=feed.quotes.find(x=>x.instrument===instrument);
 if(!q||q.stale||typeof q.pricePaise!=='string'||!/^[1-9][0-9]{0,9}$/.test(q.pricePaise)||!Number.isSafeInteger(q.lastTradeAt)||!Number.isSafeInteger(q.receivedAt)||q.lastTradeAt>now||q.receivedAt>now||now-q.lastTradeAt>10000||now-q.receivedAt>10000)throw Error('Invalid operation: fresh observed quote unavailable');
 return q;
}
// modelProbability: the approved model's probability for the latest candle, used only by a strategy's model filter.
// entriesToday: automated entries already filled today for this strategy and instrument.
export function decidePaper({strategy,candles:minuteCandles,held,quote,now,protection={exitReason:null,entryBlocked:false},modelProbability=null,entriesToday=0}){
 const timestamp=minuteCandles.at(-1)?.timestamp;
 if(!Number.isSafeInteger(now)||timestamp!==Math.floor(now/MIN)*MIN-MIN)throw Error('Invalid operation: paper signal candle expired');
 // A longer timeframe evaluates its rules only when its candle closes; protective exits still run every minute.
 const minutes=timeframeMinutes(validateStrategy(strategy)),ready=closesBucket(timestamp,minutes);
 let s=validateStrategy(strategy),c=minuteCandles.at(-1),e=false,x=false,filtered=[];
 if(ready){
  const candles=aggregateCandles(minuteCandles,minutes),last=candles.length-1,k=compileStrategy(strategy,candles,{modelProbability:i=>i===last?modelProbability:null});
  s=k.strategy;c=candles[last];e=k.rawEntry(last);x=k.exit(last);filtered=e?k.blocked(last):[];
 }
 let decision='HOLD',reason=ready?'No matching condition':`Waiting for the ${s.profile.timeframe} candle to close`,order=null;
 if(held>0n&&(protection.exitReason||x)){decision='EXIT';reason=protection.exitReason||'Exit rule matched';}
 else if(held===0n&&e&&protection.entryBlocked){decision='SKIP';reason='Protective cooldown active';}
 else if(held===0n&&e&&x){decision='SKIP';reason='Conflicting entry and exit rules';}
 else if(held===0n&&e&&filtered.length){decision='SKIP';reason='Entry filter: '+filtered.join('; ');}
 else if(held===0n&&e&&s.profile?.maxTradesPerDay&&entriesToday>=s.profile.maxTradesPerDay){decision='SKIP';reason=`Maximum ${s.profile.maxTradesPerDay} entries today reached`;}
 else if(held===0n&&e){decision='BUY';reason='Entry rule matched';}
 if(decision==='BUY'||decision==='EXIT'){
  const buy=decision==='BUY',observed=BigInt(quote.pricePaise),slip=BigInt(s.slippageBps),price=buy?(observed*(10000n+slip)+9999n)/10000n:observed*(10000n-slip)/10000n,quantity=held>0n?held:entryQuantity(s,price>0n?price:1n);
  if(quantity<=0n){decision='REJECT';reason='Position value is below the price of one share';}
  else if(price<=0n||price*quantity>BigInt(s.maxOrderValue)||quantity>BigInt(c.volume)){decision='REJECT';reason='Strategy order value or previous completed candle volume constraint';}
  else order={side:buy?'BUY':'SELL',quantity,price,feeBps:s.feeBps};
 }
 return {decision,reason,order,candleTimestamp:timestamp,entryMatched:e,exitMatched:x,expiresAt:timestamp+2*MIN,observedPricePaise:quote.pricePaise,simulatedPricePaise:order?String(order.price):null,simulatedFeePaise:order?String(paperFee(order.price*order.quantity,order.feeBps)):null,executionAllowed:false};
}
export function decisionId(strategyId,version,instrument,timestamp){return 'auto-'+createHash('sha256').update(JSON.stringify([strategyId,version,instrument,timestamp])).digest('hex').slice(0,59);}
async function tx(pool,fn){const c=await pool.getConnection();try{await c.beginTransaction();const r=await fn(c);await c.commit();return r;}catch(e){try{await c.rollback();}catch{c.destroy();}throw e;}finally{c.release();}}
export class PaperRunner {
 constructor({pool,store,strategies,broker,market,event,model=null,clock=Date.now,calendar=nseCalendar}){Object.assign(this,{pool,store,strategies,broker,market,event,model,clock,calendar});this.activeGeneration=null;this.busy=false;this.timer=null;this.lastPoll=new Map();this.cursor=0;this.controlEpoch=0;this.lastError=null;}
 async row(){const [rows]=await this.pool.query('SELECT c.*,i.instrument AS member,a.strategy_id AS assigned_strategy,a.version AS assigned_version,p.stop_loss_bps,p.target_profit_bps,p.trailing_stop_bps,p.cooldown_bars FROM paper_auto_config c LEFT JOIN paper_auto_instruments i ON i.config_id=c.id LEFT JOIN paper_auto_assignments a ON a.config_id=i.config_id AND a.instrument=i.instrument LEFT JOIN paper_auto_protection p ON p.config_id=i.config_id AND p.instrument=i.instrument WHERE c.id=1 ORDER BY i.ordinal');if(!rows.length)return null;const assignments=rows.map(r=>({instrument:r.member??r.instrument,strategyId:r.assigned_strategy??r.strategy_id,version:Number(r.assigned_version??r.version),protection:{stopLossBps:r.stop_loss_bps==null?null:Number(r.stop_loss_bps),targetProfitBps:r.target_profit_bps==null?null:Number(r.target_profit_bps),trailingStopBps:r.trailing_stop_bps==null?null:Number(r.trailing_stop_bps),cooldownBars:Number(r.cooldown_bars??0)}}));return {...rows[0],instruments:assignments.map(x=>x.instrument),assignments};}
 async status(){const r=await this.row();return {available:true,enabled:Boolean(r?.enabled&&r.generation===this.activeGeneration),requiresRearm:Boolean(r?.enabled&&r.generation!==this.activeGeneration),strategyId:r?.strategy_id??null,version:r?Number(r.version):null,instrument:r?.instrument??null,instruments:r?.instruments??[],assignments:r?.assignments??[],lastError:this.lastError,mode:'PAPER',liveExecution:false};}
 async arm(input){
  const assignments=normalizeAssignments(input),basket=assignments.map(x=>x.instrument),{strategyId,version}=assignments[0],{confirmation}=input;
  const epoch=++this.controlEpoch;
  if(confirmation!=='ENABLE_PAPER_ONLY')throw Error('Invalid paper automation configuration');
  if(!(await this.broker.status()).some(b=>b.provider==='upstox'&&(b.dataAuthorized??b.authorized)))throw Error('Invalid operation: Upstox authorization or an analytics token required');
  const generation=randomUUID();
  await tx(this.pool,async c=>{
   const [[a]]=await c.execute("SELECT * FROM paper_accounts WHERE id='owner' FOR UPDATE");
   if(!a||a.halted)throw Error('Invalid operation: active virtual account required');
   const [[old]]=await c.execute('SELECT * FROM paper_auto_config WHERE id=1 FOR UPDATE');
   if(old?.enabled)throw Error('Invalid operation: disarm existing paper automation first');
   const [held]=await c.execute("SELECT instrument FROM paper_positions WHERE account_id='owner'");
   if(held.some(p=>basket.includes(p.instrument)))throw Error('Invalid operation: all selected instruments must be flat before arming');
   const [pending]=await c.execute("SELECT instrument FROM paper_pending_orders WHERE account_id='owner' AND state IN ('OPEN','TRIGGERED','PARTIALLY_FILLED') AND expires_ms>?",[String(this.clock())]);
   if(pending.some(p=>basket.includes(p.instrument)))throw Error('Invalid operation: cancel pending orders for selected instruments before arming');
   const [[risk]]=await c.execute("SELECT account_id FROM paper_risk_limits WHERE account_id='owner'");
   const [[loss]]=await c.execute("SELECT account_id FROM paper_daily_loss_limits WHERE account_id='owner'");
   if(!risk||!loss)throw Error('Invalid operation: complete paper risk limits including daily realized loss required');
   for(const assignment of [...assignments].sort((a,b)=>a.strategyId.localeCompare(b.strategyId)||a.version-b.version)){
    const [[s]]=await c.execute("SELECT l.current_version,l.archived,r.state,r.config FROM strategy_library l JOIN strategy_revisions r ON r.strategy_id=l.id AND r.version=? WHERE l.id=? FOR UPDATE",[assignment.version,assignment.strategyId]);
    if(!s||s.archived||Number(s.current_version)!==assignment.version||s.state!=='PUBLISHED_PAPER')throw Error('Invalid operation: current published strategy required for each instrument');
    validateStrategy(typeof s.config==='string'?JSON.parse(s.config):s.config);
   }
   // Validate published parameters before arming. Fees are recorded on each simulated fill.
   await c.execute('INSERT INTO paper_auto_config(id,generation,strategy_id,version,instrument,enabled,armed_at_ms) VALUES (1,?,?,?,?,TRUE,?) ON DUPLICATE KEY UPDATE generation=?,strategy_id=?,version=?,instrument=?,enabled=TRUE,armed_at_ms=?',[generation,strategyId,version,basket[0],String(this.clock()),generation,strategyId,version,basket[0],String(this.clock())]);
   await c.execute('DELETE FROM paper_auto_instruments WHERE config_id=1');
   for(const [ordinal,a] of assignments.entries()){
    await c.execute('INSERT INTO paper_auto_instruments(config_id,instrument,ordinal) VALUES (1,?,?)',[a.instrument,ordinal]);
    await c.execute('INSERT INTO paper_auto_assignments(config_id,instrument,strategy_id,version) VALUES (1,?,?,?)',[a.instrument,a.strategyId,a.version]);
    const p=a.protection??defaultProtection();await c.execute('INSERT INTO paper_auto_protection(config_id,instrument,stop_loss_bps,target_profit_bps,trailing_stop_bps,cooldown_bars) VALUES (1,?,?,?,?,?)',[a.instrument,p.stopLossBps,p.targetProfitBps,p.trailingStopBps,p.cooldownBars]);
   }
  });
  if(epoch!==this.controlEpoch){await this.pool.execute('UPDATE paper_auto_config SET enabled=FALSE WHERE id=1 AND generation=?',[generation]);throw Error('Invalid operation: paper automation configuration superseded');}
  this.activeGeneration=generation;this.lastError=null;this.lastPoll.clear();this.cursor=0;
  return this.status();
 }
 async disarm(){this.controlEpoch++;this.activeGeneration=null;await this.pool.execute('UPDATE paper_auto_config SET enabled=FALSE WHERE id=1');return this.status();}
 async list(){const [r]=await this.pool.query('SELECT id,strategy_id,version,instrument,candle_timestamp_ms,decision,state,report,model_id,probability,risk_result,processing_ms FROM paper_auto_decisions ORDER BY created_at DESC,id LIMIT 200');return r.map(x=>({id:x.id,strategyId:x.strategy_id,version:Number(x.version),instrument:x.instrument,candleTimestamp:Number(x.candle_timestamp_ms),decision:x.decision,state:x.state,modelId:x.model_id??null,probability:x.probability==null?null:Number(x.probability),riskResult:x.risk_result??null,processingMs:x.processing_ms==null?null:Number(x.processing_ms),report:typeof x.report==='string'?JSON.parse(x.report):x.report}));}
 async record(id,config,decision,state,report){await this.pool.execute('INSERT IGNORE INTO paper_auto_decisions(id,strategy_id,version,instrument,candle_timestamp_ms,decision,state,report,model_id,probability,risk_result,processing_ms) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)',[id,config.strategy_id,config.version,config.instrument,String(report.candleTimestamp),decision,state,JSON.stringify(report),...decisionColumns(report)]);}
 // The approved Core model's probability for this candle, when it was trained on this instrument's 1-minute series.
 // Recorded with every decision. It changes a decision only for a strategy with a model filter,
 // and then it can only block an entry (no score also blocks it); it never creates an order.
 async modelScore(instrument,candles){
  if(!this.model)return {status:'NOT_CONFIGURED',modelId:null};
  // Shadow scoring for models under paper check; it cannot change this decision.
  await this.model.observe?.(instrument,candles).catch(()=>{});
  let m=null;
  try{
   m=await this.model.load();if(!m)return {status:'NO_MODEL',modelId:null};
   const s=m.metadata.series;
   if(s.provider!=='upstox'||s.instrument!==instrument||s.interval!=='1m')return {status:'OTHER_SERIES',modelId:m.modelId,series:s};
   if(candles.length<21)return {status:'NOT_ENOUGH_CANDLES',modelId:m.modelId};
   const r=this.model.score(m,candles,{provider:'upstox',instrument,interval:'1m'});
   return {status:'SCORED',modelId:r.modelId,rawProbability:r.rawProbability,calibratedProbability:r.calibratedProbability,advisory:true};
  }catch(e){return {status:'ERROR',modelId:m?.modelId??null,error:String(e.message).replace(/^Invalid operation: /,'').slice(0,120)};}
 }
 async protectiveState(config,candles,held){
  return tx(this.pool,async c=>{
   const [[account]]=await c.execute("SELECT halted FROM paper_accounts WHERE id='owner' FOR UPDATE");
   const [[active]]=await c.execute('SELECT generation,enabled FROM paper_auto_config WHERE id=1 FOR UPDATE');
   if(!account||account.halted||!active?.enabled||active.generation!==config.generation||this.activeGeneration!==config.generation)throw Error('Invalid operation: paper protection disarmed');
   const [[position]]=await c.execute("SELECT quantity FROM paper_positions WHERE account_id='owner' AND instrument=?",[config.instrument]);
   if(BigInt(position?.quantity??0)!==held)throw Error('Invalid operation: paper position changed');
   const [[row]]=await c.execute('SELECT * FROM paper_auto_protection WHERE config_id=1 AND instrument=? FOR UPDATE',[config.instrument]);
   const state=protectionDecision({row,held,candles});
   if(row&&state.peakClose!==null)await c.execute('UPDATE paper_auto_protection SET peak_close=? WHERE config_id=1 AND instrument=?',[state.peakClose,config.instrument]);
   return state;
  });
 }
 async tick(){
  if(this.busy||!this.activeGeneration)return;
  const start=this.clock(),minute=Math.floor(start/MIN);
  if(start%MIN<5000)return;
  this.busy=true;
  try{
   const row=await this.row();
   if(!row?.enabled||row.generation!==this.activeGeneration){this.activeGeneration=null;return;}
   const [day]=indiaDayBounds(start);
   if(start<day+557*MIN||start>=day+900*MIN)return;
   const today=this.calendar.day(istDate(start));
   if(today.status!=='TRADING'){this.lastError=today.status==='UNVERIFIED'?today.description+'; sync the Upstox holiday calendar':'NSE closed for regular trading today: '+today.description;return;}
   const keys=validateBasket(row.instruments);
   let instrument=null;
   // One attempt per instrument per minute, serially. Rotate even when a quote is stale.
   for(let j=0;j<keys.length;j++){const i=(this.cursor+j)%keys.length;if(this.lastPoll.get(keys[i])!==minute){instrument=keys[i];this.cursor=(i+1)%keys.length;break;}}
   if(!instrument)return;
   this.lastPoll.set(instrument,minute);
   const assignment=row.assignments.find(a=>a.instrument===instrument);
   const config={...row,instrument,strategy_id:assignment.strategyId,version:assignment.version};
   freshQuote(this.market.snapshot(),instrument,start);
   const context=await this.broker.access('upstox','paperContext',{instrument:config.instrument,date:localDate(start)});
   const dataReady=this.clock();
   const now=this.clock();if(Math.floor(now/MIN)!==minute)throw Error('Invalid operation: intraday request exceeded signal minute');
   const candles=completedCandles(context.candles,context.timing,now,this.calendar);
   if(config.generation!==this.activeGeneration)return;
   const candleTimestamp=candles.at(-1).timestamp;
   if(candleTimestamp+MIN<=Number(config.armed_at_ms))return; // no historical pre-arm signal
   const id=decisionId(config.strategy_id,Number(config.version),config.instrument,candleTimestamp);
   const [[prior]]=await this.pool.execute('SELECT id FROM paper_auto_decisions WHERE id=?',[id]);if(prior)return;
   const strategy=await this.strategies.get(config.strategy_id,Number(config.version));
   if(strategy.archived||strategy.state!=='PUBLISHED_PAPER'||strategy.currentVersion!==Number(config.version)){await this.disarm();this.lastError=strategy.state==='PAUSED'?'Strategy paused; resume it and arm again':'Strategy revision changed; rearm required';return;}
   const account=await this.store.snapshot('owner'),held=BigInt(account.positions.find(p=>p.instrument===config.instrument)?.quantity??0);
   if(account.halted){await this.disarm();return;}
   const protection=await this.protectiveState(config,candles,held);
   if(config.generation!==this.activeGeneration)return;
   const decisionTime=this.clock();if(Math.floor(decisionTime/MIN)!==minute)throw Error('Invalid operation: paper signal expired during preparation');
   const model=await this.modelScore(config.instrument,candles),probability=model.status==='SCORED'?(model.calibratedProbability??model.rawProbability):null;
   const [[{entries}]]=await this.pool.execute("SELECT COUNT(*) AS entries FROM paper_auto_decisions WHERE strategy_id=? AND instrument=? AND decision='BUY' AND state='FILLED' AND candle_timestamp_ms>=?",[config.strategy_id,config.instrument,String(candles[0].timestamp)]);
   const q=freshQuote(this.market.snapshot(),config.instrument,this.clock()),d=decidePaper({strategy:strategy.config,candles,held,quote:q,now:this.clock(),protection,modelProbability:probability,entriesToday:Number(entries)});
   if(this.clock()>=d.expiresAt||config.generation!==this.activeGeneration)return;
   const decided=this.clock(),timing={dataMs:dataReady-start,decisionMs:decided-dataReady,processingMs:decided-start};
   const report={...d,order:undefined,protection,mode:'PAPER',dataSource:'AUTHORIZED_COMPLETED_CANDLES_AND_OBSERVED_LTPC',strategyId:strategy.id,version:strategy.version,modelId:model.modelId,model,risk:riskOutcome({order:d.order}),timing,processingMs:timing.processingMs,feesIncluded:true,executionAllowed:false};
   if(!d.order){await this.record(id,config,d.decision,'RECORDED',report);if(d.decision==='REJECT')await this.event?.('ORDER_REJECTED','Automated paper order rejected: '+d.reason+'.','rejected:'+id).catch(()=>{});this.lastError=null;return;}
   const quote={instrument:config.instrument,price:d.order.price,timestampMs:q.lastTradeAt};
   try{
    const fill=await this.store.execute('owner',{id,instrument:config.instrument,side:d.order.side,quantity:d.order.quantity,feeBps:d.order.feeBps,mode:'PAPER'},quote,{generation:config.generation,strategyId:config.strategy_id,version:Number(config.version),expectedHeld:held,report,check:()=>{
     const current=this.clock();if(this.activeGeneration!==config.generation||current>=d.expiresAt||current-q.lastTradeAt>10000)throw Error('Invalid operation: paper signal expired or disarmed');
     sessionGuard(context.timing,current,this.calendar);const latest=freshQuote(this.market.snapshot(),config.instrument,current);if(latest.lastTradeAt!==q.lastTradeAt||latest.pricePaise!==q.pricePaise)throw Error('Invalid operation: observed trade changed; wait for new signal');
    }});
    if(!fill.replayed)await this.event?.('PAPER_FILL','Automated simulated fill recorded.','paper:'+id);
    this.lastError=null;
   }catch(e){const risk=riskOutcome({order:d.order,error:e,limit:riskLimitFrom(e)});await this.record(id,config,d.decision,'BLOCKED_OR_UNCONFIRMED',{...report,risk,timing:{...timing,executionMs:this.clock()-decided},reason:risk.result==='BLOCKED'?'Blocked by paper risk: '+risk.reason:'Execution blocked or commit not confirmed; inspect paper ledger'});this.lastError='Paper execution blocked or unconfirmed';if(!await recordRiskLimit(this.event,e,istDate(decisionTime)))await this.event?.('ORDER_REJECTED','Automated paper order blocked or unconfirmed; inspect the decision and paper ledger.','rejected:'+id).catch(()=>{});}
  }catch{this.lastError='Waiting for valid authorized data, regular session, and complete candles';}
  finally{this.busy=false;}
 }
 start(){if(this.timer)return;this.timer=setInterval(()=>void this.tick(),5000);this.timer.unref?.();}
 stop(){clearInterval(this.timer);this.timer=null;this.controlEpoch++;this.activeGeneration=null;}
}
