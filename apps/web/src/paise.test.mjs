import {test} from 'node:test';
import assert from 'node:assert/strict';
import {toPaise, rupeesToPaise, paiseToRupees, orderTotalPaise, formatRupees} from './paise.mjs';
test('starting cash in rupees becomes whole paise',()=>{
 assert.equal(toPaise('100000'),'10000000');assert.equal(toPaise('12.5'),'1250');assert.equal(toPaise(' 7.05 '),'705');
 for(const bad of ['0','0.00','-5','1.234','abc','','1e5'])assert.equal(toPaise(bad),null,bad);
});
test('rupee text converts to whole paise, zero allowed',()=>{
 assert.equal(rupeesToPaise('20'),'2000');assert.equal(rupeesToPaise('₹1,250.5'),'125050');assert.equal(rupeesToPaise('0'),'0');
 for(const bad of ['','abc','1.234','-5','1e3','12345678901234'])assert.equal(rupeesToPaise(bad),null,bad);
});
test('paise shows as plain rupees and round-trips',()=>{
 assert.equal(paiseToRupees('2000'),'20');assert.equal(paiseToRupees('2050'),'20.5');assert.equal(paiseToRupees('2005'),'20.05');assert.equal(paiseToRupees('x'),'');
 for(const p of ['1','99','100','12345'])assert.equal(rupeesToPaise(paiseToRupees(p)),p);
});
test('an empty paise value shows as an empty field, not 0',()=>{assert.equal(paiseToRupees(''),'');assert.equal(paiseToRupees(null),'');assert.equal(paiseToRupees(undefined),'');});
test('order total is exact in paise and shown in rupees',()=>{
 assert.equal(orderTotalPaise('3',rupeesToPaise('125.50')),'37650');assert.equal(formatRupees(orderTotalPaise(3,'12550')),'₹376.50');
 assert.equal(orderTotalPaise('0','100'),null);assert.equal(orderTotalPaise('x','100'),null);assert.equal(formatRupees('123456789'),'₹12,34,567.89');
});
