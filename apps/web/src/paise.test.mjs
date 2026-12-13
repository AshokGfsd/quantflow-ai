import {test} from 'node:test';
import assert from 'node:assert/strict';
import {toPaise} from './paise.mjs';
test('starting cash in rupees becomes whole paise',()=>{
 assert.equal(toPaise('100000'),'10000000');assert.equal(toPaise('12.5'),'1250');assert.equal(toPaise(' 7.05 '),'705');
 for(const bad of ['0','0.00','-5','1.234','abc','','1e5'])assert.equal(toPaise(bad),null,bad);
});
