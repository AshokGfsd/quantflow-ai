import React from 'react';
// Execution assumptions for a backtest; every one is reported back with the result.
export default function ExecutionFields(){
 return <fieldset className="execution-fields"><legend>Execution assumptions</legend>
  <label>Spread<select name="spreadMode" defaultValue="NONE"><option value="NONE">None</option><option value="FIXED">Fixed (bps)</option><option value="HIGH_LOW_ESTIMATE">Estimate from highs and lows</option></select></label>
  <label>Fixed spread (bps)<input name="spreadBps" type="number" min="0" max="1000" defaultValue="0"/></label>
  <label>Partial fills: share of the previous candle's volume (%)<input name="participationPercent" type="number" min="0.1" max="100" step="0.1" placeholder="Whole orders only"/></label>
  <label>Fill window (candles)<input name="maxFillCandles" type="number" min="1" max="20" defaultValue="1"/></label>
  <label>Latency (candles after the next)<input name="latencyCandles" type="number" min="0" max="5" defaultValue="0"/></label>
  <label>Stop loss (bps below the average entry)<input name="stopLossBps" type="number" min="1" max="5000" placeholder="None"/></label>
  <label>Target (bps above the average entry)<input name="targetProfitBps" type="number" min="1" max="5000" placeholder="None"/></label>
  <label>Benchmark candles (optional, same format)<textarea name="benchmark" rows="3" placeholder="For example NIFTY 50 candles over the same period"/></label>
  <p>Stops and targets are checked inside each candle: when both are touched the stop is assumed first, and on the entry candle only the stop counts.</p>
 </fieldset>;
}
