import {test} from 'node:test';import assert from 'node:assert/strict';import {reconcilePaper} from './accounting.mjs';
const now=1760000000000;
const f=(seq,side,quantity,price,cash_after,position_after,instrument='A')=>({seq,side,quantity,price,cash_after,position_after,instrument,executed_at_ms:now});
const sample={initialCash:'1000',expectedCash:'900',positions:[{instrument:'A',quantity:'1'}],fills:[f(1,'BUY','2','100','800','2'),f(2,'BUY','1','200','600','3'),f(3,'SELL','2','150','900','1')],now};
test('FIFO distinguishes realized gain from remaining position cost',()=>{const p=reconcilePaper(sample);assert.equal(p.openCostPaise,'200');assert.equal(p.realizedPnlPaise,'100');assert.equal(p.dailyRealizedPnlPaise,'100');assert.equal(p.positions[0].costPaise,'200');});
test('fails closed on ledger mismatch, ambiguous legacy order and incorrect holdings',()=>{for(const s of [{...sample,expectedCash:'901'},{...sample,positions:[]},{...sample,fills:sample.fills.map(f=>({...f,seq:null}))}])assert.throws(()=>reconcilePaper(s),/reconciliation/);});
test('exact integer accounting beyond safe JS number',()=>{const p=reconcilePaper({initialCash:'9007199254740999',expectedCash:'9007199254740899',positions:[{instrument:'A',quantity:'1'}],fills:[f(1,'BUY','1','100','9007199254740899','1')],now});assert.equal(p.openCostPaise,'100');});
