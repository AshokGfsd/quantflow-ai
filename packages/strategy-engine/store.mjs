import {createHash,randomUUID} from 'node:crypto';
import {backtest,validateStrategy,validateCandles} from './index.mjs';
import {validateCostModel} from '../paper-engine/charges.mjs';
import {validateAssumptions} from './assumptions.mjs';
const canonical=v=>Array.isArray(v)?'['+v.map(canonical).join(',')+']':v&&typeof v==='object'?'{'+Object.keys(v).sort().map(k=>JSON.stringify(k)+':'+canonical(v[k])).join(',')+'}':JSON.stringify(v);
export const hashInput=v=>createHash('sha256').update(canonical(v)).digest('hex');
const parse=v=>typeof v==='string'?JSON.parse(v):v;
const validId=id=>typeof id==='string'&&/^[a-f0-9-]{36}$/.test(id);
export class BacktestStore {
 constructor(pool,strategies){this.pool=pool;this.strategies=strategies;}
 async run({strategy,candles,initialCapital,strategyRef=null,costModel=null,assumptions=null,benchmark=null,source=null}){
  const config=validateStrategy(strategy);validateCandles(candles);
  const model=costModel===null?null:validateCostModel(costModel);
  // Runs saved before cost models keep their original config shape, so their hashes still verify.
  // Assumptions and a benchmark are stored only when given, so older runs keep their hashes.
  const execution=assumptions===null?null:validateAssumptions(assumptions);
  if(benchmark!==null&&(!Array.isArray(benchmark)||benchmark.length>5000))throw Error('Invalid benchmark candle count');
  const runConfig={strategy:config,initialCapital,...(model?{costModel:model}:{}),...(execution?{assumptions:execution}:{}),...(benchmark?{benchmark}:{})};
  if(candles.length>5000)throw Error('Invalid candle count');
  let ref=null;
  if(strategyRef!==null){
   if(!this.strategies||!validId(strategyRef.id)||!Number.isInteger(strategyRef.version)||strategyRef.version<1||Object.keys(strategyRef).length!==2)throw Error('Invalid strategy reference');
   const saved=await this.strategies.get(strategyRef.id,strategyRef.version);
   if(hashInput(saved.config)!==hashInput(config))throw Error('Invalid strategy reference: draft differs from saved revision');
   ref={id:saved.id,version:saved.version};
  }
  const id=randomUUID(),datasetHash=hashInput(candles),configHash=hashInput(runConfig),result={...backtest(config,candles,initialCapital,model,{assumptions:execution??{},benchmark}),id,datasetHash,configHash,strategyRef:ref,dataSource:source?'OWNER_ARCHIVE_UNVERIFIED':'USER_SUPPLIED_HISTORICAL',...(source?{archiveSource:source}:{}),engineVersion:'single-instrument-v3'};
  const c=await this.pool.getConnection();
  try{await c.beginTransaction();await c.query('INSERT IGNORE INTO backtest_quota(id) VALUES (1)');await c.query('SELECT id FROM backtest_quota WHERE id=1 FOR UPDATE');const [[count]]=await c.query('SELECT COUNT(*) AS n FROM backtest_runs');if(Number(count.n)>=100)throw Error('Invalid operation: 100 saved runs reached; export and remove older runs');
   await c.execute('INSERT INTO backtest_runs(id,strategy_id,version,config,candles,result,dataset_hash,config_hash) VALUES (?,?,?,?,?,?,?,?)',[id,ref?.id??null,ref?.version??null,JSON.stringify(runConfig),JSON.stringify(candles),JSON.stringify(result),datasetHash,configHash]);await c.commit();
  }catch(e){await c.rollback();throw e;}finally{c.release();}
  return result;
 }
 async list(){const [rows]=await this.pool.query("SELECT id,strategy_id,version,created_at,dataset_hash,JSON_UNQUOTE(JSON_EXTRACT(result,'$.initialCapital')) AS initial_capital,JSON_UNQUOTE(JSON_EXTRACT(result,'$.finalEquity')) AS final_equity,JSON_UNQUOTE(JSON_EXTRACT(result,'$.netPnl')) AS net_pnl,JSON_EXTRACT(result,'$.maxDrawdown') AS max_drawdown FROM backtest_runs ORDER BY created_at DESC,id LIMIT 100");
  return rows.map(r=>({id:r.id,strategyRef:r.strategy_id?{id:r.strategy_id,version:Number(r.version)}:null,createdAt:r.created_at,datasetHash:r.dataset_hash,initialCapital:r.initial_capital,finalEquity:r.final_equity,netPnl:r.net_pnl,maxDrawdown:Number(r.max_drawdown)}));
 }
 async get(id){if(!validId(id))throw Error('Invalid backtest ID');const [[r]]=await this.pool.execute('SELECT * FROM backtest_runs WHERE id=?',[id]);if(!r)throw Error('Invalid backtest ID');const config=parse(r.config),candles=parse(r.candles),result=parse(r.result);if(hashInput(config)!==r.config_hash||hashInput(candles)!==r.dataset_hash||result.datasetHash!==r.dataset_hash||result.configHash!==r.config_hash)throw Error('Invalid operation: stored backtest integrity mismatch');return {id,config,candles,result,createdAt:r.created_at};}
 async remove(id){if(!validId(id))throw Error('Invalid backtest ID');await this.pool.execute('DELETE FROM backtest_runs WHERE id=?',[id]);return {removed:true};}
}
