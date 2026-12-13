import {adxSeries} from './regime.mjs';
import {rangemapSignals} from './rangemap.mjs';
// Causal technical indicator series. All prices in paise; warm-up is null.
export const PERIOD_KINDS=['sma','ema','rsi','atr','volumeSma','highestHigh','lowestLow','momentum','bollingerUpper','bollingerLower','supertrend','macd','macdSignal','macdHistogram','adx','plusDi','minusDi'];
export const RAW_KINDS=['close','open','high','low','volume','vwap'];
export const MACD_KINDS=['macd','macdSignal','macdHistogram'];
// Opening range of the regular NSE session (09:15 IST): high or low of the first `minutes`,
// defined only once the range has closed, so a candle never sees its own future.
export const RANGE_KINDS=['openingRangeHigh','openingRangeLow'];
// RangeMap signals (rangemap.mjs): 1 on the candle that confirms a breakout retest in that direction, else 0.
export const RANGEMAP_KINDS=['rangemapLong','rangemapShort'];
export const SESSION_OPEN_MINUTE=555;
const IST_MS=19800000,DAY_MS=86400000,MIN_MS=60000;
export const istMinute=ts=>Math.floor(((ts+IST_MS)%DAY_MS)/MIN_MS);
export function validateOperand(v){
 if(!v||typeof v!=='object'||Array.isArray(v))throw Error('Invalid operand');
 const exact=keys=>Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
 const integer=(x,min,max)=>Number.isSafeInteger(x)&&x>=min&&x<=max;
 if(v.kind==='constant'){if(!exact(['kind','value'])||!Number.isFinite(v.value)||Math.abs(v.value)>1e12)throw Error('Invalid constant');return;}
 if(RAW_KINDS.includes(v.kind)){if(!exact(['kind']))throw Error('Invalid operand');return;}
 if(v.kind==='minuteOfDay'){if(!exact(['kind']))throw Error('Invalid operand');return;}
 if(RANGEMAP_KINDS.includes(v.kind)){if(!exact(['kind','minutes'])||!integer(v.minutes,5,120))throw Error('Invalid RangeMap: opening range 5 to 120 minutes');return;}
 if(RANGE_KINDS.includes(v.kind)){if(!exact(['kind','minutes'])||!integer(v.minutes,5,120))throw Error('Invalid opening range: 5 to 120 minutes');return;}
 if(MACD_KINDS.includes(v.kind)){if(!exact(['kind','fast','slow','signal'])||!integer(v.fast,2,499)||!integer(v.slow,v.fast+1,500)||!integer(v.signal,2,500))throw Error('Invalid MACD parameters');return;}
 if(['bollingerUpper','bollingerLower','supertrend'].includes(v.kind)){if(!exact(['kind','period','multiplier'])||!integer(v.period,2,500)||typeof v.multiplier!=='number'||!Number.isFinite(v.multiplier)||v.multiplier<.1||v.multiplier>10)throw Error('Invalid indicator parameters');return;}
 if(!PERIOD_KINDS.includes(v.kind)||!exact(['kind','period'])||!integer(v.period,2,500))throw Error('Invalid indicator');
}
function average(values,p,exponential=false){
 const out=Array(values.length).fill(null);let sum=0,count=0,previous=null;
 for(let i=0;i<values.length;i++){const v=values[i];if(v===null){sum=0;count=0;previous=null;continue;}
  if(exponential&&previous!==null){previous+=2/(p+1)*(v-previous);out[i]=previous;continue;}
  sum+=v;count++;if(!exponential&&count>p)sum-=values[i-p];
  if(count>=p){out[i]=sum/p;previous=out[i];}
 }return out;
}
function extreme(values,p,highest){
 const out=Array(values.length).fill(null),deque=[];let head=0;
 for(let i=0;i<values.length;i++){while(head<deque.length&&deque[head]<=i-p)head++;while(deque.length>head&&(highest?values[deque.at(-1)]<=values[i]:values[deque.at(-1)]>=values[i]))deque.pop();deque.push(i);if(i>=p-1)out[i]=values[deque[head]];if(head>1024){deque.splice(0,head);head=0;}}return out;
}
export function indicatorSeries(v,rows){
 validateOperand(v);const n=rows.length,p=v.period,close=rows.map(c=>c.close),out=Array(n).fill(null);
 if(v.kind==='constant')return out.fill(v.value);
 if(RAW_KINDS.includes(v.kind)&&v.kind!=='vwap')return rows.map(c=>c[v.kind]);
 if(v.kind==='minuteOfDay')return rows.map(c=>istMinute(c.timestamp));
 if(RANGEMAP_KINDS.includes(v.kind)){const want=v.kind==='rangemapLong'?1:-1;return rangemapSignals(rows,v.minutes).map(x=>x===null?null:(x===want?1:0));}
 if(RANGE_KINDS.includes(v.kind)){
  const high=v.kind==='openingRangeHigh',end=SESSION_OPEN_MINUTE+v.minutes;let day=null,value=null,complete=false;
  for(let i=0;i<n;i++){const c=rows[i],d=Math.floor((c.timestamp+IST_MS)/DAY_MS),m=istMinute(c.timestamp);
   if(d!==day){day=d;value=null;complete=false;}
   if(m>=SESSION_OPEN_MINUTE&&m<end){value=value===null?(high?c.high:c.low):(high?Math.max(value,c.high):Math.min(value,c.low));continue;}
   if(m>=end&&value!==null)complete=true;
   out[i]=complete?value:null;}
  return out;
 }
 if(v.kind==='sma'||v.kind==='ema')return average(close,p,v.kind==='ema');
 if(v.kind==='volumeSma')return average(rows.map(c=>c.volume),p);
 if(v.kind==='highestHigh'||v.kind==='lowestLow')return extreme(rows.map(c=>v.kind==='highestHigh'?c.high:c.low),p,v.kind==='highestHigh');
 if(v.kind==='momentum'){for(let i=p;i<n;i++)out[i]=(close[i]/close[i-p]-1)*100;return out;}
 if(v.kind==='rsi'){let gain=0,loss=0;for(let i=1;i<n;i++){const d=close[i]-close[i-1],g=Math.max(d,0),l=Math.max(-d,0);if(i<=p){gain+=g/p;loss+=l/p;}else{gain=(gain*(p-1)+g)/p;loss=(loss*(p-1)+l)/p;}if(i>=p)out[i]=loss===0?(gain===0?50:100):100-100/(1+gain/loss);}return out;}
 if(v.kind==='vwap'){let session=null,weighted=0n,volume=0n;for(let i=0;i<n;i++){const c=rows[i],day=Math.floor((c.timestamp+19800000)/86400000);if(day!==session){session=day;weighted=0n;volume=0n;}weighted+=BigInt(c.high+c.low+c.close)*BigInt(c.volume);volume+=BigInt(c.volume);if(volume>0n)out[i]=Number(weighted)/Number(3n*volume);}return out;}
 if(MACD_KINDS.includes(v.kind)){const fast=average(close,v.fast,true),slow=average(close,v.slow,true),line=fast.map((x,i)=>x===null||slow[i]===null?null:x-slow[i]);if(v.kind==='macd')return line;const signal=average(line,v.signal,true);return v.kind==='macdSignal'?signal:line.map((x,i)=>signal[i]===null?null:x-signal[i]);}
 if(v.kind==='bollingerUpper'||v.kind==='bollingerLower'){let sum=0,squares=0;for(let i=0;i<n;i++){sum+=close[i];squares+=close[i]**2;if(i>=p){sum-=close[i-p];squares-=close[i-p]**2;}if(i>=p-1){const m=sum/p,variance=Math.max(0,squares/p-m*m);out[i]=m+(v.kind==='bollingerUpper'?1:-1)*v.multiplier*Math.sqrt(variance);}}return out;}
 if(v.kind==='adx'||v.kind==='plusDi'||v.kind==='minusDi')return adxSeries(rows,p)[v.kind];
 // Wilder ATR uses first bar high-low, then true range versus previous close.
 const atr=Array(n).fill(null);let a=0;
 for(let i=0;i<n;i++){const c=rows[i],tr=i===0?c.high-c.low:Math.max(c.high-c.low,Math.abs(c.high-close[i-1]),Math.abs(c.low-close[i-1]));if(i<p)a+=tr/p;else a=(a*(p-1)+tr)/p;if(i>=p-1)atr[i]=a;}
 if(v.kind==='atr')return atr;
 let upper=null,lower=null,trend='DOWN';
 for(let i=p-1;i<n;i++){const mid=(rows[i].high+rows[i].low)/2,bu=mid+v.multiplier*atr[i],bl=mid-v.multiplier*atr[i];if(upper===null){upper=bu;lower=bl;}else{upper=bu<upper||close[i-1]>upper?bu:upper;lower=bl>lower||close[i-1]<lower?bl:lower;if(trend==='DOWN'&&close[i]>upper)trend='UP';else if(trend==='UP'&&close[i]<lower)trend='DOWN';}out[i]=trend==='UP'?lower:upper;}
 return out;
}
