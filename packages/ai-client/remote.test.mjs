import {test} from 'node:test';
import assert from 'node:assert/strict';
import {AiRemote,encryptKey,decryptKey,validateOrigin} from './remote.mjs';
const origin='https://ai.example.test',key='a'.repeat(64);
test('encrypted AI credentials bind to origin and reject tampering',()=>{const master=Buffer.alloc(32,7),blob=encryptKey(key,master,origin);assert.equal(decryptKey(blob,master,origin),key);assert.throws(()=>decryptKey(blob,master,'https://other.example.test'));blob[30]^=1;assert.throws(()=>decryptKey(blob,master,origin));});
test('reject non-HTTPS and arbitrary paths',()=>{assert.throws(()=>validateOrigin('http://ai.example.test'));assert.throws(()=>validateOrigin(origin+'/extra'));assert.throws(()=>validateOrigin('https://localhost'));});
test('pair and signed models requests use fixed origin and reject redirects',async()=>{let count=0;const remote=new AiRemote({origin,fetcher:async(url,opts)=>{count++;assert.equal(opts.redirect,'error');if(count===1){assert.equal(url,origin+'/v1/pair');return Response.json({protocol:1,scope:'research-only',key});}assert.equal(url,origin+'/v1/models');assert.match(opts.headers['x-qf-signature'],/^[a-f0-9]{64}$/);return Response.json({models:['model:1b']});}});assert.equal(await remote.pair('x'.repeat(43)),key);assert.deepEqual(await remote.models(key),['model:1b']);});
test('malformed response and unsupported endpoint rejected',async()=>{const remote=new AiRemote({origin,fetcher:async()=>Response.json({models:42})});await assert.rejects(remote.models(key));await assert.rejects(remote.request('/orders','POST',{},key));});

test('context chat uses fixed signed research endpoint and rejects non-research responses',async()=>{const remote=new AiRemote({origin,fetcher:async(url,opts)=>{assert.equal(url,origin+'/v1/context-chat');assert.match(opts.headers['x-qf-signature'],/^[a-f0-9]{64}$/);assert.equal(JSON.parse(opts.body).context.executionAllowed,false);return Response.json({model:'model:1b',text:'Explanation',scope:'research-only',verifiedMarketData:false,contextUsed:true});}});assert.equal((await remote.contextChat(key,'model:1b','Explain',{executionAllowed:false})).contextUsed,true);await assert.rejects(remote.contextChat(key,'model:1b','Explain',{executionAllowed:true}),/Invalid/);});

test('fallback response must name the explicitly selected model and disclose the switch',async()=>{let mode='backup:1b';const remote=new AiRemote({origin,fetcher:async(url,opts)=>{assert.equal(JSON.parse(opts.body).fallbackModel,'backup:1b');return Response.json({model:mode,requestedModel:'primary:4b',fallbackUsed:true,text:'Research',scope:'research-only',verifiedMarketData:false});}});const result=await remote.chat(key,'primary:4b','Explain','backup:1b');assert.equal(result.model,'backup:1b');assert.equal(result.fallbackUsed,true);mode='unapproved:1b';await assert.rejects(remote.chat(key,'primary:4b','Explain','backup:1b'),/Invalid AI response model/);await assert.rejects(remote.chat(key,'primary:4b','Explain','primary:4b'),/Invalid fallback/);});
test('approved model export goes through the signed client and is checked',async()=>{
 const body={modelId:'6f1c0a52-3d5e-4b8a-9a5e-0d7c4b2b9f11',modelSha256:'a'.repeat(64),modelText:'tree\n',scope:'APPROVED_RESEARCH_ONLY',eligibleForLive:false,executionAllowed:false};
 let seen=null;const remote=new AiRemote({origin,fetcher:async(url,opts)=>{seen=[url,opts.method,opts.headers['x-qf-signature']?.length];return Response.json(body);}});
 assert.deepEqual(await remote.mlExport(key),body);
 assert.deepEqual(seen,[origin+'/v1/ml/export','GET',64]);
 const bad=new AiRemote({origin,fetcher:async()=>Response.json({...body,eligibleForLive:true})});
 await assert.rejects(bad.mlExport(key),/Invalid model export/);
});
test('chat history is validated and sent only when present',async()=>{
 const {validateHistory}=await import('./remote.mjs');
 assert.deepEqual(validateHistory(undefined),[]);
 assert.throws(()=>validateHistory([{role:'system',content:'x'}]),/Invalid chat history/);
 assert.throws(()=>validateHistory(Array(13).fill({role:'user',content:'x'})),/Invalid chat history/);
 assert.throws(()=>validateHistory([{role:'user',content:'x',name:'tool'}]),/Invalid chat history/);
 assert.throws(()=>validateHistory(Array(4).fill({role:'user',content:'வ'.repeat(1500)})),/too long/);
 const bodies=[];const remote=new AiRemote({origin,fetcher:async(url,opts)=>{bodies.push(JSON.parse(opts.body));return Response.json({text:'ok',scope:'research-only',verifiedMarketData:false,model:'local:4b',requestedModel:'local:4b',fallbackUsed:false});}});
 await remote.chat(key,'local:4b','next',null,[{role:'user',content:'first'},{role:'assistant',content:'answer'}]);
 await remote.chat(key,'local:4b','alone',null,[]);
 assert.deepEqual(bodies[0].history,[{role:'user',content:'first'},{role:'assistant',content:'answer'}]);
 assert.equal('history' in bodies[1],false,'an empty history is not sent, so older gateways keep working');
});
test('the chat screen keeps the newest exchanges that fit the gateway limits',async()=>{
 const {recentHistory}=await import('../../apps/web/src/chat-history.mjs');
 const m=(q,a)=>({question:q,answer:{text:a}});
 assert.deepEqual(recentHistory([m('q1','a1'),m('q2','a2')]),[{role:'user',content:'q1'},{role:'assistant',content:'a1'},{role:'user',content:'q2'},{role:'assistant',content:'a2'}]);
 const many=Array.from({length:9},(_,i)=>m('q'+i,'a'+i)),kept=recentHistory(many);
 assert.equal(kept.length,12);assert.equal(kept[0].content,'q3');assert.equal(kept.at(-1).content,'a8');
 const big=Array.from({length:3},(_,i)=>m('வ'.repeat(2000)+i,'ok'));
 const fit=recentHistory(big);
 assert.equal(fit.length,4,'two exchanges of 6,000 bytes fit; a third would pass 16,000');
 assert.ok(fit[0].content.endsWith('1'));
 const {validateHistory}=await import('./remote.mjs');assert.doesNotThrow(()=>validateHistory(fit));
});
test('safety flags from the gateway are whitelisted',async()=>{
 const {safetyFlags}=await import('./remote.mjs');
 assert.deepEqual(safetyFlags({outputWarnings:['CLAIMS_TRADE_ACTION','<script>'],untrustedInstructionsDetected:2}),{outputWarnings:['CLAIMS_TRADE_ACTION'],untrustedInstructionsDetected:2});
 assert.deepEqual(safetyFlags({untrustedInstructionsDetected:-1}),{outputWarnings:[],untrustedInstructionsDetected:0});
 assert.deepEqual(safetyFlags({}),{outputWarnings:[],untrustedInstructionsDetected:0});
});
test('model settings are bounded before they leave Core',async()=>{
 let sent=null;const remote=new AiRemote({origin,fetcher:async(url,opts)=>{sent=[url,JSON.parse(opts.body)];return Response.json(JSON.parse(opts.body));}});
 const v={model:'qwen3.5:4b',contextLength:8192,maxTokens:null,timeoutSeconds:40};
 assert.deepEqual(await remote.modelSettings(key,v),v);assert.deepEqual(sent,[origin+'/v1/model-settings',v]);
 for(const bad of [{...v,contextLength:512},{...v,timeoutSeconds:61},{...v,extra:1},{model:'x',contextLength:4096}])await assert.rejects(remote.modelSettings(key,bad),/Invalid model settings/);
});
test('streamed chat yields validated events across chunk boundaries',async()=>{
 const ndjson=(parts,type='application/x-ndjson')=>async(url,opts)=>{const enc=new TextEncoder();return new Response(new ReadableStream({start(c){for(const p of parts)c.enqueue(enc.encode(p));c.close();}}),{headers:{'content-type':type}});};
 const collect=async gen=>{const out=[];for await(const e of gen)out.push(e);return out;};
 const meta=JSON.stringify({type:'meta',model:'local:4b',fallbackUsed:false})+'\n';
 let sent;const remote=new AiRemote({origin,fetcher:async(url,opts)=>{sent=JSON.parse(opts.body);return ndjson([meta+'{"type":"delta","te','xt":"Hello"}\n{"type":"delta","text":" there"}\n','{"type":"done","outputWarnings":["CLAIMS_TRADE_ACTION","x"]}\n'])();}});
 const events=await collect(remote.chatStream(key,{model:'local:4b',prompt:'hi',history:[{role:'user',content:'a'},{role:'assistant',content:'b'}]}));
 assert.deepEqual(events.map(e=>e.type),['meta','delta','delta','done']);
 assert.equal(events.filter(e=>e.type==='delta').map(e=>e.text).join(''),'Hello there');
 assert.deepEqual(events[3].outputWarnings,['CLAIMS_TRADE_ACTION']);
 assert.equal(sent.stream,true);assert.equal(sent.history.length,2);
 const injected=await collect(new AiRemote({origin,fetcher:ndjson([meta,'{"type":"order","side":"BUY"}\n'])}).chatStream(key,{model:'local:4b',prompt:'hi'}));
 assert.deepEqual(injected.at(-1),{type:'error',error:'Invalid AI stream event'});
 const wrongModel=await collect(new AiRemote({origin,fetcher:ndjson(['{"type":"meta","model":"evil:70b","fallbackUsed":true}\n'])}).chatStream(key,{model:'local:4b',prompt:'hi'}));
 assert.equal(wrongModel.at(-1).type,'error');
 const cut=await collect(new AiRemote({origin,fetcher:ndjson([meta,'{"type":"delta","text":"Hal"}\n'])}).chatStream(key,{model:'local:4b',prompt:'hi'}));
 assert.deepEqual(cut.at(-1),{type:'error',error:'AI answer ended without completion'});
 await assert.rejects(collect(new AiRemote({origin,fetcher:ndjson([meta],'application/json')}).chatStream(key,{model:'local:4b',prompt:'hi'})),/AI gateway unavailable/);
});
test('AI server maintenance actions need their own confirmation phrase before leaving Core',async()=>{
 const sent=[];const remote=new AiRemote({origin,fetcher:async(url,opts)=>{sent.push([url,JSON.parse(opts.body)]);return Response.json({action:JSON.parse(opts.body).action,restarting:true,executionAllowed:false});}});
 assert.equal((await remote.nodeControl(key,'restart-gateway','RESTART_AI_GATEWAY')).restarting,true);
 assert.deepEqual(sent,[[origin+'/v1/node-control',{action:'restart-gateway',confirmation:'RESTART_AI_GATEWAY'}]]);
 for(const [a,c] of [['restart-gateway','FREE_AI_MODEL_MEMORY'],['shutdown','x'],['unload-models','yes']])await assert.rejects(remote.nodeControl(key,a,c),/Invalid AI server action/);
 assert.equal(sent.length,1);
 const status={node:'ai',version:{},cpu:{},memory:{},jobs:{},executionAllowed:false};
 assert.deepEqual(await new AiRemote({origin,fetcher:async()=>Response.json(status)}).nodeStatus(key),status);
 await assert.rejects(new AiRemote({origin,fetcher:async()=>Response.json({...status,executionAllowed:true})}).nodeStatus(key),/Invalid node status/);
});
test('archive candle requests are signed POSTs and the answer is checked',async()=>{
 const seen=[];const answer=o=>async(url,init)=>{seen.push([url,init.method,JSON.parse(Buffer.from(init.body).toString()),Boolean(init.headers['x-qf-signature'])]);return new Response(JSON.stringify(o),{status:200,headers:{'content-type':'application/json'}});};
 const q={provider:'upstox',instrument:'NSE_EQ|INE848E01016',interval:'1m',first:'2026-12-09',last:'2026-12-09'};
 const ok={count:1,candles:[{timestamp:1,open:1,high:1,low:1,close:1,volume:1}],provenance:'OWNER_IMPORTED_UNVERIFIED',executionAllowed:false};
 const remote=new AiRemote({origin:'https://ai.example.test',fetcher:answer(ok)});
 assert.equal((await remote.archiveCandles(key,q)).count,1);
 assert.deepEqual(seen,[['https://ai.example.test/v1/archive/candles','POST',q,true]]);
 for(const bad of [{...ok,executionAllowed:true},{...ok,provenance:'VERIFIED'},{...ok,count:2},{...ok,candles:Array.from({length:5001},()=>ok.candles[0]),count:5001}])
  await assert.rejects(new AiRemote({origin:'https://ai.example.test',fetcher:answer(bad)}).archiveCandles(key,q),/Invalid archive candle response/);
});

test('a research worker that is not running is named, and every other failure stays generic',async()=>{
 const refuse=detail=>new AiRemote({origin,fetcher:async()=>Response.json({detail},{status:503})});
 await assert.rejects(refuse('Local research worker is not running').ml(key,'status'),e=>/^Invalid operation: the research worker is not running on the AI server; run \.\/deploy\.sh research-enable there$/.test(e.message));
 await assert.rejects(refuse('Local sentiment worker is not running').sentimentStatus(key),e=>/sentiment-enable/.test(e.message));
 for(const detail of ['Local research worker unavailable','something else',undefined])await assert.rejects(refuse(detail).ml(key,'status'),e=>e.message==='AI gateway unavailable or rejected request');
 const notJson=new AiRemote({origin,fetcher:async()=>new Response('<html>',{status:503})});
 await assert.rejects(notJson.ml(key,'status'),e=>e.message==='AI gateway unavailable or rejected request');
 const wrongStatus=new AiRemote({origin,fetcher:async()=>Response.json({detail:'Local research worker is not running'},{status:500})});
 await assert.rejects(wrongStatus.ml(key,'status'),e=>e.message==='AI gateway unavailable or rejected request','only a 503 carries the hint');
});

test('an unreachable AI server and a refused pairing key are told apart from a missing worker',async()=>{
 const down=new AiRemote({origin,fetcher:async()=>{throw new TypeError('fetch failed');}});
 await assert.rejects(down.ml(key,'status'),e=>/^Invalid operation: the AI server could not be reached/.test(e.message));
 const timeout=new AiRemote({origin,fetcher:async()=>{throw new DOMException('timed out','TimeoutError');}});
 await assert.rejects(timeout.archiveStatus(key),e=>/could not be reached/.test(e.message));
 for(const status of [401,403]){const refused=new AiRemote({origin,fetcher:async()=>new Response('no',{status})});
  await assert.rejects(refused.ml(key,'status'),e=>/rejected this Core's pairing key/.test(e.message)&&!/Core\.|secret/.test(e.message));}
 const notRunning=new AiRemote({origin,fetcher:async()=>Response.json({detail:'Local research worker is not running'},{status:503})});
 await assert.rejects(notRunning.ml(key,'status'),e=>/research-enable/.test(e.message));
});
