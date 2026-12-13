export function candidatePolicy(v){
 if(!v||typeof v!=='object'||Array.isArray(v)||Object.keys(v).sort().join(',')!=='confirmation,costBps,instrument,interval,minNewRows,provider,windowRows'||v.confirmation!=='AUTHORIZE_CANDIDATE_RETRAINING'||!['upstox','zerodha'].includes(v.provider)||!['1m','5m','1d'].includes(v.interval)||typeof v.instrument!=='string'||!(v.provider==='upstox'?/^NSE_EQ\|[A-Z0-9]{12}$/:/^[1-9][0-9]{0,11}$/).test(v.instrument)||!['costBps','windowRows','minNewRows'].every(k=>Number.isInteger(v[k]))||v.costBps<0||v.costBps>1000||v.windowRows<500||v.windowRows>10000||v.minNewRows<100||v.minNewRows>v.windowRows)throw Error('Invalid candidate retraining policy');
 const {confirmation,...policy}=v;return policy;
}
export class CandidateRunner{
 constructor({ai,clock=Date.now,inSession=()=>false}){this.ai=ai;this.clock=clock;this.inSession=inSession;this.timer=null;this.policy=null;this.epoch=0;this.last=null;this.inflight=null;}
 status(){return {available:Boolean(this.timer),enabled:Boolean(this.policy),policy:this.policy,busy:Boolean(this.inflight),last:this.last,executionAllowed:false,rearmAfterRestart:true};}
 arm(input){if(!this.timer||this.inflight)throw Error('Invalid operation: candidate runner unavailable or busy');const policy=candidatePolicy(input);this.epoch++;this.policy=policy;this.last=null;return this.status();}
 disable(){this.epoch++;this.policy=null;return this.status();}
 async run(epoch,policy){
  try{
   const r=await this.ai.ml('candidate',policy);
   if(!r||r.executionAllowed!==false||!['BUSY','QUOTA_REACHED','INSUFFICIENT_HISTORY','WAIT_NEW_DATA','ALREADY_RECORDED','STARTED'].includes(r.state))throw Error('Invalid candidate response');
   if(epoch===this.epoch)this.last={...r,checkedAt:this.clock()};
  }catch{if(epoch===this.epoch)this.last={state:'UNAVAILABLE_OR_UNCONFIRMED',checkedAt:this.clock(),executionAllowed:false};}
 }
 // Candidate training waits for the market to close; the hourly timer picks it up after 15:30 IST.
 tick(){if(!this.policy)return Promise.resolve();if(this.inflight)return this.inflight;if(this.inSession()){this.last={state:'DEFERRED_MARKET_HOURS',checkedAt:this.clock(),executionAllowed:false};return Promise.resolve();}this.inflight=this.run(this.epoch,this.policy).finally(()=>{this.inflight=null;});return this.inflight;}
 start(){if(this.timer)return;this.timer=setInterval(()=>void this.tick(),3600000);this.timer.unref?.();}
 stop(){clearInterval(this.timer);this.timer=null;this.disable();}
}
