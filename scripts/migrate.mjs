import {createPaperPool} from '../packages/paper-store/pool.mjs';
import {migratePaper} from '../packages/paper-store/migrate.mjs';
const pool=createPaperPool();try{await migratePaper(pool);console.log('Schema verified');}finally{await pool.end();}
