import React,{useEffect,useState} from 'react';
const time=ms=>ms?new Date(ms).toLocaleString('en-IN',{timeZone:'Asia/Kolkata',dateStyle:'medium',timeStyle:'short'})+' IST':'';
const failed=c=>(c?.REJECTED??0)+(c?.UNKNOWN??0);
export default function TelegramSetup({api}){
 const [state,setState]=useState(null),[token,setToken]=useState(''),[link,setLink]=useState(null),[busy,setBusy]=useState(false),[error,setError]=useState(''),[note,setNote]=useState('');
 async function run(fn){setBusy(true);setError('');setNote('');try{await fn();}catch(e){setError(e.message);}finally{setBusy(false);}}
 useEffect(()=>{run(async()=>setState(await api('automation/telegram')));},[]);
 const delivery=state&&<p>Delivered: {state.counts?.SENT??0}. Not delivered: {failed(state.counts)}. Failed messages are not retried; every event also stays under Automation.</p>;
 const test=<button className="secondary" disabled={busy} onClick={()=>run(async()=>{setState(await api('automation/telegram/test',{}));setNote('Test message sent. Check the chat.');})}>Send test message</button>;
 if(!state)return <div className="telegram-setup">{error?<p role="alert" className="alert">{error}</p>:<p>Loading…</p>}</div>;
 return <div className="telegram-setup">
  {error&&<p role="alert" className="alert">{error}</p>}{note&&<p role="status">{note}</p>}
  {state.source==='config.env'?<>
   <p>Telegram is set in <code>config.env</code> on the Trading Core. Change or remove it there, then restart Core.</p>{delivery}<div className="action-row">{test}</div>
  </>:state.editable===false?<p>Telegram setup needs <code>QF_BROKER_ENCRYPTION_KEY</code> on the Trading Core to keep the bot token encrypted. Events still appear under Automation.</p>:<>
   <p>Alerts carry a fixed, generic text for each kind of event: never instrument names, prices, account data or credentials.</p>
   <h3>1. Bot token</h3>
   {state.bot?<p>Bot: <strong>@{state.bot.username}</strong>. The token is stored encrypted on Core and never shown again.</p>:<p>Create a bot with @BotFather in Telegram and paste its token here.</p>}
   <form className="terminal-form" onSubmit={e=>{e.preventDefault();run(async()=>{setState(await api('automation/telegram/token',{token}));setToken('');setLink(null);});}}>
    <label>Bot token<input type="password" autoComplete="off" spellCheck="false" required value={token} onChange={e=>setToken(e.target.value)} placeholder={state.bot?'Paste a new token to replace the bot':'123456789:AA…'}/></label>
    <button disabled={busy||!token.trim()}>{state.bot?'Replace bot token':'Save bot token'}</button>
   </form>
   {state.bot&&<><h3>2. Chat</h3>
    {state.chat?<p>Alerts go to <strong>{state.chat.title}</strong> ({state.chat.type}), verified {time(state.chat.verifiedAt)}.</p>:<p>Not verified yet. Get a one-time code and send it to the bot from the chat that should receive alerts.</p>}
    {link&&<div className="setup-safety" role="group" aria-label="Chat verification code"><p>Send <strong>{link.code}</strong> to @{state.bot.username} within 10 minutes (until {time(link.expiresAt)}). <a href={link.privateUrl} target="_blank" rel="noopener noreferrer">Open a private chat with the bot</a> and press Start, or <a href={link.groupUrl} target="_blank" rel="noopener noreferrer">add the bot to a group</a>. Then check below.</p></div>}
    <div className="action-row">
     <button className={link?'secondary':undefined} disabled={busy} onClick={()=>run(async()=>{const r=await api('automation/telegram/link',{});setLink(r.link);setState(r);})}>{state.chat?'Verify a different chat':'Get a verification code'}</button>
     {link&&<button disabled={busy} onClick={()=>run(async()=>{setState(await api('automation/telegram/verify',{code:link.code}));setLink(null);setNote('Chat verified.');})}>Check for the code</button>}
    </div></>}
   {state.chat&&<><h3>3. Status</h3><p>Connected.</p>{delivery}{state.lastTest&&<p>Last test: {state.lastTest.result==='SENT'?'delivered':state.lastTest.result}, {time(state.lastTest.at)}.</p>}</>}
   <div className="action-row">{state.chat&&test}{state.bot&&<button className="danger" disabled={busy} onClick={()=>run(async()=>{setState(await api('automation/telegram/disconnect',{}));setLink(null);setNote('Telegram disconnected. The bot token was deleted from Core.');})}>Disconnect Telegram</button>}</div>
   <p className="muted">Failed-update alerts are sent by the update script while Core is down, so they only work with the token in config.env.</p>
  </>}
 </div>;
}
