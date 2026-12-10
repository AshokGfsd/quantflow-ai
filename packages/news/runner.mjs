import {validateSentimentReport} from './sentiment.mjs';
export function selectSentimentBatch(rows){
 const batch=[];
 for(const row of rows){if(batch.length===5)break;if(Buffer.byteLength(JSON.stringify([...batch,row]))<=32768)batch.push(row);}
 return batch;
}
export function bindSentimentResult(report,batch){
 const rows=validateSentimentReport(report);
 const wanted=new Map(batch.map(r=>[r.id,r.contentHash]));
 if(rows.length!==wanted.size||rows.some(r=>wanted.get(r.id)!==r.contentHash))throw Error('Invalid sentiment response: article binding mismatch');
 return report;
}
export class SentimentRunner{
 constructor({news,ai,clock=Date.now}){Object.assign(this,{news,ai,clock});this.enabled=false;this.epoch=0;this.timer=null;this.inflight=null;this.last=null;}
 status(){return {available:Boolean(this.timer),enabled:this.enabled,busy:Boolean(this.inflight),last:this.last,executionAllowed:false,rearmAfterRestart:true};}
 async enable(confirmation){if(!this.timer||confirmation!=='ENABLE_PRIVATE_SENTIMENT')throw Error('Invalid sentiment processing approval');const epoch=++this.epoch;const s=await this.ai.sentimentStatus();if(epoch!==this.epoch||!s.available)throw Error('Invalid operation: FinBERT worker unavailable or approval superseded');this.enabled=true;return this.status();}
 disable(){this.epoch++;this.enabled=false;return this.status();}
 async process(epoch){
  try{
   const rows=await this.news.exportSentiment(),batch=selectSentimentBatch(rows);
   if(epoch!==this.epoch||!this.enabled)return;
   if(!batch.length){this.last={at:this.clock(),processed:0,state:'NO_ELIGIBLE_ARTICLES',oversized:rows.length};return;}
   const report=bindSentimentResult(await this.ai.sentiment(batch),batch);
   if(epoch!==this.epoch||!this.enabled)return;
   await this.news.importSentiment(report,'PAIRED_AI_CLASSIFIER_UNVERIFIED');
   if(epoch===this.epoch)this.last={at:this.clock(),processed:batch.length,state:'SAVED'};
  }catch{if(epoch===this.epoch)this.last={at:this.clock(),processed:0,state:'BLOCKED_OR_UNCONFIRMED'};}
 }
 tick(){if(!this.enabled)return Promise.resolve();if(this.inflight)return this.inflight;this.inflight=this.process(this.epoch).finally(()=>{this.inflight=null;});return this.inflight;}
 start(){if(this.timer)return;this.timer=setInterval(()=>void this.tick(),120000);this.timer.unref?.();}
 stop(){clearInterval(this.timer);this.timer=null;this.disable();}
}
