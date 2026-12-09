import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import {createApp,hashPassword} from './app.mjs';
import {createPaperPool} from '../../packages/paper-store/pool.mjs';
import {migratePaper} from '../../packages/paper-store/migrate.mjs';
import {MysqlPaperStore} from '../../packages/paper-store/index.mjs';
import {StrategyStore} from '../../packages/strategy-store/index.mjs';
const pool=createPaperPool(),store=new MysqlPaperStore(pool);
let server,base,cookie;
const origin='http://127.0.0.1:4000',password='integration-test-password-only';
async function request(path,method='GET',body,cookies=cookie,requestOrigin=origin){
 const headers={};if(cookies)headers.cookie=cookies;if(method!=='GET'){headers.origin=requestOrigin;headers['content-type']='application/json';}
 const r=await fetch(base+path,{method,headers,body:body===undefined?undefined:JSON.stringify(body)});
 return {status:r.status,body:await r.json(),cookie:r.headers.get('set-cookie')};
}
before(async()=>{await migratePaper(pool);const app=createApp({store,strategyStore:new StrategyStore(pool),passwordHash:await hashPassword(password),origin});server=app.listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));base='http://127.0.0.1:'+server.address().port;});
after(async()=>{if(server)await new Promise(r=>server.close(r));await pool.end();});
test('authenticated API lifecycle and real MySQL persistence',async()=>{
 assert.equal((await request('/api/paper/account')).status,401);
 assert.equal((await request('/api/login','POST',{password},null,'https://evil.test')).status,403);
 assert.equal((await request('/api/login','POST',{password:'wrong'},null)).status,401);
 const login=await request('/api/login','POST',{password},null);assert.equal(login.status,200);assert.match(login.cookie,/HttpOnly/i);assert.match(login.cookie,/SameSite=Strict/i);cookie=login.cookie.split(';')[0];
 const create=await request('/api/paper/account','POST',{cash:'10000',maxOrderValue:'5000',maxPositionQuantity:'10',maxQuoteAgeMs:5000});assert.equal(create.status,201);
 const order={id:'api-test-order',instrument:'SIM_TEST',side:'BUY',quantity:'2',manualPrice:'100',mode:'PAPER'};
 assert.equal((await request('/api/paper/order','POST',{...order,mode:'LIVE'})).status,400);
 const fill=await request('/api/paper/order','POST',order);assert.equal(fill.status,200);assert.equal(fill.body.cashAfter,'9800');assert.equal(fill.body.dataSource,'MANUAL_SIMULATION');
 const replay=await request('/api/paper/order','POST',order);assert.equal(replay.body.replayed,true);
 assert.equal((await request('/api/paper/halt','POST',{halted:true})).status,200);
 assert.equal((await request('/api/paper/order','POST',{...order,id:'new'})).status,400);
 assert.equal((await request('/api/paper/account')).body.cash,'9800');
 assert.equal((await request('/api/research/validate','POST',{arbitraryCode:'x'})).status,400);
 const history=await request('/api/paper/history');assert.equal(history.body.length,1);assert.equal(history.body[0].orderId,'api-test-order');
 const config={entry:{left:{kind:'close'},op:'gt',right:{kind:'constant',value:1}},exit:{left:{kind:'close'},op:'lt',right:{kind:'constant',value:1}},quantity:1,maxOrderValue:10000,feeBps:0,slippageBps:0};
 const created=await request('/api/strategies','POST',{name:'CI strategy',config});assert.equal(created.status,201);const path='/api/strategies/'+created.body.id;
 assert.equal((await request(path+'/publish','POST',{expectedVersion:1})).body.state,'PUBLISHED_PAPER');
 const revised=await request(path+'/revise','POST',{expectedVersion:1,config:{...config,quantity:2}});assert.equal(revised.body.version,2);assert.equal(revised.body.state,'DRAFT');
 assert.equal((await request(path+'/revise','POST',{expectedVersion:1,config})).status,400);
 assert.equal((await request(path+'?version=1')).body.config.quantity,1);
 assert.equal((await request(path+'/versions')).body.length,2);
 assert.equal((await request(path+'/archive','POST',{expectedVersion:2,archived:true})).body.archived,true);
 assert.equal((await request(path+'/publish','POST',{expectedVersion:2})).status,400);
 const loggedOut=await request('/api/logout','POST',{});assert.equal(loggedOut.status,200);
 assert.equal((await request('/api/session')).status,401);
});
