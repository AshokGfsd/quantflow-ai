
export function validateRiskLimits(v){
 const keys=['maxDailyOrders','maxOpenPositions','maxGrossCost','maxDailyBuyValue'];
 if(!v||typeof v!=='object'||Object.keys(v).length!==4||!keys.every(k=>Object.hasOwn(v,k)))throw Error('Invalid risk limits');
 for(const k of keys.slice(0,2))if(!Number.isInteger(v[k])||v[k]<1||v[k]>10000)throw Error('Invalid risk count');
 for(const k of keys.slice(2))if(typeof v[k]!=='string'||!/^[1-9][0-9]{0,17}$/.test(v[k]))throw Error('Invalid risk amount');
 return {...v};
}
export function indiaDayBounds(now){
 if(!Number.isSafeInteger(now)||now<0)throw Error('Invalid clock');
 const offset=19800000,day=86400000,start=Math.floor((now+offset)/day)*day-offset;
 return [start,start+day];
}
export function checkEntryRisk({limits,side,orderValue,held,openPositions,grossCost,dailyOrders,dailyBuyValue}){
 if(side==='SELL')return;
 if(side!=='BUY')throw Error('Invalid side');
 if(!limits)return; // Optional for manual paper only; never a live gate.
 if(dailyOrders>=limits.maxDailyOrders)throw Error('Invalid operation: daily order limit reached');
 if(held===0n&&openPositions>=limits.maxOpenPositions)throw Error('Invalid operation: open position limit reached');
 if(grossCost+orderValue>BigInt(limits.maxGrossCost))throw Error('Invalid operation: gross cost limit reached');
 if(dailyBuyValue+orderValue>BigInt(limits.maxDailyBuyValue))throw Error('Invalid operation: daily buy value limit reached');
}
