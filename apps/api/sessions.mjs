import {createClient} from 'redis';
const KEY='quantflow:owner:session';
export class MemorySessions {
 #token=null;#expires=0;
 async replace(token,ttl){this.#token=token;this.#expires=Date.now()+ttl*1000;}
 async valid(token){return Boolean(token&&token===this.#token&&Date.now()<this.#expires);}
 async revoke(token){if(token===this.#token){this.#token=null;this.#expires=0;}}
}
export class RedisSessions {
 constructor(client){this.client=client;}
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
