import React,{useEffect,useState} from 'react';
const IST=19800000,day=ms=>new Date(ms+IST).toISOString().slice(0,10);
// Chooses an archived series and a date range for a backtest. The candles are read by the server
// from the private archive on the AI server; they are owner-imported and not checked against an exchange.
export default function ArchiveSource({api,value,onChange}){
 const [series,setSeries]=useState(null),[unavailable,setUnavailable]=useState(false),[error,setError]=useState(''),[preview,setPreview]=useState(null),[busy,setBusy]=useState(false);
 useEffect(()=>{api('ai/archive-status').then(s=>setSeries(s.series)).catch(()=>setUnavailable(true));},[]);
 const key=value?`${value.provider}|${value.interval}|${value.instrument}`:'',pick=series?.find(s=>`${s.provider}|${s.interval}|${s.instrument}`===key);
 function choose(k){
  setPreview(null);
  const s=series.find(x=>`${x.provider}|${x.interval}|${x.instrument}`===k);
  onChange(s?{provider:s.provider,instrument:s.instrument,interval:s.interval,first:day(Math.max(s.firstTimestamp,s.lastTimestamp-6*86400000)),last:day(s.lastTimestamp)}:null);
 }
 async function check(){setBusy(true);setError('');setPreview(null);try{const r=await api('ai/archive/candles',value);setPreview(r);}catch(e){setError(e.message);}finally{setBusy(false);}}
 return <fieldset className="archive-source"><legend>Candles from the archive</legend>
  <p>Read candles from the owner archive on the AI server instead of pasting them. Up to 5,000 candles. Archive data is owner-imported and not checked against an exchange; the saved report says so.</p>
  {error&&<p role="alert" className="alert">{error}</p>}
  {unavailable&&<p className="muted">The archive is not reachable. Pair the AI server on Connections to read archive candles; pasted candles still work.</p>}
  {series&&series.length===0&&<p className="muted">The archive is empty. Import candles from Connections or ML Research first.</p>}
  {series&&series.length>0&&<>
   <label>Archived series<select value={key} onChange={e=>choose(e.target.value)}><option value="">Use the pasted candles below</option>{series.map(s=>{const k=`${s.provider}|${s.interval}|${s.instrument}`;return <option key={k} value={k}>{s.instrument} · {s.provider} · {s.interval} · {s.rows} candles</option>;})}</select></label>
   {value&&pick&&<>
    <label>First day (IST)<input type="date" required min={day(pick.firstTimestamp)} max={day(pick.lastTimestamp)} value={value.first} onChange={e=>{setPreview(null);onChange({...value,first:e.target.value});}}/></label>
    <label>Last day (IST)<input type="date" required min={day(pick.firstTimestamp)} max={day(pick.lastTimestamp)} value={value.last} onChange={e=>{setPreview(null);onChange({...value,last:e.target.value});}}/></label>
    <p className="muted">The archive holds this series from {day(pick.firstTimestamp)} to {day(pick.lastTimestamp)}. Data source: owner imported, unverified.</p>
    <button type="button" className="secondary" disabled={busy} onClick={check}>Check range</button>
    {preview&&<p role="status">{preview.count} candles from {new Date(preview.candles[0].timestamp).toLocaleString('en-IN',{timeZone:'Asia/Kolkata'})} to {new Date(preview.candles.at(-1).timestamp).toLocaleString('en-IN',{timeZone:'Asia/Kolkata'})} IST. The backtest below will use them.</p>}
   </>}
  </>}
 </fieldset>;
}
