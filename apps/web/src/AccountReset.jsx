import React,{useEffect,useRef,useState} from 'react';
import HoldConfirm from './glass/HoldConfirm.jsx';
import {financialYear} from '../../../packages/paper-store/tax-export.mjs';
import {toPaise} from './paise.mjs';
const time=ms=>new Date(ms).toLocaleString('en-IN',{timeZone:'Asia/Kolkata',dateStyle:'medium',timeStyle:'short'})+' IST';
const rupees=v=>{try{const n=BigInt(v);return '₹'+(n/100n).toLocaleString('en-IN')+'.'+String(n%100n).padStart(2,'0');}catch{return '—';}};
export default function AccountReset({api,account,onReset}){
 const [cash,setCash]=useState(()=>account?String(Number(BigInt(account.initialCash)/100n)):''),[sure,setSure]=useState(false),[resets,setResets]=useState([]),[busy,setBusy]=useState(false),[error,setError]=useState(''),[note,setNote]=useState('');
 const form=useRef(null),held=useRef(false);
 async function run(fn){setBusy(true);setError('');setNote('');try{await fn();}catch(e){setError(e.message);}finally{setBusy(false);}}
 useEffect(()=>{api('paper/account/resets').then(setResets).catch(()=>{});},[]);
 async function download(r){
  const fy=financialYear(r.resetAt),res=await fetch('/api/paper/tax-export?format=csv&fy='+encodeURIComponent(fy)+'&account='+encodeURIComponent(r.archivedAccountId),{cache:'no-store'});
  if(res.status===401)window.dispatchEvent(new Event('qf-session-expired'));
  if(!res.ok){setError('Download failed');return;}
  const url=URL.createObjectURL(await res.blob()),a=document.createElement('a');a.href=url;a.download=`quantflow-paper-tax-${fy}-archived-${r.resetAt}.csv`;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
 }
 const paise=toPaise(cash);
 return <div className="account-reset">
  <h3>Reset the virtual account</h3>
  <p>Starts again with fresh virtual cash and no positions. The current fills, positions and pending orders are archived, not deleted, and stay readable below. Risk limits, the cost model and other settings are kept. Stop paper automation and pending matching first.</p>
  {error&&<p role="alert" className="alert">{error}</p>}{note&&<p role="status">{note}</p>}
  <form ref={form} className="terminal-form" onSubmit={e=>{e.preventDefault();if(!held.current)return;held.current=false;run(async()=>{const r=await api('paper/account/reset',{cash:paise,confirmation:'RESET_PAPER_ACCOUNT'});setSure(false);setNote(`Account reset. ${r.fills} fill(s) archived.`);setResets(await api('paper/account/resets'));await onReset?.();});}}>
   <label>New starting cash (₹)<input inputMode="decimal" required value={cash} onChange={e=>setCash(e.target.value)}/></label>
   <label className="checkbox"><input type="checkbox" checked={sure} onChange={e=>setSure(e.target.checked)}/>I understand the open positions and pending orders are closed out of the account and archived.</label>
   <HoldConfirm disabled={busy||!sure||!paise} onConfirm={()=>{held.current=true;form.current?.requestSubmit();}}>Reset virtual account</HoldConfirm>
  </form>
  {resets.length>0&&<div className="table-scroll"><table aria-label="Archived accounts"><thead><tr><th>Reset</th><th>Fills</th><th>Final cash</th><th>New capital</th><th>Ledger</th></tr></thead><tbody>
   {resets.map(r=><tr key={r.archivedAccountId}><td>{time(r.resetAt)}</td><td>{r.fills}</td><td>{rupees(r.finalCash)}</td><td>{rupees(r.newInitialCash)}</td><td><button className="secondary" onClick={()=>download(r)}>Tax CSV ({financialYear(r.resetAt)})</button></td></tr>)}
  </tbody></table></div>}
 </div>;
}
