export const defaultProtection=()=>({stopLossBps:null,targetProfitBps:null,trailingStopBps:null,cooldownBars:0});
export function validateProtection(v){
 if(!v||typeof v!=='object'||Array.isArray(v)||Object.keys(v).sort().join(',')!=='cooldownBars,stopLossBps,targetProfitBps,trailingStopBps')throw Error('Invalid paper protection policy');
 for(const k of ['stopLossBps','targetProfitBps','trailingStopBps'])if(v[k]!==null&&(!Number.isInteger(v[k])||v[k]<1||v[k]>(k==='targetProfitBps'?10000:9999)))throw Error('Invalid paper protection threshold');
 if(!Number.isInteger(v.cooldownBars)||v.cooldownBars<0||v.cooldownBars>500)throw Error('Invalid paper cooldown');
 return {...v};
}
export function protectionDecision({row,held,candles}){
 if(!row)return {exitReason:null,entryBlocked:false,peakClose:null};
 const last=candles.at(-1),nowClose=BigInt(last.close);
 if(held===0n){
  if(row.entry_price!=null||row.peak_close!=null||row.entry_executed_ms!=null)throw Error('Invalid operation: protection position reconciliation required');
  return {exitReason:null,entryBlocked:row.last_exit_candle_ms!=null&&last.timestamp<=Number(row.last_exit_candle_ms)+Number(row.cooldown_bars)*60000,peakClose:null};
 }
 if(row.entry_price==null||row.entry_executed_ms==null||row.peak_close==null)throw Error('Invalid operation: protection entry state missing');
 const entry=BigInt(row.entry_price),entryTime=Number(row.entry_executed_ms);
 let peak=BigInt(row.peak_close);
 for(const c of candles)if(c.timestamp+60000>entryTime&&BigInt(c.close)>peak)peak=BigInt(c.close);
 let reason=null;
 // A completed candle close must be after the simulated entry.
 if(last.timestamp+60000>entryTime){
  if(row.stop_loss_bps!=null&&nowClose*10000n<=entry*(10000n-BigInt(row.stop_loss_bps)))reason='Completed-close stop loss';
  else if(row.trailing_stop_bps!=null&&nowClose*10000n<=peak*(10000n-BigInt(row.trailing_stop_bps)))reason='Completed-close trailing stop';
  else if(row.target_profit_bps!=null&&nowClose*10000n>=entry*(10000n+BigInt(row.target_profit_bps)))reason='Completed-close target profit';
 }
 return {exitReason:reason,entryBlocked:false,peakClose:String(peak)};
}
