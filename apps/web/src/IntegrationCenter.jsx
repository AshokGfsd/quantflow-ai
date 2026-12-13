import React,{useEffect,useState} from 'react';
const STATUS={CONNECTED:'Connected',PARTIAL:'Partly connected',NOT_CONNECTED:'Not connected',NOT_AVAILABLE:'Not available',ERROR:'Error'};
const TONE={CONNECTED:'positive',PARTIAL:'warning',NOT_CONNECTED:'muted',NOT_AVAILABLE:'muted',ERROR:'negative'};
const when=v=>{if(!v)return null;const t=typeof v==='number'?v:Date.parse(v);return Number.isFinite(t)?new Date(t).toLocaleString('en-IN',{timeZone:'Asia/Kolkata',dateStyle:'medium',timeStyle:'short'})+' IST':null;};
// One card per third-party service, with its real status and what to do next.
export default function IntegrationCenter({api,onSetup}){
 const [cards,setCards]=useState(null),[tests,setTests]=useState({}),[busy,setBusy]=useState(''),[error,setError]=useState('');
 const load=async()=>setCards(await api('integrations'));
 useEffect(()=>{load().catch(e=>setError(e.message));},[]);
 async function test(id){setBusy(id);setError('');try{const r=await api('integrations/'+id+'/test',{});setTests(t=>({...t,[id]:r}));await load();}catch(e){setTests(t=>({...t,[id]:{ok:false,checks:[{name:'Test',ok:false,detail:e.message}]}}));}finally{setBusy('');}}
 return <section className="integration-center" aria-labelledby="integrations-heading"><h2 id="integrations-heading">Integrations</h2>
  <p>Every service QuantFlow can use, with its live status. Nothing here places orders, and providers without an official connection method are marked as not available.</p>
  {error&&<p role="alert" className="alert">{error}</p>}
  {!cards?<p>Loading…</p>:<div className="integration-grid">{cards.map(c=><article key={c.id} className="node-card integration-card" aria-label={c.name}>
   <h3>{c.name} <span className={'state-chip '+TONE[c.status]}>{STATUS[c.status]}</span></h3>
   <p>{c.purpose}. <small>{c.method}.</small></p>
   {c.capabilities.length>0&&<ul>{c.capabilities.map(x=><li key={x}>{x}</li>)}</ul>}
   {when(c.expiresAt)&&<p>Expires {when(c.expiresAt)}.</p>}
   {when(c.lastSuccessAt)&&<p>Last successful check {when(c.lastSuccessAt)}.</p>}
   {c.details?.coreCommit&&<p>Trading Core commit <code>{c.details.coreCommit.slice(0,12)}</code>.</p>}
   {c.remediation&&<p className="muted">{c.remediation}</p>}
   {c.limitations&&<p className="muted"><small>{c.limitations}</small></p>}
   {tests[c.id]&&<ul aria-label={c.name+' test results'}>{tests[c.id].checks.map(x=><li key={x.name}>{x.name}: {x.ok?'OK':'Failed'} – {x.detail}{x.ms!=null?` (${x.ms} ms)`:''}</li>)}</ul>}
   <div className="action-row">
    {c.actions.includes('test')&&<button className="secondary" disabled={Boolean(busy)} onClick={()=>test(c.id)}>{busy===c.id?'Testing…':'Test connection'}</button>}
    {c.actions.includes('authorize')&&onSetup&&<button className="secondary" onClick={()=>onSetup(c.id)}>{c.status==='CONNECTED'?'Manage':'Connect'}</button>}
   </div>
  </article>)}</div>}
 </section>;
}
