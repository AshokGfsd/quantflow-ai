import {createHash,createHmac,randomBytes} from 'node:crypto';
export function signAIRequest({key,method,path,body=Buffer.alloc(0),timestamp=Math.floor(Date.now()/1000),nonce=randomBytes(16).toString('hex')}) {
  if(!Buffer.isBuffer(key)||key.length<32||!Buffer.isBuffer(body)||body.length>32768||!Number.isSafeInteger(timestamp)||timestamp<0||timestamp>999999999999||!/^[a-f0-9]{32}$/.test(nonce))throw new Error('Invalid signing input');
  if(!((method==='GET'&&['/v1/models','/v1/model-status','/v1/archive/status','/v1/ml/status','/v1/ml/export','/v1/sentiment/status','/v1/node-status','/v1/pairing/events'].includes(path)&&body.length===0)||(method==='POST'&&['/v1/pairing/rotate','/v1/pairing/confirm','/v1/chat','/v1/strategy','/v1/model-control','/v1/model-settings','/v1/context-chat','/v1/archive/import','/v1/archive/candles','/v1/ml/train','/v1/ml/candidate','/v1/ml/promote','/v1/ml/revoke','/v1/ml/predict','/v1/ml/monitor','/v1/sentiment/classify','/v1/node-control'].includes(path))))throw new Error('Unsupported AI endpoint');
  const stamp=String(timestamp), digest=createHash('sha256').update(body).digest('hex');
  const signature=createHmac('sha256',key).update([method,path,stamp,nonce,digest].join('\n')).digest('hex');
  return {'x-qf-time':stamp,'x-qf-nonce':nonce,'x-qf-signature':signature};
}
