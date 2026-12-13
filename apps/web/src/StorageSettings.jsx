import React,{useEffect,useState} from 'react';
const size=b=>b>=1024**3?(b/1024**3).toFixed(2)+' GiB':b>=1024**2?(b/1024**2).toFixed(1)+' MiB':Math.round(b/1024)+' KiB';
// Retention of operational records and database size against an optional quota.
export default function StorageSettings({api}){
 const [state,setState]=useState(null),[draft,setDraft]=useState({}),[quota,setQuota]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState(''),[note,setNote]=useState('');
 function apply(s){setState(s);setDraft(Object.fromEntries(s.rules.map(r=>[r.key,r.days])));setQuota(s.quotaGiB===null?'':String(s.quotaGiB));}
 async function run(fn){setBusy(true);setError('');setNote('');try{await fn();}catch(e){setError(e.message);}finally{setBusy(false);}}
 useEffect(()=>{run(async()=>apply(await api('storage')));},[]);
 return <section aria-labelledby="settings-storage"><h2 id="settings-storage">Data and storage</h2>
  {error&&<p role="alert" className="alert">{error}</p>}{note&&<p role="status">{note}</p>}
  {!state?<p>Loading…</p>:<>
   <p>Database size: <strong>{size(state.usage.totalBytes)}</strong>{state.quotaGiB!==null&&<> of a {state.quotaGiB} GiB quota ({Math.round(state.quotaUsed*100)}%)</>}. Sizes are MySQL's estimates. {state.compression}</p>
   <form className="terminal-form" onSubmit={e=>{e.preventDefault();run(async()=>{apply(await api('storage/retention',{rules:state.rules.map(r=>({key:r.key,days:Number(draft[r.key])})),quotaGiB:quota===''?null:Number(quota)}));setNote('Retention saved.');});}}>
    {state.rules.map(r=><label key={r.key}>{r.label}: days to keep<input type="number" min={r.min} max="3650" required value={draft[r.key]??''} onChange={e=>setDraft(d=>({...d,[r.key]:e.target.value}))}/></label>)}
    <label>Database quota (GiB, empty for none)<input type="number" min="1" max="10000" value={quota} onChange={e=>setQuota(e.target.value)}/></label>
    <div className="action-row"><button disabled={busy}>Save retention</button><button type="button" className="secondary" disabled={busy} onClick={()=>run(async()=>{apply(await api('storage/prune',{}));setNote('Old records removed.');})}>Remove old records now</button></div>
   </form>
   <p>Older records are removed once a day. A notification is raised when the database reaches 80% of the quota. Never removed here: {state.neverPruned.join('; ')}.</p>
   {state.lastPrune&&<p className="muted">Last run removed {Object.values(state.lastPrune.removed).reduce((a,b)=>a+b,0)} record(s).</p>}
   <details><summary>Largest tables</summary><div className="table-scroll"><table aria-label="Largest tables"><thead><tr><th>Table</th><th>Rows (estimate)</th><th>Size</th></tr></thead><tbody>{state.usage.tables.map(t=><tr key={t.table}><td>{t.table}</td><td>{t.rows.toLocaleString('en-IN')}</td><td>{size(t.bytes)}</td></tr>)}</tbody></table></div></details>
  </>}
 </section>;
}
