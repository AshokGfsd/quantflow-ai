import ExecutionFields from './ExecutionFields.jsx';
import {assumptionsFrom} from './execution-assumptions.mjs';
import CostModelFields,{costModelFrom} from './CostModelFields.jsx';
import PortfolioSetup from './PortfolioSetup.jsx';
import TerminalShell,{useTerminalTheme,ThemePicker} from './TerminalShell.jsx';
import TerminalOverview from './TerminalOverview.jsx';
import MLResearch from './MLResearch.jsx';
import PortfolioBacktest from './PortfolioBacktest.jsx';
import PendingOrders from './PendingOrders.jsx';
import {PortfolioValuation,TradeJournal,SystemHealth} from './PortfolioTools.jsx';
import BacktestResults from './BacktestResults.jsx';
import ArchiveSource from './ArchiveSource.jsx';
import Automation from './Automation.jsx';
import React,{useCallback,useEffect,useState} from 'react';
import {createRoot} from 'react-dom/client';
import './style.css';
import RupeeInput from './RupeeInput.jsx';
import GlassSurface from './glass/GlassSurface.jsx';
import './glass/glass-components.css';
import './glass.css';
import StrategyLibrary from './StrategyLibrary.jsx';
import AiWorkspace from './AiWorkspace.jsx';
import Connections from './Connections.jsx';
import RiskResearch from './RiskResearch.jsx';
import MarketWatch from './MarketWatch.jsx';
import TradingTerminal from './TradingTerminal.jsx';
import Scanner from './Scanner.jsx';
import Cluster from './Cluster.jsx';
import Settings from './Settings.jsx';
import LiveTrading from './LiveTrading.jsx';
import OptionChain from './OptionChain.jsx';
import ModelManager from './ModelManager.jsx';
import Orders from './Orders.jsx';
import AiOpportunities from './AiOpportunities.jsx';
import SandboxNews from './SandboxNews.jsx';
let sessionEpoch=0;
async function requestApi(path,body){
 const epoch=sessionEpoch;
 const r=await fetch('/api/'+path,{cache:'no-store',method:body===undefined?'GET':'POST',headers:body===undefined?{}:{'Content-Type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)});
 if(r.status===401&&!['login','session','health'].includes(path)&&epoch===sessionEpoch)window.dispatchEvent(new Event('qf-session-expired'));
 const data=await r.json();if(epoch!==sessionEpoch)throw Error('Session changed.');if(!r.ok)throw Error(data.error||'Request failed');return data;
}
function rupees(v){try{const n=BigInt(v),a=n<0n?-n:n;return (n<0n?'-':'')+'₹'+(a/100n).toLocaleString('en-IN')+'.'+String(a%100n).padStart(2,'0');}catch{return '—';}}
function Input({label,name,type='text',...rest}){return <label>{label}<input name={name} type={type} required {...rest}/></label>;}
function App(){
 const [theme,setTheme]=useTerminalTheme(),[totpRequired,setTotpRequired]=useState(false),[authenticated,setAuthenticated]=useState(null),[message,setMessage]=useState(''),[busy,setBusy]=useState(false);
 useEffect(()=>{
  let mounted=true;
  const expire=()=>{sessionEpoch++;setAuthenticated(false);setMessage('Session ended. Sign in again.');};
  window.addEventListener('qf-session-expired',expire);
  requestApi('health').then(h=>{if(mounted)setTotpRequired(Boolean(h.totpRequired));}).catch(()=>{});
  requestApi('session').then(()=>{if(mounted)setAuthenticated(true);}).catch(e=>{if(mounted){setAuthenticated(false);if(e.message!=='Authentication required')setMessage(e.message);}});
  return ()=>{mounted=false;window.removeEventListener('qf-session-expired',expire);};
 },[]);
 async function login(e){e.preventDefault();setBusy(true);setMessage('');try{await requestApi('login',Object.fromEntries(new FormData(e.currentTarget)));sessionEpoch++;setAuthenticated(true);}catch(e){setMessage(e.message);}finally{setBusy(false);}}
 async function logout(){const epoch=sessionEpoch;await requestApi('logout',{});if(epoch===sessionEpoch){sessionEpoch++;setAuthenticated(false);setMessage('');}}
 if(authenticated===null)return <main><p>Checking session…</p></main>;
 if(!authenticated)return <main className="login"><section><div className="eyebrow">QUANTFLOW AI / PRIVATE TERMINAL</div><h1>Research workspace</h1><p>Paper trading only. Live trading is unavailable.</p><form onSubmit={login}><Input label="Administrator password" name="password" type="password" autoComplete="current-password"/>{totpRequired&&<Input label="Authenticator code" name="totp" inputMode="numeric" autoComplete="one-time-code" maxLength="6" pattern="[0-9]{6}"/>}<button disabled={busy}>Sign in</button></form>{message&&<p role="alert">{message}</p>}<ThemePicker theme={theme} onTheme={setTheme}/></section></main>;
 return <Workspace theme={theme} onTheme={setTheme} onLogout={logout}/>;
}
function Workspace({theme,onTheme:setLocalTheme,onLogout}){
 const [workspaceEpoch]=useState(()=>sessionEpoch);
 const api=useCallback((path,body)=>{if(workspaceEpoch!==sessionEpoch)return Promise.reject(Error('Session changed.'));return requestApi(path,body);},[workspaceEpoch]);
 // The theme is saved on the Core too, so it follows the owner to another browser.
 const onTheme=useCallback(t=>{setLocalTheme(t);api('user/settings',{theme:t}).catch(()=>{});},[api,setLocalTheme]);
 useEffect(()=>{api('user').then(u=>{if(u?.settings?.theme)setLocalTheme(u.settings.theme);}).catch(()=>{});},[api]);
 const [account,setAccount]=useState(null),[loading,setLoading]=useState(true),[tab,setTab]=useState(new URLSearchParams(location.search).has('broker')?'Connections':'Portfolio'),[message,setMessage]=useState(''),[busy,setBusy]=useState(false),[result,setResult]=useState(null);
 const [backtestCapital,setBacktestCapital]=useState(''),[strategyRef,setStrategyRef]=useState(null),[candleDraft,setCandleDraft]=useState(''),[strategyDraft,setStrategyDraft]=useState(''),[history,setHistory]=useState([]),[archiveSel,setArchiveSel]=useState(null);
 const [orderId,setOrderId]=useState(''),[receipt,setReceipt]=useState(null);
 const [chartInstrument,setChartInstrument]=useState('');
 const [systemMode,setSystemMode]=useState(null);
 useEffect(()=>{let alive=true;const tick=()=>api('mode').then(m=>{if(alive)setSystemMode(m);}).catch(()=>{});tick();const t=setInterval(tick,15000);return()=>{alive=false;clearInterval(t);};},[]);
 async function run(fn){setBusy(true);setMessage('');try{await fn();}catch(e){setMessage(e.message);}finally{setBusy(false);}}
 async function load(){try{setAccount(await api('paper/account'));}catch(e){if(e.message==='Unknown paper account')setAccount(null);else throw e;}finally{setLoading(false);}}
 useEffect(()=>{void run(load);},[]);
 const submit=fn=>e=>{e.preventDefault();const data=Object.fromEntries(new FormData(e.currentTarget));run(()=>fn(data));};
 function navigate(t){setTab(t);setMessage('');}
 return <TerminalShell tab={tab} onNavigate={navigate} onLogout={()=>run(onLogout)} busy={busy} theme={theme} onTheme={onTheme} systemMode={systemMode}>{message&&<p className="alert" role="alert">{message}</p>}
 {tab==='Portfolio'&&<>{loading?<section><p>Loading paper account…</p></section>:account?<><div className="metrics"><GlassSurface as="section" interactive><small>Virtual cash</small><h2>{rupees(account.cash)}</h2></GlassSurface><GlassSurface as="section" interactive><small>Initial capital</small><h2>{rupees(account.initialCash)}</h2></GlassSurface><GlassSurface as="section" interactive><small>Execution state</small><h2>{account.halted?'Paused':'Enabled'}</h2></GlassSurface></div><section className="position-panel"><h2>Open positions</h2><PortfolioValuation api={api} account={account}/><button disabled={busy} onClick={()=>run(load)}>Refresh</button> <button disabled={busy} className="danger" onClick={()=>run(async()=>setAccount(await api('paper/halt',{halted:!account.halted})))}>{account.halted?'Resume paper execution':'Pause paper execution'}</button></section></>: <PortfolioSetup busy={busy} onNavigate={navigate} onSubmit={submit(async d=>{setAccount(await api('paper/account',{...d,maxQuoteAgeMs:Number(d.maxQuoteAgeMs)}));})}/>}<TerminalOverview api={api} onNavigate={navigate}/></>}
 {tab==='Paper orders'&&<><section className="order-ticket"><h2>Manual simulated order</h2><p>Manual orders use your supplied simulated price, not a broker order or quote-based fill. Reuse the same order ID to retry an uncertain submission.</p>{!account?<p>Create a virtual account first.</p>:<form className="terminal-form" onSubmit={submit(async d=>{const id=orderId||crypto.randomUUID();setOrderId(id);setReceipt(await api('paper/order',{...d,id,feeBps:Number(d.feeBps),mode:'PAPER'}));await load();})}><Input label="Instrument identifier" name="instrument" maxLength="128"/><label>Side<select name="side"><option>BUY</option><option>SELL</option></select></label><Input label="Quantity" name="quantity" pattern="[1-9][0-9]*"/><RupeeInput label="Simulated price" name="manualPrice" min={1} required/><Input label="Estimated fee (basis points)" name="feeBps" type="number" min="0" max="1000" defaultValue="0"/><p>Order ID: {orderId||'Generated on submit'}</p><button disabled={busy||account.halted}>Submit paper order</button><button type="button" className="secondary" disabled={busy} onClick={()=>{setOrderId('');setReceipt(null);}}>New order ID</button></form>}{receipt&&<pre>{JSON.stringify(receipt,null,2)}</pre>}</section><section className="order-history"><h2>Recent simulated fills</h2><button disabled={busy||!account} onClick={()=>run(async()=>setHistory(await api('paper/history')))}>Load order history</button><div className="table-scroll"><table><thead><tr><th>Instrument</th><th>Side</th><th>Quantity</th><th>Price</th></tr></thead><tbody>{history.map(h=><tr key={h.orderId}><td>{h.instrument}</td><td>{h.side}</td><td>{h.quantity}</td><td>{rupees(h.price)}</td></tr>)}</tbody></table></div>{!history.length&&<div className="empty-state"><strong>No fills loaded</strong><p>Load the journal to review recorded simulated fills.</p></div>}</section>{account&&<PendingOrders api={api} account={account} onFill={load}/>}</>}
 {tab==='Paper orders'&&<><section className="order-ticket"><h2>Manual simulated order</h2><p>Manual orders use your supplied simulated price, not a broker order or quote-based fill. Reuse the same order ID to retry an uncertain submission.</p>{!account?<p>Create a virtual account first.</p>:<form className="terminal-form" onSubmit={submit(async d=>{const id=orderId||crypto.randomUUID();setOrderId(id);setReceipt(await api('paper/order',{...d,id,feeBps:Number(d.feeBps),mode:'PAPER'}));await load();})}><Input label="Instrument identifier" name="instrument" maxLength="128"/><label>Side<select name="side"><option>BUY</option><option>SELL</option></select></label><Input label="Quantity" name="quantity" pattern="[1-9][0-9]*"/><Input label="Simulated price (paise)" name="manualPrice" pattern="[1-9][0-9]*"/><Input label="Estimated fee (basis points)" name="feeBps" type="number" min="0" max="1000" defaultValue="0"/><p>Order ID: {orderId||'Generated on submit'}</p><button disabled={busy||account.halted}>Submit paper order</button><button type="button" className="secondary" disabled={busy} onClick={()=>{setOrderId('');setReceipt(null);}}>New order ID</button></form>}{receipt&&<pre>{JSON.stringify(receipt,null,2)}</pre>}</section><section className="order-history"><h2>Recent simulated fills</h2><button disabled={busy||!account} onClick={()=>run(async()=>setHistory(await api('paper/history')))}>Load order history</button><div className="table-scroll"><table><thead><tr><th>Instrument</th><th>Side</th><th>Quantity</th><th>Price</th></tr></thead><tbody>{history.map(h=><tr key={h.orderId}><td>{h.instrument}</td><td>{h.side}</td><td>{h.quantity}</td><td>{rupees(h.price)}</td></tr>)}</tbody></table></div>{!history.length&&<div className="empty-state"><strong>No fills loaded</strong><p>Load the journal to review recorded simulated fills.</p></div>}</section>{account&&<PendingOrders api={api} account={account} onFill={load}/>}</>}
 {tab==='Trade Journal'&&<TradeJournal api={api} account={account}/>}
 {tab==='Strategies'&&<StrategyLibrary api={api} onBacktest={(config,ref)=>{setStrategyRef(ref||null);setStrategyDraft(JSON.stringify(config,null,2));setTab('Backtesting');}}/>}
 {tab==='Backtesting'&&<><section className="backtest-config"><h2>Historical research</h2><p>Supply authorized candles as JSON, with integer paise prices and ascending timestamps. Maximum 5,000 candles. No future performance guarantee.</p><form className="terminal-form code-form" onSubmit={submit(async d=>setResult(await api('research/backtest',(()=>{const costModel=costModelFrom(d);const assumptions=assumptionsFrom(d);return {initialCapital:d.initialCapital,strategy:JSON.parse(d.strategy),...(archiveSel?{archive:archiveSel}:{candles:JSON.parse(d.candles)}),strategyRef,...(costModel?{costModel}:{}),...(assumptions?{assumptions}:{}),...(d.benchmark?.trim()?{benchmark:JSON.parse(d.benchmark)}:{})};})())))}><Input label="Initial capital (paise)" name="initialCapital" pattern="[1-9][0-9]*" value={backtestCapital} onChange={e=>setBacktestCapital(e.target.value)}/><label>Strategy JSON<textarea name="strategy" rows="9" required value={strategyDraft} onChange={e=>{setStrategyRef(null);setStrategyDraft(e.target.value);}}/></label><ArchiveSource api={api} value={archiveSel} onChange={setArchiveSel}/><label>OHLCV candle array<textarea name="candles" rows="8" required={!archiveSel} disabled={Boolean(archiveSel)} value={candleDraft} onChange={e=>setCandleDraft(e.target.value)}/></label><CostModelFields prefix="bt-"/><ExecutionFields/><button disabled={busy}>Run historical backtest</button></form></section><BacktestResults api={api} result={result} onLoad={r=>{setResult(r.result);setBacktestCapital(String(r.config.initialCapital));setCandleDraft(JSON.stringify(r.candles));setStrategyDraft(JSON.stringify(r.config.strategy,null,2));setStrategyRef(r.result.strategyRef);}}/></>}
 {tab==='AI Workspace'&&<AiWorkspace api={api} onNavigate={navigate}/>}
 {tab==='Model Manager'&&<ModelManager api={api} onNavigate={navigate}/>}
 {tab==='Portfolio Research'&&<PortfolioBacktest api={api}/>}
 {tab==='ML Research'&&<MLResearch api={api}/>}
 {tab==='Connections'&&<Connections api={api} onHistory={candles=>{setCandleDraft(JSON.stringify(candles));setTab('Backtesting');}}/>}
 {tab==='Risk & Research'&&<RiskResearch api={api} account={account}/>}
 {tab==='Market Watch'&&<MarketWatch api={api} onNavigate={navigate}/>}
 {tab==='Option Chain'&&<OptionChain api={api}/>}
 {tab==='AI Opportunities'&&<AiOpportunities api={api} onNavigate={navigate} onChart={instrument=>{setChartInstrument(instrument);setTab('Trading Terminal');}}/>}
 {tab==='Scanner'&&<Scanner api={api} onChart={instrument=>{setChartInstrument(instrument);setTab('Trading Terminal');}}/>}
 {tab==='Trading Terminal'&&<TradingTerminal key={chartInstrument} api={api} initialInstrument={chartInstrument} onBacktest={candles=>{setCandleDraft(JSON.stringify(candles));setTab('Backtesting');}}/>}
 {(tab==='News'||tab==='Sandbox')&&<SandboxNews api={api} section={tab}/>}
 {tab==='Automation'&&<Automation api={api}/>}
 {tab==='Cluster'&&<Cluster api={api}/>}
 {tab==='Orders'&&<Orders api={api} onNavigate={navigate}/>}
 {tab==='Live Trading'&&<LiveTrading api={api} onNavigate={navigate}/>}
 {tab==='Settings'&&<Settings api={api} theme={theme} onTheme={onTheme} account={account} onNavigate={navigate} onAccountChanged={load}/>}
 {tab==='System'&&<><SystemHealth api={api}/><section className="capability-panel"><h2>Capability status</h2><p>Authenticated paper trading and historical research are available when the local database is healthy.</p><table><tbody>{[['Real-money execution','Locked'],['Live market feed','Upstox LTPC monitoring'],['Upstox / Zerodha','Read-only connections'],['AI cluster','Check AI Workspace'],['Data sources','Manual, historical and authorized quote monitoring']].map(([k,v])=><tr key={k}><td>{k}</td><td>{v}</td></tr>)}</tbody></table></section></>}
 </TerminalShell>;
}
createRoot(document.getElementById('root')).render(<App/>);
