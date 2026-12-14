import {test} from '@playwright/test';
import {expect} from '@playwright/test';
import {readFileSync} from 'node:fs';
const base=process.env.QF_BROWSER_ORIGIN||'http://127.0.0.1:4000';
test('real deployed dashboard: login, paper fill, persistence, pause, strategy and mobile viewport',async({page})=>{
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.goto(base);
 await expect(page.getByRole('heading',{name:'Research workspace'})).toBeVisible();
 await page.getByLabel('Administrator password').fill('quantflow-browser-ci-password');
 await page.getByRole('button',{name:'Sign in'}).click();
 await expect(page.getByRole('heading',{name:'Create virtual account'})).toBeVisible();
 await page.setViewportSize({width:1440,height:900});
 const setup=page.getByTestId('portfolio-setup');
 await expect(setup).toBeVisible();
 const layout=await setup.evaluate(el=>{const [form,guide]=el.children;const f=form.getBoundingClientRect(),g=guide.getBoundingClientRect();const fields=[...el.querySelectorAll('input')].map(n=>({height:n.getBoundingClientRect().height,radius:getComputedStyle(n).borderRadius}));return {gap:g.left-f.right,aligned:Math.abs(f.top-g.top),fields};});
 expect(layout.gap).toBeGreaterThanOrEqual(15);
 expect(layout.aligned).toBeLessThanOrEqual(1);
 expect(layout.fields.every(f=>f.height>=44&&f.radius==='8px')).toBeTruthy();
 for(const width of [1280,1024,768,390]){
  await page.setViewportSize({width,height:844});
  await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBeTruthy();
  await expect(page.getByRole('heading',{name:'Create virtual account'})).toBeVisible();
 }
 await page.setViewportSize({width:1440,height:900});
 await page.getByLabel('Initial capital (paise)').fill('100000');
 await expect(page.locator('#cash-hint')).toHaveText('₹1,000.00');
 await page.getByLabel('Maximum order value (paise)').fill('10000');
 await page.getByLabel('Maximum shares per instrument').fill('20');
 await expect(page.getByRole('button',{name:'Configure AI server'})).toBeVisible();
 await page.getByRole('button',{name:'Create paper account'}).click();
 await expect(page.getByText('₹1,000.00',{exact:true}).first()).toBeVisible();
 await page.getByRole('button',{name:'Paper orders',exact:true}).click();
 await page.getByLabel('Instrument identifier').fill('BROWSER_TEST');
 await page.getByLabel('Quantity',{exact:true}).fill('2');
 await page.getByLabel('Simulated price (₹)').fill('10');
 await page.getByRole('button',{name:'Submit paper order'}).click();
 await expect(page.getByText(/MANUAL_SIMULATION/)).toBeVisible();
 await page.getByRole('button',{name:'Portfolio',exact:true}).click();
 await expect(page.getByText('₹980.00',{exact:true})).toBeVisible();
 // Glass metric cards follow the pointer through CSS variables, not React state.
 const metric=page.locator('.metrics .glass-surface').first();
 await metric.hover();
 await expect.poll(()=>metric.evaluate(el=>el.style.getPropertyValue('--gx'))).toMatch(/px$/);
 await expect(page.getByText('BROWSER_TEST',{exact:true})).toBeVisible();
 await page.reload();
 await expect(page.getByText('₹980.00',{exact:true})).toBeVisible();
 await page.getByRole('button',{name:'Pause paper execution'}).click();
 await expect(page.getByRole('button',{name:'Resume paper execution'})).toBeVisible();
 await expect.poll(async()=>(await (await page.request.get(base+'/api/mode')).json()).mode).toBe('EMERGENCY_STOP');
 await page.reload();
 await expect(page.locator('.mode-indicator')).toHaveText(/^Paused/);
 await page.getByRole('button',{name:'Paper orders',exact:true}).click();
 await expect(page.getByRole('button',{name:'Submit paper order'})).toBeDisabled();
 await page.getByRole('button',{name:'Strategies',exact:true}).click();
 await page.getByLabel('Strategy name').fill('Browser regression strategy');
 await page.getByRole('button',{name:'Save validated draft'}).click();
 await expect(page.getByRole('heading',{name:'Browser regression strategy · v1'})).toBeVisible();
 await page.getByRole('button',{name:'Publish for paper'}).click();
 await expect(page.getByText('Current revision: 1 · PUBLISHED_PAPER')).toBeVisible();
 // Revision tools against the real deployment: new draft, compare, roll back, export, duplicate.
 const revisionJson=page.getByLabel('Validated JSON revision');
 await revisionJson.fill(JSON.stringify({...JSON.parse(await revisionJson.inputValue()),quantity:7},null,2));
 await page.getByRole('button',{name:'Save as new draft'}).click();
 await expect(page.getByRole('heading',{name:'Browser regression strategy · v2'})).toBeVisible();
 await page.getByLabel('Compare v2 with').selectOption('1');
 await expect(page.getByRole('table',{name:'Changes from v2 to v1'}).getByRole('row',{name:'quantity 7 1'})).toBeVisible();
 await page.getByLabel('Choose revision').selectOption('1');
 await page.getByRole('button',{name:'Roll back to v1 as a new draft'}).click();
 await expect(page.getByText('Current revision: 3 · DRAFT')).toBeVisible();
 const strategyDownload=page.waitForEvent('download');
 await page.getByRole('button',{name:'Export v3 as JSON'}).click();
 const strategyFile=JSON.parse(readFileSync(await (await strategyDownload).path(),'utf8'));
 expect([strategyFile.format,strategyFile.version,strategyFile.config.quantity]).toEqual(['quantflow-strategy',3,1]);
 await page.getByLabel('Duplicate v3 as').fill('Browser regression copy');
 await page.getByRole('button',{name:'Duplicate',exact:true}).click();
 await expect(page.getByRole('heading',{name:'Browser regression copy · v1'})).toBeVisible();
 await page.getByRole('row',{name:/^Browser regression strategy 3 /}).getByRole('button',{name:'Open'}).click();
 // Wait for the original to finish opening, or the revision choice lands on the copy that is still shown.
 await expect(page.getByRole('heading',{name:'Browser regression strategy · v3'})).toBeVisible();
 await page.getByLabel('Choose revision').selectOption('1');
 await expect(page.getByRole('heading',{name:'Browser regression strategy · v1'})).toBeVisible();
 await expect(page.getByText('Current revision: 3 · PUBLISHED_PAPER')).toBeVisible();
 await page.getByRole('button',{name:'Backtest saved revision'}).click();
 await expect(page.getByLabel('Strategy JSON')).not.toHaveValue('');
 await page.getByLabel('Initial capital (paise)').fill('100000');
 await page.getByLabel('OHLCV candle array').fill(JSON.stringify([100,120,80,110].map((p,i)=>({timestamp:1760000000000+i*60000,open:p,high:p,low:p,close:p,volume:100}))));
 await page.getByRole('button',{name:'Run historical backtest'}).click();
 await expect(page.getByRole('heading',{name:'Backtest report',exact:true})).toBeVisible();
 await expect(page.getByRole('img',{name:'Historical candlestick chart'})).toBeVisible();
 await expect(page.getByRole('table',{name:'Simulated transaction costs'})).toBeVisible();
 await expect(page.getByText(/NSE equity delivery charges/).first()).toBeVisible();
 await expect(page.getByRole('region',{name:'Market regimes'})).toContainText('Latest candle: Not enough candles. 4 warm-up candles unlabelled.');
 await page.getByLabel('Initial capital (paise)').fill('200000');
 await page.getByRole('button',{name:'Open',exact:true}).first().click();
 await expect(page.getByLabel('Initial capital (paise)')).toHaveValue('100000');
 await expect(page.getByRole('button',{name:'Export reproducible run'})).toBeEnabled();
 await page.getByRole('combobox',{name:'Appearance'}).selectOption('light');
 await expect(page.locator('html')).toHaveAttribute('data-theme','light');
 await page.getByRole('searchbox',{name:'Find a workspace'}).fill('market');
 await expect(page.getByRole('button',{name:'Market Watch',exact:true})).toBeVisible();
 await expect(page.getByRole('button',{name:'Strategies',exact:true})).toHaveCount(0);
 await page.getByRole('searchbox',{name:'Find a workspace'}).fill('');
 await page.setViewportSize({width:390,height:844});
 await expect(page.getByRole('heading',{name:'Backtesting',exact:true})).toBeVisible();
 await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBeTruthy();
 await page.getByRole('button',{name:'Open navigation'}).click();
 await expect(page.getByRole('button',{name:'Portfolio',exact:true})).toBeVisible();
 await page.getByRole('button',{name:'Portfolio',exact:true}).click();
 await expect(page.getByRole('heading',{name:'Workspace readiness'})).toBeVisible();
 await expect(page.getByRole('button',{name:'Open navigation'})).toBeVisible();
 await page.evaluate(async()=>{await fetch('/api/logout',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'});});
 await page.getByRole('button',{name:'Refresh',exact:true}).click();
 await expect(page.getByRole('heading',{name:'Research workspace'})).toBeVisible();
 await expect(page.getByRole('alert')).toContainText('Session ended');
 await page.getByLabel('Administrator password').fill('quantflow-browser-ci-password');
 await page.getByRole('button',{name:'Sign in'}).click();
 await expect(page.getByText('₹980.00',{exact:true})).toBeVisible();
 await expect(page.locator('html')).toHaveAttribute('data-theme','light');
 await page.getByRole('button',{name:'Open navigation'}).click();
 await page.getByRole('button',{name:'Backtesting',exact:true}).click();
 await expect(page.getByLabel('Strategy JSON')).toHaveValue('');
 await expect(page.getByLabel('OHLCV candle array')).toHaveValue('');
 // Visit every workspace in the authenticated disposable deployment.
 await page.setViewportSize({width:1440,height:900});
 const routes=['Portfolio','Paper orders','Orders','Live Trading','Trade Journal','Trading Terminal','Scanner','Market Watch','Option Chain','Strategies','Backtesting','Portfolio Research','Risk & Research','News','AI Workspace','AI Opportunities','Model Manager','ML Research','Automation','Connections','Cluster','Settings','Sandbox','System'];
 for(const width of [1440,1024,390]){
  await page.setViewportSize({width,height:900});
  for(const route of routes){
   if(width<=760)await page.getByRole('button',{name:'Open navigation'}).click();
   await page.getByRole('button',{name:route,exact:true}).click();
   await expect(page.locator('main h1')).toHaveText(route);
   await expect(page.locator('[data-workspace]')).toHaveAttribute('data-workspace',route);
   if(route==='Automation'&&width===1440){await expect(page.getByRole('heading',{name:'Emergency controls'})).toBeVisible();await page.getByRole('button',{name:'Stop new entries'}).click();await expect(page.getByText('New entries: Stopped')).toBeVisible();await page.getByRole('button',{name:'Resume new entries'}).click();await expect(page.getByText('New entries: Allowed')).toBeVisible();
    // Start All against the real deployment: checks first, then only what passes; nothing live.
    await page.getByRole('button',{name:'Run checks'}).click();
    const preChecks=page.getByRole('table',{name:'Automation pre-checks'});
    await expect(preChecks.getByRole('row')).toHaveCount(15);
    await expect(preChecks.getByRole('row',{name:/^Broker connection Fail /})).toBeVisible();
    await expect(page.getByRole('table',{name:'Automated operations'}).getByRole('row',{name:/Authorized live execution Locked Locked\. Live trading/})).toBeVisible();
    await page.getByRole('button',{name:'Start All Automation'}).click();
    await expect(page.getByRole('group',{name:'Confirm Start All'})).toContainText('Live execution stays locked.');
    await page.getByRole('button',{name:'Confirm Start All'}).click();
    await expect(page.getByRole('list',{name:'Start All results'})).toContainText('Daily activity reports:');
    await page.getByRole('button',{name:'Stop All Automation'}).click();
    await expect(page.getByRole('list',{name:'Stop All results'})).toContainText('Strategy evaluation and paper execution:');
    // Daily schedule: off until enabled, times limited to each job's window.
    await expect(page.getByRole('heading',{name:'Daily schedule'})).toBeVisible();
    await page.getByLabel('Run System health verification each trading day').check();
    await page.getByRole('button',{name:'Save daily schedule'}).click();
    await expect(page.getByText('Schedule saved.')).toBeVisible();
    await page.getByRole('button',{name:'Run System health verification now'}).click();
    await expect(page.getByRole('table',{name:'Scheduled jobs'}).getByRole('row',{name:/System health verification/})).toContainText('Needs attention');
    await page.getByLabel('Run System health verification each trading day').uncheck();
    await page.getByRole('button',{name:'Save daily schedule'}).click();
    await expect(page.getByText('Schedule saved.')).toBeVisible();
   }
   if(route==='Connections'&&width===1440){const mcp=page.getByRole('article',{name:'Upstox MCP'});await expect(mcp).toContainText('Not available');const instabox=page.getByRole('article',{name:'Instabox'});await expect(instabox).toContainText('publish it through Instabox');await page.getByRole('article',{name:'Ollama'}).getByRole('button',{name:'Test connection'}).click();await expect(page.getByRole('list',{name:'Ollama test results'})).toContainText('Failed');}
   if(route==='Settings'&&width===1440){const tg=page.locator('.telegram-setup');await expect(tg.getByText('Create a bot with @BotFather')).toBeVisible();await expect(tg.getByLabel('Bot token')).toHaveAttribute('type','password');await tg.getByLabel('Bot token').fill('not-a-bot-token');await tg.getByRole('button',{name:'Save bot token'}).click();await expect(tg.getByRole('alert')).toContainText('Invalid Telegram bot token');const reset=page.locator('.account-reset');await expect(reset.getByRole('button',{name:'Reset virtual account'})).toBeDisabled();await reset.getByRole('checkbox').check();const hold=reset.getByRole('button',{name:'Reset virtual account'});await expect(hold).toBeEnabled();const hb=await hold.boundingBox();await page.mouse.move(hb.x+hb.width/2,hb.y+hb.height/2);await page.mouse.down();await page.waitForTimeout(300);await page.mouse.up();await expect(reset.getByRole('status').filter({hasText:'Account reset'})).toHaveCount(0);await expect(reset.getByText('Press and hold for 1.2 seconds')).toBeVisible();await reset.getByRole('checkbox').uncheck();}
   if(route==='Backtesting'&&width===1440){const src=page.getByRole('group',{name:'Candles from the archive'});await expect(src).toBeVisible();await expect(src.getByText('The archive is not reachable')).toBeVisible();await expect(page.getByLabel('OHLCV candle array')).toBeEnabled();}
   if(route==='News'&&width===1440){const feeds=page.locator('.news-feeds');await expect(feeds.getByRole('heading',{name:'News sources'})).toBeVisible();await feeds.getByRole('button',{name:'Use SEBI press releases, circulars and orders'}).click();await expect(feeds.getByLabel('Feed address (https)')).toHaveValue('https://www.sebi.gov.in/sebirss.xml');await feeds.getByLabel('Feed address (https)').fill('http://example.com/rss');await feeds.getByRole('button',{name:'Add feed'}).click();await expect(feeds.getByRole('alert')).toContainText(/^Invalid feed URL/);await expect(page.getByRole('group',{name:'Filter news'})).toBeVisible();}
   if(route==='Market Watch'){await expect(page.getByRole('heading',{name:'NSE trading calendar'})).toBeVisible();await expect(page.getByText('Calendar sources (2026')).toBeVisible();}
   await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBeTruthy();
   const clipped=await page.locator('[data-workspace]').evaluate(el=>[...el.querySelectorAll('input:not([type=checkbox]),select,textarea')].filter(n=>n.getClientRects().length&&n.getBoundingClientRect().right>window.innerWidth+1).length);
   expect(clipped).toBe(0);
  }
 }
 // Connected-state fixtures test the UI and request contracts, not real inference.
 const chatRequests=[];
 let failNext=false;
 let downloadState='IDLE';const modelControls=[];
 await page.route('**/api/ai/model-status',route=>route.fulfill({json:{installed:[{name:'qwen3.5:4b',size:3400000000}],running:[],allowlist:['qwen3.5:2b','qwen3.5:4b'],download:{model:downloadState==='IDLE'?null:'qwen3.5:2b',state:downloadState,status:downloadState==='RUNNING'?'downloading':null,completed:500000000,total:2000000000,error:null},benchmarks:{'qwen3.5:4b':{tokensPerSecond:9.4,loadMs:4100,promptMs:800,wallMs:31000,memoryBytes:3600000000,jsonValid:true,tamilScriptRatio:0.92,arithmeticCorrect:false,measuredAt:1765000000}},jobs:{lanes:{model:{running:{kind:'chat',priority:'interactive',startedAt:1765000000},queued:[{kind:'benchmark',priority:'batch'}],completed:3,refused:1},research:{running:null,queued:[],completed:0,refused:0}},memory:{availableBytes:3221225472,totalBytes:8589934592},load:[1.5,1.2,1],cpus:4,maxQueued:4}}}));
 const settingsSaved=[];await page.route('**/api/ai/model-settings',route=>{settingsSaved.push(route.request().postDataJSON());return route.fulfill({json:route.request().postDataJSON()});});
 await page.route('**/api/ai/model-control',route=>{modelControls.push(route.request().postDataJSON());downloadState='RUNNING';return route.fulfill({json:{model:'qwen3.5:2b',action:'pull',started:true}});});
 await page.route('**/api/ai/status',route=>route.fulfill({json:{origin:'https://ai.example.test',paired:true,reachable:true,models:['qwen3.5:4b'],latencyMs:42}}));
 const ndjson=events=>events.map(e=>JSON.stringify(e)).join('\n')+'\n';
 await page.route('**/api/ai/chat-stream',async route=>{const body=route.request().postDataJSON();chatRequests.push(body);
  if(failNext){failNext=false;return route.fulfill({status:503,json:{error:'Fixture unavailable'}});}
  const context=body.contextScope!==undefined;
  return route.fulfill({status:200,contentType:'application/x-ndjson',body:ndjson([...(context?[{type:'context',context:{source:'RECONCILED_PAPER_LEDGER_AND_OBSERVED_MARKS'}}]:[]),{type:'meta',model:'qwen3.5:4b',requestedModel:'qwen3.5:4b',fallbackUsed:false},{type:'delta',text:context?'Fixture context ':'Fixture research '},{type:'delta',text:'answer'},{type:'done',outputWarnings:context?['CLAIMS_TRADE_ACTION']:[],untrustedInstructionsDetected:context?1:0}])});});
 await page.getByRole('button',{name:'Open navigation'}).click();
 await page.getByRole('button',{name:'AI Workspace',exact:true}).click();
 await expect(page.getByText('Connected · 42 ms')).toBeVisible();
 await expect(page.getByLabel('One-time pairing code')).toBeHidden();
 await page.getByLabel('Research question').fill('First research question');
 await page.getByLabel('Research question').press('Enter');
 await expect(page.getByText('Fixture research answer')).toBeVisible();
 await expect(page.getByLabel('Research question')).toHaveValue('');
 await page.getByLabel('Research question').fill('Follow-up question');
 failNext=true;
 await page.getByRole('button',{name:'Send',exact:true}).click();
 await expect(page.getByText(/Fixture unavailable/)).toBeVisible();
 await expect(page.getByLabel('Research question')).toHaveValue('Follow-up question');
 await page.getByRole('button',{name:'Send',exact:true}).click();
 await expect(page.getByText('Fixture research answer')).toHaveCount(2);
 expect(chatRequests[0]).toEqual({model:'qwen3.5:4b',prompt:'First research question',fallbackModel:null});
 expect(chatRequests[2]).toEqual({model:'qwen3.5:4b',prompt:'Follow-up question',fallbackModel:null,history:[{role:'user',content:'First research question'},{role:'assistant',content:'Fixture research answer'}]});
 await page.getByRole('checkbox',{name:/Remember this conversation/}).uncheck();
 await page.getByLabel('Read-only context').selectOption('portfolio');
 await page.getByLabel('Research question').fill('Review paper account');
 await expect(page.getByRole('button',{name:'Send',exact:true})).toBeDisabled();
 await page.getByRole('checkbox',{name:/Send the selected private research snapshot/}).check();
 await page.getByRole('button',{name:'Send',exact:true}).click();
 await expect(page.getByText('Fixture context answer')).toBeVisible();
 expect(chatRequests[3].confirmation).toBe('SEND_PRIVATE_RESEARCH_CONTEXT');
 await expect(page.getByText(/The AI cannot place orders/)).toBeVisible();
 await expect(page.getByText(/1 piece\(s\) of text that look like instructions/)).toBeVisible();
 expect('history' in chatRequests[3]).toBe(false);
 await page.getByRole('button',{name:'Connection',exact:true}).click();
 await expect(page.getByLabel('One-time pairing code')).toBeVisible();
 await page.getByRole('button',{name:'Model & strategy tools',exact:true}).click();
 await expect(page.getByRole('button',{name:'Open Model Manager'})).toBeVisible();
 await page.getByRole('button',{name:'Research chat',exact:true}).click();
 await expect(page.getByText('Fixture context answer')).toBeVisible();
 for(const width of [1440,1024,390]){
  await page.setViewportSize({width,height:900});
  await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBeTruthy();
 }
 await page.getByRole('button',{name:'+ New chat',exact:true}).click();
 await expect(page.getByText('Fixture context answer')).toHaveCount(0);
 await expect(page.getByRole('heading',{name:'What are we researching today?'})).toBeVisible();
 // Model Manager is its own page.
 await page.setViewportSize({width:1440,height:900});
 await page.getByRole('button',{name:'Model Manager',exact:true}).click();
 await expect(page.getByRole('heading',{name:'Model manager',exact:true})).toBeVisible();
 await expect(page.getByRole('row',{name:/qwen3.5:4b Downloaded/})).toBeVisible();
 await page.getByRole('row',{name:/qwen3.5:2b Not downloaded/}).getByRole('button',{name:'Download'}).click();
 expect(modelControls[0]).toEqual({model:'qwen3.5:2b',action:'pull'});
 const manager=page.getByRole('region',{name:'Model manager'});
 const work=manager.getByRole('status',{name:'AI server work'});
 await expect(work).toContainText('3.00 GiB free of 8.00 GiB · load 1.5 on 4 CPUs');
 await expect(work).toContainText('Model answers: running chat, 1 waiting (benchmark) · 1 turned away since restart');
 await expect(work).toContainText('Research worker: idle');
 const bench=manager.getByRole('table',{name:'Benchmark results'});
 await expect(bench.getByRole('row',{name:/qwen3\.5:4b 9\.4 4\.1 s .* Pass 92% Fail/})).toBeVisible();
 await manager.locator('summary',{hasText:'Model settings'}).click();
 await manager.getByLabel('Context length (tokens, 1,024–32,768)').fill('8192');
 await manager.getByRole('button',{name:'Save qwen3.5:4b settings'}).click();
 await expect.poll(()=>settingsSaved[0]).toEqual({model:'qwen3.5:4b',contextLength:8192,maxTokens:null,timeoutSeconds:null});
 await expect(page.getByText(/Download qwen3.5:2b: downloading · 0.47 GiB of 1.86 GiB \(25%\)/)).toBeVisible();
 // Cluster: both servers, heartbeat history and AI jobs (AI side mocked).
 const commit='a'.repeat(40);
 const clusterFixture={core:{node:'core',version:{coreCommit:commit,node:'v22.18.0'},uptime:{hostSeconds:90000,processSeconds:3600},cpu:{cpus:4,load:[0.5,0.4,0.3]},memory:{availableBytes:6442450944,totalBytes:8589934592},disk:{path:'/',totalBytes:107374182400,freeBytes:53687091200},reportedAt:1765526400000},
  ai:{state:'DEGRADED',lastHeartbeatAt:1765526390000,heartbeatAgeMs:10000,consecutiveFailures:1,lastError:'AI gateway unavailable',averageLatencyMs:84,history:[{at:1,ok:true,latencyMs:80},{at:2,ok:true,latencyMs:88},{at:3,ok:false,latencyMs:null}],
   status:{node:'ai',version:{gatewayCommit:'b'.repeat(40),ollama:'0.13.5'},uptime:{hostSeconds:200000,gatewaySeconds:7200},cpu:{percent:37.5,load:[2.1,1.8,1.5],cpus:8},memory:{availableBytes:4294967296,totalBytes:17179869184},disk:{path:'/state',totalBytes:214748364800,freeBytes:107374182400},jobs:{model:{running:{kind:'chat',priority:'interactive',startedAt:1},queued:[{kind:'benchmark',priority:'batch'}],completed:12,refused:1},research:{running:null,queued:[],completed:2,refused:0}},reportedAt:1765526390000,executionAllowed:false}},
  versionsMatch:false,heartbeatIntervalMs:30000,staleAfterMs:90000,executionAllowed:false};
 const heartbeats=[];
 await page.route('**/api/cluster',route=>route.fulfill({json:clusterFixture}));
 await page.route('**/api/cluster/heartbeat',route=>{heartbeats.push(route.request().postDataJSON());return route.fulfill({json:{...clusterFixture,ai:{...clusterFixture.ai,state:'HEALTHY',consecutiveFailures:0,lastError:null}}});});
 await page.setViewportSize({width:1440,height:900});
 await page.getByRole('button',{name:'Cluster',exact:true}).click();
 await expect(page.getByText('Missing heartbeats')).toBeVisible();
 await expect(page.getByRole('img',{name:'Last 3 heartbeats: 2 answered'})).toBeVisible();
 await expect(page.getByRole('note')).toContainText('Core runs aaaaaaa and the AI server runs bbbbbbb');
 const aiCard=page.getByRole('article',{name:'AI server'});
 await expect(aiCard).toContainText('CPU37.5% · load 2.1 on 8 cores');
 await expect(aiCard).toContainText('gateway bbbbbbb · Ollama 0.13.5');
 await expect(aiCard).toContainText('12.0 GiB of 16.0 GiB used');
 await expect(page.getByRole('article',{name:'Trading Core'})).toContainText('core aaaaaaa');
 await expect(page.getByRole('table',{name:'AI server jobs'}).getByRole('row',{name:'Model answers chat (interactive) benchmark 12 1'})).toBeVisible();
 await page.getByRole('button',{name:'Check AI server now'}).click();
 await expect(page.getByText('Healthy',{exact:true})).toBeVisible();
 expect(heartbeats).toEqual([{}]);
 const controls=[];await page.route('**/api/cluster/control',route=>{const b=route.request().postDataJSON();controls.push(b);return route.fulfill({json:{action:b.action,restarting:true,expectedBackWithinSeconds:30,executionAllowed:false}});});
 await page.getByRole('button',{name:'Restart AI gateway'}).click();
 await page.getByLabel('Type RESTART_AI_GATEWAY to confirm').fill('restart');
 await expect(page.getByRole('button',{name:'Restart AI gateway'}).last()).toBeDisabled();
 await page.getByLabel('Type RESTART_AI_GATEWAY to confirm').fill('RESTART_AI_GATEWAY');
 await page.getByRole('button',{name:'Restart AI gateway'}).last().click();
 await expect(page.getByText('Restart requested. The heartbeat will miss for up to 30 seconds, then recover.')).toBeVisible();
 expect(controls).toEqual([{action:'restart-gateway',confirmation:'RESTART_AI_GATEWAY'}]);
 await page.locator('summary',{hasText:'Update the AI server'}).click();
 await expect(page.locator('pre').filter({hasText:'update.sh ai '+commit})).toBeVisible();
 for(const width of [1024,390]){await page.setViewportSize({width,height:900});await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBeTruthy();}
 await page.setViewportSize({width:1440,height:900});
 // Option Chain has its own page, linked from Market Watch.
 await page.getByRole('button',{name:'Market Watch',exact:true}).click();
 await expect(page.getByRole('heading',{name:'Option chain and Greeks'})).toHaveCount(0);
 await page.getByRole('button',{name:'Open Option Chain'}).click();
 await expect(page.locator('main h1')).toHaveText('Option Chain');
 await expect(page.getByRole('heading',{name:'Option chain and Greeks'})).toBeVisible();
 // Live Trading: always locked, checklist computed from the real deployment (no mocks).
 await page.getByRole('button',{name:'Live Trading',exact:true}).click();
 await expect(page.getByRole('heading',{name:'Live trading is locked'})).toBeVisible();
 await expect(page.getByText('Locked (paper only)')).toBeVisible();
 const liveAdapter=page.locator('.readiness-list li').filter({hasText:'Live order placement built and tested'});
 await expect(liveAdapter).toContainText('Missing');
 await expect(page.locator('.readiness-list li').filter({hasText:'Static IP matches the registered one'})).toContainText('No static IP registered');
 await expect(page.locator('.readiness-list li').filter({hasText:'Upstox authorized'})).toContainText('Missing');
 // Compliance settings against the real CI database: save, gate, review; the public IP check is mocked.
 await page.route('**/api/compliance/static-ip-check',route=>route.fulfill({status:400,json:{error:'Invalid fixture: no outbound IP check in CI'}}));
 const complianceRegion=page.getByRole('region',{name:'Compliance settings'});
 await expect(complianceRegion).toContainText('Defaults (not saved)');
 await complianceRegion.getByLabel('Registered static IP').fill('203.0.113.10');
 await complianceRegion.getByLabel(/Maximum order actions per second/).fill('4');
 await complianceRegion.getByLabel('Order tag (optional, sent with each sandbox order)').fill('QF_CI');
 await complianceRegion.getByRole('button',{name:'Save compliance settings'}).click();
 await expect(complianceRegion.getByRole('status')).toHaveText('Saved. Review the new settings below.');
 await expect(complianceRegion.getByRole('list',{name:'Compliance gaps'})).toContainText('have not been reviewed');
 await expect(complianceRegion.getByRole('button',{name:'Record review of revision 1'})).toBeDisabled();
 await complianceRegion.getByLabel(/I have checked these settings/).check();
 await complianceRegion.getByRole('button',{name:'Record review of revision 1'}).click();
 await expect(complianceRegion).toContainText('Reviewed');
 await expect(complianceRegion.getByRole('list',{name:'Compliance gaps'})).toContainText('Static IP not checked yet.');
 await expect(page.locator('.readiness-list li').filter({hasText:'Compliance settings reviewed'})).toContainText('Done');
 await expect(complianceRegion.getByLabel(/Maximum order actions per second/)).toHaveAttribute('max','10');
 // Settings: one place for preferences and a summary of account configuration.
 await page.route('**/api/paper/risk',route=>route.request().method()==='GET'?route.fulfill({json:{limits:{maxDailyOrders:20,maxOpenPositions:5,maxGrossCost:'5000000',maxDailyBuyValue:'5000000',maxDailyRealizedLoss:'100000',maxDailyMarkedLoss:null,maxInstrumentCost:null,maxOpenUnrealizedLoss:null,maxRiskPerTrade:'25000',maxOrdersPerMinute:2,maxPriceDeviationBps:150,maxConsecutiveLosses:3}}}):route.continue());
 await page.getByRole('button',{name:'Settings',exact:true}).click();
 const riskTable=page.getByRole('table',{name:'Risk limits'});
 await expect(riskTable.getByRole('row',{name:'Gross open cost ₹50,000.00'})).toBeVisible();
 await expect(riskTable.getByRole('row',{name:'Price deviation from last trade 150 bps (1.50%)'})).toBeVisible();
 await expect(riskTable.getByRole('row',{name:'Marked loss per day Not set'})).toBeVisible();
 await expect(page.getByRole('table',{name:'Installation'}).getByRole('row',{name:'Live trading Locked'})).toBeVisible();
 await page.getByLabel('Appearance').last().selectOption('glass');
 await expect(page.locator('html')).toHaveAttribute('data-theme','glass');
 // The glass theme keeps panels opaque enough to read and does not make the page scroll sideways.
 const glass=await page.evaluate(()=>({fill:getComputedStyle(document.querySelector('main section')).backgroundColor,wide:document.documentElement.scrollWidth>document.documentElement.clientWidth}));
 expect(glass.fill).toMatch(/^rgba?\(/);expect(glass.wide).toBe(false);
 await page.getByLabel('Appearance').last().selectOption('graphite');
 await expect(page.locator('html')).toHaveAttribute('data-theme','graphite');
 // Security events and audit log from this run's real actions (sign-in, paper account, strategies, compliance...).
 await page.getByRole('region',{name:'Security events'}).getByRole('button',{name:'Refresh'}).click();
 await expect(page.getByRole('table',{name:'Security events'}).getByRole('row',{name:/Signed in/}).first()).toBeVisible();
 const auditTable=page.getByRole('table',{name:'Audit log'});
 await expect(auditTable.getByRole('row',{name:/POST \/api\/strategies\/:id\/rollback id=\S+ expectedVersion=2, toVersion=1/})).toBeVisible();
 await expect(auditTable).not.toContainText('/api/login');
 await page.getByLabel('Filter by action, target or field').fill('duplicate');
 await expect(auditTable.getByRole('row')).toHaveCount(2);
 await page.getByLabel('Filter by action, target or field').fill('');
 await page.getByRole('button',{name:'Open Risk & Research'}).click();
 await expect(page.locator('main h1')).toHaveText('Risk & Research');
 // Limits are typed and shown in rupees; the saved paise values load as rupees.
 await expect(page.getByLabel('Maximum open FIFO cost (₹)')).toHaveValue('50000');
 await expect(page.getByLabel('Maximum daily realized loss (optional) (₹)')).toHaveValue('1000');
 await expect(page.getByLabel('Maximum risk per trade (₹)')).toHaveValue('250');
 await expect(page.getByLabel('Maximum daily marked loss, realized plus open positions (optional) (₹)')).toHaveValue('');
 await expect(page.getByLabel('Maximum open FIFO cost (₹)')).not.toHaveAttribute('aria-invalid','true');
 for(const width of [1024,390]){await page.setViewportSize({width,height:900});await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBeTruthy();}
 await page.setViewportSize({width:1440,height:900});
 // Decision records show model probability, risk result and processing time.
 const dec=(id,decision,state,extra,report)=>({id,strategyId:'s',version:1,instrument:'NSE_EQ|INE848E01016',candleTimestamp:1765251900000,decision,state,modelId:null,probability:null,riskResult:null,processingMs:null,...extra,report:{reason:'fixture',...report}});
 await page.route('**/api/automation/paper/decisions',route=>route.fulfill({json:[
  dec('d1','BUY','FILLED',{modelId:'model-abc',probability:.6234,riskResult:'PASSED',processingMs:812},{model:{status:'SCORED'}}),
  dec('d2','BUY','BLOCKED_OR_UNCONFIRMED',{riskResult:'BLOCKED',processingMs:640},{model:{status:'OTHER_SERIES'},risk:{result:'BLOCKED',reason:'Risk per trade limit reached'}}),
  dec('d3','HOLD','RECORDED',{},{})]}));
 await page.setViewportSize({width:1440,height:900});
 await page.getByRole('button',{name:'Trade Journal',exact:true}).click();
 const journal=page.locator('.decision-panel table');
 await expect(journal.getByRole('row',{name:/BUY 62\.3% model-abc Passed 812 ms FILLED/})).toBeVisible();
 await expect(journal.getByRole('row',{name:/BUY Model is for another series Blocked Risk per trade limit reached 640 ms BLOCKED_OR_UNCONFIRMED/})).toBeVisible();
 await expect(journal.getByRole('row',{name:/HOLD Not recorded Not recorded — RECORDED/})).toBeVisible();
 // Tax export from the real ledger of this run (paper fills made earlier in the test).
 const tax=page.getByRole('region',{name:'Tax and accounting export'});
 await expect(tax.getByRole('table',{name:/Paper P&L summary/})).toContainText('Intraday (bought and sold the same day)');
 const download=page.waitForEvent('download');
 await tax.getByRole('button',{name:'Download CSV'}).click();
 const csvFile=await download;
 expect(csvFile.suggestedFilename()).toMatch(/^quantflow-paper-tax-\d{4}-\d{2}\.csv$/);
 const csvText=readFileSync(await csvFile.path(),'utf8');
 expect(csvText.split('\n')[0]).toContain('Simulated paper trades');
 expect(csvText).toContain('Financial year,Category,Instrument,Quantity');
 // Orders: paper fill from the real deployment, mocked automated decisions, then mocked broker orders and trades.
 await page.route('**/api/brokers',route=>route.fulfill({json:[{provider:'upstox',configured:true,authorized:true,expiresAt:'2026-12-13T00:00:00.000Z'},{provider:'zerodha',configured:false,authorized:false,expiresAt:null}]}));
 await page.route('**/api/brokers/upstox/data/orders',route=>route.fulfill({json:{provider:'upstox',source:'BROKER_READ_ONLY',data:[{orderId:'231212000123',time:1765511405000,symbol:'RELIANCE',side:'BUY',quantity:5,filledQuantity:5,pricePaise:'251050',averagePricePaise:'251045',status:'complete',orderType:'LIMIT',statusMessage:null}]}}));
 await page.route('**/api/brokers/upstox/data/trades',route=>route.fulfill({json:{provider:'upstox',source:'BROKER_READ_ONLY',data:[{tradeId:'T77',orderId:'231212000123',time:1765511406000,symbol:'RELIANCE',side:'BUY',quantity:5,pricePaise:'251045'}]}}));
 await page.getByRole('button',{name:'Orders',exact:true}).click();
 const orders=page.getByRole('table',{name:'Orders'});
 await expect(orders.getByRole('row',{name:/Paper fill .* manual/}).first()).toBeVisible();
 await expect(orders.getByRole('row',{name:/Paper decision .* BUY .* BLOCKED_OR_UNCONFIRMED Risk per trade limit reached/})).toBeVisible();
 await page.getByRole('button',{name:'Load broker orders'}).click();
 await expect(orders.getByRole('row',{name:/Broker order RELIANCE BUY 5 ₹2,510\.45 complete Upstox · LIMIT 5 filled/})).toBeVisible({timeout:10000});
 await expect(orders.getByRole('row',{name:/Broker trade RELIANCE BUY 5 ₹2,510\.45 Traded Upstox · order 231212000123/})).toBeVisible();
 await page.getByLabel('Broker order (1)').uncheck();
 await expect(orders.getByRole('row',{name:/Broker order RELIANCE/})).toHaveCount(0);
 await page.getByLabel('Filter by instrument, ID, status or detail').fill('T77');
 await expect(orders.getByRole('row')).toHaveCount(2);
 // Automatic Upstox login card (the broker list above is mocked as configured).
 let tokenState={configured:false,enabled:false,requestTime:'08:30',notifierUrl:null,userId:null,pending:false,lastResult:null};const tokenSettings=[];
 await page.route('**/api/brokers/upstox/token-request',route=>route.request().method()==='GET'?route.fulfill({json:tokenState}):route.fulfill({json:{...tokenState,pending:true,lastRequestAt:1765682000000,notifierMatches:true}}));
 await page.route('**/api/brokers/upstox/token-request/settings',route=>{const b=route.request().postDataJSON();tokenSettings.push(b);tokenState={...tokenState,configured:true,enabled:b.enabled,requestTime:b.requestTime,notifierUrl:'http://127.0.0.1:4000/api/brokers/upstox/token-webhook/'+'f'.repeat(64)};return route.fulfill({json:tokenState});});
 await page.getByRole('button',{name:'Connections',exact:true}).click();
 const tokenCard=page.getByRole('region',{name:'Automatic Upstox login'});
 await tokenCard.getByLabel('Request the Upstox login automatically on trading days').check();
 await tokenCard.getByRole('button',{name:'Create notifier webhook URL'}).click();
 await expect(tokenCard.getByLabel(/Notifier webhook URL/)).toHaveValue(/token-webhook\/f{64}$/);
 expect(tokenSettings[0]).toEqual({enabled:true,requestTime:'08:30'});
 await tokenCard.getByRole('button',{name:'Request login now'}).click();
 await expect(tokenCard.getByRole('status')).toHaveText('Requested. Approve it in the Upstox app or WhatsApp.');
 await expect(tokenCard).toContainText('Waiting for your approval');
 const webhook=await page.request.post(base+'/api/brokers/upstox/token-webhook/'+'0'.repeat(64),{data:{message_type:'access_token'}});
 expect([400,404]).toContain(webhook.status());
 // Analytics token card: the save is mocked; the reply carries the new status.
 const analyticsSaves=[];
 await page.route('**/api/brokers/upstox/analytics-token',route=>{analyticsSaves.push(route.request().postDataJSON());return route.fulfill({json:[{provider:'upstox',configured:true,authorized:false,dataAuthorized:true,analytics:{configured:true,valid:true,expiresAt:'2027-11-30T22:00:00.000Z',lastError:null}},{provider:'zerodha',configured:false,authorized:false,dataAuthorized:false}]});});
 const analyticsCard=page.getByRole('region',{name:'Upstox analytics token'});
 await expect(analyticsCard).toContainText('Not added');
 await analyticsCard.getByLabel('Analytics token').fill('eyJ-example-analytics-token-value');
 await analyticsCard.getByLabel('Expires on (as shown by Upstox)').fill('2027-12-01');
 await analyticsCard.getByRole('button',{name:'Add analytics token'}).click();
 await expect(analyticsCard.getByRole('status')).toHaveText('Analytics token checked with Upstox and saved.');
 await expect(analyticsCard).toContainText('Market data nowAnalytics token');
 expect(analyticsSaves).toEqual([{token:'eyJ-example-analytics-token-value',expiresOn:'2027-12-01'}]);
 await expect(analyticsCard.getByLabel('Analytics token')).toHaveValue('');
 for(const width of [1024,390]){await page.setViewportSize({width,height:900});await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBeTruthy();}
 await page.setViewportSize({width:1440,height:900});
 // Trading Terminal: authorized history and a live quote, both mocked here.
 const bars=Array.from({length:200},(_,i)=>({timestamp:Date.UTC(2026,11,11,3,45)+i*300000,open:250000+i*10,high:250025+i*10,low:249980+i*10,close:250005+i*10,volume:1000+i}));
 const historyRequests=[];
 await page.route('**/api/brokers/upstox/history',route=>{historyRequests.push(route.request().postDataJSON());return route.fulfill({json:{provider:'upstox',instrument:'NSE_EQ|INE002A01018',interval:'5m',from:'2026-12-06',to:'2026-12-12',candles:bars,dataSource:'AUTHORIZED_HISTORICAL',retrievedAt:'2026-12-12T08:00:00.000Z'}});});
 await page.route('**/api/market/status',route=>route.fulfill({json:{state:'CONNECTED',marketStatus:'NORMAL_OPEN',instruments:['NSE_EQ|INE002A01018'],quotes:[{instrument:'NSE_EQ|INE002A01018',pricePaise:'252100',receivedAt:1765526400000}],executionAllowed:false}}));
 await page.setViewportSize({width:1440,height:900});
 await page.getByRole('button',{name:'Trading Terminal',exact:true}).click();
 await page.route('**/api/market/search',route=>route.fulfill({json:{items:[{instrument:'NSE_EQ|INE002A01018',symbol:'RELIANCE',name:'Reliance Industries Limited'},{instrument:'NSE_EQ|INE467B01029',symbol:'TCS',name:'Tata Consultancy Services Limited'}],page:1,hasNext:false}}));
 await page.route('**/api/instruments/names*',route=>route.fulfill({json:{'NSE_EQ|INE002A01018':{symbol:'RELIANCE',name:'Reliance Industries Limited'},'NSE_EQ|INE467B01029':{symbol:'TCS',name:'Tata Consultancy Services Limited'}}}));
 await page.getByRole('combobox',{name:'Stock'}).fill('reliance');
 await page.getByRole('option',{name:'Reliance Industries Limited (RELIANCE)'}).click();
 await expect(page.getByText('Selected:')).toContainText('Reliance Industries Limited');
 // Interval tabs: radio group, one indicator that ends up under the chosen tab, keyboard support.
 const tabs=page.getByRole('radiogroup',{name:'Interval'});
 await expect(tabs.getByRole('radio',{name:'5 minutes',exact:true})).toBeChecked();
 await tabs.getByRole('radio',{name:'15 minutes',exact:true}).click();
 await expect(tabs.getByRole('radio',{name:'15 minutes',exact:true})).toBeChecked();
 await page.keyboard.press('ArrowRight');
 await expect(tabs.getByRole('radio',{name:'30 minutes',exact:true})).toBeChecked();
 await page.keyboard.press('Home');
 await expect(tabs.getByRole('radio',{name:'1 minute',exact:true})).toBeChecked();
 await tabs.getByRole('radio',{name:'5 minutes',exact:true}).click();
 await expect.poll(()=>tabs.evaluate(el=>{const i=el.querySelector('.liquid-tabs-indicator').getBoundingClientRect(),r=el.querySelector('[aria-checked=true]').getBoundingClientRect();return Math.abs(i.left-r.left)<2&&Math.abs(i.width-r.width)<2;})).toBeTruthy();
 await page.getByRole('button',{name:'Load chart'}).click();
 expect(historyRequests[0]).toMatchObject({instrument:'NSE_EQ|INE002A01018',interval:'5m'});
 const terminal=page.getByRole('region',{name:'Reliance Industries Limited (RELIANCE) · 5 minutes'});
 await expect(terminal).not.toContainText('NSE_EQ|');
 await expect(terminal.getByRole('img',{name:'Candlestick chart, Reliance Industries Limited (RELIANCE), 120 candles'})).toBeVisible();
 await expect(terminal).toContainText('Live price₹2,521.00');
 await expect(terminal).toContainText('Candles shown120 of 200');
 await expect(terminal).toContainText('Regime (latest candle)trend up');
 const readout=page.getByTestId('chart-readout');
 await expect(readout).toContainText('C ₹2,519.95');
 await terminal.getByLabel(/Chart controls/).focus();
 await page.keyboard.press('Home');
 await expect(readout).toContainText('O ₹2,508.00');
 await page.keyboard.press('+');
 await expect(terminal).toContainText('Candles shown80 of 200');
 await terminal.getByLabel('Bollinger 20, 2').check();
 await expect(terminal.locator('polyline.overlay-bollinger')).toHaveCount(2);
 for(const width of [1024,390]){await page.setViewportSize({width,height:900});await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBeTruthy();}
 await page.setViewportSize({width:1440,height:900});
 await terminal.getByRole('button',{name:'Backtest these candles'}).click();
 await expect(page.locator('main h1')).toHaveText('Backtesting');
 await expect.poll(async()=>JSON.parse(await page.getByLabel('OHLCV candle array').inputValue()).length).toBe(200);
 // Scanner: settings, a manual scan and the hand-off to the chart, with mocked results.
 const scanConfigs=[];let scanState={config:{instruments:[],intervalMinutes:15,enabled:false},running:false,progress:null,lastStartedAt:null,lastFinishedAt:null,lastError:null,results:[],errors:[],executionAllowed:false,method:'Score fixture method.'};
 const comp=(name,points,max,value)=>({name,points,max,value});
 await page.route('**/api/scanner',route=>route.fulfill({json:scanState}));
 await page.route('**/api/scanner/config',route=>{const body=route.request().postDataJSON();scanConfigs.push(body);scanState={...scanState,config:body};return route.fulfill({json:scanState});});
 await page.route('**/api/scanner/run',route=>{scanState={...scanState,lastStartedAt:1765526400000,lastFinishedAt:1765526460000,errors:[{instrument:'NSE_EQ|INE000000001',error:'No candles'}],results:[
  {rank:1,instrument:'NSE_EQ|INE002A01018',score:82.5,close:252000,changeFromPriorClose:.0123,regime:{trend:'TREND_UP',volatility:'NORMAL',adx:31.2},rsi:61.4,relativeVolume:1.8,signals:[{id:'s1',name:'EMA crossover',version:2}],livePricePaise:'252100',candleTimestamp:1765526100000,candles:400,components:[comp('Trend',21.7,30,'TREND_UP, ADX 31.2'),comp('Momentum',18.3,25,'1.40% over 20 candles'),comp('RSI',15,15,'61.4'),comp('Relative volume',12.5,15,'1.80×'),comp('Strategy signals',15,15,'1 of 3')]},
  {rank:2,instrument:'NSE_EQ|INE467B01029',score:20,close:410000,changeFromPriorClose:-.004,regime:{trend:'RANGE',volatility:null,adx:14},rsi:44,relativeVolume:.7,signals:[],livePricePaise:null,candleTimestamp:1765526100000,candles:400,components:[]}]};return route.fulfill({status:202,json:{...scanState,running:true}});});
 await page.getByRole('button',{name:'Scanner',exact:true}).click();
 await page.getByRole('combobox',{name:'Add a stock to the scan'}).fill('reliance');
 await page.getByRole('option',{name:'Reliance Industries Limited (RELIANCE)'}).click();
 await page.getByRole('combobox',{name:'Add a stock to the scan'}).fill('tata');
 await page.getByRole('option',{name:'Tata Consultancy Services Limited (TCS)'}).click();
 await expect(page.getByRole('list',{name:'Selected stocks'})).toContainText('Reliance Industries Limited');
 await page.getByLabel('Scan automatically during market hours').check();
 await page.getByRole('button',{name:'Save scanner settings'}).click();
 await expect.poll(()=>scanConfigs[0]).toEqual({instruments:['NSE_EQ|INE002A01018','NSE_EQ|INE467B01029'],intervalMinutes:15,enabled:true});
 await page.getByRole('button',{name:'Scan now'}).click();
 const ranking=page.getByRole('table',{name:'Scanner ranking'});
 await expect(ranking.getByRole('row',{name:/^1 NSE_EQ\|INE002A01018 .*82\.5 ₹2,520\.00 \+1\.23% trend up, normal vol 61\.4 1\.80× EMA crossover ₹2,521\.00/})).toBeVisible();
 await expect(page.getByText('Skipped: NSE_EQ|INE000000001 (No candles)')).toBeVisible();
 await ranking.getByRole('row').nth(1).getByRole('button',{name:'Why'}).click();
 await expect(page.getByRole('table',{name:'Score breakdown for NSE_EQ|INE002A01018'})).toContainText('Momentum1.40% over 20 candles18.3 of 25');
 for(const width of [1024,390]){await page.setViewportSize({width,height:900});await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBeTruthy();}
 await page.setViewportSize({width:1440,height:900});
 const before=historyRequests.length;
 await ranking.getByRole('row').nth(1).getByRole('button',{name:'Chart'}).click();
 await expect(page.locator('main h1')).toHaveText('Trading Terminal');
 await expect(page.getByText('Selected:')).toContainText('Reliance Industries Limited');
 await expect.poll(()=>historyRequests.length).toBe(before+1);
 // AI Opportunities: scanner results with an AI explanation that sees only the ranking snapshot.
 await page.getByRole('button',{name:'AI Opportunities',exact:true}).click();
 const card=page.getByRole('article').filter({hasText:'#1 of'}).first();
 await expect(card).toContainText('Regimetrend up, normal volatility');
 await expect(card).toContainText('Momentum: 18.3 of 25');
 await expect(card.getByRole('button',{name:'Explain with AI'})).toBeDisabled();
 await page.getByLabel('Send the scanner ranking snapshot to my paired AI server for explanations.').check();
 const asked=chatRequests.length;
 await card.getByRole('button',{name:'Explain with AI'}).click();
 await expect(card.getByText('Fixture context answer')).toBeVisible();
 expect(chatRequests[asked]).toMatchObject({model:'qwen3.5:4b',contextScope:'opportunities',confirmation:'SEND_PRIVATE_RESEARCH_CONTEXT'});
 expect(chatRequests[asked].prompt).toContain('is ranked 1 with a score of 82.5');
 await expect(card.getByRole('note').filter({hasText:'cannot place orders'})).toBeVisible();
 await page.getByRole('button',{name:'Compare the top three'}).click();
 await expect.poll(()=>chatRequests.length).toBe(asked+2);
 for(const width of [1024,390]){await page.setViewportSize({width,height:900});await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBeTruthy();}
 await page.setViewportSize({width:1440,height:900});
 // A finished training run shows LightGBM against the XGBoost comparison model.
 const m=(logLoss,brier,accuracy)=>({logLoss,brier,accuracy,signals:10,meanNetReturnOnSelected:null});
 const mlStatusOk=route=>route.fulfill({json:{available:true,busy:false,active:null,reviewError:null,monitoring:null,executionAllowed:false,jobs:[{id:'job-1',state:'SUCCEEDED',rows:900,startedAt:'2026-12-12T08:00:00Z',series:{provider:'upstox',instrument:'NSE_EQ|INE002A01018',interval:'1minute'},report:{bestIteration:12,lightgbm:m(.6912,.2489,.52),xgboost:{bestIteration:9,metrics:m(.6934,.2501,.51),scope:'COMPARISON_ONLY'},modelComparison:{holdout:{lowerLogLoss:'lightgbm',lowerBrier:'lightgbm'},walkForwardLogLossWins:{lightgbm:2,xgboost:1,tie:0},folds:3,promotedLibrary:'lightgbm'}}}]}});
 await page.route('**/api/ai/ml/status',mlStatusOk);
 await page.route('**/api/ai/archive-status',route=>route.fulfill({json:{series:[]}}));
 await page.setViewportSize({width:1440,height:900});
 await page.getByRole('button',{name:'ML Research',exact:true}).click();
 const checks=page.getByRole('table',{name:'ML connection checks'});
 await expect(checks.getByRole('row',{name:/Research worker .* Working/})).toBeVisible();
 await expect(checks.getByRole('row',{name:/Candle archive .* Working/})).toBeVisible();
 // A worker that is not enabled reads as configuration, not as an outage, and does not hide the archive check.
 await page.unroute('**/api/ai/ml/status');
 await page.route('**/api/ai/ml/status',route=>route.fulfill({status:400,json:{error:'Invalid operation: the research worker is not running on the AI server; run ./deploy.sh research-enable there'}}));
 await page.getByRole('button',{name:'Check again'}).click();
 await expect(checks.getByRole('row',{name:/Research worker .* Not enabled \(configuration\) .*research-enable/})).toBeVisible();
 await expect(checks.getByRole('row',{name:/Candle archive .* Working/})).toBeVisible();
 await page.route('**/api/ai/ml/status',route=>route.fulfill({status:400,json:{error:'Invalid operation: the AI server could not be reached (network error or timeout). Check that it is running and that its HTTPS address works from Core.'}}));
 await page.getByRole('button',{name:'Check again'}).click();
 await expect(checks.getByRole('row',{name:/Research worker .* Unreachable \(outage or network\)/})).toBeVisible();
 await page.unroute('**/api/ai/ml/status');
 await page.route('**/api/ai/ml/status',mlStatusOk);
 await page.getByRole('button',{name:'Check again'}).click();
 await expect(checks.getByRole('row',{name:/Research worker .* Working/})).toBeVisible();
 await page.locator('summary',{hasText:'SUCCEEDED · NSE_EQ|INE002A01018'}).click();
 const comparison=page.getByRole('table',{name:'LightGBM and XGBoost comparison'});
 await expect(comparison.getByRole('row',{name:'LightGBM 0.6912 0.2489 0.5200 12'})).toBeVisible();
 await expect(comparison.getByRole('row',{name:'XGBoost 0.6934 0.2501 0.5100 9'})).toBeVisible();
 await expect(comparison).toContainText('Holdout: lower log loss LightGBM. Walk-forward folds won on log loss: LightGBM 2, XGBoost 1, tie 0 of 3.');
 // Sandbox: starts empty with no errors, picks a company, shows the exact order total. Nothing is submitted.
 await page.setViewportSize({width:1440,height:900});
 await page.route('**/api/sandbox/status',route=>route.fulfill({json:{configured:true,available:true}}));
 await page.route('**/api/sandbox/commands',route=>route.request().method()==='GET'?route.fulfill({json:[]}):route.abort());
 await page.getByRole('button',{name:'Sandbox',exact:true}).click();
 const sandboxForm=page.locator('.sandbox-ticket');
 await expect(sandboxForm.getByLabel('Limit price (₹)')).toHaveValue('');
 await expect(sandboxForm.getByText('Enter at least')).toHaveCount(0);
 await expect(sandboxForm).not.toContainText('paise');
 await expect(sandboxForm.getByLabel('Instrument key')).toHaveCount(0);
 await sandboxForm.getByRole('combobox',{name:'Stock'}).fill('reliance');
 await page.getByRole('option',{name:'Reliance Industries Limited (RELIANCE)'}).click();
 await sandboxForm.getByLabel('Quantity').fill('3');
 await sandboxForm.getByLabel('Limit price (₹)').fill('125.50');
 await expect(sandboxForm.getByRole('status').filter({hasText:'Total order value'})).toContainText('₹376.50');
 await page.getByRole('button',{name:'Sign out'}).click();
 await expect(page.getByRole('heading',{name:'Research workspace'})).toBeVisible();
 await page.setViewportSize({width:1440,height:900});
 expect(errors).toEqual([]);
});
