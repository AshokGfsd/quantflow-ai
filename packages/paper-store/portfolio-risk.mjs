import {markPortfolio} from './valuation.mjs';
export function optionalRiskAmount(v){
 if(v!==undefined&&v!==null&&(typeof v!=='string'||!/^[1-9][0-9]{0,17}$/.test(v)))throw Error('Invalid portfolio risk amount');
 return v;
}
export function checkPortfolioEntry({limits,book,instrument,quantity,price,fee,feed,now}){
 if(!limits)return;
 const total=quantity*price+fee,prior=book.positions.find(p=>p.instrument===instrument);
 const cost=BigInt(prior?.costPaise??0)+total;
 if(limits.max_instrument_cost!=null&&cost>BigInt(limits.max_instrument_cost))throw Error('Invalid operation: instrument cost concentration limit reached');
 if(limits.max_open_loss==null)return;
 const maximum=BigInt(limits.max_open_loss);
 if(total>BigInt(book.cashPaise))throw Error('Insufficient virtual funds');
 const positions=book.positions.filter(p=>p.instrument!==instrument).concat({instrument,quantity:String(BigInt(prior?.quantity??0)+quantity),costPaise:String(cost)});
 const current=markPortfolio(book,feed,now);
 const projected=markPortfolio({...book,cashPaise:String(BigInt(book.cashPaise)-total),positions},feed,now);
 if(!current.markToMarketAvailable||!projected.markToMarketAvailable)throw Error('Invalid operation: fresh observed marks required for all positions and proposed instrument');
 // Gross unrealized losses do not allow profitable positions to mask losing positions.
 const gross=v=>v.positions.reduce((sum,p)=>{const loss=BigInt(p.unrealizedPnlPaise);return sum+(loss<0n?-loss:0n);},0n);
 if(gross(current)>=maximum||gross(projected)>=maximum)throw Error('Invalid operation: gross open unrealized loss limit reached');
}
