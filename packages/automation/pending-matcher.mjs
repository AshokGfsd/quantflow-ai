import {pendingId,terminal,observedQuote} from '../paper-store/pending.mjs';
import {recordRiskLimit} from './events.mjs';
import {istDate} from '../market-data/calendar.mjs';
export class PendingMatcher{
 constructor({store,market,event,clock=Date.now}){Object.assign(this,{store,market,event,clock});this.epoch=0;this.ids=new Set();this.attempts=new Map();this.errors=new Map();this.cursor=0;this.timer=null;this.inflight=null;}
 status(){return {available:Boolean(this.timer),enabled:this.ids.size>0,orderIds:[...this.ids],blocked:[...this.errors].map(([id,message])=>({id,message})),mode:'PAPER',liveExecution:false,rearmAfterRestart:true};}
 async arm({orderIds,confirmation}){
  if(!this.timer||confirmation!=='ENABLE_PENDING_PAPER_ONLY'||!Array.isArray(orderIds)||orderIds.length<1||orderIds.length>20||new Set(orderIds).size!==orderIds.length)throw Error('Invalid pending matcher approval or selection');
  orderIds.forEach(pendingId);
  if(this.ids.size||this.inflight)throw Error('Invalid operation: disarm pending matcher first');
  const epoch=++this.epoch;
  const [account,risk,orders]=await Promise.all([this.store.snapshot('owner'),this.store.getRisk('owner'),this.store.listPending('owner')]);
  if(epoch!==this.epoch||!this.timer)throw Error('Invalid operation: matcher arm superseded');
  if(account.halted||!risk?.maxDailyRealizedLoss)throw Error('Invalid operation: active paper account and complete daily realized loss limits required');
  if(!orderIds.every(id=>orders.some(o=>o.id===id&&!terminal(o.state))))throw Error('Invalid operation: selected pending order is not active');
  const feed=this.market.snapshot();
  if(feed.state!=='CONNECTED'||!orderIds.every(id=>feed.instruments.includes(orders.find(o=>o.id===id).instrument)))throw Error('Invalid operation: start quote monitoring for every selected instrument first');
  this.ids=new Set(orderIds);this.attempts.clear();this.errors.clear();this.cursor=0;return this.status();
 }
 disable(){this.epoch++;this.ids.clear();this.attempts.clear();this.errors.clear();this.cursor=0;}
 async disarm(){this.disable();if(this.inflight)await this.inflight;return this.status();}
 async process(epoch){
  try{
   const orders=await this.store.listPending('owner');
   if(epoch!==this.epoch)return;
   for(const id of this.ids){if(!orders.some(o=>o.id===id&&!terminal(o.state))){this.ids.delete(id);this.errors.delete(id);this.attempts.delete(id);}}
   const ids=[...this.ids];if(!ids.length)return;
   for(let i=0;i<Math.min(4,ids.length);i++){
    if(epoch!==this.epoch)return;
    const id=ids[(this.cursor+i)%ids.length],order=orders.find(o=>o.id===id),q=observedQuote(this.market.snapshot(),order.instrument,this.clock());
    if(!q||q.lastTradeAt<=Math.max(order.createdAt,order.lastObservedAt??0)||this.attempts.get(id)===q.lastTradeAt)continue;
    this.attempts.set(id,q.lastTradeAt);
    try{
     const result=await this.store.evaluatePending('owner',id,()=>this.market.snapshot(),()=>{
      if(epoch!==this.epoch||!this.ids.has(id))throw Error('Invalid operation: pending matcher disarmed');
     });
     if(epoch!==this.epoch)return;
     this.errors.delete(id);
     if(terminal(result.order.state)){this.ids.delete(id);this.attempts.delete(id);}
     if(result.fill)await this.event?.('PAPER_FILL','Automatically matched pending simulated slice.','paper:'+result.fill.orderId);
    }catch(e){if(epoch===this.epoch){this.errors.set(id,'Paper matching blocked or unconfirmed; inspect order and ledger.');await recordRiskLimit(this.event,e,istDate(this.clock()));}}
   }
   if(epoch===this.epoch)this.cursor=(this.cursor+4)%ids.length;
  }catch{if(epoch===this.epoch){this.disable();}}
 }
 tick(){if(!this.ids.size)return Promise.resolve();if(this.inflight)return this.inflight;const epoch=this.epoch;this.inflight=this.process(epoch).finally(()=>{this.inflight=null;});return this.inflight;}
 start(){if(this.timer)return;this.timer=setInterval(()=>void this.tick(),5000);this.timer.unref?.();}
 stop(){clearInterval(this.timer);this.timer=null;this.disable();}
}
