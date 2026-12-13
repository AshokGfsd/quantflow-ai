import React from 'react';
import RupeeInput from './RupeeInput.jsx';
// Optional strategy profile: timeframe, sizing, daily cap, entry window and eligibility.
export default function StrategyProfile({value,change}){
 const set=(key,v)=>{const next={...value};if(v===undefined||v==='')delete next[key];else next[key]=v;change(next);};
 const sizing=value.sizing?.mode??'FIXED_QUANTITY';
 return <fieldset className="rule-group strategy-profile"><legend>Strategy profile</legend>
  <label>Market segment<select value="NSE_EQ" disabled><option value="NSE_EQ">NSE equity</option></select></label>
  <label>Candle timeframe<select value={value.timeframe??'1m'} onChange={e=>set('timeframe',e.target.value==='1m'?undefined:e.target.value)}>{['1m','3m','5m','15m','30m','1h'].map(t=><option key={t}>{t}</option>)}</select></label>
  <label>Position sizing<select value={sizing} onChange={e=>set('sizing',e.target.value==='FIXED_VALUE'?{mode:'FIXED_VALUE',valuePaise:1000000}:undefined)}><option value="FIXED_QUANTITY">Fixed quantity (order quantity below)</option><option value="FIXED_VALUE">Fixed value per entry</option></select></label>
  {sizing==='FIXED_VALUE'&&<RupeeInput label="Value per entry" min={100} required defaultPaise={String(value.sizing.valuePaise)} onChange={p=>p&&set('sizing',{mode:'FIXED_VALUE',valuePaise:Number(p)})}/>}
  <label>Maximum entries per day<input type="number" min="1" max="100" placeholder="No limit" value={value.maxTradesPerDay??''} onChange={e=>set('maxTradesPerDay',e.target.value?Number(e.target.value):undefined)}/></label>
  <label className="checkbox"><input type="checkbox" checked={Boolean(value.entryWindow)} onChange={e=>set('entryWindow',e.target.checked?{start:'09:30',end:'15:00'}:undefined)}/>Limit entries to a time window</label>
  {value.entryWindow&&<><label>Entries from<input type="time" min="09:15" max="15:29" required value={value.entryWindow.start} onChange={e=>set('entryWindow',{...value.entryWindow,start:e.target.value})}/></label><label>Entries until<input type="time" min="09:16" max="15:30" required value={value.entryWindow.end} onChange={e=>set('entryWindow',{...value.entryWindow,end:e.target.value})}/></label></>}
  <label>Eligibility<select value={value.eligibility??'PAPER_ONLY'} onChange={e=>set('eligibility',e.target.value==='PAPER_ONLY'?undefined:e.target.value)}><option value="PAPER_ONLY">Paper only</option><option value="PAPER_AND_LIVE">Paper, and live once live trading exists</option></select></label>
  <p>Live trading is locked in this release; eligibility only records your intent. Exits are never held back by the entry window or the daily cap.</p>
 </fieldset>;
}
