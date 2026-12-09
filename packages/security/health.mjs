import os from 'node:os';
import {readFile} from 'node:fs/promises';
async function cgroup(path){try{const v=(await readFile(path,'utf8')).trim();if(v==='max')return null;const n=Number(v);return Number.isSafeInteger(n)&&n>=0?n:null;}catch{return null;}}
export async function systemHealth({pool,market,ai,runner,clock=Date.now}){
 const start=performance.now();let db;
 try{await pool.query('SELECT 1');const [[r]]=await pool.query('SELECT COUNT(*) AS n FROM schema_migrations');db={available:true,latencyMs:Math.round((performance.now()-start)*100)/100,appliedMigrations:Number(r.n)};}catch{db={available:false,latencyMs:null,appliedMigrations:null};}
 const [limit,current,remote,paper]=await Promise.all([cgroup('/sys/fs/cgroup/memory.max'),cgroup('/sys/fs/cgroup/memory.current'),ai?.status().catch(()=>null),runner?.status().catch(()=>null)]);
 return {mode:'PAPER',liveExecution:false,timestamp:clock(),core:{uptimeSeconds:Math.floor(process.uptime()),rssBytes:process.memoryUsage().rss,heapUsedBytes:process.memoryUsage().heapUsed,availableCpuThreads:os.availableParallelism(),cgroupMemoryLimitBytes:limit,cgroupMemoryCurrentBytes:current},database:db,market:{state:market?.snapshot().state||'UNAVAILABLE'},ai:remote?{paired:remote.paired,reachable:remote.reachable,latencyMs:remote.latencyMs??null,models:remote.models}:null,paperAutomation:paper?{enabled:paper.enabled,requiresRearm:paper.requiresRearm,lastError:paper.lastError}:null,limitations:'Core process and cgroup observations; not an actual whole-server performance benchmark.'};
}
