import {createClient} from 'redis';
const KEY='quantflow:owner:session',FAIL='quantflow:owner:login-failures',TOTP='quantflow:owner:totp-last-step';
export class MemorySessions {
 #token=null;#expires=0;#failures=0;#failUntil=0;#lastStep=-1;
 async failures(){if(Date.now()>=this.#failUntil)this.#failures=0;return this.#failures;}
 async recordFailure(){if(Date.now()>=this.#failUntil){this.#failures=0;this.#failUntil=Date.now()+600000;}return ++this.#failures;}
 async clearFailures(){this.#failures=0;this.#failUntil=0;}
 async consumeTotp(step){if(step<=this.#lastStep)return false;this.#lastStep=step;return true;}
 async replace(token,ttl){this.#token=token;this.#expires=Date.now()+ttl*1000;}
 async valid(token){return Boolean(token&&token===this.#token&&Date.now()<this.#expires);}
 async revoke(token){if(token===this.#token){this.#token=null;this.#expires=0;}}
}
export class RedisSessions {
 constructor(client){this.client=client;}
 async failures(){return Number(await this.client.get(FAIL)||0);}
 async recordFailure(){return this.client.eval("local n=redis.call('INCR',KEYS[1]); if n==1 then redis.call('EXPIRE',KEYS[1],600) end; return n",{keys:[FAIL],arguments:[]});}
 async clearFailures(){await this.client.del(FAIL);}
 async consumeTotp(step){return Number(await this.client.eval("local old=redis.call('GET',KEYS[1]); if old and tonumber(old)>=tonumber(ARGV[1]) then return 0 end; redis.call('SET',KEYS[1],ARGV[1]); return 1",{keys:[TOTP],arguments:[String(step)]}))===1;}
 async replace(token,ttl){await this.client.set(KEY,token,{EX:ttl});}
 async valid(token){if(!token)return false;return (await this.client.get(KEY))===token;}
 async revoke(token){if(token)await this.client.eval("if redis.call('GET',KEYS[1])==ARGV[1] then return redis.call('DEL',KEYS[1]) else return 0 end",{keys:[KEY],arguments:[token]});}
}
export async function createRedisSessions(env=process.env){
 if(!env.QF_REDIS_HOST||!env.QF_REDIS_PASSWORD)throw Error('Missing Redis configuration');
 const port=Number(env.QF_REDIS_PORT||6379);
 if(!Number.isInteger(port)||port<1||port>65535)throw Error('Invalid Redis port');
 const client=createClient({socket:{host:env.QF_REDIS_HOST,port,connectTimeout:5000,reconnectStrategy:retries=>Math.min(2000,100+retries*200)},password:env.QF_REDIS_PASSWORD,disableOfflineQueue:true});
 client.on('error',()=>console.error('Redis connection unavailable'));
 try{await client.connect();await client.ping();return {client,sessions:new RedisSessions(client)};}catch(e){client.destroy();throw e;}
}
