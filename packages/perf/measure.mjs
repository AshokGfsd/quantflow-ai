// Timing helpers and the plan's performance budgets (section 35), shared by scripts/benchmark.mjs and the budget test.
export const MIN=60000;
// Engineering targets from the plan, as p95 in milliseconds. They are targets, not guarantees.
export const BUDGET=Object.freeze({indicators:5,rules:10,inference:20,risk:5,orderPrep:50,dashboardApi:100});

function percentile(sorted,p){return sorted[Math.min(sorted.length-1,Math.ceil(p/100*sorted.length)-1)];}
export function summarize(samples){
 if(!Array.isArray(samples)||samples.length===0)throw Error('Invalid samples');
 const s=[...samples].sort((a,b)=>a-b);
 return {n:s.length,p50:percentile(s,50),p95:percentile(s,95),p99:percentile(s,99),max:s.at(-1)};
}
export async function measure(fn,{runs=2000,warmup=Math.min(200,Math.ceil(runs/5))}={}){
 for(let i=0;i<warmup;i++)await fn(i);
 const out=[];
 for(let i=0;i<runs;i++){const t=process.hrtime.bigint();await fn(i);out.push(Number(process.hrtime.bigint()-t)/1e6);}
 return summarize(out);
}
// A repeatable random walk of one-minute candles in integer paise, starting at the NSE open.
export function candles(n,seed=42){
 let x=seed>>>0;const rnd=()=>{x=(x*1664525+1013904223)>>>0;return x/2**32;};
 const start=Date.parse('2026-12-09T09:15:00+05:30');let p=250000;
 return Array.from({length:n},(_,i)=>{const o=p;p=Math.max(1000,p+Math.round((rnd()-0.5)*400));const hi=Math.max(o,p)+Math.round(rnd()*100),lo=Math.max(1,Math.min(o,p)-Math.round(rnd()*100));return {timestamp:start+i*MIN,open:o,high:hi,low:lo,close:p,volume:100+Math.round(rnd()*900)};});
}
// The strategy used for the rule-evaluation measurement: EMA 9/21 crossover with a volume filter.
export const BENCH_STRATEGY=Object.freeze({entry:{all:[{left:{kind:'ema',period:9},op:'crossAbove',right:{kind:'ema',period:21}},{left:{kind:'volume'},op:'gt',right:{kind:'volumeSma',period:20}}]},exit:{left:{kind:'ema',period:9},op:'crossBelow',right:{kind:'ema',period:21}},quantity:5,maxOrderValue:100000000,feeBps:0,slippageBps:2});
export const BENCH_OPERANDS=Object.freeze([{kind:'ema',period:9},{kind:'ema',period:21},{kind:'rsi',period:14},{kind:'atr',period:14},{kind:'macd',fast:12,slow:26,signal:9},{kind:'vwap'}]);
