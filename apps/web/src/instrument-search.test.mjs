import {test} from 'node:test';
import assert from 'node:assert/strict';
import {latestOnly, instrumentLabel, usableResults, shortQuery, addSelection, removeSelection, labelForKey} from './instrument-search.mjs';

const RIL = {instrument: 'NSE_EQ|INE002A01018', symbol: 'RELIANCE', name: 'Reliance Industries Limited'};
const TCS = {instrument: 'NSE_EQ|INE467B01029', symbol: 'TCS', name: 'Tata Consultancy Services Limited'};

test('labels put the company name first and never show the key', () => {
  assert.equal(instrumentLabel(RIL), 'Reliance Industries Limited (RELIANCE)');
  assert.equal(instrumentLabel({instrument: RIL.instrument, symbol: 'ABC', name: 'ABC'}), 'ABC');
  assert.equal(instrumentLabel({instrument: RIL.instrument, symbol: 'ABC'}), 'ABC');
  assert.equal(instrumentLabel({}), 'Unknown company');
  assert.ok(!instrumentLabel(RIL).includes('INE002A01018'));
});

test('only the newest search may update the list', () => {
  const g = latestOnly();
  const a = g.begin(), b = g.begin();
  assert.equal(g.current(a), false, 'the older answer is dropped');
  assert.equal(g.current(b), true);
  g.cancel();
  assert.equal(g.current(b), false, 'a cancelled search is dropped too');
});

test('results that are not complete NSE equity keys are ignored', () => {
  const r = usableResults([RIL, {instrument: 'NSE_FO|12345', symbol: 'X'}, null, {instrument: 'NSE_EQ|short'}, TCS]);
  assert.deepEqual(r.map(x => x.symbol), ['RELIANCE', 'TCS']);
  assert.deepEqual(usableResults(undefined), []);
});

test('searching starts at two characters', () => {
  assert.equal(shortQuery('r'), true);
  assert.equal(shortQuery(' r '), true);
  assert.equal(shortQuery('re'), false);
  assert.equal(shortQuery(undefined), true);
});

test('multi-select keeps earlier choices, blocks duplicates and honours the cap', () => {
  let s = addSelection([], RIL);
  assert.equal(s.added, true);
  s = addSelection(s.list, TCS);
  assert.deepEqual(s.list.map(x => x.symbol), ['RELIANCE', 'TCS']);
  assert.equal(addSelection(s.list, RIL).reason, 'duplicate');
  assert.equal(addSelection(s.list, {instrument: 'bad'}).reason, 'not-an-equity');
  assert.equal(addSelection(s.list, {instrument: 'NSE_EQ|INE009A01021', symbol: 'INFY'}, 2).reason, 'full');
  assert.deepEqual(removeSelection(s.list, RIL.instrument).map(x => x.symbol), ['TCS']);
});

test('a key with no known name never falls back to the raw key', () => {
  assert.equal(labelForKey({[RIL.instrument]: {symbol: 'RELIANCE', name: 'Reliance Industries Limited'}}, RIL.instrument), 'Reliance Industries Limited (RELIANCE)');
  assert.equal(labelForKey({}, RIL.instrument), 'Company name loading');
});
