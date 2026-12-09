import {test} from 'node:test';
import assert from 'node:assert/strict';
import {validateWatchlist} from './watchlists.mjs';
test('watchlists retain order, validate names, enforce NSE-only unique bounded keys',()=>{const a='NSE_EQ|INE002A01018',b='NSE_EQ|INE009A01021';assert.deepEqual(validateWatchlist('  Research  ',[b,a]),{name:'Research',instruments:[b,a]});for(const invalid of [[],[a,a],['NSE_FO|123'],['x'],Array.from({length:51},(_,i)=>'NSE_EQ|'+String(i).padStart(12,'0'))])assert.throws(()=>validateWatchlist('Research',invalid));assert.throws(()=>validateWatchlist('  ',[a]));});
