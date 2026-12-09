import {createApp} from './app.mjs';
import {createPaperPool} from '../../packages/paper-store/pool.mjs';
import {migratePaper} from '../../packages/paper-store/migrate.mjs';
import {MysqlPaperStore} from '../../packages/paper-store/index.mjs';
import {StrategyStore} from '../../packages/strategy-store/index.mjs';
import {AiConnection} from '../../packages/ai-client/remote.mjs';
import {fileURLToPath} from 'node:url';
const pool=createPaperPool();
try {
 await migratePaper(pool);
 const aiConnection=process.env.QF_AI_ORIGIN?new AiConnection({pool,origin:process.env.QF_AI_ORIGIN,master:Buffer.from(process.env.QF_AI_ENCRYPTION_KEY||'','hex')}):undefined;
 const app=createApp({store:new MysqlPaperStore(pool),strategyStore:new StrategyStore(pool),aiConnection,passwordHash:process.env.QF_PASSWORD_HASH,origin:process.env.QF_ORIGIN,webDir:fileURLToPath(new URL('../web/dist/',import.meta.url))});
 const port=Number(process.env.QF_PORT||4000);
 if(!Number.isInteger(port)||port<1||port>65535)throw Error('Invalid port');
 const server=app.listen(port,'127.0.0.1',()=>console.log('QuantFlow paper-only API listening on loopback'));
 server.requestTimeout=15000;server.headersTimeout=10000;server.keepAliveTimeout=5000;
 for(const sig of ['SIGINT','SIGTERM'])process.once(sig,()=>server.close(async()=>{await pool.end();process.exit(0);}));
}catch(e){await pool.end();console.error('Startup failed: verify local configuration and database');process.exitCode=1;}
