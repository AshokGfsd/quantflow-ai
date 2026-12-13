import {test} from 'node:test';
import assert from 'node:assert/strict';
import {toPaise, rupeesToPaise, paiseToRupees} from './paise.mjs';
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
