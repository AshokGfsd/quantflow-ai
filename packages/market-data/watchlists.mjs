import {randomUUID} from 'node:crypto';
const validKey=x=>typeof x==='string'&&/^NSE_EQ\|[A-Z0-9]{12}$/.test(x);
export function validateWatchlist(name,instruments){
 if(typeof name!=='string'||!name.trim()||name.trim().length>80||/[\u0000-\u001f]/.test(name))throw Error('Invalid watchlist name');
 if(!Array.isArray(instruments)||instruments.length<1||instruments.length>50||!instruments.every(validKey)||new Set(instruments).size!==instruments.length)throw Error('Invalid watchlist instruments; use 1–50 distinct NSE equity keys');
 return {name:name.trim(),instruments:[...instruments]};
}
function identity(id,revision){if(typeof id!=='string'||!(/^[a-f0-9-]{36}$/).test(id)||!Number.isSafeInteger(revision)||revision<1||revision>=4294967295)throw Error('Invalid watchlist revision');}
export class WatchlistStore{
 constructor(pool){this.pool=pool;}
 async list(){const [rows]=await this.pool.query('SELECT w.id,w.name,w.revision,i.instrument FROM watchlists w JOIN watchlist_items i ON i.watchlist_id=w.id ORDER BY w.name,w.id,i.ordinal');const m=new Map();for(const r of rows){if(!m.has(r.id))m.set(r.id,{id:r.id,name:r.name,revision:Number(r.revision),instruments:[]});m.get(r.id).instruments.push(r.instrument);}return [...m.values()];}
 async change(fn){const c=await this.pool.getConnection();try{await c.beginTransaction();await c.query('INSERT IGNORE INTO watchlist_guard(id) VALUES(1)');await c.query('SELECT id FROM watchlist_guard WHERE id=1 FOR UPDATE');const result=await fn(c);await c.commit();return result;}catch(e){try{await c.rollback();}catch{c.destroy();}if(e.code==='ER_DUP_ENTRY')throw Error('Invalid operation: watchlist name already exists');throw e;}finally{c.release();}}
 async save({id=null,revision=null,name,instruments}){const v=validateWatchlist(name,instruments);return this.change(async c=>{
  if(id===null){if(revision!==null)throw Error('Invalid watchlist revision');const [[n]]=await c.query('SELECT COUNT(*) AS n FROM watchlists');if(Number(n.n)>=20)throw Error('Invalid operation: maximum 20 watchlists');id=randomUUID();revision=1;await c.execute('INSERT INTO watchlists(id,name,revision) VALUES(?,?,?)',[id,v.name,revision]);}
  else{identity(id,revision);const [r]=await c.execute('UPDATE watchlists SET name=?,revision=revision+1 WHERE id=? AND revision=?',[v.name,id,revision]);if(r.affectedRows!==1)throw Error('Invalid operation: watchlist changed; reload');revision++;await c.execute('DELETE FROM watchlist_items WHERE watchlist_id=?',[id]);}
  for(const [ordinal,instrument] of v.instruments.entries())await c.execute('INSERT INTO watchlist_items(watchlist_id,instrument,ordinal) VALUES(?,?,?)',[id,instrument,ordinal]);
  return {id,revision,...v};
 });}
 async remove(id,revision){identity(id,revision);return this.change(async c=>{const [r]=await c.execute('DELETE FROM watchlists WHERE id=? AND revision=?',[id,revision]);if(r.affectedRows!==1)throw Error('Invalid operation: watchlist changed; reload');return {removed:true};});}
}
