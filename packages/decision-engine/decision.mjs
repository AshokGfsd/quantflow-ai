import {compileStrategy} from '../strategy-engine/index.mjs';
import {randomUUID} from 'node:crypto';
export function scanHistorical(strategy,series){
 if(!Array.isArray(series)||series.length<1||series.length>30)throw Error('Invalid instrument count');
 const seen=new Set();let total=0;
 for(const s of series){
  if(!s||typeof s.instrument!=='string'||!/^[A-Za-z0-9_.:|-]{1,128}$/.test(s.instrument)||seen.has(s.instrument)||!Array.isArray(s.candles)||s.candles.length>5000||typeof s.held!=='boolean')throw Error('Invalid scan instrument');
  seen.add(s.instrument);total+=s.candles.length;
 }
 if(total>30000)throw Error('Invalid total candle count');
 const decisions=series.map(s=>{
  const {strategy:config,entry,exit}=compileStrategy(strategy,s.candles),i=s.candles.length-1,c=s.candles[i];
  const e=entry(i),x=exit(i),cost=BigInt(config.quantity)*BigInt(c.close);
  let decision='HOLD',reason='No matching condition';
  if(s.held){if(x){decision='EXIT';reason='Exit conditions matched';}}
  else if(e&&x){decision='SKIP';reason='Conflicting entry and exit conditions';}
  else if(e){if(cost>BigInt(config.maxOrderValue)){decision='REJECT';reason='Indicative order value exceeds strategy limit';}else{decision='BUY';reason='Entry conditions matched';}}
  return {decisionId:randomUUID(),instrument:s.instrument,timestamp:c.timestamp,closePaise:String(c.close),entryMatched:e,exitMatched:x,decision,reason,executionAllowed:false,mode:'HISTORICAL_RESEARCH',dataSource:'USER_SUPPLIED_HISTORICAL'};
 });
 return {decisions,executionAllowed:false,mode:'HISTORICAL_RESEARCH',createdAt:new Date().toISOString()};
}
