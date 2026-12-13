const operand=(kind,extras={})=>({kind,...extras});
const condition=(left,op,right)=>({left,op,right});
const cross=(a,b)=>({entry:condition(a,'crossAbove',b),exit:condition(a,'crossBelow',b)});
const close=operand('close'),constant=value=>operand('constant',{value}),period=(kind,p)=>operand(kind,{period:p});
export const templates={
 'EMA crossover':cross(period('ema',9),period('ema',21)),
 'SMA crossover':cross(period('sma',20),period('sma',50)),
 'RSI reversal':{entry:condition(period('rsi',14),'crossAbove',constant(30)),exit:condition(period('rsi',14),'crossAbove',constant(70))},
 'MACD crossover':cross(operand('macd',{fast:12,slow:26,signal:9}),operand('macdSignal',{fast:12,slow:26,signal:9})),
 'VWAP crossover':cross(close,operand('vwap')),
 'Supertrend crossover':cross(close,operand('supertrend',{period:10,multiplier:3})),
 'Bollinger mean reversion':{entry:condition(close,'crossAbove',operand('bollingerLower',{period:20,multiplier:2})),exit:condition(close,'crossAbove',period('sma',20))},
 'Volume expansion':{entry:{all:[condition(operand('volume'),'gt',period('volumeSma',20)),condition(close,'gt',period('ema',20))]},exit:condition(close,'crossBelow',period('ema',20))},
 'Momentum':cross(period('momentum',10),constant(0)),
 // Intraday: buy a close above the first 15 minutes' high; exit below its low or at 15:15 IST (minute 915).
 'Opening range breakout':{entry:condition(close,'crossAbove',operand('openingRangeHigh',{minutes:15})),exit:{any:[condition(close,'crossBelow',operand('openingRangeLow',{minutes:15})),condition(operand('minuteOfDay'),'gte',constant(915))]},profile:{maxTradesPerDay:1,entryWindow:{start:'09:30',end:'14:30'}}},
 // RangeMap (owner's indicator, default settings): buy a breakout above a 15-minute opening-range level that is retested and confirmed by a bullish candle; exit on the opposite confirmed signal or at 15:15 IST. Long only.
 'RangeMap breakout retest':{entry:condition(operand('rangemapLong',{minutes:15}),'gt',constant(0)),exit:{any:[condition(operand('rangemapShort',{minutes:15}),'gt',constant(0)),condition(operand('minuteOfDay'),'gte',constant(915))]},profile:{maxTradesPerDay:1,entryWindow:{start:'09:30',end:'14:30'}}},
 // Trend entry that the approved Core model must also back with at least 55% probability.
 'ML probability filter':{...cross(period('ema',9),period('ema',21)),filters:{model:{minProbability:0.55}}},
 'ADX trend filter':{entry:{all:[condition(period('adx',14),'gt',constant(25)),condition(period('plusDi',14),'crossAbove',period('minusDi',14))]},exit:condition(period('adx',14),'crossBelow',constant(20))}
};
