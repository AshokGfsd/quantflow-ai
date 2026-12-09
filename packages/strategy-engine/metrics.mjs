const ratio=(a,b)=>Number(a)/Number(b);
const mean=a=>a.reduce((x,y)=>x+y,0)/a.length;
export function reportMetrics(result,rows){
 const initial=BigInt(result.initialCapital),final=BigInt(result.finalEquity);
 let entry=null,gain=0n,loss=0n,turnover=0n,slippage=0n,exposed=0,held=0n,peak=initial,closed=0,flat=0;
 const closedTrades=[],drawdowns=[],daily=new Map(),months=new Map(),fills=new Map(result.trades.map(t=>[t.timestamp,t]));
 for(let i=0;i<rows.length;i++){
  const c=rows[i],t=fills.get(c.timestamp),mark=BigInt(result.equity[i].value);
  if(t){
   const qty=BigInt(t.quantity),price=BigInt(t.price),fee=BigInt(t.fee),value=qty*price;
   turnover+=value;const difference=price-BigInt(c.open);slippage+=(difference<0n?-difference:difference)*qty;
   if(t.side==='BUY'){entry={timestamp:t.timestamp,cost:value+fee};held=qty;}
   else{if(!entry)throw Error('Invalid backtest trade sequence');const pnl=value-fee-entry.cost;if(pnl>0n)gain+=pnl;else if(pnl<0n)loss-=pnl;else flat++;closed++;closedTrades.push({entryTimestamp:entry.timestamp,exitTimestamp:t.timestamp,quantity:t.quantity,realizedPnlPaise:String(pnl)});held=0n;entry=null;}
  }
  if(held>0n)exposed++;
  if(mark>peak)peak=mark;
  drawdowns.push({timestamp:c.timestamp,value:ratio(peak-mark,peak)});
  const local=new Date(c.timestamp+19800000).toISOString(),day=local.slice(0,10);
  daily.set(day,mark);months.set(day.slice(0,7),mark);
 }
 let previous=initial;const monthly=[];
 for(const [month,mark] of months){monthly.push({month,return:previous>0n?ratio(mark-previous,previous):null,endEquityPaise:String(mark)});previous=mark;}
 const dailyValues=[...daily.values()];const returns=[];
 for(let i=1;i<dailyValues.length;i++)if(dailyValues[i-1]>0n)returns.push(ratio(dailyValues[i]-dailyValues[i-1],dailyValues[i-1]));
 let sharpe=null,sortino=null;
 if(returns.length>=30){const avg=mean(returns),std=Math.sqrt(returns.reduce((s,r)=>s+(r-avg)**2,0)/(returns.length-1)),down=Math.sqrt(mean(returns.map(r=>Math.min(0,r)**2)));if(std>0)sharpe=avg/std*Math.sqrt(252);if(down>0)sortino=avg/down*Math.sqrt(252);}
 return {totalReturn:ratio(final-initial,initial),closedTrades:closed,breakEvenTrades:flat,winRate:closed?result.wins/closed:null,averageWinPaise:result.wins?String(gain/BigInt(result.wins)):null,averageLossPaise:result.losses?String(loss/BigInt(result.losses)):null,profitFactor:loss>0n?ratio(gain,loss):null,turnoverPaise:String(turnover),slippagePaise:String(slippage),estimatedTotalCostPaise:String(slippage+BigInt(result.fees)),exposure:exposed/rows.length,sharpe,sortino,returnObservations:returns.length,rawBenchmarkPriceReturn:(rows.at(-1).close-rows[0].close)/rows[0].close,monthly,drawdowns,closedTradeHistory:closedTrades,limitations:'Average wins/losses truncate to whole paise. Exposure is fraction of candle closes with holdings. Sharpe/Sortino use observed daily-close returns, 252-day annualization, zero reference return, minimum 30 observations; irregular calendars and sampling can distort these estimates. Benchmark is raw close-price change, not an executable cost-adjusted portfolio.'};
}
