import React,{useEffect,useState} from 'react';
const ist=ms=>ms==null?'never':new Date(ms).toLocaleString('en-IN',{timeZone:'Asia/Kolkata'})+' IST';
const KIND={EXCHANGE:'Exchange announcements',REGULATOR:'Regulator notices',NEWS:'News'};
// Owner-added RSS/Atom sources. Each feed is read only when refreshed (and every 30 minutes while automation is on).
export default function NewsFeeds({api,onRefresh}){
 const [data,setData]=useState(null),[error,setError]=useState(''),[busy,setBusy]=useState(false),[form,setForm]=useState({name:'',url:'',language:'en',kind:'NEWS'}),[results,setResults]=useState(null);
 async function run(f){setBusy(true);setError('');try{await f();}catch(e){setError(e.message);}finally{setBusy(false);}}
 useEffect(()=>{run(async()=>setData(await api('news/feeds')));},[]);
 const feeds=data?.feeds??[],added=new Set(feeds.map(f=>f.url));
 return <section className="news-feeds" aria-labelledby="news-feeds-heading">
  <h2 id="news-feeds-heading">News sources</h2>
  <p>Exchange announcements, regulator notices and RSS or Atom feeds you add. Feed text is untrusted plain text: it is scored for relevance to NSE instruments but never places orders. Tamil items are kept and shown, but the sentiment model reads English only, so they get no sentiment score.</p>
  {error&&<p role="alert" className="alert">{error}</p>}
  {data&&<>
   <div className="action-row" role="group" aria-label="Suggested sources">{data.presets.filter(p=>!added.has(p.url)).map(p=><button key={p.url} type="button" className="secondary" disabled={busy} onClick={()=>setForm({name:p.name,url:p.url,language:p.language,kind:p.kind})}>Use {p.name}</button>)}</div>
   <form className="terminal-form" onSubmit={e=>{e.preventDefault();run(async()=>{setData(await api('news/feeds',form));setForm({name:'',url:'',language:'en',kind:'NEWS'});});}}>
    <label>Feed name<input value={form.name} onChange={e=>setForm({...form,name:e.target.value})} required maxLength="80"/></label>
    <label>Feed address (https)<input type="url" value={form.url} onChange={e=>setForm({...form,url:e.target.value})} required placeholder="https://example.com/rss.xml"/></label>
    <label>Language<select value={form.language} onChange={e=>setForm({...form,language:e.target.value})}><option value="en">English</option><option value="ta">Tamil</option></select></label>
    <label>Kind<select value={form.kind} onChange={e=>setForm({...form,kind:e.target.value})}>{Object.entries(KIND).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label>
    <button disabled={busy||feeds.length>=data.limit}>Add feed</button>
   </form>
   {feeds.length>0&&<div className="table-scroll"><table><caption>Feeds ({feeds.length} of {data.limit})</caption><thead><tr><th>Name</th><th>Kind</th><th>Language</th><th>Last read</th><th>Result</th><th>Actions</th></tr></thead><tbody>{feeds.map(f=><tr key={f.id}>
    <td>{f.name}<br/><small>{f.url}</small></td><td>{KIND[f.kind]}</td><td>{f.language==='ta'?'Tamil':'English'}</td><td>{ist(f.lastFetchedAt)}</td>
    <td>{f.lastError?<strong>Failed: {f.lastError}</strong>:f.lastItems==null?'Not read yet':f.lastItems+' item(s)'}{!f.enabled&&<><br/><small>Paused</small></>}</td>
    <td><button type="button" className="secondary" disabled={busy} onClick={()=>run(async()=>{const r=await api('news/feeds/refresh',{id:f.id});setResults(r.results);setData(r);await onRefresh?.();})}>Read now</button> <button type="button" className="secondary" disabled={busy} onClick={()=>run(async()=>setData(await api(`news/feeds/${f.id}/enabled`,{enabled:!f.enabled})))}>{f.enabled?'Pause':'Resume'}</button> <button type="button" className="secondary" disabled={busy} aria-label={'Remove '+f.name} onClick={()=>{if(window.confirm('Remove '+f.name+' and its stored items?'))run(async()=>{setData(await api(`news/feeds/${f.id}/remove`,{}));await onRefresh?.();});}}>Remove</button></td>
   </tr>)}</tbody></table></div>}
   {feeds.length>0&&<button disabled={busy} onClick={()=>run(async()=>{const r=await api('news/feeds/refresh',{id:null});setResults(r.results);setData(r);await onRefresh?.();})}>Read all active feeds</button>}
   {results&&<ul aria-label="Last read results">{results.map(r=><li key={r.id}>{r.name}: {r.error?'failed — '+r.error:r.items+' item(s)'}</li>)}</ul>}
  </>}
 </section>;
}
