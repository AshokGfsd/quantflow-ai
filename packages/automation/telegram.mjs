export class TelegramNotifier {
 constructor({pool,token,chatId,fetcher=fetch}){
  if(typeof token!=='string'||!/^[0-9]{5,20}:[A-Za-z0-9_-]{20,100}$/.test(token)||typeof chatId!=='string'||!/^-?[1-9][0-9]{0,19}$/.test(chatId))throw Error('Invalid Telegram configuration');
  Object.assign(this,{pool,token,chatId,fetcher});this.busy=false;
 }
 async send(kind){
  const messages={PAPER_FILL:'QuantFlow: simulated paper fill recorded.',DAILY_REPORT:'QuantFlow: daily paper activity report available.',EMERGENCY_STOP:'QuantFlow: paper execution paused.',PAPER_RESUME:'QuantFlow: paper execution resumed.'};
  if(!Object.hasOwn(messages,kind))return 'REJECTED';
  try{
   const r=await this.fetcher('https://api.telegram.org/bot'+this.token+'/sendMessage',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({chat_id:this.chatId,text:messages[kind],protect_content:true}),redirect:'error',signal:AbortSignal.timeout(10000)});
   if(!r.ok){await r.body?.cancel();return [400,401,403,404,429].includes(r.status)?'REJECTED':'UNKNOWN';}
   let size=0;const parts=[];for await(const chunk of r.body){size+=chunk.length;if(size>65536)throw Error('Oversized reply');parts.push(Buffer.from(chunk));}
   const data=JSON.parse(Buffer.concat(parts).toString('utf8'));return data.ok===true&&Number.isInteger(data.result?.message_id)?'SENT':'UNKNOWN';
  }catch{return 'UNKNOWN';}
 }
 async tick(){
  if(this.busy)return;this.busy=true;
  try{
   const [rows]=await this.pool.query("SELECT e.event_id,e.kind FROM automation_events e LEFT JOIN telegram_delivery d ON e.event_id=d.event_id WHERE d.event_id IS NULL AND e.created_at>=CURRENT_TIMESTAMP(3)-INTERVAL 5 MINUTE AND e.kind IN ('PAPER_FILL','DAILY_REPORT','EMERGENCY_STOP','PAPER_RESUME') ORDER BY e.created_at,e.event_id LIMIT 5");
   for(const row of rows){
    const [claim]=await this.pool.execute("INSERT IGNORE INTO telegram_delivery(event_id,state) VALUES (?,'SUBMITTING')",[row.event_id]);if(claim.affectedRows!==1)continue;
    const state=await this.send(row.kind);await this.pool.execute("UPDATE telegram_delivery SET state=? WHERE event_id=? AND state='SUBMITTING'",[state,row.event_id]);
   }
  }finally{this.busy=false;}
 }
 async status(){const [rows]=await this.pool.query('SELECT state,COUNT(*) AS count FROM telegram_delivery GROUP BY state');return {configured:true,counts:Object.fromEntries(rows.map(r=>[r.state,Number(r.count)])),automaticRetry:false};}
}
export function notifierFromEnv(pool,env=process.env){
 const token=env.QF_TELEGRAM_TOKEN,chatId=env.QF_TELEGRAM_CHAT_ID;
 if(!token&&!chatId)return null;
 return new TelegramNotifier({pool,token,chatId});
}
