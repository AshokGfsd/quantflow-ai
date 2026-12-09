import {randomUUID} from 'node:crypto';
import {scanHistorical} from './decision.mjs';
export class ResearchStore {
 constructor(pool,strategyStore){this.pool=pool;this.strategies=strategyStore;}
 async scan(strategyId,version,series){
  const strategy=await this.strategies.get(strategyId,version);
  if(strategy.archived||strategy.state!=='PUBLISHED_PAPER')throw Error('Invalid operation: select published non-archived strategy');
  const id=randomUUID(),report={...scanHistorical(strategy.config,series),id,strategyId,version:strategy.version};
  await this.pool.execute('INSERT INTO research_scans (id,strategy_id,version,report) VALUES (?,?,?,?)',[id,strategyId,strategy.version,JSON.stringify(report)]);
  return report;
 }
 async list(){const [r]=await this.pool.query('SELECT id,strategy_id,version,created_at FROM research_scans ORDER BY created_at DESC,id LIMIT 100');return r.map(x=>({id:x.id,strategyId:x.strategy_id,version:Number(x.version),createdAt:x.created_at}));}
 async get(id){if(typeof id!=='string'||!/^[a-f0-9-]{36}$/.test(id))throw Error('Invalid scan ID');const [[r]]=await this.pool.execute('SELECT report FROM research_scans WHERE id=?',[id]);if(!r)throw Error('Invalid scan ID');return typeof r.report==='string'?JSON.parse(r.report):r.report;}
}
