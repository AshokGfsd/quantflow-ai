import {createHash} from 'node:crypto';
import {indiaDayBounds} from '../decision-engine/risk.mjs';
import {nseCalendar,istDate} from '../market-data/calendar.mjs';
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
export const terminal=s=>['FILLED','CANCELLED','EXPIRED'].includes(s);
export function pendingId(id){if(typeof id!=='string'||!uuid.test(id))throw Error('Invalid pending order ID');return id;}
export function validatePending(v){
 const keys=['id','instrument','side','type','quantity','maxSlice','thresholdPrice','feeBps','slippageBps','ttlMinutes','mode'];
 if(!v||typeof v!=='object'||Array.isArray(v)||Object.keys(v).length!==keys.length||!keys.every(k=>Object.hasOwn(v,k)))throw Error('Invalid pending order fields');
 pendingId(v.id);
 if(v.mode!=='PAPER')throw Error('Live execution unavailable');
 if(typeof v.instrument!=='string'||!/^NSE_EQ\|[A-Z0-9]{12}$/.test(v.instrument)||!['BUY','SELL'].includes(v.side)||!['LIMIT','STOP_MARKET'].includes(v.type))throw Error('Invalid pending instrument or order type');
 for(const k of ['quantity','maxSlice','thresholdPrice'])if(typeof v[k]!=='string'||!/^[1-9][0-9]{0,9}$/.test(v[k]))throw Error('Invalid pending quantity or price');
 if(BigInt(v.quantity)>1000000n||BigInt(v.maxSlice)>BigInt(v.quantity)||BigInt(v.thresholdPrice)>1000000000n)throw Error('Invalid pending order bounds');
 if(!Number.isInteger(v.ttlMinutes)||v.ttlMinutes<1||v.ttlMinutes>480||!['feeBps','slippageBps'].every(k=>Number.isInteger(v[k])&&v[k]>=0&&v[k]<=1000))throw Error('Invalid pending cost or expiry');
 return {...v};
}
export function pendingView(r){return {id:r.id,instrument:r.instrument,side:r.side,type:r.order_type,quantity:String(r.quantity),filledQuantity:String(r.filled_quantity),maxSlice:String(r.max_slice),thresholdPrice:String(r.threshold_price),feeBps:Number(r.fee_bps),slippageBps:Number(r.slippage_bps),ttlMinutes:Number(r.ttl_minutes),state:r.state,createdAt:Number(r.created_ms),expiresAt:Number(r.expires_ms),lastObservedAt:r.last_observed_ms==null?null:Number(r.last_observed_ms),fillCount:Number(r.fill_count),mode:'PAPER',liveExecution:false};}
export function pendingFillId(id,count){return 'pend-'+createHash('sha256').update(JSON.stringify([id,count])).digest('hex').slice(0,59);}
export function observedQuote(feed,instrument,now,calendar=nseCalendar){
 const [day]=indiaDayBounds(now),weekday=new Date(day+19800000).getUTCDay();
 if(weekday===0||weekday===6||!calendar.isTradingDay(istDate(now))||now<day+555*60000||now>=day+900*60000||feed?.state!=='CONNECTED'||feed.marketStatus!=='NORMAL_OPEN')return null;
 const q=feed.quotes?.find(x=>x.instrument===instrument);
 if(!q||q.stale||typeof q.pricePaise!=='string'||!/^[1-9][0-9]{0,9}$/.test(q.pricePaise)||!Number.isSafeInteger(q.lastTradeAt)||!Number.isSafeInteger(q.receivedAt)||q.lastTradeAt>now||q.receivedAt>now||now-q.lastTradeAt>10000||now-q.receivedAt>10000)return null;
 return q;
}
export function evaluatePending(order,feed,now){
 if(terminal(order.state))return {action:'NONE',reason:'Order is terminal'};
 if(now>=order.expiresAt)return {action:'EXPIRE',reason:'Configured expiry reached'};
 const q=observedQuote(feed,order.instrument,now);
 if(!q||q.lastTradeAt<=Math.max(order.createdAt,order.lastObservedAt??0))return {action:'NONE',reason:'Waiting for a new fresh observed trade after submission'};
 const price=BigInt(q.pricePaise),threshold=BigInt(order.thresholdPrice),buy=order.side==='BUY';
 if(order.type==='STOP_MARKET'&&order.state==='OPEN'){
  if(buy?price>=threshold:price<=threshold)return {action:'TRIGGER',quote:q,reason:'Stop threshold observed; a later trade is required to simulate a fill'};
  return {action:'WAIT',quote:q,reason:'Stop threshold not crossed'};
 }
 const slip=BigInt(order.slippageBps),effective=buy?(price*(10000n+slip)+9999n)/10000n:price*(10000n-slip)/10000n;
 if(effective<=0n||order.type==='LIMIT'&&(buy?effective>threshold:effective<threshold))return {action:'WAIT',quote:q,reason:'Simulated price is outside the limit'};
 const remaining=BigInt(order.quantity)-BigInt(order.filledQuantity),slice=BigInt(order.maxSlice);
 if(remaining<=0n)throw Error('Invalid pending order state');
 return {action:'FILL',quote:q,price:effective,quantity:remaining<slice?remaining:slice,reason:'New observed trade meets the simulation conditions'};
}
