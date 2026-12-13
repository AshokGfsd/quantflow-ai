// Reads the backtest form's execution fields into the API's `assumptions` (null when all default).
export function assumptionsFrom(d){
 const a={},num=k=>d[k]===undefined||d[k]===''?null:Number(d[k]);
 if(d.spreadMode==='FIXED')a.spread={mode:'FIXED',bps:num('spreadBps')??0};
 else if(d.spreadMode==='HIGH_LOW_ESTIMATE')a.spread={mode:'HIGH_LOW_ESTIMATE'};
 const participation=num('participationPercent');
 if(participation!==null){a.participation=participation/100;const window=num('maxFillCandles');if(window!==null&&window>1)a.maxFillCandles=window;}
 const latency=num('latencyCandles');if(latency)a.latencyCandles=latency;
 const stop=num('stopLossBps'),target=num('targetProfitBps');
 if(stop||target)a.protection={...(stop?{stopLossBps:stop}:{}),...(target?{targetProfitBps:target}:{})};
 return Object.keys(a).length?a:null;
}
