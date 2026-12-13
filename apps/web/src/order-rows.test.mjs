import test from 'node:test';
import assert from 'node:assert/strict';
import {paperFillRows, pendingRows, decisionRows, sandboxRows, brokerRows, mergeRows, filterRows} from './order-rows.mjs';

test('every source becomes the same row shape, newest first', () => {
  const rows = mergeRows(
    paperFillRows([{orderId: 'm1', executedAtMs: '3000', instrument: 'NSE_EQ|A', side: 'BUY', quantity: '2', price: '10000', dataSource: 'MANUAL_SIMULATION'}]),
    pendingRows([{id: 'p1', createdAt: 1000, instrument: 'NSE_EQ|B', side: 'SELL', type: 'STOP', quantity: '3', filledQuantity: '0', thresholdPrice: '9000', state: 'OPEN'}]),
    decisionRows([{id: 'd1', decision: 'HOLD', candleTimestamp: 0}, {id: 'd2', decision: 'EXIT', candleTimestamp: 4000, instrument: 'NSE_EQ|A', state: 'BLOCKED_OR_UNCONFIRMED', riskResult: 'BLOCKED', report: {quantity: '2', simulatedPricePaise: '9900', risk: {reason: 'Order rate limit reached'}}}]),
    sandboxRows([{id: 's1', createdAt: 2000, action: 'PLACE', state: 'SUBMITTED', brokerOrderId: 'B9', payload: {instrument_token: 'NSE_EQ|C', transaction_type: 'BUY', quantity: 1, price: 12.5}}]),
    brokerRows('upstox', [{orderId: 'U1', time: 5000, symbol: 'RELIANCE', side: 'BUY', quantity: 5, filledQuantity: 5, pricePaise: '251050', averagePricePaise: '251045', status: 'complete', orderType: 'LIMIT'}], [{tradeId: 'T1', orderId: 'U1', time: 5000, symbol: 'RELIANCE', side: 'BUY', quantity: 5, pricePaise: '251045'}]),
  );
  assert.deepEqual(rows.map(r => [r.source, r.id]), [['PAPER_DECISION', 'd2'], ['BROKER_ORDER', 'U1'], ['BROKER_TRADE', 'T1'], ['PAPER_FILL', 'm1'], ['SANDBOX', 's1'], ['PAPER_PENDING', 'p1']]);
  const d = rows.find(r => r.id === 'd2');
  assert.deepEqual([d.side, d.quantity, d.pricePaise, d.time, d.detail], ['SELL', '2', '9900', 64000, 'Order rate limit reached']);
  assert.equal(rows.find(r => r.id === 's1').pricePaise, '1250');
  assert.equal(rows.find(r => r.id === 'U1').pricePaise, '251045', 'average fill price when there is one');
  assert.equal(rows.find(r => r.id === 'm1').detail, 'manual');
});

test('filter by source and by text across instrument, id, status and detail', () => {
  const rows = mergeRows(paperFillRows([{orderId: 'm1', executedAtMs: '1', instrument: 'NSE_EQ|A', side: 'BUY', quantity: '1', price: '1', dataSource: 'AUTOMATED_OBSERVED_LTPC'}]), sandboxRows([{id: 's1', createdAt: 2, action: 'CANCEL', state: 'REJECTED', payload: {}}]));
  assert.equal(filterRows(rows, {sources: ['PAPER_FILL']}).length, 1);
  assert.deepEqual(filterRows(rows, {sources: ['PAPER_FILL', 'SANDBOX'], text: 'rejected'}).map(r => r.id), ['s1']);
  assert.deepEqual(filterRows(rows, {sources: ['PAPER_FILL', 'SANDBOX'], text: 'automatic'}).map(r => r.id), ['m1']);
});
