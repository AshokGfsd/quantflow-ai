import mysql from 'mysql2/promise';
import {readFileSync} from 'node:fs';
export function createPaperPool(env=process.env){
 if(!env.QF_DB_HOST||!env.QF_DB_USER||!env.QF_DB_PASSWORD||!env.QF_DB_NAME)throw new Error('Missing database configuration');
 const port=Number(env.QF_DB_PORT||3306);
 if(!Number.isInteger(port)||port<1||port>65535)throw new Error('Invalid database port');
 const ssl=env.QF_DB_CA_FILE?{ca:readFileSync(env.QF_DB_CA_FILE),rejectUnauthorized:true,verifyIdentity:env.QF_DB_CI_DEDICATED_CA!=='1'}:undefined;
 if(!ssl)throw new Error('Trusted MySQL CA file required');
 if(env.QF_DB_CI_DEDICATED_CA==='1'&&(env.CI!=='true'||env.QF_DB_HOST!=='127.0.0.1'||env.QF_DB_NAME!=='quantflow_test'))throw new Error('CI certificate mode restricted to disposable local test database');
 return mysql.createPool({ssl,host:env.QF_DB_HOST,port,user:env.QF_DB_USER,password:env.QF_DB_PASSWORD,database:env.QF_DB_NAME,supportBigNumbers:true,bigNumberStrings:true,connectionLimit:5,queueLimit:30,waitForConnections:true,connectTimeout:5000,multipleStatements:false});
}
