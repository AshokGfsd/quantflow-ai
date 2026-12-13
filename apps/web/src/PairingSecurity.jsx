import React,{useEffect,useState} from 'react';
const time=ms=>ms?new Date(ms).toLocaleString('en-IN',{timeZone:'Asia/Kolkata',dateStyle:'medium',timeStyle:'short'})+' IST':'—';
const LABEL={CODE_ISSUED:'Pairing code issued',PAIRED:'Paired',PAIR_FAILED:'Pairing attempt failed',PAIR_LOCKED:'Pairing locked after failed attempts',REVOKED:'Pairing revoked',ROTATION_STARTED:'Key rotation started',ROTATED:'Key rotated',AUTH_REJECTED:'Request with a bad signature rejected'};
// Key age, rotation and the AI server's pairing log.
export default function PairingSecurity({api,paired}){
 const [audit,setAudit]=useState(null),[busy,setBusy]=useState(false),[error,setError]=useState(''),[note,setNote]=useState('');
 async function run(fn){setBusy(true);setError('');setNote('');try{await fn();}catch(e){setError(e.message);}finally{setBusy(false);}}
 const load=async()=>setAudit(await api('ai/pairing-audit'));
 useEffect(()=>{if(paired)run(load);else setAudit(null);},[paired]);
 if(!paired)return null;
 return <div className="ai-settings-block pairing-security"><h3>Pairing security</h3>
  <p>Every request to the AI server is signed with the pairing key and accepted only within a short time window, once. Rotate the key regularly; the old key keeps working until the new one is confirmed, so a failed rotation never disconnects you.</p>
  {error&&<p role="alert" className="alert">{error}</p>}{note&&<p role="status">{note}</p>}
  {audit&&<>
   <p>Key in use since {time(audit.keySince)} ({audit.keyAgeDays} day(s)).{audit.rotationDue?' Rotation recommended: the key is older than 90 days.':''}{audit.confirmPending?' A rotation is waiting for confirmation.':''}</p>
   <div className="action-row">
    <button className="secondary" disabled={busy} onClick={()=>run(async()=>{const r=await api('ai/rotate-key',{});setNote(r.rotated?'Key rotated. The old key no longer works.':'New key saved; the AI server has not confirmed it yet. Confirm again when it is reachable.');await load();})}>Rotate pairing key</button>
    {audit.confirmPending&&<button disabled={busy} onClick={()=>run(async()=>{await api('ai/confirm-rotation',{});setNote('Rotation confirmed.');await load();})}>Confirm rotation</button>}
   </div>
   {audit.error&&<p>{audit.error}</p>}
   {audit.gateway?.events.length>0&&<details><summary>AI server pairing log ({audit.gateway.events.length})</summary><div className="table-scroll"><table aria-label="AI server pairing log"><thead><tr><th>Time</th><th>Event</th><th>Detail</th></tr></thead><tbody>{audit.gateway.events.map((e,i)=><tr key={i}><td>{time(e.at)}</td><td>{LABEL[e.event]??e.event}</td><td>{e.detail??''}</td></tr>)}</tbody></table></div></details>}
  </>}
 </div>;
}
