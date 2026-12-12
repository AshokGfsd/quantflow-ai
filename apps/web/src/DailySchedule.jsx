import React,{useEffect,useState} from 'react';
const STATE={SUCCEEDED:'Succeeded',WARNING:'Needs attention',FAILED:'Failed',SKIPPED:'Skipped',RUNNING:'Running'};
const TONE={SUCCEEDED:'positive',WARNING:'warning',FAILED:'negative',SKIPPED:'muted',RUNNING:'muted'};
const time=ms=>ms?new Date(ms).toLocaleString('en-IN',{timeZone:'Asia/Kolkata',dateStyle:'medium',timeStyle:'short'})+' IST':'';
const draftOf=s=>Object.fromEntries(s.jobs.map(j=>[j.key,{time:j.time,enabled:j.enabled}]));
export default function DailySchedule({api}){
 const [state,setState]=useState(null),[draft,setDraft]=useState({}),[busy,setBusy]=useState(false),[error,setError]=useState(''),[saved,setSaved]=useState('');
 async function run(fn){setBusy(true);setError('');setSaved('');try{await fn();}catch(e){setError(e.message);}finally{setBusy(false);}}
 function apply(s){setState(s);setDraft(draftOf(s));}
 useEffect(()=>{run(async()=>apply(await api('automation/jobs')));},[]);
 const save=jobs=>run(async()=>{apply(await api('automation/jobs',{jobs}));setSaved('Schedule saved.');});
 const set=(key,patch)=>setDraft(d=>({...d,[key]:{...d[key],...patch}}));
 return <section className="schedule-panel">
  <h2>Daily schedule</h2>
  <p>Times are India Standard Time. Jobs run only on regular NSE trading days from the verified calendar; on holidays, weekends and special sessions each job records why it was skipped. They check, remind, prepare and summarise. None of them places an order.</p>
  {error&&<p role="alert" className="alert">{error}</p>}{saved&&<p role="status">{saved}</p>}
  {state&&<>
   <p>Today, {state.today.date}: {state.today.status==='TRADING'?'regular trading day':state.today.description}.</p>
   <form onSubmit={e=>{e.preventDefault();save(state.jobs.map(j=>({key:j.key,time:draft[j.key].time,enabled:draft[j.key].enabled})));}}>
    <div className="table-scroll"><table aria-label="Scheduled jobs"><thead><tr><th>On</th><th>Time</th><th>Job</th><th>Last run</th><th>Run</th></tr></thead><tbody>
     {state.jobs.map(j=><tr key={j.key}>
      <td><input type="checkbox" aria-label={'Run '+j.label+' each trading day'} checked={Boolean(draft[j.key]?.enabled)} onChange={e=>set(j.key,{enabled:e.target.checked})}/></td>
      <td><input type="time" aria-label={j.label+' time'} required min={j.earliest} max={j.latest} value={draft[j.key]?.time??j.time} onChange={e=>set(j.key,{time:e.target.value})}/></td>
      <td>{j.label}<br/><small>{j.earliest}–{j.latest} IST</small></td>
      <td>{j.lastRun?<><span className={'state-chip '+TONE[j.lastRun.state]}>{STATE[j.lastRun.state]}</span> <small>{time(j.lastRun.startedAt)}{j.lastRun.trigger==='MANUAL'?', run now':''}</small><br/><small>{j.lastRun.detail}</small></>:'Not run yet'}</td>
      <td><button type="button" className="secondary" disabled={busy||j.running} aria-label={'Run '+j.label+' now'} onClick={()=>run(async()=>apply(await api('automation/jobs/run',{key:j.key})))}>Run now</button></td>
     </tr>)}
    </tbody></table></div>
    <div className="action-row"><button disabled={busy}>Save daily schedule</button><button type="button" className="secondary" disabled={busy} onClick={()=>save(state.jobs.map(j=>({key:j.key,time:j.defaultTime,enabled:true})))}>Use the suggested schedule</button></div>
   </form>
   <h3>Set elsewhere</h3>
   <div className="table-scroll"><table aria-label="Jobs set elsewhere"><thead><tr><th>Time</th><th>Job</th><th>State</th><th>Where to change it</th></tr></thead><tbody>
    {state.linked.map(l=><tr key={l.key}><td>{l.time??'Not set'}</td><td>{l.label}<br/><small>{l.detail}</small></td><td>{l.enabled?'On':'Off'}</td><td>{l.where}</td></tr>)}
   </tbody></table></div>
   {state.runs.length>0&&<details><summary>Run history ({state.runs.length})</summary><div className="table-scroll"><table aria-label="Schedule run history"><thead><tr><th>Started</th><th>Job</th><th>Result</th><th>Detail</th></tr></thead><tbody>{state.runs.map(r=><tr key={r.key+r.day+r.trigger}><td>{time(r.startedAt)}{r.trigger==='MANUAL'?' (run now)':''}</td><td>{r.label}</td><td>{STATE[r.state]}</td><td>{r.detail}</td></tr>)}</tbody></table></div></details>}
  </>}
 </section>;
}
