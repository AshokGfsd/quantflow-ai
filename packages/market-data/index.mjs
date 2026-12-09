// Normalize an already authenticated feed. No broker connection or exchange calendar here.
export class CandleAggregator {
  #states = new Map();
  #allowed;
  #interval;
  #maxAge;
  constructor({instruments,intervalMs,maxAgeMs}) {
    if(!Array.isArray(instruments)||instruments.length<1||instruments.length>1000||instruments.some(x=>typeof x!=='string'||!x||x.length>128)||new Set(instruments).size!==instruments.length) throw new Error('Invalid instruments');
    if(!Number.isSafeInteger(intervalMs)||intervalMs<1000||intervalMs>86400000||!Number.isSafeInteger(maxAgeMs)||maxAgeMs<1)throw new Error('Invalid timing');
    this.#allowed=new Set(instruments);this.#interval=intervalMs;this.#maxAge=maxAgeMs;
  }
  ingest(t, nowMs=Date.now()) {
    if(!t||!this.#allowed.has(t.instrument)||!Number.isSafeInteger(t.timestamp)||t.timestamp<0||!Number.isSafeInteger(t.sequence)||t.sequence<0||!Number.isSafeInteger(t.price)||t.price<1||t.price>1e9||!Number.isSafeInteger(t.quantity)||t.quantity<0||!Number.isSafeInteger(nowMs)||nowMs<t.timestamp||nowMs-t.timestamp>this.#maxAge)throw new Error('Invalid or stale tick');
    const old=this.#states.get(t.instrument), bucket=Math.floor(t.timestamp/this.#interval)*this.#interval;
    if(old&&(t.sequence<=old.sequence||t.timestamp<old.lastTimestamp))return {accepted:false,reason:'duplicate or out-of-order'};
    if(old&&t.sequence!==old.sequence+1){this.#states.delete(t.instrument);return {accepted:false,reason:'sequence gap; resynchronize',invalidated:true};}
    const newCandle={timestamp:bucket,open:t.price,high:t.price,low:t.price,close:t.price,volume:t.quantity};
    if(!old){this.#states.set(t.instrument,{sequence:t.sequence,lastTimestamp:t.timestamp,candle:newCandle,complete:false});return {accepted:true,closed:null,gap:false};}
    if(bucket>old.candle.timestamp){
      const gap=bucket-old.candle.timestamp>this.#interval;
      this.#states.set(t.instrument,{sequence:t.sequence,lastTimestamp:t.timestamp,candle:newCandle,complete:true});
      return {accepted:true,closed:old.complete?{...old.candle}:null,gap};
    }
    const c=old.candle, volume=c.volume+t.quantity;
    if(!Number.isSafeInteger(volume)){this.#states.delete(t.instrument);throw new Error('Volume overflow; resynchronize');}
    this.#states.set(t.instrument,{sequence:t.sequence,lastTimestamp:t.timestamp,complete:old.complete,candle:{...c,high:Math.max(c.high,t.price),low:Math.min(c.low,t.price),close:t.price,volume}});
    return {accepted:true,closed:null,gap:false};
  }
  snapshot(instrument,nowMs=Date.now()) {
    const state=this.#states.get(instrument);if(!state)return null;
    return {instrument,lastTimestamp:state.lastTimestamp,stale:!Number.isSafeInteger(nowMs)||nowMs<state.lastTimestamp||nowMs-state.lastTimestamp>this.#maxAge,forming:{...state.candle}};
  }
  reset(instrument){this.#states.delete(instrument);}
}
