import {markPortfolio} from '../paper-store/valuation.mjs';
export const CONTEXT_SCOPES=['portfolio','market','decisions','backtests'];
const compact=(v,max=128)=>typeof v==='string'?v.slice(0,max):null;
const integer=v=>typeof v==='string'&&/^-?\d{1,40}$/.test(v)?v:null;
const number=v=>typeof v==='number'&&Number.isFinite(v)?v:null;
const key=v=>typeof v==='string'&&/^[A-Za-z0-9_.:|-]{1,128}$/.test(v)?v:null;
export async function collectResearchContext(scope,{store,market,runner,backtests,clock=Date.now}){
 if(!CONTEXT_SCOPES.includes(scope))throw Error('Invalid research context scope');
 let data,source;
 if(scope==='portfolio'){
  const book=await store.accounting('owner'),v=markPortfolio(book,market?.snapshot(),clock());
  source='RECONCILED_PAPER_LEDGER_AND_OBSERVED_MARKS';
  data={cashPaise:integer(v.cashPaise),openCostPaise:integer(v.openCostPaise),realizedPnlPaise:integer(v.realizedPnlPaise),dailyRealizedPnlPaise:integer(v.dailyRealizedPnlPaise),totalFeesPaise:integer(v.totalFeesPaise),equityPaise:integer(v.equityPaise),unrealizedPnlPaise:integer(v.unrealizedPnlPaise),positionCount:v.positions.length,unpricedPositions:v.unpricedPositions,positions:v.positions.slice(0,10).map(p=>({instrument:key(p.instrument),quantity:integer(p.quantity),costPaise:integer(p.costPaise),markPaise:integer(p.markPaise),unrealizedPnlPaise:integer(p.unrealizedPnlPaise),markTimestamp:number(p.markTimestamp)})),truncated:v.positions.length>10};
 }else if(scope==='market'){
  const f=market?.snapshot(),now=clock(),quotes=Array.isArray(f?.quotes)?f.quotes:[];
  source='OBSERVED_UPSTOX_LTPC_NOT_EXECUTABLE_QUOTES';
  data={state:compact(f?.state,32)??'UNAVAILABLE',marketStatus:compact(f?.marketStatus,32)??'UNKNOWN',quoteCount:quotes.length,truncated:quotes.length>10,quotes:quotes.slice(0,10).map(q=>{const fresh=f?.state==='CONNECTED'&&!q.stale&&Number.isSafeInteger(q.lastTradeAt)&&Number.isSafeInteger(q.receivedAt)&&q.lastTradeAt<=now&&q.receivedAt<=now&&now-q.lastTradeAt<=15000&&now-q.receivedAt<=15000;return {instrument:key(q.instrument),pricePaise:fresh?integer(q.pricePaise):null,previousClosePaise:integer(q.previousClosePaise),lastTradeAt:number(q.lastTradeAt),fresh:Boolean(fresh)};})};
 }else if(scope==='decisions'){
  if(!runner)throw Error('Invalid operation: decision journal unavailable');
  const rows=await runner.list();
  source='PAPER_AUTOMATION_DECISION_JOURNAL';
  data={countInRecentWindow:rows.length,truncated:rows.length>8,decisions:rows.slice(0,8).map(r=>({id:key(r.id),instrument:key(r.instrument),strategyId:key(r.strategyId),version:number(r.version),candleTimestamp:number(r.candleTimestamp),decision:compact(r.decision,12),state:compact(r.state,32),entryMatched:r.report?.entryMatched===true,exitMatched:r.report?.exitMatched===true,observedPricePaise:integer(r.report?.observedPricePaise),simulatedPricePaise:integer(r.report?.simulatedPricePaise),simulatedFeePaise:integer(r.report?.simulatedFeePaise),reason:compact(r.report?.reason,200)}))};
 }else{
  if(!backtests)throw Error('Invalid operation: historical research unavailable');
  const rows=await backtests.list();
  source='USER_SUPPLIED_HISTORICAL_SIMULATION';
  data={savedRunCount:rows.length,truncated:rows.length>8,runs:rows.slice(0,8).map(r=>({id:key(r.id),strategyId:key(r.strategyRef?.id),version:number(r.strategyRef?.version),datasetHash:key(r.datasetHash),initialCapitalPaise:integer(r.initialCapital),finalEquityPaise:integer(r.finalEquity),netPnlPaise:integer(r.netPnl),maxDrawdown:number(r.maxDrawdown)}))};
 }
 const result={scope,source,capturedAt:clock(),mode:'PAPER_RESEARCH',executionAllowed:false,data};
 if(Buffer.byteLength(JSON.stringify(result))>10000)throw Error('Invalid operation: research context exceeds resource limit');
 return result;
}
