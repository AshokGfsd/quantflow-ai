import {readFileSync,statSync} from 'node:fs';
import {backtest} from '../packages/strategy-engine/index.mjs';
try {
  const [strategyPath,candlesPath,capital,...extra]=process.argv.slice(2);
  if(!strategyPath||!candlesPath||!capital||extra.length) throw new Error('Usage: node scripts/backtest.mjs strategy.json candles.json initialCapitalPaise');
  function json(path,limit){if(statSync(path).size>limit)throw new Error('Input file too large');return JSON.parse(readFileSync(path,'utf8'));}
  const result=backtest(json(strategyPath,65536),json(candlesPath,32*1024*1024),Number(capital));
  console.log(JSON.stringify(result,null,2));
} catch(e){console.error(e.message);process.exitCode=1;}
