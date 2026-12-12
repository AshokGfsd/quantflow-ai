import {test} from '@playwright/test';
import {expect} from '@playwright/test';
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
 await page.getByLabel('Simulated price (paise)').fill('1000');
 await page.getByRole('button',{name:'Submit paper order'}).click();
 await expect(page.getByText(/MANUAL_SIMULATION/)).toBeVisible();
 await page.getByRole('button',{name:'Portfolio',exact:true}).click();
 await expect(page.getByText('₹980.00',{exact:true})).toBeVisible();
 await expect(page.getByText('BROWSER_TEST',{exact:true})).toBeVisible();
 await page.reload();
 await expect(page.getByText('₹980.00',{exact:true})).toBeVisible();
 await page.getByRole('button',{name:'Pause paper execution'}).click();
 await expect(page.getByRole('button',{name:'Resume paper execution'})).toBeVisible();
 await page.getByRole('button',{name:'Paper orders',exact:true}).click();
 await expect(page.getByRole('button',{name:'Submit paper order'})).toBeDisabled();
 await page.getByRole('button',{name:'Strategies',exact:true}).click();
 await page.getByLabel('Strategy name').fill('Browser regression strategy');
 await page.getByRole('button',{name:'Save validated draft'}).click();
 await expect(page.getByRole('heading',{name:'Browser regression strategy · v1'})).toBeVisible();
 await page.getByRole('button',{name:'Publish for paper'}).click();
 await expect(page.getByText('Current revision: 1 · PUBLISHED_PAPER')).toBeVisible();
 await page.getByRole('button',{name:'Backtest saved revision'}).click();
 await expect(page.getByLabel('Strategy JSON')).not.toHaveValue('');
 await page.getByLabel('Initial capital (paise)').fill('100000');
 await page.getByLabel('OHLCV candle array').fill(JSON.stringify([100,120,80,110].map((p,i)=>({timestamp:1760000000000+i*60000,open:p,high:p,low:p,close:p,volume:100}))));
 await page.getByRole('button',{name:'Run historical backtest'}).click();
 await expect(page.getByRole('heading',{name:'Backtest report',exact:true})).toBeVisible();
 await expect(page.getByRole('img',{name:'Historical candlestick chart'})).toBeVisible();
 await expect(page.getByRole('table',{name:'Simulated transaction costs'})).toBeVisible();
 await expect(page.getByText(/NSE equity delivery charges/).first()).toBeVisible();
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
 const routes=['Portfolio','Paper orders','Trade Journal','Market Watch','Strategies','Backtesting','Portfolio Research','Risk & Research','News','AI Workspace','ML Research','Automation','Connections','Sandbox','System'];
 for(const width of [1440,1024,390]){
  await page.setViewportSize({width,height:900});
  for(const route of routes){
   if(width<=760)await page.getByRole('button',{name:'Open navigation'}).click();
   await page.getByRole('button',{name:route,exact:true}).click();
   await expect(page.locator('main h1')).toHaveText(route);
   await expect(page.locator('[data-workspace]')).toHaveAttribute('data-workspace',route);
   if(route==='Automation'&&width===1440){await expect(page.getByRole('heading',{name:'Emergency controls'})).toBeVisible();await page.getByRole('button',{name:'Stop new entries'}).click();await expect(page.getByText('New entries: Stopped')).toBeVisible();await page.getByRole('button',{name:'Resume new entries'}).click();await expect(page.getByText('New entries: Allowed')).toBeVisible();}
   if(route==='Market Watch'){await expect(page.getByRole('heading',{name:'NSE trading calendar'})).toBeVisible();await expect(page.getByText('Calendar sources (2026')).toBeVisible();}
   await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBeTruthy();
   const clipped=await page.locator('[data-workspace]').evaluate(el=>[...el.querySelectorAll('input:not([type=checkbox]),select,textarea')].filter(n=>n.getClientRects().length&&n.getBoundingClientRect().right>window.innerWidth+1).length);
   expect(clipped).toBe(0);
  }
 }
 // Connected-state fixtures test the UI and request contracts, not real inference.
 const chatRequests=[];
 let failNext=false;
 await page.route('**/api/ai/status',route=>route.fulfill({json:{origin:'https://ai.example.test',paired:true,reachable:true,models:['qwen3.5:4b'],latencyMs:42}}));
 await page.route('**/api/ai/chat',async route=>{chatRequests.push(route.request().postDataJSON());if(failNext){failNext=false;await route.fulfill({status:503,json:{error:'Fixture unavailable'}});}else await route.fulfill({json:{model:'qwen3.5:4b',text:'Fixture research answer',verifiedMarketData:false,scope:'research-only'}});});
 await page.route('**/api/ai/context-chat',async route=>{chatRequests.push(route.request().postDataJSON());await route.fulfill({json:{model:'qwen3.5:4b',text:'Fixture context answer',context:{source:'RECONCILED_PAPER_LEDGER_AND_OBSERVED_MARKS'},scope:'research-only'}});});
 await page.getByRole('button',{name:'Open navigation'}).click();
 await page.getByRole('button',{name:'AI Workspace',exact:true}).click();
 await expect(page.getByText('Connected · 42 ms')).toBeVisible();
 await expect(page.getByLabel('One-time pairing code')).toBeHidden();
 await page.getByLabel('Research question').fill('First independent question');
 await page.getByLabel('Research question').press('Enter');
 await expect(page.getByText('Fixture research answer')).toBeVisible();
 await expect(page.getByLabel('Research question')).toHaveValue('');
 await page.getByLabel('Research question').fill('Second independent question');
 failNext=true;
 await page.getByRole('button',{name:'Send',exact:true}).click();
 await expect(page.getByText(/Fixture unavailable/)).toBeVisible();
 await expect(page.getByLabel('Research question')).toHaveValue('Second independent question');
 await page.getByRole('button',{name:'Send',exact:true}).click();
 await expect(page.getByText('Fixture research answer')).toHaveCount(2);
 expect(chatRequests[2]).toEqual({model:'qwen3.5:4b',prompt:'Second independent question',fallbackModel:null});
 await page.getByLabel('Read-only context').selectOption('portfolio');
 await page.getByLabel('Research question').fill('Review paper account');
 await expect(page.getByRole('button',{name:'Send',exact:true})).toBeDisabled();
 await page.getByRole('checkbox',{name:/Send the selected private research snapshot/}).check();
 await page.getByRole('button',{name:'Send',exact:true}).click();
 await expect(page.getByText('Fixture context answer')).toBeVisible();
 expect(chatRequests[3].confirmation).toBe('SEND_PRIVATE_RESEARCH_CONTEXT');
 await page.getByRole('button',{name:'Connection',exact:true}).click();
 await expect(page.getByLabel('One-time pairing code')).toBeVisible();
 await page.getByRole('button',{name:'Model & strategy tools',exact:true}).click();
 await expect(page.getByRole('heading',{name:'Model lifecycle'})).toBeVisible();
 await page.getByRole('button',{name:'Research chat',exact:true}).click();
 await expect(page.getByText('Fixture context answer')).toBeVisible();
 for(const width of [1440,1024,390]){
  await page.setViewportSize({width,height:900});
  await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBeTruthy();
 }
 await page.getByRole('button',{name:'+ New chat',exact:true}).click();
 await expect(page.getByText('Fixture context answer')).toHaveCount(0);
 await expect(page.getByRole('heading',{name:'What are we researching today?'})).toBeVisible();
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
 await page.getByRole('button',{name:'Sign out'}).click();
 await expect(page.getByRole('heading',{name:'Research workspace'})).toBeVisible();
 expect(errors).toEqual([]);
});
