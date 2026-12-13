import {compileStrategy} from './index.mjs';
import {validateRiskLimits,checkEntryRisk,indiaDayBounds} from '../decision-engine/risk.mjs';
import {equityCharges,validateCostModel,emptyCharges,addCharges,chargesView,costModelAssumption} from '../paper-engine/charges.mjs';
const fail=m=>{throw Error(m);};
const exact=(v,keys)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const ceil=(v,d)=>(v+d-1n)/d;
export function portfolioBacktest({series,initialCapital,limits,costModel=null}){
 if(!Number.isSafeInteger(initialCapital)||initialCapital<1||initialCapital>1e12)fail('Invalid initial capital');
 const model=costModel===null?null:validateCostModel(costModel),charges=emptyCharges();
 if(!Array.isArray(series)||series.length<2||series.length>5)fail('Invalid portfolio series count');
 const risk=validateRiskLimits(limits),seen=new Set();let total=0;
 const books=series.map(s=>{
  if(!exact(s,['instrument','strategy','candles','protection'])||typeof s.instrument!=='string'||!/^[A-Za-z0-9_.:|-]{1,128}$/.test(s.instrument)||seen.has(s.instrument)||!Array.isArray(s.candles))fail('Invalid portfolio series');
  seen.add(s.instrument);total+=s.candles.length;if(total>5000)fail('Invalid portfolio candle count: maximum 5000 total');
  if(!exact(s.protection,['stopLossBps','targetProfitBps','trailingStopBps','cooldownBars'])||!['stopLossBps','targetProfitBps','trailingStopBps'].every(k=>s.protection[k]===null||Number.isInteger(s.protection[k])&&s.protection[k]>=1&&s.protection[k]<=10000)||!Number.isInteger(s.protection.cooldownBars)||s.protection.cooldownBars<0||s.protection.cooldownBars>500)fail('Invalid portfolio protection');
  const compiled=compileStrategy(s.strategy,s.candles);
  return {instrument:s.instrument,candles:s.candles,protection:s.protection,...compiled,held:0n,cost:0n,entryPrice:0n,peakClose:0n,lastExit:-10000,realized:0n,fees:0n,pending:null};
 }).sort((a,b)=>a.instrument<b.instrument?-1:a.instrument>b.instrument?1:0);
 const n=books[0].candles.length;
 if(books.some(b=>b.candles.length!==n||b.candles.some((c,i)=>c.timestamp!==books[0].candles[i].timestamp)))fail('Invalid portfolio timeline: all series require identical timestamps');
 let cash=BigInt(initialCapital),peak=cash,drawdown=0,day=null,dailyOrders=0,dailyBuyValue=0n;
 const trades=[],rejections=[],equity=[];
 for(let i=0;i<n;i++){
  const ts=books[0].candles[i].timestamp,[date]=indiaDayBounds(ts);
  if(date!==day){day=date;dailyOrders=0;dailyBuyValue=0n;}
  // Execute prior-close signals at next open. Exit before entry; lexical priority is explicit.
  for(const side of ['SELL','BUY'])for(const b of books){
   if(b.pending?.side!==side)continue;
   const signal=b.pending;b.pending=null;
   const buy=side==='BUY',qty=buy?BigInt(b.strategy.quantity):b.held,open=BigInt(b.candles[i].open),slip=BigInt(b.strategy.slippageBps);
   const price=buy?ceil(open*(10000n+slip),10000n):open*(10000n-slip)/10000n;
   const value=qty*price,breakdown=model&&value>0n?equityCharges({side,valuePaise:value,model}):null,fee=breakdown?breakdown.total:ceil(value*BigInt(b.strategy.feeBps),10000n);
   let reason=null;
   if(qty<=0n||price<=0n||qty>BigInt(b.candles[i-1].volume))reason='Price, quantity or prior-bar volume constraint';
   else if(buy&&(value>BigInt(b.strategy.maxOrderValue)||cash<value+fee))reason='Capital or per-order cap';
   else if(buy){try{checkEntryRisk({limits:risk,side,orderValue:value,held:b.held,openPositions:books.filter(x=>x.held>0n).length,grossCost:books.reduce((a,x)=>a+x.cost,0n)+fee,dailyOrders,dailyBuyValue});}catch(e){reason=e.message;}}
   if(reason){rejections.push({instrument:b.instrument,timestamp:ts,side,reason});continue;}
   if(buy){cash-=value+fee;b.held=qty;b.cost=value+fee;b.entryPrice=price;b.peakClose=price;dailyBuyValue+=value;}
   else{cash+=value-fee;b.realized+=value-fee-b.cost;b.held=0n;b.cost=0n;b.lastExit=i;}
   dailyOrders++;b.fees+=fee;if(breakdown)addCharges(charges,breakdown);
   trades.push({instrument:b.instrument,side,timestamp:ts,signalTimestamp:books[0].candles[i-1].timestamp,reason:signal.reason,quantity:String(qty),price:String(price),fee:String(fee),...(breakdown?{charges:chargesView(breakdown)}:{}),cashAfter:String(cash)});
  }
  const value=cash+books.reduce((a,b)=>a+b.held*BigInt(b.candles[i].close),0n);
  if(value>peak)peak=value;drawdown=Math.max(drawdown,Number(peak-value)/Number(peak));equity.push({timestamp:ts,value:String(value)});
  if(i===n-1)continue;
  for(const b of books){
   const close=BigInt(b.candles[i].close),p=b.protection;
   if(b.held>0n){
    if(close>b.peakClose)b.peakClose=close;
    let reason=null;
    if(p.stopLossBps!==null&&close*10000n<=b.entryPrice*(10000n-BigInt(p.stopLossBps)))reason='CLOSE_STOP_LOSS';
    else if(p.trailingStopBps!==null&&close*10000n<=b.peakClose*(10000n-BigInt(p.trailingStopBps)))reason='CLOSE_TRAILING_STOP';
    else if(p.targetProfitBps!==null&&close*10000n>=b.entryPrice*(10000n+BigInt(p.targetProfitBps)))reason='CLOSE_TARGET';
    else if(b.exit(i))reason='STRATEGY_EXIT';
    if(reason)b.pending={side:'SELL',reason};
   }else if(i>b.lastExit+p.cooldownBars&&b.entry(i)&&!b.exit(i))b.pending={side:'BUY',reason:'STRATEGY_ENTRY'};
  }
 }
 const final=BigInt(equity.at(-1).value);
 const positions=books.map(b=>({instrument:b.instrument,quantity:String(b.held),openCostPaise:String(b.cost),marketValuePaise:String(b.held*BigInt(b.candles.at(-1).close)),realizedPnlPaise:String(b.realized),unrealizedPnlPaise:String(b.held*BigInt(b.candles.at(-1).close)-b.cost),feesPaise:String(b.fees)}));
 return {mode:'HISTORICAL_RESEARCH',executionAllowed:false,initialCapital:String(initialCapital),finalEquity:String(final),cash:String(cash),netPnl:String(final-BigInt(initialCapital)),realizedPnl:String(books.reduce((a,b)=>a+b.realized,0n)),fees:String(books.reduce((a,b)=>a+b.fees,0n)),maxDrawdown:drawdown,equity,trades,rejections,positions,costModel:model,...(model?{charges:chargesView(charges)}:{}),assumptions:'Shared cash; exact aligned supplied candles; previous-close signals execute at next open, exits first then lexical instrument priority; prior-bar volume bound; configured slippage. Stop, target and trailing rules are close-confirmed, not intrabar orders. No forced liquidation or liquidity guarantee. '+(model?costModelAssumption(model,books[0].candles[0]?.timestamp)+' Strategy feeBps values are not used.':'Flat feeBps per fill; no statutory charge schedule.')};
}
