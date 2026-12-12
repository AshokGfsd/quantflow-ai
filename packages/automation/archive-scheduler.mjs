import {randomUUID} from 'node:crypto';
import {transferArchive} from '../ai-client/archive-transfer.mjs';
import {scheduleWindow} from './index.mjs';
import {nseCalendar} from '../market-data/calendar.mjs';
const exact=(v,keys)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).sort().join(',')===keys.sort().join(',');
export function validateSyncConfig(v){
 if(!exact(v,['enabled','time','series','confirmation'])||typeof v.enabled!=='boolean'||typeof v.time!=='string'||!/^([01][0-9]|2[0-3]):[0-5][0-9]$/.test(v.time)||!Array.isArray(v.series)||v.series.length>5||v.enabled&&(v.series.length===0||v.time<'18:00'||v.confirmation!=='AUTHORIZE_DAILY_PRIVATE_ARCHIVE')||!v.enabled&&v.confirmation!==null)throw Error('Invalid archive schedule');
 const seen=new Set();
 for(const s of v.series){
  if(!exact(s,['provider','instrument','interval'])||!['upstox','zerodha'].includes(s.provider)||!['1m','5m','1d'].includes(s.interval)||typeof s.instrument!=='string'||!(s.provider==='upstox'?/^NSE_EQ\|[A-Z0-9]{12}$/:/^[1-9][0-9]{0,11}$/).test(s.instrument))throw Error('Invalid archive series');
  const key=JSON.stringify([s.provider,s.instrument,s.interval]);if(seen.has(key))throw Error('Invalid duplicate archive series');seen.add(key);
 }
 return {enabled:v.enabled,time:v.time,series:v.series.map(s=>({...s}))};
}
export class ArchiveScheduler{
 constructor({pool,broker,ai,withArchiveLock,clock=Date.now,calendar=nseCalendar}){Object.assign(this,{pool,broker,ai,withArchiveLock,clock,calendar});this.timer=null;this.running=null;this.generation=null;this.epoch=0;this.configuring=false;this.completedDay=null;this.lastError=null;}
 async config(){const [[r]]=await this.pool.execute('SELECT config,generation FROM archive_sync_preferences WHERE id=1');return r?{...((typeof r.config==='string')?JSON.parse(r.config):r.config),generation:r.generation}:{enabled:false,time:'18:00',series:[],generation:null};}
 async status(){const p=await this.config();const [rows]=await this.pool.execute("SELECT DATE_FORMAT(run_day,'%Y-%m-%d') AS day,instrument,provider,bar_interval AS \`interval\`,state,confirmed_rows AS confirmedRows,started_at AS startedAt,finished_at AS finishedAt FROM archive_sync_runs ORDER BY run_day DESC,started_at DESC LIMIT 50");return {available:Boolean(this.timer),enabled:p.enabled&&p.generation===this.generation,requiresRearm:p.enabled&&p.generation!==this.generation,time:p.time,series:p.series,runs:rows,lastError:this.lastError,executionAllowed:false};}
 async configure(v){
  const config=validateSyncConfig(v);
  if(config.enabled&&!this.timer)throw Error('Invalid operation: archive scheduler unavailable');
  if(this.configuring)throw Error('Invalid operation: archive configuration busy');
  this.configuring=true;this.disable();const epoch=this.epoch,generation=randomUUID();
  try{
   await this.pool.execute('INSERT INTO archive_sync_preferences(id,config,generation) VALUES (1,?,?) ON DUPLICATE KEY UPDATE config=?,generation=?',[JSON.stringify(config),generation,JSON.stringify(config),generation]);
   if(config.enabled&&epoch===this.epoch&&this.timer)this.generation=generation;
   return this.status();
  }finally{this.configuring=false;}
 }
 disable(){this.epoch++;this.generation=null;this.completedDay=null;}
 async tick(){
  if(!this.generation||this.running)return;
  const generation=this.generation;this.running=this.run(generation).catch(()=>{if(this.generation===generation)this.lastError='Archive worker, database or transfer lock unavailable';}).finally(()=>{this.running=null;});return this.running;
 }
 async run(generation){
  const p=await this.config();if(!p.enabled||p.generation!==generation||this.generation!==generation)return;
  const {day,due}=scheduleWindow(this.clock(),p.time);if(!due||this.completedDay===day||!['TRADING','UNVERIFIED'].includes(this.calendar.day(day).status))return;
  await this.withArchiveLock(async()=>{
   if(this.generation!==generation)return;
   await this.ai.archiveStatus();
   if(this.generation!==generation)return;
   for(const s of p.series){
    if(this.generation!==generation||scheduleWindow(this.clock(),p.time).day!==day)return;
    const [claim]=await this.pool.execute('INSERT IGNORE INTO archive_sync_runs(run_day,instrument,provider,bar_interval,state) VALUES (?,?,?,?,?)',[day,s.instrument,s.provider,s.interval,'STARTED']);
    if(!claim.affectedRows)continue;
    let state='FAILED',confirmed=0;
    try{
     if(this.generation!==generation)throw Error('Schedule disarmed');
     const batch=await this.broker.access(s.provider,'historical',{instrument:s.instrument,interval:s.interval,from:day,to:day});
     if(this.generation!==generation)throw Error('Schedule disarmed');
     if(!batch.candles.length)state='NO_DATA';
     else{
      const result=await transferArchive(batch,part=>{if(this.generation!==generation)throw Error('Schedule disarmed');return this.ai.archiveImport(part);});
      confirmed=result.confirmedCandles;state=result.complete?'COMPLETE':'PARTIAL';
     }
    }catch{}
    await this.pool.execute('UPDATE archive_sync_runs SET state=?,confirmed_rows=?,finished_at=CURRENT_TIMESTAMP(3) WHERE run_day=? AND provider=? AND instrument=? AND bar_interval=?',[state,confirmed,day,s.provider,s.instrument,s.interval]);
   }
   if(this.generation===generation){this.completedDay=day;this.lastError=null;}
  });
 }
 start(){if(this.timer)return;this.timer=setInterval(()=>void this.tick().catch(()=>{}),60000);this.timer.unref?.();}
 stop(){clearInterval(this.timer);this.timer=null;this.disable();}
}
