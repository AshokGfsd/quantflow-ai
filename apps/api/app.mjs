import {CandidateRunner} from '../../packages/automation/candidate-runner.mjs';
import {ArchiveScheduler} from '../../packages/automation/archive-scheduler.mjs';
import {SentimentRunner} from '../../packages/news/runner.mjs';
import {transferArchive} from '../../packages/ai-client/archive-transfer.mjs';
import {portfolioBacktest} from '../../packages/strategy-engine/portfolio.mjs';
import {PendingMatcher} from '../../packages/automation/pending-matcher.mjs';
import {collectResearchContext} from '../../packages/ai-client/context.mjs';
import {WatchlistStore} from '../../packages/market-data/watchlists.mjs';
import {markPortfolio,markDay} from '../../packages/paper-store/valuation.mjs';
import {systemHealth} from '../../packages/security/health.mjs';
import {BacktestStore} from '../../packages/strategy-engine/store.mjs';
import {decodeTotpSecret,matchedStep} from '../../packages/security/totp.mjs';
import {PaperRunner} from '../../packages/automation/paper-runner.mjs';
import {AutomationControl} from '../../packages/automation/index.mjs';
import {AutomationCenter} from '../../packages/automation/control-center.mjs';
import {DailySchedule,scheduleHandlers} from '../../packages/automation/schedule.mjs';
import {SandboxService} from '../../packages/broker-adapters/sandbox.mjs';
import {NewsStore} from '../../packages/news/index.mjs';
import {FeedStore} from '../../packages/news/feeds.mjs';
import {loadArchiveCandles} from '../../packages/research/archive-range.mjs';
import express from 'express';
import {MarketFeed} from '../../packages/market-data/upstox-feed.mjs';
import {CalendarStore} from '../../packages/market-data/calendar-store.mjs';
import {nseCalendar,calendarSnapshot,istDate} from '../../packages/market-data/calendar.mjs';
import {recordRiskLimit} from '../../packages/automation/events.mjs';
import {HealthWatcher} from '../../packages/automation/watchers.mjs';
import {EmergencyControl} from '../../packages/automation/emergency.mjs';
import {CoreModelStore} from '../../packages/ml/core-model.mjs';
import {Scanner} from '../../packages/scanner/index.mjs';
import {ClusterMonitor,buildCommit} from '../../packages/cluster/index.mjs';
import {liveReadiness} from '../../packages/live/readiness.mjs';
import {ComplianceStore} from '../../packages/compliance/index.mjs';
import {taxReport,taxCsv,financialYear} from '../../packages/paper-store/tax-export.mjs';
import {resetPaperAccount,listResets,isArchiveId} from '../../packages/paper-store/reset.mjs';
import {ConversationStore} from '../../packages/ai-conversations/index.mjs';
import {Retention} from '../../packages/automation/retention.mjs';
import {ClusterStore} from '../../packages/cluster/store.mjs';
import {InstrumentStore} from '../../packages/market-data/instruments.mjs';
import {UserStore} from '../../packages/users/index.mjs';
import {IntegrationCenter} from '../../packages/integrations/index.mjs';
import {currentMode,inRegularSession} from '../../packages/automation/modes.mjs';
import {UpstoxTokenAutomation} from '../../packages/broker-adapters/token-request.mjs';
import {fetchHistory} from '../../packages/market-data/history.mjs';
import {exportStrategy} from '../../packages/strategy-store/files.mjs';
import {AuditLog,auditMiddleware} from '../../packages/security/audit.mjs';
import {MemorySessions} from './sessions.mjs';
import {randomBytes,createHash,scrypt,timingSafeEqual} from 'node:crypto';
import {promisify} from 'node:util';
import {backtest,validateStrategy} from '../../packages/strategy-engine/index.mjs';
const derive=promisify(scrypt);
const digest=s=>createHash('sha256').update(s).digest('hex');
export async function hashPassword(password){
 if(typeof password!=='string'||password.length<16||Buffer.byteLength(password)>256)throw Error('Password must be 16–256 bytes');
 const salt=randomBytes(16);
 const key=await derive(password,salt,64,{N:32768,r:8,p:1,maxmem:64*1024*1024});
 return salt.toString('hex')+':'+key.toString('hex');
}
const integer=(v,zero=false)=>{
 if(typeof v!=='string'||!/^(0|[1-9][0-9]{0,17})$/.test(v)||(!zero&&v==='0'))throw Error('Invalid integer paise or quantity');
 return BigInt(v);
};
function fields(v,keys){if(!v||typeof v!=='object'||Array.isArray(v)||Object.keys(v).some(k=>!keys.includes(k))||keys.some(k=>!Object.hasOwn(v,k)))throw Error('Invalid request fields');return v;}
const safeError=e=>/^(Invalid |Unknown paper account|Duplicate order|Order ID conflict|Order value limit|Position limit|Insufficient |Paper execution paused|Live execution unavailable|Quote required|Strategy too complex)/.test(e.message);
export function createApp({store,strategyStore,researchStore,aiConnection,brokerFactory,brokerPool,brokerKey,sessionStore=new MemorySessions(),automationEnabled=false,notifier,totpSecret,passwordHash,origin,webDir,readiness,clock=Date.now}){
 const url=new URL(origin);
 if(url.origin!==origin||!(url.protocol==='https:'||(url.protocol==='http:'&&['127.0.0.1','localhost'].includes(url.hostname))))throw Error('Invalid application origin');
 if(!/^[a-f0-9]{32}:[a-f0-9]{128}$/.test(passwordHash))throw Error('Invalid password hash');
 const totp=totpSecret?decodeTotpSecret(totpSecret):null;
 const [salt,hash]=passwordHash.split(':').map(x=>Buffer.from(x,'hex'));
 const sessionDigest=token=>digest(token+'\n'+passwordHash+'\n'+(totpSecret||''));
 const watchlists=brokerPool?new WatchlistStore(brokerPool):null;
 const backtests=brokerPool?new BacktestStore(brokerPool,strategyStore):null;
 const broker=brokerFactory?.(sessionStore);
 const compliance=brokerPool?new ComplianceStore({pool:brokerPool,clock}):null;
 const sandbox=brokerPool&&brokerKey?new SandboxService(brokerPool,brokerKey,{compliance}):null;
 // Re-check the static IP every 6 hours when one is registered; the result is kept in memory.
 if(automationEnabled&&compliance){const t=setInterval(()=>void compliance.row().then(r=>r.settings.staticIps.primary?compliance.checkStaticIp():null).catch(()=>{}),6*3600000);t.unref?.();setTimeout(()=>void compliance.row().then(r=>r.settings.staticIps.primary?compliance.checkStaticIp():null).catch(()=>{}),15000).unref?.();}
 const news=brokerPool&&broker?new NewsStore(brokerPool,broker):null;
 // Owner-added RSS/Atom sources (exchange announcements, regulator notices, news). Read every 30 minutes when automation is on.
 const feeds=brokerPool?new FeedStore(brokerPool,{clock}):null;
 if(automationEnabled&&feeds){const t=setInterval(()=>void feeds.refresh().catch(()=>{}),30*60000);t.unref?.();}
 const sentimentRunner=news&&aiConnection?new SentimentRunner({news,ai:aiConnection,clock}):null;if(automationEnabled)sentimentRunner?.start();
 const market=broker?new MarketFeed({authorize:()=>broker.marketFeedAuthorization()}):null;
 const calendar=brokerPool?new CalendarStore({pool:brokerPool,broker,clock}):null;
 if(calendar){if(automationEnabled)calendar.start();else void calendar.load().catch(()=>{});}
 store.bindMarketSnapshot?.(()=>market?.snapshot()??null);
 const automation=brokerPool?new AutomationControl({pool:brokerPool,store,strategies:strategyStore,broker,ai:aiConnection,market,notifier,clock}):null;
 const coreModel=brokerPool?new CoreModelStore({pool:brokerPool,ai:aiConnection,broker,clock}):null;
 const runner=brokerPool&&broker&&market&&strategyStore?new PaperRunner({pool:brokerPool,store,strategies:strategyStore,broker,market,event:automation?.event.bind(automation),model:coreModel,clock}):null;
 const pendingMatcher=market?new PendingMatcher({store,market,event:automation?.event.bind(automation),clock}):null;
 const emergency=new EmergencyControl({store,runner,pendingMatcher,market,event:automation?automation.event.bind(automation):null,clock});
 const watcher=automation?new HealthWatcher({broker,ai:aiConnection,market,store,event:automation.event.bind(automation),clock}):null;
 if(automationEnabled){automation?.start();runner?.start();pendingMatcher?.start();watcher?.start();}
 const scanner=broker&&strategyStore?new Scanner({broker,strategies:strategyStore,market,clock}):null;if(automationEnabled)scanner?.start();
 const cluster=new ClusterMonitor({ai:aiConnection??null,clock,store:brokerPool?new ClusterStore(brokerPool,{clock}):null});if(automationEnabled)cluster.start();
 const app=express(),secure=url.protocol==='https:',cookieName=secure?'__Host-qf':'qf_local';
 let loginBusy=false,backtestBusy=false,archiveBusy=false;
 const withArchiveLock=async fn=>{if(archiveBusy)throw Error('Invalid operation: archive transfer busy');archiveBusy=true;try{return await fn();}finally{archiveBusy=false;}};
 const candidateRunner=aiConnection?new CandidateRunner({ai:aiConnection,clock,inSession:()=>inRegularSession(clock())}):null;if(automationEnabled)candidateRunner?.start();
 const archiveScheduler=brokerPool&&broker&&aiConnection?new ArchiveScheduler({pool:brokerPool,broker,ai:aiConnection,withArchiveLock,clock}):null;
 if(automationEnabled)archiveScheduler?.start();
 const audit=brokerPool?new AuditLog({pool:brokerPool,clock}):null;
 const users=brokerPool?new UserStore(brokerPool,{clock}):null;
 if(automationEnabled&&audit){void audit.prune().catch(()=>{});setInterval(()=>void audit.prune().catch(()=>{}),86400000).unref?.();}
 app.disable('x-powered-by');
 // Upstox token request: the notifier webhook is called by Upstox's servers, so it is registered before the
 // same-origin check. It accepts only the secret URL, an outstanding request and a token for the same user.
 const tokens=brokerPool&&brokerKey&&broker?new UpstoxTokenAutomation({pool:brokerPool,key:brokerKey,origin,clock,event:automation?automation.event.bind(automation):null,isAuthorized:async()=>(await broker.status()).some(b=>b.provider==='upstox'&&b.authorized)}):null;
 if(broker&&tokens)broker.onAuthorized=(provider,profile)=>provider==='upstox'?tokens.recordUser(profile?.userId):null;
 if(automationEnabled)tokens?.start();
 // Start All and the daily schedule (master plan §28–29). Both act on paper automation only.
 const center=brokerPool?new AutomationCenter({readiness,store,strategies:strategyStore,broker,market,ai:aiConnection,runner,pendingMatcher,scanner,sentimentRunner,candidateRunner,reports:automation,compliance,coreModel,event:automation.event.bind(automation),clock}):null;
 async function linkedJobs(){
  const safe=async fn=>{try{return await fn();}catch{return null;}};
  const [t,p,a]=await Promise.all([safe(()=>tokens?.status()),safe(()=>automation?.preferences()),safe(()=>archiveScheduler?.status())]);
  return [
   {key:'BROKER_LOGIN_REQUEST',label:'Request broker authorization if required',time:t?.configured?t.requestTime:null,enabled:Boolean(t?.enabled),where:'Connections: Upstox token request',detail:t?.configured?(t.lastResult??'No request yet.'):'Not set up.'},
   {key:'SESSION',label:'Regular session workflow',time:'09:15–15:30',enabled:Boolean(center?.active),where:'Automation: Start All',detail:'Paper execution, pending matching and the scanner act only inside the regular session.'},
   {key:'DAILY_REPORT',label:'Daily activity report',time:p?.reportTime??null,enabled:Boolean(p?.enabled),where:'Automation: Daily activity report',detail:'Summary of the day\'s paper activity; not a profit and loss report.'},
   {key:'ARCHIVE_SYNC',label:'Historical archive sync',time:a?.time??null,enabled:Boolean(a?.enabled),where:'Automation: Archive schedule',detail:a?.enabled?'Copies the day\'s candles to the private archive.':'Off.'},
  ];
 }
 const schedule=center?new DailySchedule({pool:brokerPool,clock,linked:linkedJobs,handlers:scheduleHandlers({center,broker,store,runner,market,pendingMatcher,candidateRunner,ai:aiConnection,event:automation.event.bind(automation),clock})}):null;
 if(automationEnabled)void schedule?.start().catch(()=>{});
 // Retention and database storage (§12): daily prune of operational records only.
 const retention=brokerPool?new Retention({pool:brokerPool,clock,event:automation?automation.event.bind(automation):null}):null;
 if(automationEnabled)retention?.start();
 app.post('/api/brokers/upstox/token-webhook/:secret',express.json({limit:'8kb',strict:true}),async(req,res)=>{
  res.set({'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});
  if(!tokens)return res.status(404).json({status:'error'});
  try{await tokens.acceptWebhook(req.params.secret,req.body);res.json({status:'ok'});}catch{void audit?.security('WEBHOOK_REJECTED',req,'Upstox token webhook');res.status(400).json({status:'error'});}
 });
 app.use((req,res,next)=>{
  res.set({'X-Content-Type-Options':'nosniff','X-Frame-Options':'DENY','Referrer-Policy':'no-referrer','Cross-Origin-Resource-Policy':'same-origin','Permissions-Policy':'camera=(), microphone=(), geolocation=(), payment=(), usb=()','Content-Security-Policy':"default-src 'self'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self' data:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'"});
  if(secure)res.set('Strict-Transport-Security','max-age=31536000');
  if(/^\/api(?:\/|$)/i.test(req.path))res.set({'Cache-Control':'no-store','Pragma':'no-cache'});
  if(!['GET','HEAD'].includes(req.method)&&(req.get('origin')!==origin||!req.is('application/json'))){void audit?.security('ORIGIN_REJECTED',req,req.method+' '+req.path.slice(0,120));return res.status(403).json({error:'Origin or content type rejected'});}
  next();
 });
 app.use(express.json({limit:'1mb',strict:true,inflate:false}));
 const cookieOptions={httpOnly:true,secure,sameSite:'strict',path:'/',maxAge:8*60*60*1000};
 const getToken=req=>{
  const cookies=(req.headers.cookie||'').split(';').map(s=>s.trim()).filter(s=>s.startsWith(cookieName+'='));
  if(cookies.length!==1)return null;
  const token=cookies[0].slice(cookieName.length+1);
  return /^[a-f0-9]{64}$/.test(token)?sessionDigest(token):null;
 };
 app.get('/api/health',(req,res)=>res.json({service:'ready',mode:'PAPER',liveExecution:false,totpRequired:Boolean(totp)}));
 app.get('/api/ready',async(req,res)=>{const ready=Boolean(readiness&&await readiness().catch(()=>false));res.status(ready?200:503).json({ready,mode:'PAPER',liveExecution:false});});
 app.post('/api/login',async(req,res)=>{
  if(loginBusy)return res.status(429).json({error:'Login temporarily limited'});
  const p=req.body?.password;if(typeof p!=='string'||Buffer.byteLength(p)>256||p.length===0||Object.keys(req.body).some(k=>!['password','totp'].includes(k)))return res.status(400).json({error:'Invalid login'});
  loginBusy=true;
  try{
   if(await sessionStore.failures()>=5){void audit?.security('LOGIN_LIMITED',req);return res.status(429).json({error:'Login temporarily limited'});}
   const key=await derive(p,salt,64,{N:32768,r:8,p:1,maxmem:64*1024*1024});
   const step=totp?matchedStep(totp,req.body.totp,clock()):null;
   if(!timingSafeEqual(key,hash)||(totp&&(step===null||!await sessionStore.consumeTotp(step)))){await sessionStore.recordFailure();void audit?.security('LOGIN_FAILED',req,timingSafeEqual(key,hash)?'Authenticator code rejected':'Password rejected');return res.status(401).json({error:'Invalid login'});}
   await sessionStore.clearFailures();const token=randomBytes(32).toString('hex');
   await sessionStore.replace(sessionDigest(token),cookieOptions.maxAge/1000);
   void audit?.security('LOGIN_SUCCEEDED',req);
   void users?.signedIn().catch(()=>{});
   res.cookie(cookieName,token,cookieOptions).json({authenticated:true});
  }finally{loginBusy=false;}
 });
 if(broker)app.get('/api/brokers/:provider/callback',async(req,res)=>{
  const provider=req.params.provider;
  const cookieName2=(secure?'__Host-':'')+'qf_oauth_'+provider;
  const cookie=(req.headers.cookie||'').split(';').map(x=>x.trim()).find(x=>x.startsWith(cookieName2+'='))?.slice(cookieName2.length+1);
  if(!['upstox','zerodha'].includes(provider))return res.status(400).json({error:'Invalid broker'});
  res.clearCookie(cookieName2,{httpOnly:true,secure,sameSite:'lax',path:'/'});
  try{await broker.finish(provider,req.query.state,cookie,provider==='upstox'?req.query.code:req.query.request_token);res.redirect(303,'/?broker=authorized');}
  catch{res.redirect(303,'/?broker=authorization_failed');}
 });
 app.use('/api',async(req,res,next)=>{
  const token=getToken(req);
  if(!await sessionStore.valid(token)){if(req.path!=='/session')void audit?.security('SESSION_REJECTED',req,req.method+' /api'+req.path.slice(0,120));return res.status(401).json({error:'Authentication required'});}
  req.sessionToken=token;next();
 });
 if(audit)app.use('/api',auditMiddleware(audit));
 // Integration center (§10): one card per service, with real status and a test where one exists.
 const integrations=new IntegrationCenter({origin,aiOrigin:aiConnection?.origin??null,broker,market,ai:aiConnection??null,sentiment:aiConnection?()=>aiConnection.sentimentStatus():null,telegram:notifier?.test?notifier:null,pool:brokerPool,buildCommit:buildCommit(),clock});
 app.get('/api/integrations',async(req,res)=>res.json(await integrations.cards()));
 app.post('/api/integrations/:id/test',async(req,res)=>{fields(req.body,[]);res.json(await integrations.test(req.params.id));});
 app.get('/api/user',async(req,res)=>{if(!users)return res.status(503).json({error:'Database unavailable'});res.json({...await users.profile(),settings:await users.settings()});});
 app.post('/api/user/settings',async(req,res)=>{if(!users)return res.status(503).json({error:'Database unavailable'});res.json(await users.update(req.body));});
 app.get('/api/security/events',async(req,res)=>{if(!audit)return res.status(503).json({error:'Database unavailable'});res.json(await audit.securityEvents(200));});
 app.get('/api/audit-log',async(req,res)=>{if(!audit)return res.status(503).json({error:'Database unavailable'});res.json(await audit.entries(200));});
 if(automation){
  app.get('/api/automation/telegram',async(req,res)=>res.json(notifier?await notifier.status():{configured:false}));
  // Telegram setup (§30): bot token, chat verification, test message, disconnect. The token is never sent back.
  const telegram=fn=>async(req,res)=>{if(!notifier?.setToken)return res.status(503).json({error:'Telegram setup unavailable'});res.json(await fn(req.body));};
  app.post('/api/automation/telegram/token',telegram(b=>notifier.setToken(fields(b,['token']).token)));
  app.post('/api/automation/telegram/link',telegram(b=>{fields(b,[]);return notifier.startLink();}));
  app.post('/api/automation/telegram/verify',telegram(b=>notifier.checkLink(fields(b,['code']).code)));
  app.post('/api/automation/telegram/test',telegram(b=>{fields(b,[]);return notifier.test();}));
  app.post('/api/automation/telegram/disconnect',telegram(b=>{fields(b,[]);return notifier.disconnect();}));
  app.get('/api/automation/status',async(req,res)=>{const s=await automation.status(),p=runner?await runner.status():{available:false,enabled:false,liveExecution:false};res.json({...s,mode:s.mode==='EMERGENCY_STOP'?s.mode:p.enabled?'PAPER_TRADING':s.mode,automaticOrderExecution:p.enabled||Boolean(pendingMatcher?.status().enabled),automaticPending:pendingMatcher?.status()??null,automaticPaper:p});});
  app.get('/api/automation/archive-sync',async(req,res)=>res.json(archiveScheduler?await archiveScheduler.status():{available:false,enabled:false,requiresRearm:false,time:'18:00',series:[],runs:[],executionAllowed:false}));
  app.post('/api/automation/archive-sync',async(req,res)=>{if(!archiveScheduler)return res.status(503).json({error:'Archive scheduler unavailable'});res.json(await archiveScheduler.configure(fields(req.body,['enabled','time','series','confirmation'])));});
  app.get('/api/automation/paper',async(req,res)=>res.json(runner?await runner.status():{available:false,enabled:false,liveExecution:false}));
  app.get('/api/automation/paper/decisions',async(req,res)=>res.json(runner?await runner.list():[]));
  app.post('/api/automation/paper/arm',async(req,res)=>{if(!runner||!automationEnabled)return res.status(503).json({error:'Paper runner unavailable'});res.json(await runner.arm(fields(req.body,Object.hasOwn(req.body??{},'assignments')?['assignments','confirmation']:[...['strategyId','version',Object.hasOwn(req.body??{},'instruments')?'instruments':'instrument','confirmation'],...(Object.hasOwn(req.body??{},'protection')?['protection']:[])])));});
  app.post('/api/automation/paper/disarm',async(req,res)=>{fields(req.body,[]);res.json(runner?await runner.disarm():{available:false,enabled:false});});
  app.post('/api/automation/schedule',async(req,res)=>res.json(await automation.configure(fields(req.body,['enabled','reportTime']))));
  app.get('/api/automation/events',async(req,res)=>res.json(await automation.events()));
  app.post('/api/automation/acknowledge',async(req,res)=>res.json(await automation.acknowledge(fields(req.body,['id']).id)));
  app.get('/api/automation/reports',async(req,res)=>res.json(await automation.reports()));
  app.post('/api/automation/report',async(req,res)=>{fields(req.body,[]);res.json(await automation.report());});
  // Start All (§28): checks first, then only the paper operations whose checks pass. Never live.
  app.get('/api/automation/center',async(req,res)=>res.json(await center.status()));
  app.post('/api/automation/center/check',async(req,res)=>{fields(req.body,[]);await center.checks();res.json(await center.status());});
  app.post('/api/automation/center/start',async(req,res)=>res.json(await center.startAll(fields(req.body,['operations','confirmation']))));
  app.post('/api/automation/center/stop',async(req,res)=>{fields(req.body,[]);res.json(await center.stopAll());});
  // Daily schedule (§29): configurable times on NSE trading days, with run history.
  app.get('/api/storage',async(req,res)=>res.json(await retention.status()));
  app.post('/api/storage/retention',async(req,res)=>res.json(await retention.configure(fields(req.body,['rules','quotaGiB']))));
  app.post('/api/storage/prune',async(req,res)=>{fields(req.body,[]);await retention.prune();res.json(await retention.status());});
  app.get('/api/automation/jobs',async(req,res)=>res.json(await schedule.status()));
  app.post('/api/automation/jobs',async(req,res)=>res.json(await schedule.configure(fields(req.body,['jobs']).jobs)));
  app.post('/api/automation/jobs/run',async(req,res)=>res.json(await schedule.runNow(fields(req.body,['key']).key)));
  app.post('/api/automation/stop',async(req,res)=>{fields(req.body,[]);center?.reset();candidateRunner?.disable();archiveScheduler?.disable();sentimentRunner?.disable();await pendingMatcher?.disarm();await runner?.disarm();await automation.configure({enabled:false,reportTime:(await automation.preferences()).reportTime});market?.stop();await store.setHalted('owner',true);await automation.event('EMERGENCY_STOP','Paper execution paused and quote monitoring stopped.').catch(()=>{});res.json(await automation.status());});
 }
 app.get('/api/sandbox/status',async(req,res)=>res.json(sandbox?await sandbox.status():{configured:false,available:false,liveExecution:false}));
 if(sandbox){
  app.post('/api/sandbox/setup',async(req,res)=>res.json(await sandbox.setup(fields(req.body,['token']).token)));
  app.get('/api/sandbox/commands',async(req,res)=>res.json(await sandbox.list()));
  app.post('/api/sandbox/commands',async(req,res)=>res.json(await sandbox.submit(fields(req.body,['id','action','targetId','input']))));
  app.post('/api/sandbox/review',async(req,res)=>{const v=fields(req.body,['id','confirmation']);res.json(await sandbox.review(v.id,v.confirmation));});
 }
 app.get('/api/news',async(req,res)=>res.json(news?await news.list():[]));
 app.get('/api/news/feeds',async(req,res)=>{if(!feeds)return res.status(503).json({error:'News feeds unavailable'});res.json(await feeds.list());});
 app.post('/api/news/feeds',async(req,res)=>{if(!feeds)return res.status(503).json({error:'News feeds unavailable'});res.json(await feeds.add(fields(req.body,['name','url','language','kind'])));});
 app.post('/api/news/feeds/:id/enabled',async(req,res)=>{if(!feeds)return res.status(503).json({error:'News feeds unavailable'});res.json(await feeds.setEnabled(req.params.id,fields(req.body,['enabled']).enabled));});
 app.post('/api/news/feeds/:id/remove',async(req,res)=>{if(!feeds)return res.status(503).json({error:'News feeds unavailable'});fields(req.body,[]);res.json(await feeds.remove(req.params.id));});
 app.post('/api/news/feeds/refresh',async(req,res)=>{if(!feeds)return res.status(503).json({error:'News feeds unavailable'});const {id}=fields(req.body,['id']);res.json(await feeds.refresh(id??null));});
 app.get('/api/news/sentiment-status',async(req,res)=>res.json(sentimentRunner?.status()??{available:false,enabled:false,busy:false,last:null,executionAllowed:false}));
 app.post('/api/news/sentiment-enable',async(req,res)=>{if(!sentimentRunner)return res.status(503).json({error:'Sentiment worker unavailable'});res.json(await sentimentRunner.enable(fields(req.body,['confirmation']).confirmation));});
 app.post('/api/news/sentiment-disable',async(req,res)=>{fields(req.body,[]);res.json(sentimentRunner?.disable()??{available:false,enabled:false,executionAllowed:false});});
 app.post('/api/news/sentiment-process',async(req,res)=>{fields(req.body,[]);if(!sentimentRunner?.status().enabled)throw Error('Invalid operation: enable private sentiment first');await sentimentRunner.tick();res.json(sentimentRunner.status());});
 app.get('/api/news/sentiment-export',async(req,res)=>{if(!news)return res.status(503).json({error:'News provider unavailable'});res.json(await news.exportSentiment());});
 app.post('/api/news/sentiment-import',async(req,res)=>{if(!news)return res.status(503).json({error:'News provider unavailable'});res.json(await news.importSentiment(req.body));});
 app.post('/api/news/refresh',async(req,res)=>{if(!news)return res.status(503).json({error:'News provider unavailable'});res.json(await news.refresh(fields(req.body,['instruments']).instruments));});
 if(watchlists){
  app.get('/api/market/watchlists',async(req,res)=>res.json(await watchlists.list()));
  app.post('/api/market/watchlists',async(req,res)=>res.json(await watchlists.save(fields(req.body,['id','revision','name','instruments']))));
  app.post('/api/market/watchlists/:id/remove',async(req,res)=>res.json(await watchlists.remove(req.params.id,fields(req.body,['revision']).revision)));
 }
 // Broker search first; every result is remembered. When the broker can't answer, the local copy is searched instead.
 const instruments=brokerPool?new InstrumentStore(brokerPool,{clock}):null;
 app.post('/api/market/search',async(req,res)=>{
  const v=fields(req.body,['query','page']);
  if(broker){
   try{const r=await broker.access('upstox','searchInstruments',v);await instruments?.remember(r.items).catch(()=>{});return res.json(r);}
   catch(e){if(!instruments||/^Invalid instrument search/.test(e.message))throw e;}
  }else if(!instruments)return res.status(503).json({error:'Broker connection unavailable'});
  res.json({items:await instruments.search(v.query),page:1,hasNext:false,source:'LOCAL_INSTRUMENT_CACHE',note:'The broker search is unavailable, so these come from instruments found in earlier searches.'});
 });
 app.get('/api/instruments/names',async(req,res)=>{if(!instruments)return res.json({});const keys=typeof req.query.keys==='string'?req.query.keys.split(',').slice(0,200):[];res.json(await instruments.names(keys));});
 app.post('/api/market/depth',async(req,res)=>{if(!broker)return res.status(503).json({error:'Broker connection unavailable'});res.json(await broker.access('upstox','depth',fields(req.body,['instrument'])));});
 app.post('/api/market/option-chain',async(req,res)=>{if(!broker)return res.status(503).json({error:'Broker connection unavailable'});res.json(await broker.access('upstox','optionChain',fields(req.body,['underlying','expiry'])));});
 app.get('/api/market/calendar',(req,res)=>res.json(calendar?calendar.status():{...calendarSnapshot(nseCalendar,clock()),lastSyncError:null}));
 app.post('/api/market/calendar/sync',async(req,res)=>{fields(req.body,[]);if(!calendar||!broker)return res.status(503).json({error:'Broker connection unavailable'});res.json(await calendar.sync());});
 // Read-only pre-live checklist. Live order placement does not exist; the mode is always LOCKED.
 app.get('/api/live/readiness',async(req,res)=>res.json(await liveReadiness({totpRequired:Boolean(totp),broker,store,compliance,clock})));
 const needCompliance=res=>{if(!compliance){res.status(503).json({error:'Database unavailable'});return true;}return false;};
 app.get('/api/compliance',async(req,res)=>{if(needCompliance(res))return;res.json(await compliance.status());});
 app.post('/api/compliance',async(req,res)=>{if(needCompliance(res))return;const {settings,revision}=fields(req.body,['settings','revision']);const r=await compliance.save(settings,revision);await automation?.event('COMPLIANCE_CHANGED','Compliance settings changed (revision '+r.revision+'); review required.','compliance:'+r.revision).catch(()=>{});res.json(r);});
 app.post('/api/compliance/review',async(req,res)=>{if(needCompliance(res))return;const {revision,confirmation,note}=fields(req.body,['revision','confirmation','note']);res.json(await compliance.review(revision,confirmation,note));});
 app.post('/api/compliance/static-ip-check',async(req,res)=>{if(needCompliance(res))return;fields(req.body,[]);res.json(await compliance.checkStaticIp());});
 app.get('/api/compliance/export',async(req,res)=>{if(needCompliance(res))return;res.json(await compliance.exportFile());});
 app.get('/api/mode',async(req,res)=>res.json(await currentMode({store,runner,broker,market,backtesting:()=>backtestBusy,clock})));
 app.get('/api/cluster',async(req,res)=>res.json(await cluster.snapshot()));
 app.post('/api/cluster/control',async(req,res)=>{const {action,confirmation}=fields(req.body,['action','confirmation']);if(!aiConnection)return res.status(503).json({error:'AI origin not configured'});const result=await aiConnection.nodeControl(action,confirmation);await automation?.event('AI_SERVER_MAINTENANCE',action==='restart-gateway'?'AI gateway restart requested from the Cluster page.':'AI model memory freed from the Cluster page.','cluster:'+action+':'+clock()).catch(()=>{});setTimeout(()=>void cluster.beat(),action==='restart-gateway'?15000:0).unref?.();res.json(result);});
 app.post('/api/cluster/heartbeat',async(req,res)=>{fields(req.body,[]);await cluster.beat();res.json(await cluster.snapshot());});
 app.get('/api/scanner',(req,res)=>{if(!scanner)return res.status(503).json({error:'Scanner needs a broker connection'});res.json(scanner.snapshot());});
 app.post('/api/scanner/config',(req,res)=>{if(!scanner)return res.status(503).json({error:'Scanner needs a broker connection'});res.json(scanner.configure(fields(req.body,['instruments','intervalMinutes','enabled'])));});
 // A manual scan starts in the background and can take a minute or more; poll GET /api/scanner for progress.
 app.post('/api/scanner/run',(req,res)=>{if(!scanner)return res.status(503).json({error:'Scanner needs a broker connection'});fields(req.body,[]);if(scanner.running)return res.status(409).json({error:'A scan is already running'});if(!scanner.config.instruments.length)return res.status(400).json({error:'Add instruments to the scanner first'});void scanner.run().catch(()=>{});res.status(202).json({...scanner.snapshot(),running:true});});
 app.get('/api/market/status',(req,res)=>res.json(market?market.snapshot():{state:'UNAVAILABLE',quotes:[],instruments:[],executionAllowed:false}));
 // Adds instruments to the live feed, keeping what is already watched (indices and F&O included).
 app.post('/api/market/watch',(req,res)=>{if(!market)return res.status(503).json({error:'Broker connection unavailable'});const add=fields(req.body,['instruments']).instruments;const s=market.snapshot(),current=['CONNECTED','CONNECTING','RECONNECTING'].includes(s.state)?s.instruments:[];res.json(market.start([...new Set([...current,...(Array.isArray(add)?add:[null])])]));});
 app.post('/api/market/start',(req,res)=>{if(!market)return res.status(503).json({error:'Broker connection unavailable'});res.json(market.start(fields(req.body,['instruments']).instruments));});
 app.post('/api/market/stop',async(req,res)=>{await pendingMatcher?.disarm();await runner?.disarm();res.json(market?market.stop():{state:'UNAVAILABLE',quotes:[],instruments:[]});});
 app.get('/api/brokers',async(req,res)=>res.json(broker?await broker.status():[]));
 app.post('/api/brokers/upstox/analytics-token',async(req,res)=>{if(!broker)return res.status(503).json({error:'Broker connection unavailable'});const {token,expiresOn}=fields(req.body,['token','expiresOn']);res.json(await broker.setAnalyticsToken(token,expiresOn));});
 app.post('/api/brokers/upstox/access-token',async(req,res)=>{if(!broker)return res.status(503).json({error:'Broker connection unavailable'});const {token}=fields(req.body,['token']);archiveScheduler?.disable();await pendingMatcher?.disarm();await runner?.disarm();market.stop();res.json(await broker.setAccessToken(token));});
 app.post('/api/brokers/upstox/analytics-token/remove',async(req,res)=>{if(!broker)return res.status(503).json({error:'Broker connection unavailable'});fields(req.body,[]);res.json(await broker.removeAnalyticsToken());});
 app.get('/api/brokers/upstox/token-request',async(req,res)=>{if(!tokens)return res.status(503).json({error:'Broker connection unavailable'});res.json(await tokens.status());});
 app.post('/api/brokers/upstox/token-request/settings',async(req,res)=>{if(!tokens)return res.status(503).json({error:'Broker connection unavailable'});res.json(await tokens.configure(fields(req.body,Object.hasOwn(req.body??{},'rotate')?['enabled','requestTime','rotate']:['enabled','requestTime'])));});
 app.post('/api/brokers/upstox/token-request',async(req,res)=>{if(!tokens)return res.status(503).json({error:'Broker connection unavailable'});fields(req.body,[]);res.json(await tokens.request('manual'));});
 if(broker){
  app.post('/api/brokers/:provider/setup',async(req,res)=>{const v=fields(req.body,['apiKey','apiSecret']);archiveScheduler?.disable();if(req.params.provider==='upstox'){await pendingMatcher?.disarm();await runner?.disarm();market.stop();}res.json(await broker.setup(req.params.provider,v));});
  app.post('/api/brokers/:provider/authorize',async(req,res)=>{archiveScheduler?.disable();if(req.params.provider==='upstox'){await pendingMatcher?.disarm();await runner?.disarm();market.stop();}const result=await broker.start(req.params.provider,req.sessionToken);res.cookie((secure?'__Host-':'')+'qf_oauth_'+req.params.provider,result.state,{httpOnly:true,secure,sameSite:'lax',path:'/',maxAge:300000});res.json({url:result.url});});
  app.post('/api/brokers/:provider/disconnect',async(req,res)=>{archiveScheduler?.disable();if(req.params.provider==='upstox'){await pendingMatcher?.disarm();await runner?.disarm();market.stop();}res.json(await broker.disconnect(req.params.provider));});
  app.get('/api/brokers/:provider/data/:resource',async(req,res)=>{if(!['profile','funds','holdings','positions','orders','trades'].includes(req.params.resource))throw Error('Invalid broker resource');res.json({provider:req.params.provider,source:'BROKER_READ_ONLY',data:await broker.access(req.params.provider,req.params.resource),retrievedAt:new Date().toISOString()});});
  app.post('/api/brokers/:provider/history-sync',async(req,res)=>{
   if(!aiConnection)return res.status(503).json({error:'AI server not configured'});
   const v=fields(req.body,['instrument','from','to','interval','confirmation']);
   if(v.confirmation!=='TRANSFER_AUTHORIZED_HISTORY')throw Error('Invalid archive transfer approval');
   if(archiveBusy)return res.status(429).json({error:'Archive transfer busy'});
   archiveBusy=true;try{
    await aiConnection.archiveStatus();
    const batch=await broker.access(req.params.provider,'historical',{instrument:v.instrument,from:v.from,to:v.to,interval:v.interval});
    res.json(await transferArchive(batch,part=>aiConnection.archiveImport(part)));
   }finally{archiveBusy=false;}
  });
  // Long ranges are split into the spans one broker request allows and fetched one after another.
  app.post('/api/brokers/:provider/history',async(req,res)=>res.json(await fetchHistory(broker,req.params.provider,fields(req.body,['instrument','from','to','interval']),{today:new Date(clock()+19800000).toISOString().slice(0,10)})));
 }
 app.get('/api/ai/status',async(req,res)=>res.json(aiConnection?await aiConnection.status():{configured:false,paired:false,reachable:false,models:[]}));
 app.post('/api/ai/pair',async(req,res)=>{if(!aiConnection)return res.status(503).json({error:'AI origin not configured'});const {code}=fields(req.body,['code']);candidateRunner?.disable();sentimentRunner?.disable();archiveScheduler?.disable();const out=await aiConnection.pair(code);void audit?.security('AI_PAIRED',req,aiConnection.origin);res.json(out);});
 app.post('/api/ai/disconnect',async(req,res)=>{if(!aiConnection)return res.status(503).json({error:'AI origin not configured'});candidateRunner?.disable();sentimentRunner?.disable();archiveScheduler?.disable();const out=await aiConnection.disconnect();void audit?.security('AI_DISCONNECTED',req,aiConnection.origin);res.json(out);});
 app.post('/api/ai/rotate-key',async(req,res)=>{if(!aiConnection)return res.status(503).json({error:'AI origin not configured'});fields(req.body,[]);const out=await aiConnection.rotate();void audit?.security(out.rotated?'AI_KEY_ROTATED':'AI_KEY_ROTATION_PENDING',req,aiConnection.origin);res.json(out);});
 app.post('/api/ai/confirm-rotation',async(req,res)=>{if(!aiConnection)return res.status(503).json({error:'AI origin not configured'});fields(req.body,[]);const out=await aiConnection.confirmRotation();void audit?.security('AI_KEY_ROTATED',req,aiConnection.origin);res.json(out);});
 app.get('/api/ai/pairing-audit',async(req,res)=>{if(!aiConnection)return res.status(503).json({error:'AI origin not configured'});res.json(await aiConnection.pairingAudit());});
 app.get('/api/ml/core-model',async(req,res)=>{if(!coreModel)return res.status(503).json({error:'Database unavailable'});res.json(await coreModel.status());});
 app.post('/api/ml/core-model/sync',async(req,res)=>{if(!coreModel)return res.status(503).json({error:'Database unavailable'});res.json(await coreModel.sync(fields(req.body,['confirmation']).confirmation));});
 app.get('/api/ml/core-model/registry',async(req,res)=>{if(!coreModel)return res.status(503).json({error:'Database unavailable'});res.json(await coreModel.registry());});
 app.post('/api/ml/core-model/activate',async(req,res)=>{if(!coreModel)return res.status(503).json({error:'Database unavailable'});const v=fields(req.body,['id','confirmation']);res.json(await coreModel.activate(v.id,v.confirmation));});
 app.get('/api/ml/core-model/registry/:id/paper-check',async(req,res)=>{if(!coreModel)return res.status(503).json({error:'Database unavailable'});const id=Number(req.params.id);if(!Number.isSafeInteger(id)||id<1)throw Error('Invalid model registry entry');res.json(await coreModel.paperCheck(id));});
 app.post('/api/ml/core-model/reject',async(req,res)=>{if(!coreModel)return res.status(503).json({error:'Database unavailable'});res.json(await coreModel.reject(fields(req.body,['id']).id));});
 app.post('/api/ml/core-model/remove',async(req,res)=>{fields(req.body,[]);if(!coreModel)return res.status(503).json({error:'Database unavailable'});res.json(await coreModel.remove());});
 app.post('/api/ml/core-predict',async(req,res)=>{if(!coreModel)return res.status(503).json({error:'Database unavailable'});res.json(await coreModel.predict(fields(req.body,['provider','instrument','interval','from','to'])));});
 app.get('/api/ai/ml/candidate-status',async(req,res)=>res.json(candidateRunner?.status()??{available:false,enabled:false,policy:null,busy:false,last:null,executionAllowed:false}));
 app.post('/api/ai/ml/candidate-arm',async(req,res)=>{if(!candidateRunner)return res.status(503).json({error:'Candidate runner unavailable'});res.json(candidateRunner.arm(fields(req.body,['provider','instrument','interval','windowRows','minNewRows','costBps','confirmation'])));});
 app.post('/api/ai/ml/candidate-stop',async(req,res)=>{fields(req.body,[]);res.json(candidateRunner?.disable()??{enabled:false,executionAllowed:false});});
 app.post('/api/ai/ml/candidate-check',async(req,res)=>{fields(req.body,[]);if(!candidateRunner?.status().enabled)throw Error('Invalid operation: arm candidate runner first');await candidateRunner.tick();res.json(candidateRunner.status());});
 app.get('/api/ai/ml/status',async(req,res)=>{if(!aiConnection)return res.status(503).json({error:'AI origin not configured'});res.json(await aiConnection.ml('status'));});
 for(const [action,keys] of Object.entries({train:['id','series','costBps'],promote:['jobId','minTestRows','maxBrier','confirmation'],revoke:[],monitor:['series','maxBrier','maxMeanShift'],predict:['provider','instrument','interval','from','to']})){
  app.post('/api/ai/ml/'+action,async(req,res)=>{
   if(!aiConnection)return res.status(503).json({error:'AI origin not configured'});
   // Training runs outside the NSE session by default, so the AI server stays free while the market is open.
   let body=req.body;
   if(action==='train'){const {duringMarketHours,...rest}=body??{};if(duringMarketHours!==undefined&&typeof duringMarketHours!=='boolean')throw Error('Invalid training override');if(inRegularSession(clock())&&duringMarketHours!==true)throw Error('Invalid operation: training waits until the market closes (09:15–15:30 IST on trading days). Choose "Train during market hours" to run it now.');body=rest;}
   res.json(await aiConnection.ml(action,fields(body,keys)));
  });
 }
 app.post('/api/ai/archive/candles',async(req,res)=>{if(!aiConnection)return res.status(503).json({error:'AI origin not configured'});const v=fields(req.body,['provider','instrument','interval','first','last']);res.json(await loadArchiveCandles(aiConnection,v));});
 app.get('/api/ai/archive-status',async(req,res)=>{if(!aiConnection)return res.status(503).json({error:'AI origin not configured'});res.json(await aiConnection.archiveStatus());});
 app.get('/api/ai/model-status',async(req,res)=>{if(!aiConnection)return res.status(503).json({error:'AI origin not configured'});res.json(await aiConnection.modelStatus());});
 app.post('/api/ai/model-settings',async(req,res)=>{if(!aiConnection)return res.status(503).json({error:'AI origin not configured'});res.json(await aiConnection.modelSettings(fields(req.body,['model','contextLength','maxTokens','timeoutSeconds'])));});
 app.post('/api/ai/model-control',async(req,res)=>{if(!aiConnection)return res.status(503).json({error:'AI origin not configured'});const {model,action}=fields(req.body,['model','action']);res.json(await aiConnection.control(model,action));});
 app.post('/api/ai/strategy',async(req,res)=>{if(!aiConnection)return res.status(503).json({error:'AI origin not configured'});const {model,prompt}=fields(req.body,['model','prompt']);res.json(await aiConnection.strategy(model,prompt));});
 app.post('/api/ai/context-chat',async(req,res)=>{
  if(!aiConnection)return res.status(503).json({error:'AI origin not configured'});
  const v=fields(req.body,['model','prompt','contextScope','confirmation',...['fallbackModel','history'].filter(k=>Object.hasOwn(req.body??{},k))]);
  if(v.confirmation!=='SEND_PRIVATE_RESEARCH_CONTEXT'||typeof v.prompt!=='string'||!v.prompt.trim()||v.prompt.length>2000)throw Error('Invalid context chat approval or prompt');
  const context=await collectResearchContext(v.contextScope,{store,market,runner,backtests,scanner,clock});
  const answer=await aiConnection.contextChat(v.model,v.prompt,context,v.fallbackModel,v.history);
  res.json({...answer,context});
 });
 // Saved research conversations: on Core only, written when the owner has saving turned on.
 const conversations=brokerPool?new ConversationStore(brokerPool,{clock}):null;
 const needConversations=fn=>async(req,res)=>{if(!conversations)return res.status(503).json({error:'Database unavailable'});res.json(await fn(req));};
 app.get('/api/ai/conversations',needConversations(()=>conversations.list()));
 app.get('/api/ai/conversations/:id',needConversations(req=>conversations.get(req.params.id)));
 app.post('/api/ai/conversations/turn',needConversations(req=>{const v=fields(req.body,['conversationId','question','answer']);return conversations.addTurn(v);}));
 app.post('/api/ai/conversations/:id/rename',needConversations(req=>conversations.rename(req.params.id,fields(req.body,['title']).title)));
 app.post('/api/ai/conversations/:id/remove',needConversations(req=>{fields(req.body,[]);return conversations.remove(req.params.id);}));
 app.post('/api/ai/chat-stream',async(req,res)=>{
  if(!aiConnection)return res.status(503).json({error:'AI origin not configured'});
  const v=fields(req.body,['model','prompt',...['fallbackModel','history','contextScope','confirmation'].filter(k=>Object.hasOwn(req.body??{},k))]);
  let context=null;
  if(v.contextScope!==undefined){
   if(v.confirmation!=='SEND_PRIVATE_RESEARCH_CONTEXT'||typeof v.prompt!=='string'||!v.prompt.trim()||v.prompt.length>2000)throw Error('Invalid context chat approval or prompt');
   context=await collectResearchContext(v.contextScope,{store,market,runner,backtests,scanner,clock});
  }else if(v.confirmation!==undefined)throw Error('Invalid context chat approval or prompt');
  const abort=new AbortController();res.on('close',()=>abort.abort());
  const events=aiConnection.chatStream({model:v.model,prompt:v.prompt,fallbackModel:v.fallbackModel??null,history:v.history??[],context,signal:abort.signal});
  const first=await events.next();
  res.status(200).set({'Content-Type':'application/x-ndjson; charset=utf-8','Cache-Control':'no-store','X-Accel-Buffering':'no'});res.flushHeaders();
  const write=e=>res.write(JSON.stringify(e)+'\n');
  if(context)write({type:'context',context});
  if(!first.done)write(first.value);
  for await(const e of events){if(abort.signal.aborted)break;write(e);}
  res.end();
 });
 app.post('/api/ai/chat',async(req,res)=>{if(!aiConnection)return res.status(503).json({error:'AI origin not configured'});const {model,prompt,fallbackModel,history}=fields(req.body,['model','prompt',...['fallbackModel','history'].filter(k=>Object.hasOwn(req.body??{},k))]);res.json(await aiConnection.chat(model,prompt,fallbackModel,history));});
 app.get('/api/session',(req,res)=>res.json({authenticated:true,mode:'PAPER'}));
 app.post('/api/logout',async(req,res)=>{await sessionStore.revoke(req.sessionToken);void audit?.security('LOGOUT',req);res.clearCookie(cookieName,{httpOnly:true,secure,sameSite:'strict',path:'/'}).json({authenticated:false});});
 app.post('/api/paper/account',async(req,res)=>{
  const v=fields(req.body,['cash','maxOrderValue','maxPositionQuantity','maxQuoteAgeMs']);
  await store.createAccount('owner',integer(v.cash,true),{maxOrderValue:integer(v.maxOrderValue),maxPositionQuantity:integer(v.maxPositionQuantity),maxQuoteAgeMs:v.maxQuoteAgeMs});
  res.status(201).json(await store.snapshot('owner'));
 });
 app.get('/api/paper/account',async(req,res)=>res.json(await store.snapshot('owner')));
 // Account reset: the old ledger moves to a halted archive account; automation must be stopped first.
 app.post('/api/paper/account/reset',async(req,res)=>{
  if(!brokerPool)return res.status(503).json({error:'Database unavailable'});
  const guard=async()=>{if((await runner?.status())?.enabled||pendingMatcher?.status().enabled)throw Error('Invalid operation: stop paper automation and pending matching first (Stop All on Automation)');};
  const out=await resetPaperAccount(brokerPool,fields(req.body,['cash','confirmation']),{clock,guard});
  await automation?.event('PAPER_ACCOUNT_RESET',`Virtual account reset; ${out.fills} fill(s) archived as ${out.archivedAccountId}.`,'paper-reset:'+out.archivedAccountId).catch(()=>{});
  res.json(out);
 });
 app.get('/api/paper/account/resets',async(req,res)=>res.json(brokerPool?await listResets(brokerPool):[]));
 // Archived ledgers stay readable: ?account=owner:archived:<ms> for history and tax export.
 const ledgerAccount=async q=>{if(q===undefined)return 'owner';if(!isArchiveId(q)||!brokerPool||!(await listResets(brokerPool)).some(r=>r.archivedAccountId===q))throw Error('Invalid archived account');return q;};
 app.get('/api/paper/valuation',async(req,res)=>{const book=await store.accounting('owner'),feed=market?.snapshot(),now=clock();res.json({...markPortfolio(book,feed,now),day:markDay(book,feed,now)});});
 app.get('/api/paper/export',async(req,res)=>res.json({mode:'PAPER',exportedAt:new Date(clock()).toISOString(),fills:await store.history('owner',{all:true})}));
 if(brokerPool)app.get('/api/system/health',async(req,res)=>res.json(await systemHealth({pool:brokerPool,market,ai:aiConnection,runner,clock})));
 app.get('/api/paper/accounting',async(req,res)=>res.json(await store.accounting('owner')));
 app.get('/api/paper/cost-model',async(req,res)=>res.json({costModel:await store.getCostModel('owner')}));
 app.post('/api/paper/cost-model',async(req,res)=>res.json({costModel:await store.setCostModel('owner',fields(req.body,['costModel']).costModel)}));
 app.get('/api/paper/risk',async(req,res)=>res.json({limits:await store.getRisk('owner')}));
 app.post('/api/paper/risk',async(req,res)=>res.json({limits:await store.setRisk('owner',req.body)}));
 if(researchStore){
  app.get('/api/research/scans',async(req,res)=>res.json(await researchStore.list()));
  app.get('/api/research/scans/:id',async(req,res)=>res.json(await researchStore.get(req.params.id)));
  app.post('/api/research/scans',async(req,res)=>{const v=fields(req.body,['strategyId','version','series']);res.status(201).json(await researchStore.scan(v.strategyId,v.version,v.series));});
 }
 app.get('/api/paper/pending-matcher',async(req,res)=>res.json(pendingMatcher?.status()??{available:false,enabled:false,orderIds:[],blocked:[],liveExecution:false}));
 app.post('/api/paper/pending-matcher/arm',async(req,res)=>{if(!pendingMatcher||!automationEnabled)return res.status(503).json({error:'Pending matcher unavailable'});res.json(await pendingMatcher.arm(fields(req.body,['orderIds','confirmation'])));});
 app.post('/api/paper/pending-matcher/disarm',async(req,res)=>{fields(req.body,[]);res.json(await pendingMatcher?.disarm()??{available:false,enabled:false,orderIds:[],blocked:[],liveExecution:false});});
 app.get('/api/paper/pending',async(req,res)=>res.json(await store.listPending('owner')));
 app.post('/api/paper/pending',async(req,res)=>res.json(await store.createPending('owner',req.body)));
 app.post('/api/paper/pending/:id/cancel',async(req,res)=>{fields(req.body,[]);res.json(await store.cancelPending('owner',req.params.id));});
 app.post('/api/paper/pending/:id/evaluate',async(req,res)=>{
  fields(req.body,[]);const result=await store.evaluatePending('owner',req.params.id,()=>market?.snapshot());
  if(result.fill)await automation?.event('PAPER_FILL','Pending simulated order slice filled.','paper:'+result.fill.orderId).catch(()=>{});
  res.json(result);
 });
 app.get('/api/paper/history',async(req,res)=>res.json(await store.history(await ledgerAccount(req.query.account))));
 // Trade-wise FIFO P&L of the paper ledger for one financial year, as JSON or CSV. Simulated trades; not a tax statement.
 app.get('/api/paper/tax-export',async(req,res)=>{
  const fy=typeof req.query.fy==='string'?req.query.fy:financialYear(clock()),format=req.query.format??'json';
  if(!['json','csv'].includes(format))throw Error('Invalid export format');
  const account=await ledgerAccount(req.query.account),report=taxReport(await store.history(account,{all:true}),fy);
  if(format==='json')return res.json(report);
  res.set('Content-Disposition',`attachment; filename="quantflow-paper-tax-${fy}${account==='owner'?'':'-'+account.split(':').pop()}.csv"`).type('text/csv; charset=utf-8').send(taxCsv(report));
 });
 if(strategyStore){
  app.get('/api/strategies',async(req,res)=>res.json(await strategyStore.list()));
  app.post('/api/strategies',async(req,res)=>{const v=fields(req.body,['name','config']);res.status(201).json(await strategyStore.create(v.name,v.config));});
  app.get('/api/strategies/:id',async(req,res)=>res.json(await strategyStore.get(req.params.id,req.query.version===undefined?undefined:Number(req.query.version))));
  app.get('/api/strategies/:id/versions',async(req,res)=>res.json(await strategyStore.versions(req.params.id)));
  app.post('/api/strategies/:id/revise',async(req,res)=>{const v=fields(req.body,['expectedVersion','config']);res.json(await strategyStore.revise(req.params.id,v.expectedVersion,v.config));});
  app.post('/api/strategies/:id/publish',async(req,res)=>{const v=fields(req.body,['expectedVersion']);res.json(await strategyStore.publish(req.params.id,v.expectedVersion));});
  app.post('/api/strategies/:id/validate',async(req,res)=>{const v=fields(req.body,['expectedVersion']);res.json(await strategyStore.validate(req.params.id,v.expectedVersion));});
  app.post('/api/strategies/:id/pause',async(req,res)=>{const v=fields(req.body,['expectedVersion','paused']);res.json(await strategyStore.setPaused(req.params.id,v.expectedVersion,v.paused));});
  app.post('/api/strategies/import',async(req,res)=>res.status(201).json(await strategyStore.importFile(fields(req.body,['file']).file)));
  app.get('/api/strategies/:id/export',async(req,res)=>res.json(exportStrategy(await strategyStore.get(req.params.id,req.query.version===undefined?undefined:Number(req.query.version)),clock())));
  app.post('/api/strategies/:id/duplicate',async(req,res)=>{const v=fields(req.body,['version','name']);res.status(201).json(await strategyStore.duplicate(req.params.id,v.version,v.name));});
  app.post('/api/strategies/:id/rollback',async(req,res)=>{const v=fields(req.body,['expectedVersion','toVersion']);res.json(await strategyStore.rollback(req.params.id,v.expectedVersion,v.toVersion));});
  app.post('/api/strategies/:id/archive',async(req,res)=>{const v=fields(req.body,['expectedVersion','archived']);res.json(await strategyStore.setArchived(req.params.id,v.expectedVersion,v.archived));});
 }
 app.post('/api/paper/emergency',async(req,res)=>res.json(await emergency.run(req.body)));
 app.post('/api/paper/halt',async(req,res)=>{
  const {halted}=fields(req.body,['halted']);if(halted===true){await pendingMatcher?.disarm();await runner?.disarm();}await store.setHalted('owner',halted);await automation?.event(halted?'EMERGENCY_STOP':'PAPER_RESUME',halted?'Paper execution paused.':'Paper execution resumed.').catch(()=>{});res.json(await store.snapshot('owner'));
 });
 app.post('/api/paper/order',async(req,res)=>{
  const v=fields(req.body,Object.hasOwn(req.body??{},'feeBps')?['id','instrument','side','quantity','manualPrice','mode','feeBps']:['id','instrument','side','quantity','manualPrice','mode']);
  if(v.mode!=='PAPER')throw Error('Live execution unavailable');
  if(!/^[A-Za-z0-9_.:|-]{1,128}$/.test(v.instrument)||!['BUY','SELL'].includes(v.side))throw Error('Invalid order');
  let result;try{result=await store.execute('owner',{id:v.id,instrument:v.instrument,side:v.side,quantity:integer(v.quantity),feeBps:v.feeBps??0,mode:'PAPER'},{instrument:v.instrument,price:integer(v.manualPrice),timestampMs:clock()});}
  catch(e){if(automation)await recordRiskLimit(automation.event.bind(automation),e,istDate(clock()));throw e;}
  if(!result.replayed)await automation?.event('PAPER_FILL','Simulated order filled. See paper history.','paper:'+result.orderId).catch(()=>{});
  res.json({...result,dataSource:'MANUAL_SIMULATION'});
 });
 app.post('/api/research/validate',(req,res)=>res.json({valid:true,strategy:validateStrategy(req.body)}));
 if(backtests){
  app.get('/api/research/backtests',async(req,res)=>res.json(await backtests.list()));
  app.get('/api/research/backtests/:id',async(req,res)=>res.json(await backtests.get(req.params.id)));
  app.post('/api/research/backtests/:id/remove',async(req,res)=>{fields(req.body,[]);res.json(await backtests.remove(req.params.id));});
 }
 app.post('/api/research/portfolio-backtest',async(req,res)=>{
  if(backtestBusy)return res.status(429).json({error:'Research busy'});
  const v=fields(req.body,Object.hasOwn(req.body??{},'costModel')?['initialCapital','limits','series','costModel']:['initialCapital','limits','series']);backtestBusy=true;
  try{res.json({...portfolioBacktest({...v,initialCapital:Number(integer(v.initialCapital))}),dataSource:'USER_SUPPLIED_HISTORICAL'});}finally{backtestBusy=false;}
 });
 app.post('/api/research/backtest',async(req,res)=>{
  const keys=['strategy','initialCapital',...['candles','archive','strategyRef','costModel','assumptions','benchmark'].filter(k=>Object.hasOwn(req.body??{},k))];
  const v=fields(req.body,keys);
  if((v.candles===undefined)===(v.archive===undefined))throw Error('Invalid backtest data: give candles or an archive range, not both');
  if(v.candles!==undefined&&(!Array.isArray(v.candles)||v.candles.length>5000))throw Error('Invalid candle count (maximum 5000)');
  if(v.archive!==undefined&&(!aiConnection||!backtests))return res.status(503).json({error:'AI origin not configured'});
  if(backtestBusy)return res.status(429).json({error:'Research busy'});
  backtestBusy=true;
  try{const capital=Number(integer(v.initialCapital));let source=null;if(v.archive!==undefined){const a=await loadArchiveCandles(aiConnection,v.archive);v.candles=a.candles;source=a.source;delete v.archive;}res.json(backtests?await backtests.run({...v,source,initialCapital:capital}):{...backtest(v.strategy,v.candles,capital,v.costModel??null,{assumptions:v.assumptions??{},benchmark:v.benchmark??null}),dataSource:'USER_SUPPLIED_HISTORICAL'});}finally{backtestBusy=false;}
 });
 app.use('/api',(req,res)=>res.status(404).json({error:'Endpoint unavailable'}));
 if(webDir)app.use(express.static(webDir,{index:'index.html',dotfiles:'deny',redirect:false}));
 app.use((req,res)=>res.status(404).send('Not found'));
 app.use((err,req,res,next)=>{
  if(res.headersSent)return next(err);
  if(err.type==='entity.too.large')return res.status(413).json({error:'Request too large'});
  if(err.type==='encoding.unsupported')return res.status(415).json({error:'Compressed request bodies are not supported'});
  if(err.type==='entity.parse.failed')return res.status(400).json({error:'Invalid JSON'});
  if(err.code==='ER_DUP_ENTRY')return res.status(409).json({error:'Account already exists'});
  if(safeError(err))return res.status(400).json({error:err.message});
  res.status(503).json({error:'Operation unavailable; verify current state before retry'});
 });
 app.locals.shutdown=()=>{watcher?.stop();calendar?.stop();candidateRunner?.stop();archiveScheduler?.stop();sentimentRunner?.stop();pendingMatcher?.stop();runner?.stop();automation?.stop();market?.stop();};
 return app;
}
