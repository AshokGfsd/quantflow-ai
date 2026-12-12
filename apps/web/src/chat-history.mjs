// Up to six earlier exchanges, each turn capped at 4,000 characters and the whole at 16,000 UTF-8 bytes.
export function recentHistory(messages){
 const turns=[],encoder=new TextEncoder();let bytes=0;
 for(const m of [...messages].reverse()){
  const pair=[{role:'user',content:String(m.question).slice(0,4000)},{role:'assistant',content:String(m.answer?.text??'').slice(0,4000)}].filter(t=>t.content);
  const size=pair.reduce((a,t)=>a+encoder.encode(t.content).length,0);
  if(turns.length+pair.length>12||bytes+size>16000)break;
  turns.unshift(...pair);bytes+=size;
 }
 return turns;
}
