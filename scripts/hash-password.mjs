import {hashPassword} from '../apps/api/app.mjs';
let input='';
for await (const chunk of process.stdin){input+=chunk;if(input.length>512)throw Error('Password too long');}
console.log(await hashPassword(input.replace(/\r?\n$/,'')));
