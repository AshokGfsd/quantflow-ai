import {randomUUID} from 'node:crypto';
import {indiaDayBounds} from '../decision-engine/risk.mjs';
import {nseCalendar,istDate} from '../market-data/calendar.mjs';
const localDate=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit'});
const localClock=new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Kolkata',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
export function scheduleWindow(now,time){
 if(!Number.isSafeInteger(now)||now<0||typeof time!=='string'||!/^([01][0-9]|2[0-3]):[0-5][0-9]$/.test(time))throw Error('Invalid report schedule');
 return {day:localDate.format(new Date(now)),due:localClock.format(new Date(now))>=time};
}
export class AutomationControl {
 constructor({pool,store,strategies,broker,ai,market,notifier,clock=Date.now,calendar=nseCalendar}){Object.assign(this,{pool,store,strategies,broker,ai,market,notifier,clock,calendar});this.busy=false;this.timer=null;}
 async preferences(){const [[r]]=await this.pool.execute('SELECT enabled,report_time FROM automation_preferences WHERE id=1');return {enabled:Boolean(r?.enabled),reportTime:r?.report_time||'16:00',timezone:'Asia/Kolkata'};}
 async configure(v){if(!v||typeof v.enabled!=='boolean'||typeof v.reportTime!=='string'||!/^([01][0-9]|2[0-3]):[0-5][0-9]$/.test(v.reportTime))throw Error('Invalid report schedule');await this.pool.execute('INSERT INTO automation_preferences (id,enabled,report_time) VALUES (1,?,?) ON DUPLICATE KEY UPDATE enabled=?,report_time=?',[v.enabled,v.reportTime,v.enabled,v.reportTime]);return this.preferences();}
 async event(kind,message,id=randomUUID()){await this.pool.execute('INSERT IGNORE INTO automation_events (event_id,kind,message) VALUES (?,?,?)',[id,kind,message]);}
 async events(){const [rows]=await this.pool.execute('SELECT event_id,kind,message,created_at,acknowledged FROM automation_events ORDER BY created_at DESC,event_id DESC LIMIT 200');return rows.map(r=>({id:r.event_id,kind:r.kind,message:r.message,createdAt:r.created_at,acknowledged:Boolean(r.acknowledged)}));}
 async acknowledge(id){if(typeof id!=='string'||id.length<1||id.length>128)throw Error('Invalid event ID');await this.pool.execute('UPDATE automation_events SET acknowledged=TRUE WHERE event_id=?',[id]);return {acknowledged:true};}
 async status(){
  const safe=async(fn,fallback)=>{try{return await fn();}catch{return fallback;}};
  const [account,risks,strategies,brokers,ai,schedule]=await Promise.all([
   safe(()=>this.store.snapshot('owner'),null),safe(()=>this.store.getRisk('owner'),null),safe(()=>this.strategies.list(),[]),safe(()=>this.broker?.status(),[]),safe(()=>this.ai?.status(),null),this.preferences()]);
  const feed=this.market?.snapshot(),published=strategies.filter(s=>!s.archived&&s.state==='PUBLISHED_PAPER').length;
  return {mode:account?.halted?'EMERGENCY_STOP':schedule.enabled?'RESEARCH':'STOPPED',liveExecution:false,automaticOrderExecution:false,schedule,checks:[{name:'Database and paper account',ok:Boolean(account)},{name:'Paper entries enabled',ok:Boolean(account&&!account.halted)},{name:'Paper risk limits',ok:Boolean(risks)},{name:'Published paper strategies',ok:published>0},{name:'Broker token present and unexpired',ok:Boolean(brokers?.some(b=>b.authorized))},{name:'Fresh observed quotes',ok:Boolean(feed?.state==='CONNECTED'&&feed.quotes.length&&feed.quotes.every(q=>!q.stale))},{name:'AI gateway reachable',ok:Boolean(ai?.reachable)},{name:'Verified NSE trading day today',ok:this.calendar.isTradingDay(istDate(this.clock()))}],liveBlockers:['No live execution adapter enabled','Actual broker permissions and static outbound IP unverified','Reconciliation and compliance gates not certified','Owner live authorization absent']};
 }
 async report(now=this.clock(),scheduled=false){
  const {day}=scheduleWindow(now,'00:00'),[start,end]=indiaDayBounds(now),c=await this.pool.getConnection();
  try{
   await c.beginTransaction();
   await c.execute('INSERT IGNORE INTO automation_preferences (id) VALUES (1)');
   await c.execute('SELECT id FROM automation_preferences WHERE id=1 FOR UPDATE');
   const [[existing]]=await c.execute('SELECT report FROM automation_reports WHERE report_day=?',[day]);
   const prior=existing?(typeof existing.report==='string'?JSON.parse(existing.report):existing.report):null;
   if(scheduled&&prior?.scheduled){await c.commit();return prior;}
   const [[a]]=await c.execute("SELECT cash,halted FROM paper_accounts WHERE id='owner' FOR UPDATE");
   const [[d]]=await c.execute("SELECT COUNT(*) AS fills,COALESCE(SUM(CASE WHEN side='BUY' THEN CAST(quantity AS DECIMAL(40,0))*price ELSE 0 END),0) AS buys,COALESCE(SUM(CASE WHEN side='SELL' THEN CAST(quantity AS DECIMAL(40,0))*price ELSE 0 END),0) AS sells FROM paper_fills WHERE account_id='owner' AND executed_at_ms>=? AND executed_at_ms<?",[String(Math.max(0,start)),String(end)]);
   const report={day,scheduled:scheduled||Boolean(prior?.scheduled),timezone:'Asia/Kolkata',generatedAt:new Date(now).toISOString(),mode:'PAPER',accountConfigured:Boolean(a),cashPaise:a?String(a.cash):null,fillCount:Number(d.fills),buyNotionalPaise:String(d.buys),sellNotionalPaise:String(d.sells),markToMarketAvailable:false};
   await c.execute('INSERT INTO automation_reports (report_day,report) VALUES (?,?) ON DUPLICATE KEY UPDATE report=?',[day,JSON.stringify(report),JSON.stringify(report)]);
   await c.execute('INSERT IGNORE INTO automation_events (event_id,kind,message) VALUES (?,?,?)',['report:'+day,'DAILY_REPORT','Daily paper activity report is available. No marked profit or loss is inferred.']);
   await c.commit();return report;
  }catch(e){await c.rollback();throw e;}finally{c.release();}
 }
 async reports(){const [rows]=await this.pool.execute('SELECT report FROM automation_reports ORDER BY report_day DESC LIMIT 90');return rows.map(r=>typeof r.report==='string'?JSON.parse(r.report):r.report);}
 async tick(){if(this.busy)return;this.busy=true;try{const p=await this.preferences();if(p.enabled&&scheduleWindow(this.clock(),p.reportTime).due)await this.report(this.clock(),true);await this.notifier?.tick();}finally{this.busy=false;}}
 start(){if(this.timer)return;this.timer=setInterval(()=>void this.tick().catch(()=>{}),30000);this.timer.unref?.();void this.tick().catch(()=>{});}
 stop(){clearInterval(this.timer);this.timer=null;}
}
