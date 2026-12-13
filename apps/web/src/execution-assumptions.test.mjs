import {test} from 'node:test';
import assert from 'node:assert/strict';
import {assumptionsFrom} from './execution-assumptions.mjs';
test('backtest form fields become execution assumptions',()=>{
 assert.equal(assumptionsFrom({spreadMode:'NONE',participationPercent:'',latencyCandles:'0',stopLossBps:'',targetProfitBps:''}),null);
 assert.deepEqual(assumptionsFrom({spreadMode:'FIXED',spreadBps:'10',participationPercent:'5',maxFillCandles:'3',latencyCandles:'1',stopLossBps:'150',targetProfitBps:''}),{spread:{mode:'FIXED',bps:10},participation:0.05,maxFillCandles:3,latencyCandles:1,protection:{stopLossBps:150}});
 assert.deepEqual(assumptionsFrom({spreadMode:'HIGH_LOW_ESTIMATE',participationPercent:'',maxFillCandles:'4'}),{spread:{mode:'HIGH_LOW_ESTIMATE'}},'a fill window needs participation');
});
