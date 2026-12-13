import {indiaDayBounds} from '../decision-engine/risk.mjs';
const invalid=()=>{throw Error('Invalid operation: paper ledger reconciliation required');};
export function reconcilePaper({initialCash,expectedCash,positions,fills,now}){
 if(!Array.isArray(fills)||fills.length>20000)throw Error('Invalid operation: ledger exceeds reconciliation limit');
 const [start,end]=indiaDayBounds(now),books=new Map();
 let cash=BigInt(initialCash),realized=0n,dailyRealized=0n,totalFees=0n,previousLegacy=null,startOfDay=null,startOfDayReliable=true,consecutiveLosses=0;
 // Ledger state at the start of today (IST): cash and quantities before the first fill dated today.
 const snapshot=()=>({cashPaise:String(cash),positions:[...books].filter(([,b])=>b.quantity>0n).map(([instrument,b])=>({instrument,quantity:String(b.quantity)}))});
 for(const f of fills){
  const qty=BigInt(f.quantity),price=BigInt(f.price),time=Number(f.executed_at_ms);
  if(startOfDay===null&&time>=start)startOfDay=snapshot();
  else if(startOfDay!==null&&time<start)startOfDayReliable=false;
  const fee=BigInt(f.fee_paise??0);if(fee<0n||fee>qty*price)invalid();totalFees+=fee;
  if(qty<=0n||price<=0n||!Number.isSafeInteger(time)||time<0||time>now+5000)invalid();
  // Older records lack durable sequencing. Do not guess the order of equal timestamps.
  if(f.seq==null){if(previousLegacy===time)invalid();previousLegacy=time;}
  const book=books.get(f.instrument)??{lots:[],head:0,quantity:0n,cost:0n};
  if(f.side==='BUY'){
   const value=qty*price+fee;cash-=value;book.lots.push({qty,cost:value});book.quantity+=qty;book.cost+=value;
  }else if(f.side==='SELL'){
   if(qty>book.quantity)invalid();
   let left=qty,basis=0n;
   while(left>0n){
    const lot=book.lots[book.head];if(!lot)invalid();
    const consumed=left<lot.qty?left:lot.qty;
    const allocated=consumed===lot.qty?lot.cost:lot.cost*consumed/lot.qty;left-=consumed;lot.qty-=consumed;lot.cost-=allocated;basis+=allocated;
    if(lot.qty===0n)book.head++;
   }
   book.quantity-=qty;book.cost-=basis;cash+=qty*price-fee;
   const pnl=qty*price-fee-basis;realized+=pnl;if(time>=start&&time<end){dailyRealized+=pnl;consecutiveLosses=pnl<0n?consecutiveLosses+1:0;}
  }else invalid();
  if(cash<0n||cash!==BigInt(f.cash_after)||book.quantity!==BigInt(f.position_after))invalid();
  books.set(f.instrument,book);
 }
 if(cash!==BigInt(expectedCash))invalid();
 if(startOfDay===null)startOfDay=snapshot();
 const open=[...books].filter(([,b])=>b.quantity>0n);
 const expected=new Map(positions.map(p=>[p.instrument,BigInt(p.quantity)]));
 if(expected.size!==open.length||open.some(([k,b])=>expected.get(k)!==b.quantity))invalid();
 const grossCost=open.reduce((s,[,b])=>s+b.cost,0n);
 if(cash+grossCost!==BigInt(initialCash)+realized)invalid();
 return {mode:'PAPER',cashPaise:String(cash),openCostPaise:String(grossCost),realizedPnlPaise:String(realized),dailyRealizedPnlPaise:String(dailyRealized),positions:open.map(([instrument,b])=>({instrument,quantity:String(b.quantity),costPaise:String(b.cost)})),fillCount:fills.length,markToMarketAvailable:false,feesIncluded:true,totalFeesPaise:String(totalFees),method:'FIFO',startOfDay:{...startOfDay,reliable:startOfDayReliable},consecutiveLossesToday:consecutiveLosses};
}
export async function reconcileAccount(c,id,account,now){
 const [positions]=await c.execute('SELECT instrument,quantity FROM paper_positions WHERE account_id=?',[id]);
 const [fills]=await c.execute('SELECT f.*,s.seq,k.fee_paise FROM paper_fills f LEFT JOIN paper_fill_costs k ON k.account_id=f.account_id AND k.order_id=f.order_id LEFT JOIN paper_fill_sequence s ON f.account_id=s.account_id AND f.order_id=s.order_id WHERE f.account_id=? ORDER BY (s.seq IS NOT NULL),CASE WHEN s.seq IS NULL THEN f.executed_at_ms ELSE s.seq END,f.order_id LIMIT 20001',[id]);
 return reconcilePaper({initialCash:account.initial_cash,expectedCash:account.cash,positions,fills,now});
}
