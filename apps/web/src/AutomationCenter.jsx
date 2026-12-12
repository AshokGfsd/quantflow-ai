import React,{useEffect,useState} from 'react';
const RESULT={PASS:'Pass',WARN:'Warning',FAIL:'Fail',SKIP:'Not applicable'};
const TONE={PASS:'positive',WARN:'warning',FAIL:'negative',SKIP:'muted'};
const NEWS_CONSENT='Sends stored article text to your paired AI server for FinBERT classification. Tick only if your data licence allows it.';
const time=ms=>ms?new Date(ms).toLocaleString('en-IN',{timeZone:'Asia/Kolkata',dateStyle:'medium',timeStyle:'short'})+' IST':'';
// News sentiment sends article text off Core, so it is never ticked for you.
const defaults=s=>Object.fromEntries(s.operations.map(o=>[o.id,o.ready&&o.id!=='news']));
export default function AutomationCenter({api,mode,liveBlockers=[],onEmergency,outerBusy}){
 const [state,setState]=useState(null),[selected,setSelected]=useState(null),[confirming,setConfirming]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState('');
 async function run(fn){setBusy(true);setError('');try{await fn();}catch(e){setError(e.message);}finally{setBusy(false);}}
 function apply(s){setState(s);setSelected(old=>old??defaults(s));}
 useEffect(()=>{run(async()=>apply(await api('automation/center')));},[]);
 const needsFeed=Boolean(selected?.paper||selected?.pending);
 const chosen=state?state.operations.filter(o=>selected?.[o.id]||(o.id==='feed'&&needsFeed)):[];
 const lastKind=state?.lastResult?.kind;
 return <section className="automation-control">
  <h2>Automation control</h2>
  <p>Start or stop paper automation in one step. Start All runs the checks below first and starts only the operations whose checks pass. It never starts live trading.</p>
  {error&&<p role="alert" className="alert">{error}</p>}
  {state&&<>
   <p><span className="state-chip muted">{mode??'Mode unknown'}</span> {state.active?`Started with Start All, ${time(state.startedAt)}.`:'Not started with Start All.'}</p>
   <h3>Pre-checks</h3>
   {state.checks?<div className="table-scroll"><table aria-label="Automation pre-checks"><thead><tr><th>Check</th><th>Result</th><th>Detail</th></tr></thead><tbody>{state.checks.map(c=><tr key={c.id}><td>{c.label}</td><td><span className={'state-chip '+TONE[c.status]}>{RESULT[c.status]}</span></td><td>{c.detail}</td></tr>)}</tbody></table></div>:<p>Not checked yet. Run checks to see what is ready.</p>}
   {state.checkedAt&&<p className="muted">Checked {time(state.checkedAt)}.</p>}
   <h3>What Start All starts</h3>
   <div className="table-scroll"><table aria-label="Automated operations"><thead><tr><th>Start</th><th>Operation</th><th>Now</th><th>Detail</th></tr></thead><tbody>
    {state.operations.map(o=><tr key={o.id}>
     <td><input type="checkbox" aria-label={'Start '+o.label} checked={Boolean(selected?.[o.id]||(o.id==='feed'&&needsFeed))} disabled={busy||(o.id==='feed'&&needsFeed)} onChange={e=>{setConfirming(false);setSelected(v=>({...v,[o.id]:e.target.checked}));}}/></td>
     <td>{o.label}{o.id==='news'&&<><br/><small>{NEWS_CONSENT}</small></>}{o.id==='feed'&&needsFeed&&<><br/><small>Needed by paper execution and pending matching.</small></>}</td>
     <td>{o.running?'Running':'Off'}</td><td>{o.detail}</td></tr>)}
    {state.notStarted.map(o=><tr key={o.id}><td>–</td><td>{o.label}</td><td>{o.id==='live'?'Locked':'On request'}</td><td>{o.detail}</td></tr>)}
   </tbody></table></div>
   {confirming&&<div className="setup-safety" role="group" aria-label="Confirm Start All"><p>Start {chosen.map(o=>o.label.toLowerCase()).join(', ')}? Each one starts only if its checks pass, and everything stays in paper mode. Live execution stays locked.</p><div className="action-row"><button disabled={busy} onClick={()=>run(async()=>{const s=await api('automation/center/start',{operations:chosen.map(o=>o.id),confirmation:state.confirmation});setConfirming(false);setState(s);})}>Confirm Start All</button><button className="secondary" disabled={busy} onClick={()=>setConfirming(false)}>Cancel</button></div></div>}
   {state.lastResult&&<><h3>{lastKind==='START'?'Last Start All':'Last Stop All'}, {time(state.lastResult.at)}</h3><ul aria-label={lastKind==='START'?'Start All results':'Stop All results'}>{state.lastResult.results.map(r=><li key={r.id}><strong>{r.label}:</strong> {(r.started??r.stopped)?r.detail:`Not ${lastKind==='START'?'started':'stopped'}. ${r.reason}`}</li>)}</ul></>}
   <h3 className="locked-heading">Live execution locked</h3>{liveBlockers.map(b=><p key={b}>{b}</p>)}
  </>}
  <div className="action-row">
   <button disabled={busy||!state||!chosen.length} onClick={()=>setConfirming(true)}>Start All Automation</button>
   <button className="secondary" disabled={busy||!state} onClick={()=>run(async()=>{setConfirming(false);setState(await api('automation/center/stop',{}));})}>Stop All Automation</button>
   <button className="secondary" disabled={busy} onClick={()=>run(async()=>apply(await api('automation/center/check',{})))}>Run checks</button>
   <button className="danger" disabled={busy||outerBusy} onClick={()=>run(async()=>{await onEmergency();apply(await api('automation/center'));})}>Emergency stop paper and monitoring</button>
  </div>
 </section>;
}
