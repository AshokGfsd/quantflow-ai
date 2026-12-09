import {readFile} from 'node:fs/promises';
export async function migratePaper(pool){
 const sql=await readFile(new URL('../../database/migrations/001_paper.sql',import.meta.url),'utf8');
 for(const statement of sql.split(';').map(s=>s.trim()).filter(Boolean))await pool.query(statement);
}
