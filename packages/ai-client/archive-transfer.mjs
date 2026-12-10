import {validateCandles} from '../strategy-engine/index.mjs';
export function archiveChunks(batch){
 if(!batch||Object.keys(batch).sort().join(',')!=='candles,dataSource,from,instrument,interval,provider,retrievedAt,to'||batch.dataSource!=='AUTHORIZED_HISTORICAL'||!Array.isArray(batch.candles)||batch.candles.length<1||batch.candles.length>2000)throw Error('Invalid archive transfer: choose a range of 1–2,000 candles');
 if(batch.candles.length>1)validateCandles(batch.candles);
 const out=[];
 for(let i=0;i<batch.candles.length;i+=150){
  const part={...batch,candles:batch.candles.slice(i,i+150)};
  if(Buffer.byteLength(JSON.stringify(part))>32768)throw Error('Invalid archive transfer size');
  out.push(part);
 }
 return out;
}
export async function transferArchive(batch,send,{clock=Date.now,deadlineMs=40000}={}){
 const chunks=archiveChunks(batch),started=clock(),receipts=[];
 let complete=false,reason=null;
 for(const chunk of chunks){
  if(clock()-started>=deadlineMs){reason='Transfer time budget reached; retry or shorten range';break;}
  try{receipts.push(await send(chunk));}
  catch{reason='A batch was rejected or its result is unconfirmed; retry the same range to deduplicate';break;}
 }
 complete=receipts.length===chunks.length;
 return {complete,provider:batch.provider,instrument:batch.instrument,interval:batch.interval,totalCandles:batch.candles.length,confirmedCandles:receipts.reduce((n,r)=>n+r.received,0),reportedAdded:receipts.reduce((n,r)=>n+(r.replayed?0:r.added),0),receipts,reason,executionAllowed:false};
}
