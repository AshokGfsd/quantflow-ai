import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {createPaperPool} from './pool.mjs';
import {migratePaper,verifySchema,migrationNames} from './migrate.mjs';
import {MysqlPaperStore} from './index.mjs';
import {ComplianceStore,DEFAULT_COMPLIANCE} from '../compliance/index.mjs';
import {UpstoxTokenAutomation} from '../broker-adapters/token-request.mjs';
import {seal,unseal} from '../broker-adapters/service.mjs';
const pool=createPaperPool();
const limits={maxOrderValue:100000n,maxPositionQuantity:100n,maxQuoteAgeMs:100};
const now=10000, store=new MysqlPaperStore(pool,{clock:()=>now});
const quote={instrument:'TEST',price:100n,timestampMs:now};
const order=(id='order',quantity=1n,side='BUY')=>({id,instrument:'TEST',side,quantity,mode:'PAPER'});
async function account(cash=10000n){const id=randomUUID();await store.createAccount(id,cash,limits);return id;}
before(async()=>{await migratePaper(pool);await migratePaper(pool);assert.equal((await verifySchema(pool)).appliedMigrations,migrationNames.length);});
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

test('configured simulated fees reconcile partial FIFO disposal and exact durable receipts',async()=>{const id=await account();const buy={...order('fee-buy',3n),feeBps:100};const a=await store.execute(id,buy,quote);assert.equal(a.feePaise,'3');assert.equal(a.cashAfter,'9697');assert.equal((await store.execute(id,buy,quote)).feePaise,'3');await assert.rejects(store.execute(id,{...buy,feeBps:0},quote),/conflict/);await assert.rejects(store.execute(id,buy,{...quote,price:101n}),/conflict/);const b=await store.execute(id,{...order('fee-sell',1n,'SELL'),feeBps:100},{...quote,price:150n});assert.equal(b.feePaise,'2');const book=await store.accounting(id);assert.equal(book.cashPaise,'9845');assert.equal(book.openCostPaise,'202');assert.equal(book.realizedPnlPaise,'47');assert.equal(book.totalFeesPaise,'5');assert.equal((await store.history(id))[0].feePaise,'2');});
test('fee-inclusive cost cannot breach gross portfolio risk limit',async()=>{const id=await account();await store.setRisk(id,{maxDailyOrders:10,maxOpenPositions:3,maxGrossCost:'100',maxDailyBuyValue:'1000'});await assert.rejects(store.execute(id,{...order('fee-cap'),feeBps:1},quote),/gross cost/);assert.equal((await store.snapshot(id)).cash,'10000');});

test('pending limit lifecycle: new observations, concurrent evaluation, partial fill, cancel, fee reconciliation',async()=>{
 const now=Date.parse('2026-12-09T10:00:00+05:30');let t=now;const s=new MysqlPaperStore(pool,{clock:()=>t}),id=await account(),instrument='NSE_EQ|INE002A01018';
 const raw={id:randomUUID(),instrument,side:'BUY',type:'LIMIT',quantity:'5',maxSlice:'2',thresholdPrice:'100',feeBps:100,slippageBps:0,ttlMinutes:30,mode:'PAPER'};
 const feed=()=>({state:'CONNECTED',marketStatus:'NORMAL_OPEN',quotes:[{instrument,pricePaise:'100',lastTradeAt:t-100,receivedAt:t,stale:false}]});
 assert.equal((await s.createPending(id,raw)).state,'OPEN');assert.equal((await s.createPending(id,raw)).id,raw.id);await assert.rejects(s.createPending(id,{...raw,quantity:'6'}),/conflict/);
 assert.equal((await s.evaluatePending(id,raw.id,feed)).fill,null);
 t+=1000;const pair=await Promise.all([s.evaluatePending(id,raw.id,feed),s.evaluatePending(id,raw.id,feed)]);assert.equal(pair.filter(x=>x.fill).length,1);assert.equal((await s.listPending(id))[0].filledQuantity,'2');
 t+=1000;const second=await s.evaluatePending(id,raw.id,feed);assert.equal(second.fill.dataSource,'PENDING_OBSERVED_LTPC');assert.equal(second.order.filledQuantity,'4');assert.equal(second.fill.feePaise,'2');assert.equal((await s.cancelPending(id,raw.id)).state,'CANCELLED');
 t+=1000;assert.equal((await s.evaluatePending(id,raw.id,feed)).fill,null);assert.equal((await s.accounting(id)).openCostPaise,'404');assert.equal((await s.history(id)).length,2);assert.equal((await s.history(id))[0].pendingOrderId,raw.id);
 await assert.rejects(s.execute(id,{...order('pend-forged'),instrument}, {instrument,price:100n,timestampMs:t}),/reserved/);
});
test('pending stop trigger persists, insufficient capital does not mutate progress, halt and expiry are enforced',async()=>{
 let t=Date.parse('2026-12-09T10:00:00+05:30');const s=new MysqlPaperStore(pool,{clock:()=>t}),id=await account(50n),instrument='NSE_EQ|INE002A01018';
 const raw={id:randomUUID(),instrument,side:'BUY',type:'STOP_MARKET',quantity:'1',maxSlice:'1',thresholdPrice:'100',feeBps:0,slippageBps:0,ttlMinutes:1,mode:'PAPER'};
 const feed=()=>({state:'CONNECTED',marketStatus:'NORMAL_OPEN',quotes:[{instrument,pricePaise:'100',lastTradeAt:t-100,receivedAt:t,stale:false}]});
 await s.createPending(id,raw);t+=1000;assert.equal((await s.evaluatePending(id,raw.id,feed)).order.state,'TRIGGERED');t+=1000;await assert.rejects(s.evaluatePending(id,raw.id,feed),/Insufficient virtual funds/);assert.equal((await s.listPending(id))[0].filledQuantity,'0');
 await s.setHalted(id,true);await assert.rejects(s.evaluatePending(id,raw.id,feed),/paused/);t+=60000;assert.equal((await s.listPending(id))[0].state,'EXPIRED');assert.equal((await s.history(id)).length,0);
});

test('portfolio concentration and mark-dependent entry guards persist and fail closed without blocking exits',async()=>{
 const id=await account(),s=new MysqlPaperStore(pool,{clock:()=>now,marketSnapshot:()=>({state:'CONNECTED',quotes:[{instrument:'TEST',pricePaise:'90',lastTradeAt:now,receivedAt:now,stale:false}]})});
 const limits={maxDailyOrders:20,maxOpenPositions:10,maxGrossCost:'10000',maxDailyBuyValue:'10000',maxInstrumentCost:'250',maxOpenUnrealizedLoss:'25'};
 await s.setRisk(id,limits);assert.equal((await s.getRisk(id)).maxInstrumentCost,'250');
 await s.execute(id,order('first',2n),quote);
 await assert.rejects(s.execute(id,order('concentration'),quote),/concentration/);
 await s.setRisk(id,{...limits,maxInstrumentCost:'1000'});await assert.rejects(s.execute(id,order('loss'),quote),/unrealized loss/);
 await assert.rejects(store.execute(id,order('no-marks'),quote),/fresh observed marks/);
 await store.execute(id,order('exit',2n,'SELL'),quote);assert.equal((await s.snapshot(id)).cash,'10000');
 await s.setRisk(id,{...limits,maxOpenUnrealizedLoss:null,maxInstrumentCost:null});assert.equal((await s.getRisk(id)).maxOpenUnrealizedLoss,null);
});
test('daily marked loss limit counts overnight positions from the previous close and fails closed without it',async()=>{
 let t=Date.parse('2026-12-08T10:00:00+05:30'),feed=null;const s=new MysqlPaperStore(pool,{clock:()=>t,marketSnapshot:()=>feed}),id=await account(),q=price=>({instrument:'TEST',price,timestampMs:t});
 const limits={maxDailyOrders:20,maxOpenPositions:10,maxGrossCost:'100000',maxDailyBuyValue:'100000'};
 await s.setRisk(id,limits);await s.execute(id,order('overnight',10n),q(100n));
 t=Date.parse('2026-12-09T10:00:00+05:30');
 await s.setRisk(id,{...limits,maxDailyMarkedLoss:'50'});assert.equal((await s.getRisk(id)).maxDailyMarkedLoss,'50');
 const quote=(ltp,close)=>({state:'CONNECTED',quotes:[{instrument:'TEST',pricePaise:ltp,previousClosePaise:close,lastTradeAt:t,receivedAt:t,stale:false}]});
 feed=quote('97','100');await s.execute(id,order('within-limit'),q(97n));
 feed=quote('94','100');await assert.rejects(s.execute(id,order('over-limit'),q(94n)),/daily marked loss limit reached/);
 feed=quote('94',null);await assert.rejects(s.execute(id,order('no-close'),q(94n)),/needs fresh prices and previous closes for TEST/);
 await s.execute(id,order('exit',11n,'SELL'),q(94n));
 await s.setRisk(id,{...limits,maxDailyMarkedLoss:null});assert.equal((await s.getRisk(id)).maxDailyMarkedLoss,null);
 await s.execute(id,order('after-removal'),q(94n));
});
test('entry controls: risk per trade, order rate, price band and losing-streak circuit breaker block buys only',async()=>{
 let t=Date.parse('2026-12-09T10:00:00+05:30'),feed=null;const s=new MysqlPaperStore(pool,{clock:()=>t,marketSnapshot:()=>feed}),id=await account(100000n),q=price=>({instrument:'TEST',price,timestampMs:t}),next=()=>{t+=61000;};
 const live=ltp=>({state:'CONNECTED',quotes:[{instrument:'TEST',pricePaise:ltp,lastTradeAt:t,receivedAt:t,stale:false}]});
 const limits={maxDailyOrders:100,maxOpenPositions:10,maxGrossCost:'1000000',maxDailyBuyValue:'1000000'};
 await s.setRisk(id,{...limits,maxRiskPerTrade:'500'});assert.equal((await s.getRisk(id)).maxRiskPerTrade,'500');
 await assert.rejects(s.execute(id,order('too-risky',6n),q(100n)),/risk per trade limit reached/);
 await s.execute(id,order('within-risk',5n),q(100n));next();
 await s.setRisk(id,{...limits,maxRiskPerTrade:null,maxOrdersPerMinute:2});
 await s.execute(id,order('rate-1'),q(100n));await s.execute(id,order('rate-2'),q(100n));await assert.rejects(s.execute(id,order('rate-3'),q(100n)),/order rate limit reached/);
 await s.execute(id,order('rate-exit',1n,'SELL'),q(100n));next();
 await s.setRisk(id,{...limits,maxOrdersPerMinute:null,maxPriceDeviationBps:100});
 await assert.rejects(s.execute(id,order('no-quote'),q(100n)),/needs a fresh observed quote/);
 feed=live('100');await assert.rejects(s.execute(id,order('fat-finger'),q(102n)),/price deviation limit reached/);
 await s.execute(id,order('in-band'),q(101n));next();
 await s.setRisk(id,{...limits,maxPriceDeviationBps:null,maxConsecutiveLosses:2});
 for(const [n,price] of [[1,95n],[2,94n]]){await s.execute(id,order('loss-buy-'+n),q(100n));next();await s.execute(id,order('loss-sell-'+n,1n,'SELL'),q(price));next();}
 await assert.rejects(s.execute(id,order('after-streak'),q(100n)),/circuit breaker tripped after 2 consecutive losing trades today/);
 await s.execute(id,order('exit-allowed',1n,'SELL'),q(90n));
 t=Date.parse('2026-12-10T10:00:00+05:30');await s.execute(id,order('next-day'),q(100n));
 await s.setRisk(id,{...limits,maxConsecutiveLosses:null});const r=await s.getRisk(id);assert.deepEqual([r.maxRiskPerTrade,r.maxOrdersPerMinute,r.maxPriceDeviationBps,r.maxConsecutiveLosses],[null,null,null,null]);
});
test('owner entry stop blocks buys only and survives a new store instance',async()=>{
 const id=await account();await store.execute(id,order('before-stop',2n),quote);
 await store.setEntriesStopped(id,true);assert.equal((await new MysqlPaperStore(pool,{clock:()=>now}).snapshot(id)).entriesStopped,true);
 await assert.rejects(store.execute(id,order('during-stop'),quote),/new entries stopped by owner/);
 await store.execute(id,order('exit-during-stop',1n,'SELL'),quote);
 await store.setEntriesStopped(id,false);assert.equal((await store.snapshot(id)).entriesStopped,false);
 await store.execute(id,order('after-resume'),quote);
});
test('account cost model charges statutory fees on paper fills and reconciles',async()=>{
 const id=await account(10000000n),s=new MysqlPaperStore(pool,{clock:()=>now}),q=price=>({instrument:'TEST',price,timestampMs:now});
 const model={kind:'NSE_EQ_STATUTORY',product:'DELIVERY',brokerage:{bps:0,minPaise:2000,maxPaise:2000},dpSellPaise:2000};
 await s.setRisk(id,{maxDailyOrders:20,maxOpenPositions:10,maxGrossCost:'100000000',maxDailyBuyValue:'100000000'});
 assert.deepEqual(await s.setCostModel(id,model),model);
 const buy=await s.execute(id,order('charged-buy',10n),q(10000n));
 assert.deepEqual(buy.charges,{brokerage:'2000',stt:'100',exchange:'4',sebi:'1',stamp:'15',dp:'0',gst:'361',total:'2481'});
 assert.equal(buy.feePaise,'2481');assert.equal(buy.cashAfter,String(10000000n-100000n-2481n));
 const sell=await s.execute(id,order('charged-sell',10n,'SELL'),q(10000n));
 assert.equal(sell.charges.dp,'2000');
 const book=await s.accounting(id);assert.equal(book.totalFeesPaise,String(2481n+BigInt(sell.feePaise)));
 assert.equal((await s.history(id)).find(f=>f.orderId==='charged-buy').charges.total,'2481');
 await assert.rejects(s.execute(id,order('too-small',1n),q(100n)),/charges exceed order value/);
 assert.equal(await s.setCostModel(id,null),null);
 const flat=await s.execute(id,order('flat-buy',1n),q(100n));assert.equal(flat.charges,null);assert.equal(flat.feePaise,'0');
 await assert.rejects(s.setCostModel(id,{kind:'FLAT'}),/Invalid cost model/);
});
test('compliance settings: defaults, optimistic saves, review cleared by changes, static IP gate',async()=>{
 await pool.query('DELETE FROM compliance_settings');
 let t=1_000_000;const fetcher=async()=>new Response('{"ip":"203.0.113.10"}');
 const c=new ComplianceStore({pool,clock:()=>t,fetcher});
 let s=await c.status();assert.equal(s.source,'DEFAULT');assert.equal(s.revision,0);assert.equal(s.reviewed,false);assert.ok(s.gate.length>=2);
 const settings={...structuredClone(DEFAULT_COMPLIANCE),staticIps:{primary:'203.0.113.10',backup:null},maxOrdersPerSecond:2,orderTag:'QF1'};
 await assert.rejects(c.review(0,'REVIEWED_COMPLIANCE_SETTINGS',''),/save the settings first/);
 s=await c.save(settings,0);assert.equal(s.revision,1);assert.equal(s.source,'DATABASE');
 await assert.rejects(c.save(settings,0),/changed elsewhere/);
 await assert.rejects(c.save({...settings,maxOrdersPerSecond:20},1),/1–10/);
 await assert.rejects(c.review(1,'yes',''),/confirmation/);
 s=await c.review(1,'REVIEWED_COMPLIANCE_SETTINGS','Matched broker portal');assert.equal(s.reviewed,true);assert.equal(s.reviewedNote,'Matched broker portal');
 assert.deepEqual(s.gate,['Static IP not checked yet.']);
 s=await c.checkStaticIp();assert.equal(s.staticIp.matches,true);assert.deepEqual(s.gate,[]);
 s=await c.save({...settings,notes:'changed'},1);assert.equal(s.revision,2);assert.equal(s.reviewed,false,'any change clears the review');assert.equal(s.staticIp,null);
 assert.deepEqual((await c.exportFile()).settings.notes,'changed');
 assert.equal(await c.orderTag(),'QF1');
 await c.takeOrderSlot();await c.takeOrderSlot();await assert.rejects(c.takeOrderSlot(),/2 per second/);t+=1000;await c.takeOrderSlot();
});
test('Upstox token request: secret webhook, outstanding request, same app and same user only',async()=>{
 const key=Buffer.alloc(32,7),configId=randomUUID(),apiKey='app-key-1',now0=Date.parse('2026-12-14T08:31:00+05:30');let now=now0;
 await pool.query('DELETE FROM broker_token_automation');await pool.query('DELETE FROM broker_oauth');await pool.query('DELETE FROM broker_connections');
 await pool.execute("INSERT INTO broker_connections (provider,config_id,encrypted_config) VALUES ('upstox',?,?)",[configId,seal({apiKey,apiSecret:'s3cret'},key,'upstox:config:'+configId)]);
 const calls=[],events=[];let profileUser='U123',notifier=null;
 const adapterFactory=()=>({request:async(path,opts)=>{calls.push([path,JSON.parse(opts.body)]);return {status:'success',data:{authorization_expiry:String(now+3600000),notifier_url:notifier}};},read:async(config,token,res)=>{assert.equal(res,'profile');if(token==='bad')throw Error('Broker authorization unavailable');return {userId:profileUser};}});
 const t=new UpstoxTokenAutomation({pool,key,origin:'https://core.example.test',clock:()=>now,adapterFactory,event:async k=>events.push(k),calendar:{isTradingDay:()=>true},isAuthorized:async()=>false});
 await assert.rejects(t.request(),/set up the notifier webhook first/);
 await assert.rejects(t.configure({enabled:true,requestTime:'04:00'}),/05:00 and 14:59/);
 let s=await t.configure({enabled:true,requestTime:'08:30'});
 const secret=s.notifierUrl.split('/').at(-1);assert.match(s.notifierUrl,/^https:\/\/core\.example\.test\/api\/brokers\/upstox\/token-webhook\/[a-f0-9]{64}$/);
 const payload={client_id:apiKey,user_id:'U123',access_token:'tok-1',token_type:'Bearer',expires_at:String(now+3600000),issued_at:String(now),message_type:'access_token'};
 await assert.rejects(t.acceptWebhook(secret,payload),/no outstanding token request/);
 notifier=s.notifierUrl;await t.tick();
 assert.deepEqual(calls,[['/v3/login/auth/token/request/app-key-1',{client_secret:'s3cret'}]]);assert.deepEqual(events,['BROKER_TOKEN_REQUESTED']);
 s=await t.status();assert.equal(s.pending,true);assert.match(s.lastResult,/approve it/);
 await t.tick();assert.equal(calls.length,1,'one scheduled request per day');
 await assert.rejects(t.acceptWebhook('0'.repeat(64),payload),/Invalid webhook/);
 await assert.rejects(t.acceptWebhook(secret,{...payload,client_id:'other-app'}),/different app/);
 await assert.rejects(t.acceptWebhook(secret,{...payload,message_type:'order_update'}),/Invalid token payload/);
 await assert.rejects(t.acceptWebhook(secret,{...payload,access_token:'bad'}),/authorization unavailable/);
 profileUser='SOMEONE_ELSE';await assert.rejects(t.acceptWebhook(secret,payload),/different Upstox user/);profileUser='U123';
 await t.acceptWebhook(secret,payload);
 const [[row]]=await pool.execute("SELECT * FROM broker_connections WHERE provider='upstox'");
 assert.equal(unseal(row.encrypted_token,key,'upstox:token:'+configId),'tok-1');assert.equal(Number(row.token_expiry_ms),now+3600000);
 assert.ok(events.includes('BROKER_AUTHORIZED'));
 s=await t.status();assert.equal(s.pending,false);assert.equal(s.userId,'U123');
 await assert.rejects(t.acceptWebhook(secret,payload),/no outstanding token request/,'a delivered request cannot be replayed');
 await t.request();profileUser='U999';await assert.rejects(t.acceptWebhook(secret,{...payload,user_id:'U999'}),/different Upstox user/,'a later token must be for the same user');
 const rotated=await t.configure({enabled:false,requestTime:'08:45',rotate:true});assert.notEqual(rotated.notifierUrl,s.notifierUrl);assert.equal(rotated.pending,false);
});

