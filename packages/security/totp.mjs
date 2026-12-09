import {createHmac,timingSafeEqual} from 'node:crypto';
const alphabet='ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
export function decodeTotpSecret(raw){
 if(typeof raw!=='string'||!/^[A-Z2-7]{32}$/.test(raw))throw Error('Invalid TOTP secret: expected 32 base32 characters');
 let value=0,bits=0;const bytes=[];
 for(const char of raw){value=(value<<5)|alphabet.indexOf(char);bits+=5;if(bits>=8){bits-=8;bytes.push((value>>bits)&255);value&=(1<<bits)-1;}}
 if(bytes.length!==20||bits!==0)throw Error('Invalid TOTP secret');return Buffer.from(bytes);
}
export function codeAt(secret,step){
 if(!Buffer.isBuffer(secret)||secret.length!==20||!Number.isSafeInteger(step)||step<0)throw Error('Invalid TOTP input');
 const counter=Buffer.alloc(8);counter.writeBigUInt64BE(BigInt(step));
 const digest=createHmac('sha1',secret).update(counter).digest(),offset=digest.at(-1)&15;
 return String((digest.readUInt32BE(offset)&0x7fffffff)%1000000).padStart(6,'0');
}
export function matchedStep(secret,code,now){
 if(typeof code!=='string'||!/^[0-9]{6}$/.test(code)||!Number.isSafeInteger(now)||now<0)return null;
 const step=Math.floor(now/30000),target=Buffer.from(code);
 for(const i of [step,step-1,step+1])if(i>=0&&timingSafeEqual(target,Buffer.from(codeAt(secret,i))))return i;
 return null;
}
