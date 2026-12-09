import {validateStrategy} from '../strategy-engine/index.mjs';
export function validateCandidate(v){
 if(!v||typeof v!=='object'||Array.isArray(v)||Object.keys(v).sort().join(',')!=='config,explanation,missing,name'||typeof v.name!=='string'||!v.name.trim()||v.name.length>100||typeof v.explanation!=='string'||v.explanation.length>4000||!Array.isArray(v.missing)||v.missing.length>20||v.missing.some(x=>typeof x!=='string'||x.length>500))throw Error('Invalid AI strategy output');
 if(v.config===null)return {name:v.name.trim(),config:null,explanation:v.explanation,missing:v.missing};
 if(v.missing.length)throw Error('Incomplete AI strategy output');
 return {name:v.name.trim(),config:validateStrategy(v.config),explanation:v.explanation,missing:[]};
}
