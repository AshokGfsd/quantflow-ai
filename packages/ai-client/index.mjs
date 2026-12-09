import {createHash,createHmac,randomBytes} from 'node:crypto';
export function signAIRequest({key,method,path,body=Buffer.alloc(0),timestamp=Math.floor(Date.now()/1000),nonce=randomBytes(16).toString('hex')}) {
  if(!Buffer.isBuffer(key)||key.length<32||!Buffer.isBuffer(body)||body.length>32768||!Number.isSafeInteger(timestamp)||timestamp<0||timestamp>999999999999||!/^[a-f0-9]{32}$/.test(nonce))throw new Error('Invalid signing input');
  if(!((method==='GET'&&path==='/v1/models'&&body.length===0)||(method==='POST'&&path==='/v1/chat')))throw new Error('Unsupported AI endpoint');
  const stamp=String(timestamp), digest=createHash('sha256').update(body).digest('hex');
  const signature=createHmac('sha256',key).update([method,path,stamp,nonce,digest].join('\n')).digest('hex');
  return {'x-qf-time':stamp,'x-qf-nonce':nonce,'x-qf-signature':signature};
}
