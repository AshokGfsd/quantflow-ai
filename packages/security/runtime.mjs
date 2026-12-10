export function validateRuntime(env){
 const deployed=env.NODE_ENV==='production'||env.QF_CONTAINER_MODE==='1';
 if(deployed){
  if(env.QF_MIGRATE_ON_START!=='0'||env.QF_DB_USER!=='quantflow_runtime')throw Error('Deployed runtime requires separate migration role');
  if(!env.QF_REDIS_HOST||!env.QF_REDIS_PASSWORD)throw Error('Deployed runtime requires persistent Redis sessions');
  if(env.QF_DB_CI_DEDICATED_CA==='1')throw Error('CI TLS mode forbidden in deployed runtime');
 }
 return {deployed};
}
export function readinessProbe({pool,redis,deadlineMs=2500}){
 let active=null;
 return async function probe(){
  if(!active){
   active=Promise.all([pool.query('SELECT 1'),redis?redis.ping():Promise.resolve('PONG')]).then(([,pong])=>pong==='PONG').catch(()=>false).finally(()=>{active=null;});
  }
  let timer;try{return await Promise.race([active,new Promise(resolve=>{timer=setTimeout(()=>resolve(false),deadlineMs);timer.unref?.();})]);}finally{clearTimeout(timer);}
 };
}
