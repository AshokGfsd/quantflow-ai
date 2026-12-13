import React from 'react';
const TRENDS=['TREND_UP','TREND_DOWN','RANGE','UNSETTLED'],VOLATILITIES=['HIGH','NORMAL','LOW'];
// Optional entry filters: each can only stop an entry, never create one or delay an exit.
export default function EntryFilters({value,change}){
 const set=(key,v)=>{const next={...value};if(v===undefined)delete next[key];else next[key]=v;change(next);};
 const toggle=(field,options,item,on)=>{const regime={...(value.regime??{})},list=new Set(regime[field]??[]);on?list.add(item):list.delete(item);if(list.size)regime[field]=options.filter(o=>list.has(o));else delete regime[field];set('regime',Object.keys(regime).length?regime:undefined);};
 return <fieldset className="rule-group entry-filters"><legend>Entry filters (optional)</legend>
  <p>Filters can only stop an entry. They never open a position or delay an exit.</p>
  <div role="group" aria-label="Allowed trends"><span>Allowed trend regimes:</span>{TRENDS.map(t=><label className="checkbox" key={t}><input type="checkbox" checked={Boolean(value.regime?.trends?.includes(t))} onChange={e=>toggle('trends',TRENDS,t,e.target.checked)}/>{t}</label>)}</div>
  <div role="group" aria-label="Allowed volatility"><span>Allowed volatility:</span>{VOLATILITIES.map(t=><label className="checkbox" key={t}><input type="checkbox" checked={Boolean(value.regime?.volatilities?.includes(t))} onChange={e=>toggle('volatilities',VOLATILITIES,t,e.target.checked)}/>{t}</label>)}</div>
  <label className="checkbox"><input type="checkbox" checked={Boolean(value.liquidity)} onChange={e=>set('liquidity',e.target.checked?{period:20,minAverageVolume:10000}:undefined)}/>Liquidity filter</label>
  {value.liquidity&&<><label>Average volume period<input type="number" min="2" max="500" required value={value.liquidity.period} onChange={e=>set('liquidity',{...value.liquidity,period:Number(e.target.value)})}/></label><label>Minimum average volume (shares)<input type="number" min="1" required value={value.liquidity.minAverageVolume} onChange={e=>set('liquidity',{...value.liquidity,minAverageVolume:Number(e.target.value)})}/></label></>}
  <label className="checkbox"><input type="checkbox" checked={Boolean(value.model)} onChange={e=>set('model',e.target.checked?{minProbability:0.55}:undefined)}/>Model probability filter</label>
  {value.model&&<><label>Minimum probability<input type="number" min="0.5" max="0.99" step="0.01" required value={value.model.minProbability} onChange={e=>set('model',{minProbability:Number(e.target.value)})}/></label><p>Uses the approved model installed on Core, only for the instrument and 1-minute series it was trained on. With no score, the entry is blocked. Backtests on supplied candles have no scores, so every gated entry is blocked there.</p></>}
 </fieldset>;
}
