import {regimeReport} from './regime.mjs';
import {validateOperand,indicatorSeries} from './indicators.mjs';
import {reportMetrics} from './metrics.mjs';
import {equityCharges,validateCostModel,emptyCharges,addCharges,chargesView,costModelAssumption} from '../paper-engine/charges.mjs';
// Deterministic, long-only research engine. Prices and balances are integer paise.
const int = (x, min, max) => Number.isSafeInteger(x) && x >= min && x <= max;
function fail(message) { throw new Error(message); }
function object(x, keys) {
  if (!x || typeof x !== 'object' || Array.isArray(x) || Object.keys(x).some(k => !keys.includes(k))) fail('Invalid schema');
}
export function validateStrategy(s) {
  object(s, ['entry','exit','quantity','maxOrderValue','feeBps','slippageBps']);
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
export function compileStrategy(raw, rows) {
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
  return {strategy:s,entry:predicate(s.entry),exit:predicate(s.exit)};
}
const ceilDiv=(a,b)=>(a+b-1n)/b;
export function backtest(raw, rows, initialCapital, costModel = null) {
  if (!int(initialCapital,1,1e12)) fail('Invalid initial capital');
  const model=costModel===null?null:validateCostModel(costModel);
  const {strategy:s,entry,exit}=compileStrategy(raw,rows);
  const charges=emptyCharges();
  let cash=BigInt(initialCapital), held=0n, cost=0n, pending=null, peak=cash, drawdown=0, wins=0, losses=0, entryCost=0n, realized=0n;
  const trades=[],equity=[],rejections=[];
  for(let i=0;i<rows.length;i++) {
    const c=rows[i];
    if(pending) {
      const buy=pending==='BUY', qty=buy?BigInt(s.quantity):held;
      const p=BigInt(c.open), slip=BigInt(s.slippageBps), price=buy?ceilDiv(p*(10000n+slip),10000n):p*(10000n-slip)/10000n;
      const value=price*qty, breakdown=model&&price>0n&&qty>0n?equityCharges({side:pending,valuePaise:value,model}):null, fee=breakdown?breakdown.total:ceilDiv(value*BigInt(s.feeBps),10000n);
      if(price>0n&&qty>0n&&(!buy|| (value<=BigInt(s.maxOrderValue)&&cash>=value+fee))&&qty<=BigInt(rows[i-1].volume)) {
        if(buy){cash-=value+fee;held=qty;entryCost=value+fee;}
        else {cash+=value-fee;held=0n;const pnl=value-fee-entryCost;realized+=pnl;if(pnl>0n)wins++;if(pnl<0n)losses++;}
        cost+=fee;if(breakdown)addCharges(charges,breakdown);trades.push({side:pending,timestamp:c.timestamp,signalTimestamp:rows[i-1].timestamp,quantity:String(qty),price:String(price),fee:String(fee),...(breakdown?{charges:chargesView(breakdown)}:{})});
      } else rejections.push({timestamp:c.timestamp,side:pending,reason:'Capital, order value, price or volume constraint'});
      pending=null;
    }
    const mark=cash+held*BigInt(c.close); if(mark>peak)peak=mark;
    drawdown=Math.max(drawdown,Number(peak-mark)/Number(peak));
    equity.push({timestamp:c.timestamp,value:String(mark)});
    if(i<rows.length-1) pending=held>0n?(exit(i)?'SELL':null):(entry(i)?'BUY':null);
  }
  const final=BigInt(equity.at(-1).value);
  const result={initialCapital:String(initialCapital),finalEquity:String(final),netPnl:String(final-BigInt(initialCapital)),realizedPnl:String(realized),cash:String(cash),openQuantity:String(held),fees:String(cost),maxDrawdown:drawdown,wins,losses,trades,equity,rejections,costModel:model,...(model?{charges:chargesView(charges)}:{}),assumptions:'Research only; next-bar open with slippage; no forced final liquidation; prior-bar volume cap is not an execution guarantee. '+(model?costModelAssumption(model,rows[0].timestamp)+' The strategy feeBps is not used.':'Flat feeBps per fill; no statutory charge schedule.')};
  return {...result,metrics:reportMetrics(result,rows),regimes:regimeReport(rows,trades)};
}
