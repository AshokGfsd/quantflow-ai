import {validateRuntime,readinessProbe} from '../../packages/security/runtime.mjs';
import {TelegramService} from '../../packages/automation/telegram-setup.mjs';
import {createRedisSessions} from './sessions.mjs';
import {createApp} from './app.mjs';
import {createPaperPool} from '../../packages/paper-store/pool.mjs';
import {migratePaper,verifySchema} from '../../packages/paper-store/migrate.mjs';
import {MysqlPaperStore} from '../../packages/paper-store/index.mjs';
import {ResearchStore} from '../../packages/decision-engine/store.mjs';
import {StrategyStore} from '../../packages/strategy-store/index.mjs';
import {BrokerService} from '../../packages/broker-adapters/service.mjs';
import {AiConnection} from '../../packages/ai-client/remote.mjs';
import {fileURLToPath} from 'node:url';
let pool,redis;
try {
 validateRuntime(process.env);
 pool=createPaperPool();
 if(process.env.QF_MIGRATE_ON_START!=='0')await migratePaper(pool);
 await verifySchema(pool);
 if(process.env.QF_REDIS_HOST)redis=await createRedisSessions();
 const aiConnection=process.env.QF_AI_ORIGIN?new AiConnection({pool,origin:process.env.QF_AI_ORIGIN,master:Buffer.from(process.env.QF_AI_ENCRYPTION_KEY||'','hex')}):undefined;
 const strategyStore=new StrategyStore(pool);
 const app=createApp({readiness:readinessProbe({pool,redis:redis?.client}),store:new MysqlPaperStore(pool),strategyStore,researchStore:new ResearchStore(pool,strategyStore),aiConnection,brokerPool:pool,automationEnabled:true,notifier:new TelegramService({pool,key:process.env.QF_BROKER_ENCRYPTION_KEY?Buffer.from(process.env.QF_BROKER_ENCRYPTION_KEY,'hex'):null}),brokerKey:process.env.QF_BROKER_ENCRYPTION_KEY?Buffer.from(process.env.QF_BROKER_ENCRYPTION_KEY,'hex'):undefined,brokerFactory:process.env.QF_BROKER_ENCRYPTION_KEY?sessionStore=>new BrokerService({pool,key:Buffer.from(process.env.QF_BROKER_ENCRYPTION_KEY,'hex'),origin:process.env.QF_ORIGIN,sessionStore}):undefined,sessionStore:redis?.sessions,totpSecret:process.env.QF_TOTP_SECRET,passwordHash:process.env.QF_PASSWORD_HASH,origin:process.env.QF_ORIGIN,webDir:fileURLToPath(new URL('../web/dist/',import.meta.url))});
 const port=Number(process.env.QF_PORT||4000);
 if(!Number.isInteger(port)||port<1||port>65535)throw Error('Invalid port');
 const bind=process.env.QF_CONTAINER_MODE==='1'?'0.0.0.0':'127.0.0.1';
 const server=app.listen(port,bind,()=>console.log('QuantFlow paper-only API listening'));
 server.requestTimeout=15000;server.headersTimeout=10000;server.keepAliveTimeout=5000;
 for(const sig of ['SIGINT','SIGTERM'])process.once(sig,()=>{app.locals.shutdown();server.close(async()=>{redis?.client.destroy();await pool.end();process.exit(0);});});
}catch(e){redis?.client.destroy();await pool?.end();console.error('Startup failed: verify local configuration and database');process.exitCode=1;}
