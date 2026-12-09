import mysql from 'mysql2/promise';
export function createPaperPool(env=process.env){
 if(!env.QF_DB_HOST||!env.QF_DB_USER||!env.QF_DB_PASSWORD||!env.QF_DB_NAME)throw new Error('Missing database configuration');
 const port=Number(env.QF_DB_PORT||3306);
 if(!Number.isInteger(port)||port<1||port>65535)throw new Error('Invalid database port');
 return mysql.createPool({host:env.QF_DB_HOST,port,user:env.QF_DB_USER,password:env.QF_DB_PASSWORD,database:env.QF_DB_NAME,supportBigNumbers:true,bigNumberStrings:true,connectionLimit:5,queueLimit:30,waitForConnections:true,connectTimeout:5000,multipleStatements:false});
}
