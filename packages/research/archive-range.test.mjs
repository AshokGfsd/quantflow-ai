import test from 'node:test';
import assert from 'node:assert/strict';
import {validateArchiveRange,checkAgainstInventory,checkCandles,loadArchiveCandles,MAX_ARCHIVE_CANDLES} from './archive-range.mjs';
const good={provider:'upstox',instrument:'NSE_EQ|INE848E01016',interval:'1m',first:'2026-12-01',last:'2026-12-05'};
const first=Date.parse('2026-11-20T09:15:00+05:30'),last=Date.parse('2026-12-10T15:29:00+05:30');
const series=[{...good,rows:9000,firstTimestamp:first,lastTimestamp:last}];
const candle=(i)=>({timestamp:first+i*60000,open:100,high:101,low:99,close:100,volume:10});
test('range requests are strict',()=>{
 assert.deepEqual(validateArchiveRange(good),good);
 for(const bad of [null,[],{...good,extra:1},{...good,provider:'angel'},{...good,interval:'15m'},{...good,instrument:'NSE_FO|1'},{...good,instrument:'NSE_EQ|abc'},{...good,first:'2026-02-30'},{...good,first:'12/01/2026'},{...good,last:'2026-11-30'},{...good,first:'2010-01-01',last:'2026-01-01'},{...good,first:'1970-01-01',last:'1970-01-02'}])assert.throws(()=>validateArchiveRange(bad),/^Error: Invalid archive range/,JSON.stringify(bad));
 assert.deepEqual(validateArchiveRange({...good,provider:'zerodha',instrument:'738561'}).instrument,'738561');
});
test('the range must fall inside what the archive holds',()=>{
 assert.equal(checkAgainstInventory(good,series).rows,9000);
 assert.throws(()=>checkAgainstInventory({...good,interval:'5m'},series),/not in the archive/);
 assert.throws(()=>checkAgainstInventory({...good,first:'2026-12-20',last:'2026-12-21'},series),/holds this series from 2026-11-20 to 2026-12-10/);
 assert.throws(()=>checkAgainstInventory({...good,first:'2026-11-01',last:'2026-11-19'},series),/holds this series/);
 assert.ok(checkAgainstInventory({...good,first:'2026-12-10',last:'2026-12-31'},series),'partial overlap is allowed');
});
test('returned candles are checked',()=>{
 assert.equal(checkCandles([candle(0),candle(1)]).length,2);
 assert.throws(()=>checkCandles([]),/no candles/);
 assert.throws(()=>checkCandles(Array.from({length:MAX_ARCHIVE_CANDLES+1},(_,i)=>candle(i))),/more than 5,000/);
 assert.throws(()=>checkCandles([candle(1),candle(0)]),/Invalid archive candle response/);
 assert.throws(()=>checkCandles([{...candle(0),close:1.5}]),/Invalid archive candle response/);
 assert.throws(()=>checkCandles([{...candle(0),volume:undefined}]),/Invalid archive candle response/);
});
test('loading reports the source as owner imported and unverified, and hides worker detail on failure',async()=>{
 const calls=[],ai={archiveStatus:async()=>({series}),archiveCandles:async q=>{calls.push(q);return {candles:[candle(0),candle(1)],count:2};}};
 const r=await loadArchiveCandles(ai,good);
 assert.deepEqual(calls,[good]);
 assert.deepEqual(r.source,{kind:'OWNER_ARCHIVE',...good,count:2,provenance:'OWNER_IMPORTED_UNVERIFIED'});
 await assert.rejects(loadArchiveCandles({...ai,archiveCandles:async()=>{throw Error('AI gateway unavailable or rejected request');}},good),/^Error: Invalid operation: the archive could not return this range.*fewer days/);
 await assert.rejects(loadArchiveCandles({...ai,archiveStatus:async()=>({series:[]})},good),/not in the archive/);
});
