import {parseStrategyFile} from './files.mjs';
import {randomUUID} from 'node:crypto';
import {validateStrategy} from '../strategy-engine/index.mjs';
const idCheck=id=>{if(typeof id!=='string'||!/^[a-f0-9-]{36}$/.test(id))throw Error('Invalid strategy ID');};
const versionCheck=v=>{if(!Number.isInteger(v)||v<1||v>4294967294)throw Error('Invalid strategy version');};
const parse=v=>typeof v==='string'?JSON.parse(v):v;
async function transaction(pool,fn){
 const c=await pool.getConnection();
 try{await c.beginTransaction();const result=await fn(c);await c.commit();return result;}
 catch(e){try{await c.rollback();}catch{c.destroy();}throw e;}finally{c.release();}
}
async function lock(c,id,expected){
 const [[r]]=await c.execute('SELECT * FROM strategy_library WHERE id=? FOR UPDATE',[id]);
 if(!r)throw Error('Invalid strategy ID');
 if(Number(r.current_version)!==expected)throw Error('Invalid strategy version: refresh before changing');
 return r;
}
async function audit(c,id,version,action){await c.execute('INSERT INTO strategy_audit (strategy_id,version,action) VALUES (?,?,?)',[id,version,action]);}
export class StrategyStore {
 constructor(pool){this.pool=pool;}
 async list(){
  const [rows]=await this.pool.execute('SELECT l.id,l.name,l.current_version,l.archived,r.state FROM strategy_library l JOIN strategy_revisions r ON r.strategy_id=l.id AND r.version=l.current_version ORDER BY l.updated_at DESC,l.id LIMIT 200');
  return rows.map(r=>({id:r.id,name:r.name,version:Number(r.current_version),archived:Boolean(r.archived),state:r.state}));
 }
 async get(id,version){
  idCheck(id);if(version!==undefined)versionCheck(version);
  const [rows]=await this.pool.execute('SELECT l.id,l.name,l.current_version,l.archived,r.version,r.state,r.config FROM strategy_library l JOIN strategy_revisions r ON l.id=r.strategy_id WHERE l.id=? AND r.version=COALESCE(?,l.current_version)',[id,version??null]);
  if(!rows.length)throw Error('Invalid strategy ID or version');
  const r=rows[0];return {id:r.id,name:r.name,currentVersion:Number(r.current_version),version:Number(r.version),archived:Boolean(r.archived),state:r.state,config:parse(r.config)};
 }
 async versions(id){
  idCheck(id);const [rows]=await this.pool.execute('SELECT version,state,created_at FROM strategy_revisions WHERE strategy_id=? ORDER BY version DESC LIMIT 200',[id]);
  return rows.map(r=>({version:Number(r.version),state:r.state,createdAt:r.created_at}));
 }
 async create(name,raw,action='CREATED'){
  if(typeof name!=='string'||!name.trim()||name.trim().length>120)throw Error('Invalid strategy name');
  const config=validateStrategy(raw),id=randomUUID();
  await transaction(this.pool,async c=>{
   await c.execute('INSERT INTO strategy_library (id,name,current_version) VALUES (?,?,1)',[id,name.trim()]);
   await c.execute('INSERT INTO strategy_revisions (strategy_id,version,config) VALUES (?,1,?)',[id,JSON.stringify(config)]);
   await audit(c,id,1,action);
  });
  return this.get(id,1);
 }
 // A new strategy (version 1, draft) with the rules of an existing revision.
 async duplicate(id,version,name){versionCheck(version);const s=await this.get(id,version);return this.create(name,s.config,'DUPLICATED');}
 async importFile(file){const {name,config}=parseStrategyFile(file);return this.create(name,config,'IMPORTED');}
 // A new draft revision with the rules of an earlier one; history is kept, nothing is deleted.
 async rollback(id,expected,toVersion){
  idCheck(id);versionCheck(expected);versionCheck(toVersion);
  if(toVersion>=expected)throw Error('Invalid rollback: choose an earlier revision');
  const target=await this.get(id,toVersion);
  return this.revise(id,expected,target.config,'ROLLED_BACK');
 }
 async revise(id,expected,raw,action='REVISED'){
  idCheck(id);versionCheck(expected);const config=validateStrategy(raw),next=expected+1;
  await transaction(this.pool,async c=>{
   const r=await lock(c,id,expected);if(r.archived)throw Error('Invalid operation: strategy archived');
   await c.execute('INSERT INTO strategy_revisions (strategy_id,version,config) VALUES (?,?,?)',[id,next,JSON.stringify(config)]);
   await c.execute('UPDATE strategy_library SET current_version=? WHERE id=?',[next,id]);
   await audit(c,id,next,action);
  });
  return this.get(id,next);
 }
 async publish(id,expected){
  idCheck(id);versionCheck(expected);
  await transaction(this.pool,async c=>{
   const r=await lock(c,id,expected);if(r.archived)throw Error('Invalid operation: strategy archived');
   const [[v]]=await c.execute('SELECT state,config FROM strategy_revisions WHERE strategy_id=? AND version=?',[id,expected]);
   validateStrategy(parse(v.config));
   if(v.state==='PAUSED')throw Error('Invalid operation: strategy paused; resume it instead');
   if(v.state==='DRAFT'||v.state==='VALIDATED'){
    await c.execute("UPDATE strategy_revisions SET state='PUBLISHED_PAPER' WHERE strategy_id=? AND version=?",[id,expected]);
    await audit(c,id,expected,'PUBLISHED_PAPER');
   }
  });
  return this.get(id,expected);
 }
 // Validated: the rules pass the schema and this exact revision has at least one saved backtest.
 async validate(id,expected){
  idCheck(id);versionCheck(expected);
  await transaction(this.pool,async c=>{
   const r=await lock(c,id,expected);if(r.archived)throw Error('Invalid operation: strategy archived');
   const [[v]]=await c.execute('SELECT state,config FROM strategy_revisions WHERE strategy_id=? AND version=?',[id,expected]);
   if(v.state!=='DRAFT')throw Error('Invalid operation: only a draft can be validated');
   validateStrategy(parse(v.config));
   const [[run]]=await c.execute('SELECT id FROM backtest_runs WHERE strategy_id=? AND version=? LIMIT 1',[id,expected]);
   if(!run)throw Error('Invalid operation: run and save a backtest of this revision first');
   await c.execute("UPDATE strategy_revisions SET state='VALIDATED' WHERE strategy_id=? AND version=?",[id,expected]);
   await audit(c,id,expected,'VALIDATED');
  });
  return this.get(id,expected);
 }
 // Paused: a published revision stops being eligible for paper automation until resumed.
 async setPaused(id,expected,paused){
  idCheck(id);versionCheck(expected);if(typeof paused!=='boolean')throw Error('Invalid pause flag');
  await transaction(this.pool,async c=>{
   const r=await lock(c,id,expected);if(r.archived)throw Error('Invalid operation: strategy archived');
   const [[v]]=await c.execute('SELECT state FROM strategy_revisions WHERE strategy_id=? AND version=?',[id,expected]);
   const from=paused?'PUBLISHED_PAPER':'PAUSED',to=paused?'PAUSED':'PUBLISHED_PAPER';
   if(v.state===to)return;
   if(v.state!==from)throw Error(paused?'Invalid operation: only a published revision can be paused':'Invalid operation: strategy not paused');
   await c.execute('UPDATE strategy_revisions SET state=? WHERE strategy_id=? AND version=?',[to,id,expected]);
   await audit(c,id,expected,paused?'PAUSED':'RESUMED');
  });
  return this.get(id,expected);
 }
 async setArchived(id,expected,archived){
  idCheck(id);versionCheck(expected);if(typeof archived!=='boolean')throw Error('Invalid archive flag');
  await transaction(this.pool,async c=>{
   const r=await lock(c,id,expected);
   if(Boolean(r.archived)!==archived){
    await c.execute('UPDATE strategy_library SET archived=? WHERE id=?',[archived,id]);
    await audit(c,id,expected,archived?'ARCHIVED':'RESTORED');
   }
  });
  return this.get(id,expected);
 }
}
