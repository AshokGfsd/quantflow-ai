import {regimeReport,regimeSeries,TRENDS,VOLATILITIES} from './regime.mjs';
import {validateOperand,indicatorSeries} from './indicators.mjs';
import {validateAssumptions,halfSpreadBps,benchmarkReturn} from './assumptions.mjs';
import {validateProfile,timeframeMinutes,aggregateCandles,candleSpacing,entryQuantity,windowBlock,istDay} from './profile.mjs';
import {reportMetrics} from './metrics.mjs';
import {actionWarnings} from './corporate-actions.mjs';
import {equityCharges,validateCostModel,emptyCharges,addCharges,chargesView,costModelAssumption} from '../paper-engine/charges.mjs';
// Deterministic, long-only research engine. Prices and balances are integer paise.
const int = (x, min, max) => Number.isSafeInteger(x) && x >= min && x <= max;
function fail(message) { throw new Error(message); }
function object(x, keys) {
  if (!x || typeof x !== 'object' || Array.isArray(x) || Object.keys(x).some(k => !keys.includes(k))) fail('Invalid schema');
}
// Optional entry filters. They can only stop an entry, never create one, and never delay an exit.
export function validateFilters(f) {
  object(f, ['regime','liquidity','model']);
  if (!Object.keys(f).length) fail('Invalid filters: add at least one or remove filters');
  const list = (v, allowed) => Array.isArray(v) && v.length >= 1 && v.length <= allowed.length && new Set(v).size === v.length && v.every(x => allowed.includes(x));
  if (f.regime !== undefined) {
    object(f.regime, ['trends','volatilities']);
    if (!Object.keys(f.regime).length || (f.regime.trends !== undefined && !list(f.regime.trends, TRENDS)) || (f.regime.volatilities !== undefined && !list(f.regime.volatilities, VOLATILITIES))) fail('Invalid regime filter');
  }
  if (f.liquidity !== undefined) {
    object(f.liquidity, ['period','minAverageVolume']);
    if (!int(f.liquidity.period,2,500) || !int(f.liquidity.minAverageVolume,1,1e12)) fail('Invalid liquidity filter');
  }
  if (f.model !== undefined) {
    object(f.model, ['minProbability']);
    if (typeof f.model.minProbability !== 'number' || !(f.model.minProbability >= 0.5 && f.model.minProbability <= 0.99)) fail('Invalid model filter: minimum probability 0.50–0.99');
  }
}
export function validateStrategy(s) {
  object(s, ['entry','exit','quantity','maxOrderValue','feeBps','slippageBps','filters','profile']);
  if (s.filters !== undefined) validateFilters(s.filters);
  if (s.profile !== undefined) validateProfile(s.profile);
  let nodes = 0;
  function condition(c, depth = 0) {
    if (++nodes > 64 || depth > 5) fail('Strategy too complex');
    object(c, ['all','any','left','op','right']);
    if ('all' in c || 'any' in c) {
      const k = 'all' in c ? 'all' : 'any';
      if (Object.keys(c).length !== 1 || !Array.isArray(c[k]) || !c[k].length || c[k].length > 16) fail('Invalid condition group');
      c[k].forEach(n => condition(n, depth+1)); return;
    }
    if (!['gt','lt','gte','lte','crossAbove','crossBelow'].includes(c.op)) fail('Invalid operator');
    for (const v of [c.left,c.right]) validateOperand(v);
  }
  condition(s.entry); condition(s.exit);
  if (!int(s.quantity,1,1000000) || !int(s.maxOrderValue,1,1e12) || !int(s.feeBps,0,1000) || !int(s.slippageBps,0,1000)) fail('Invalid risk or cost settings');
  return structuredClone(s);
}
export function validateCandles(rows) {
  if (!Array.isArray(rows) || rows.length < 2 || rows.length > 100000) fail('Invalid candle count');
  let last = -1;
  for (const c of rows) {
    object(c,['timestamp','open','high','low','close','volume']);
    if (!int(c.timestamp,0,253402282000000) || c.timestamp <= last || !['open','high','low','close'].every(k=>int(c[k],1,1e9)) || !int(c.volume,0,Number.MAX_SAFE_INTEGER) || c.low > Math.min(c.open,c.close) || c.high < Math.max(c.open,c.close)) fail('Invalid candle');
    last = c.timestamp;
  }
}
// modelProbability(i): the approved model's probability for candle i, or null when it was not scored.
export function compileStrategy(raw, rows, {modelProbability = () => null} = {}) {
  const s = validateStrategy(raw); validateCandles(rows);
  const cache=new Map();
  function series(v) {
    const key=JSON.stringify(Object.entries(v).sort(([a],[b])=>a.localeCompare(b)));
    if(!cache.has(key))cache.set(key,indicatorSeries(v,rows));
    return cache.get(key);
  }
  function predicate(c) {
    if(c.all||c.any){const children=(c.all||c.any).map(predicate);return i=>c.all?children.every(f=>f(i)):children.some(f=>f(i));}
    const a=series(c.left), b=series(c.right);
    return i=>{
      if(i<0||a[i]==null||b[i]==null)return false;
      switch(c.op){case 'gt':return a[i]>b[i];case 'lt':return a[i]<b[i];case 'gte':return a[i]>=b[i];case 'lte':return a[i]<=b[i];case 'crossAbove':return i>0&&a[i-1]!=null&&b[i-1]!=null&&a[i-1]<=b[i-1]&&a[i]>b[i];case 'crossBelow':return i>0&&a[i-1]!=null&&b[i-1]!=null&&a[i-1]>=b[i-1]&&a[i]<b[i];}
    };
  }
  const f=s.filters??{}, regimes=f.regime?regimeSeries(rows):null, volume=f.liquidity?indicatorSeries({kind:'volumeSma',period:f.liquidity.period},rows):null;
  // Every reason an entry at candle i is filtered out; empty when it may proceed.
  function blocked(i) {
    const out=[],outside=windowBlock(s,rows[i].timestamp);
    if(outside)out.push(outside);
    if(f.regime){const r=regimes[i];
      if(!r)out.push('regime not known yet');
      else{if(f.regime.trends&&!f.regime.trends.includes(r.trend))out.push('regime '+r.trend+' not allowed');
        if(f.regime.volatilities&&(!r.volatility||!f.regime.volatilities.includes(r.volatility)))out.push('volatility '+(r.volatility??'not known yet')+' not allowed');}}
    if(f.liquidity&&!(volume[i]>=f.liquidity.minAverageVolume))out.push(volume[i]==null?'average volume not known yet':'average volume '+Math.round(volume[i])+' below '+f.liquidity.minAverageVolume);
    if(f.model){const p=modelProbability(i);if(typeof p!=='number'||!Number.isFinite(p))out.push('model probability not available');else if(p<f.model.minProbability)out.push('model probability '+p.toFixed(3)+' below '+f.model.minProbability);}
    return out;
  }
  const rawEntry=predicate(s.entry);
  return {strategy:s,entry:i=>rawEntry(i)&&blocked(i).length===0,rawEntry,blocked,exit:predicate(s.exit)};
}
const ceilDiv=(a,b)=>(a+b-1n)/b;
// Event-driven replay on completed candles. A signal on candle i is acted on at the open of
// candle i+1+latency; nothing fills on the candle that produced its signal.
export function backtest(raw, input, initialCapital, costModel = null, {modelProbability = null, assumptions: rawAssumptions = {}, benchmark = null} = {}) {
  if (!int(initialCapital,1,1e12)) fail('Invalid initial capital');
  validateCandles(input);
  const a=validateAssumptions(rawAssumptions);
  // A strategy with a longer timeframe can be tested on 1-minute candles: they are grouped first.
  const minutes=timeframeMinutes(validateStrategy(raw)), spacing=candleSpacing(input), warnings=[];
  let rows=input, aggregatedFrom=null;
  if(minutes>1&&spacing===1){rows=aggregateCandles(input,minutes);aggregatedFrom='1m';validateCandles(rows);}
  else if(spacing!==null&&spacing!==minutes)warnings.push(`Candles are ${spacing} minutes apart but the strategy timeframe is ${minutes} minutes; results use the candles as given.`);
  warnings.push(...actionWarnings(input));
  if(benchmark!==null)validateCandles(benchmark);
  const model=costModel===null?null:validateCostModel(costModel);
  const {strategy:s,entry,rawEntry,blocked,exit}=compileStrategy(raw,rows,modelProbability?{modelProbability}:{});
  const filtered=[],entriesByDay=new Map(),cap=s.profile?.maxTradesPerDay??null;
  const charges=emptyCharges(), slip=BigInt(s.slippageBps);
  let cash=BigInt(initialCapital), held=0n, cost=0n, order=null, peak=cash, drawdown=0, wins=0, losses=0, positionCost=0n, roundTrip=0n, realized=0n, spreadPaid=0n, partialFills=0, protectiveExits=0;
  const trades=[],equity=[],rejections=[];
  const feeFor=(side,value)=>{const breakdown=model&&value>0n?equityCharges({side,valuePaise:value,model}):null;return {breakdown,fee:breakdown?breakdown.total:ceilDiv(value*BigInt(s.feeBps),10000n)};};
  function fill(side,i,qty,price,reason,signalTimestamp,base){
    const value=price*qty,{breakdown,fee}=feeFor(side,value);
    if(side==='BUY'){if(value>BigInt(s.maxOrderValue)||cash<value+fee)return false;cash-=value+fee;held+=qty;positionCost+=value+fee;}
    else{const share=held===qty?positionCost:positionCost*qty/held,pnl=value-fee-share;cash+=value-fee;held-=qty;positionCost-=share;realized+=pnl;roundTrip+=pnl;
      if(held===0n){if(roundTrip>0n)wins++;if(roundTrip<0n)losses++;roundTrip=0n;}}
    spreadPaid+=(price>base?price-base:base-price)*qty;
    cost+=fee;if(breakdown)addCharges(charges,breakdown);
    trades.push({side,timestamp:rows[i].timestamp,signalTimestamp,quantity:String(qty),price:String(price),fee:String(fee),...(reason?{reason}:{}),...(breakdown?{charges:chargesView(breakdown)}:{})});
    return true;
  }
  const priced=(side,base,i)=>{const extra=slip+BigInt(halfSpreadBps(a,rows,i));return side==='BUY'?ceilDiv(base*(10000n+extra),10000n):base*(10000n-extra)/10000n;};
  for(let i=0;i<rows.length;i++) {
    const c=rows[i];
    let enteredHere=false;
    // 1. Work the open order at this candle's open.
    if(order&&i>=order.from) {
      const price=priced(order.side,BigInt(c.open),i);
      if(order.remaining===null)order.remaining=order.total=order.side==='BUY'?entryQuantity(s,price):held;
      const cap=a.participation===null?BigInt(rows[i-1].volume):BigInt(Math.floor(rows[i-1].volume*a.participation));
      let qty=order.remaining<cap?order.remaining:cap;
      if(a.participation===null&&order.remaining>cap)qty=0n;
      if(order.side==='SELL'&&qty>held)qty=held;
      if(price<=0n||order.remaining<=0n){rejections.push({timestamp:c.timestamp,side:order.side,reason:'Position value is below the price of one share'});order=null;}
      else if(qty>0n){
        if(fill(order.side,i,qty,price,order.remaining>qty||order.filled>0n?'PARTIAL':null,order.signalTimestamp,BigInt(c.open))){
          if(order.remaining>qty||order.filled>0n)partialFills++;
          order.remaining-=qty;order.filled+=qty;enteredHere=order.side==='BUY';
          if(order.remaining===0n)order=null;
        } else {rejections.push({timestamp:c.timestamp,side:order.side,reason:'Capital, order value, price or volume constraint'});order=null;}
      }
      if(order&&i>=order.until){
        rejections.push({timestamp:c.timestamp,side:order.side,reason:a.participation===null?'Order larger than the previous candle volume':`Filled ${order.filled} of ${order.total}; the rest expired after ${a.maxFillCandles} candle(s)`});
        order=null;
      }
    }
    // 2. Stop loss and target inside the candle. When both are touched the stop is assumed first,
    // and on the entry candle only the stop counts (the order of moves after the open is unknown).
    if(a.protection&&held>0n&&!(order&&order.side==='SELL')) {
      const average=Number(positionCost)/Number(held),stop=a.protection.stopLossBps?average*(1-a.protection.stopLossBps/10000):null,target=a.protection.targetProfitBps?average*(1+a.protection.targetProfitBps/10000):null;
      const stopHit=stop!==null&&c.low<=stop,targetHit=!enteredHere&&target!==null&&c.high>=target;
      if(stopHit||targetHit){
        const level=stopHit?(enteredHere?Math.floor(stop):Math.floor(Math.min(c.open,stop))):Math.floor(target),base=BigInt(Math.max(1,level));
        if(order?.side==='BUY')order=null;
        fill('SELL',i,held,priced('SELL',base,i),stopHit?'STOP_LOSS':'TARGET',c.timestamp,base);protectiveExits++;
      }
    }
    const mark=cash+held*BigInt(c.close); if(mark>peak)peak=mark;
    drawdown=Math.max(drawdown,Number(peak-mark)/Number(peak));
    equity.push({timestamp:c.timestamp,value:String(mark)});
    // 3. Signals at the close.
    if(i<rows.length-1) {
      const from=i+1+a.latencyCandles,until=from+a.maxFillCandles-1;
      if(held>0n&&exit(i)){if(!order||order.side==='BUY')order={side:'SELL',remaining:null,total:null,filled:0n,from,until,signalTimestamp:c.timestamp};continue;}
      if(order)continue;
      const wants=held===0n&&entry(i),day=istDay(c.timestamp);
      if(wants&&cap!==null&&(entriesByDay.get(day)??0)>=cap)filtered.push({timestamp:c.timestamp,reasons:[`maximum ${cap} entries per day reached`]});
      else if(wants){entriesByDay.set(day,(entriesByDay.get(day)??0)+1);order={side:'BUY',remaining:null,total:null,filled:0n,from,until,signalTimestamp:c.timestamp};}
      else if(held===0n&&(s.filters||s.profile?.entryWindow)&&rawEntry(i))filtered.push({timestamp:c.timestamp,reasons:blocked(i)});
    }
  }
  if(order)rejections.push({timestamp:rows.at(-1).timestamp,side:order.side,reason:'Order still open when the data ended'});
  const final=BigInt(equity.at(-1).value);
  const spreadText=a.spread.mode==='FIXED'?`a ${a.spread.bps} bps spread (half per side)`:a.spread.mode==='HIGH_LOW_ESTIMATE'?'a spread estimated from the previous two candles\' highs and lows (Corwin–Schultz), half per side':'no spread';
  const fillText=a.participation===null?'whole orders only when no larger than the previous candle\'s volume':`partial fills of up to ${a.participation*100}% of the previous candle\'s volume, for up to ${a.maxFillCandles} candle(s)`;
  const result={initialCapital:String(initialCapital),finalEquity:String(final),netPnl:String(final-BigInt(initialCapital)),realizedPnl:String(realized),cash:String(cash),openQuantity:String(held),fees:String(cost),maxDrawdown:drawdown,wins,losses,trades,equity,rejections,costModel:model,...(model?{charges:chargesView(charges)}:{}),
    execution:{...a,spreadAndSlippagePaise:String(spreadPaid),partialFills,protectiveExits},
    assumptions:`Research only; fills at the open of the candle ${a.latencyCandles?`${1+a.latencyCandles} candles`:'right'} after the signal, with slippage and ${spreadText}; ${fillText}; ${a.protection?'stop loss and target checked inside each candle, stop first when both are touched, only the stop on the entry candle, stop fills at the lower of the open and the stop; ':''}no forced final liquidation. `+(model?costModelAssumption(model,rows[0].timestamp)+' The strategy feeBps is not used.':'Flat feeBps per fill; no statutory charge schedule.')};
  const filters=(s.filters||s.profile)?{settings:s.filters??null,blockedEntries:filtered.length,examples:filtered.slice(0,20),...(s.filters?.model&&!modelProbability?{model:'NOT_EVALUATED: no model scores for these candles, so every entry the model filter gates is blocked'}:{})}:null;
  const metrics=reportMetrics(result,rows);
  const bench=benchmark?benchmarkReturn(benchmark,rows):null;
  return {...result,...(filters?{filters}:{}),...(s.profile?{profile:{...s.profile,aggregatedFrom,candles:rows.length}}:{}),...(warnings.length?{warnings}:{}),metrics,
    ...(bench?{benchmark:{...bench,strategyReturn:metrics.totalReturn,excessReturn:metrics.totalReturn-bench.return}}:{}),regimes:regimeReport(rows,trades)};
}
