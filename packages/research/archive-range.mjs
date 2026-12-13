// Request for backtest candles taken from the owner's private archive on the AI server.
// The archive holds data the owner imported; it is not checked against an exchange.
export const ARCHIVE_PROVENANCE='OWNER_IMPORTED_UNVERIFIED';
export const MAX_ARCHIVE_CANDLES=5000;
const INTERVALS=['1m','5m','1d'],IST=19800000;
const dayStart=iso=>Date.parse(iso+'T00:00:00Z')-IST;
function isoDate(v){
 if(typeof v!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(v)||Number.isNaN(Date.parse(v+'T00:00:00Z'))||new Date(v+'T00:00:00Z').toISOString().slice(0,10)!==v)throw Error('Invalid archive range: dates must be real YYYY-MM-DD days');
 return v;
}
export function validateArchiveRange(input){
 if(!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).sort().join()!=='first,instrument,interval,last,provider')throw Error('Invalid archive range');
 const {provider,instrument,interval}=input,first=isoDate(input.first),last=isoDate(input.last);
 if(!['upstox','zerodha'].includes(provider)||!INTERVALS.includes(interval))throw Error('Invalid archive range: unsupported provider or interval');
 if(typeof instrument!=='string'||!(provider==='upstox'?/^NSE_EQ\|[A-Z0-9]{12}$/:/^[1-9][0-9]{0,11}$/).test(instrument))throw Error('Invalid archive range: unsupported instrument');
 const span=(dayStart(last)-dayStart(first))/86400000;
 if(span<0||span>3660||first<'1970-01-02')throw Error('Invalid archive range: the last day must not be before the first day, within 10 years');
 return {provider,instrument,interval,first,last};
}
// The request must name a series the archive holds, and overlap the days it covers.
export function checkAgainstInventory(range,series){
 const s=(series??[]).find(x=>x.provider===range.provider&&x.instrument===range.instrument&&x.interval===range.interval);
 if(!s)throw Error('Invalid archive range: that series is not in the archive');
 const from=dayStart(range.first),to=dayStart(range.last)+86400000,fmt=ms=>new Date(ms+IST).toISOString().slice(0,10);
 if(to<=s.firstTimestamp||from>s.lastTimestamp)throw Error(`Invalid archive range: the archive holds this series from ${fmt(s.firstTimestamp)} to ${fmt(s.lastTimestamp)}`);
 return s;
}
export function checkCandles(candles){
 if(candles.length===0)throw Error('Invalid archive range: no candles in these days');
 if(candles.length>MAX_ARCHIVE_CANDLES)throw Error('Invalid archive range: more than 5,000 candles; choose fewer days');
 for(let i=0;i<candles.length;i++){
  const c=candles[i];
  if(!c||!['timestamp','open','high','low','close','volume'].every(k=>Number.isSafeInteger(c[k]))||i>0&&c.timestamp<=candles[i-1].timestamp)throw Error('Invalid archive candle response');
 }
 return candles;
}
export async function loadArchiveCandles(ai,input){
 const range=validateArchiveRange(input);
 checkAgainstInventory(range,(await ai.archiveStatus()).series);
 let r;
 try{r=await ai.archiveCandles(range);}
 catch{throw Error('Invalid operation: the archive could not return this range. It may hold more than 5,000 candles (about 13 trading days of 1-minute bars), or the research worker is busy training. Choose fewer days or try again later.');}
 return {candles:checkCandles(r.candles),source:{kind:'OWNER_ARCHIVE',...range,count:r.candles.length,provenance:ARCHIVE_PROVENANCE}};
}
