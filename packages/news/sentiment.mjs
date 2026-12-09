import {createHash} from 'node:crypto';
export const contentHash=(heading,summary)=>createHash('sha256').update(JSON.stringify([heading,summary])).digest('hex');
const labels=['negative','neutral','positive'];
export function validateSentimentReport(report){
 if(!report||report.model!=='ProsusAI/finbert'||report.scope!=='ENGLISH_TEXT_SENTIMENT_RESEARCH'||report.executionAllowed!==false||!Array.isArray(report.articles)||report.articles.length<1||report.articles.length>100)throw Error('Invalid sentiment report');
 const seen=new Set();
 return report.articles.map(a=>{
  if(!a||typeof a.id!=='string'||!/^[a-f0-9]{64}$/.test(a.id)||seen.has(a.id)||typeof a.contentHash!=='string'||!/^[a-f0-9]{64}$/.test(a.contentHash)||a.executionAllowed!==false||!labels.includes(a.label)||!a.scores||typeof a.scores!=='object'||Object.keys(a.scores).sort().join(',')!==labels.join(','))throw Error('Invalid sentiment record');
  const values=labels.map(k=>a.scores[k]);
  if(values.some(x=>typeof x!=='number'||!Number.isFinite(x)||x<0||x>1)||Math.abs(values.reduce((x,y)=>x+y,0)-1)>1e-4||a.scores[a.label]!==Math.max(...values))throw Error('Invalid sentiment scores');
  seen.add(a.id);return {id:a.id,contentHash:a.contentHash,label:a.label,scores:Object.fromEntries(labels.map(k=>[k,a.scores[k]]))};
 });
}
