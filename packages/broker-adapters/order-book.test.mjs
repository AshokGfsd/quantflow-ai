import test from 'node:test';
import assert from 'node:assert/strict';
import {normalizeOrderBook, BrokerAdapter} from './adapters.mjs';

test('Upstox order book is reduced to display fields with paise prices and IST times', () => {
  const [o] = normalizeOrderBook('upstox', 'orders', [{order_id: '231212000123', order_timestamp: '2026-12-12 09:20:05', trading_symbol: 'RELIANCE', instrument_token: 'NSE_EQ|INE002A01018', exchange: 'NSE', transaction_type: 'BUY', product: 'D', order_type: 'LIMIT', quantity: 5, filled_quantity: 5, price: 2510.5, average_price: 2510.45, status: 'complete', status_message: null, tag: 'qf', access_token: 'never-copied'}]);
  assert.deepEqual(o, {orderId: '231212000123', time: Date.parse('2026-12-12T09:20:05+05:30'), symbol: 'RELIANCE', instrument: 'NSE_EQ|INE002A01018', exchange: 'NSE', side: 'BUY', product: 'D', orderType: 'LIMIT', quantity: 5, filledQuantity: 5, pricePaise: '251050', averagePricePaise: '251045', status: 'complete', statusMessage: null, tag: 'qf'});
});

test('Zerodha trades and bad rows', () => {
  const [t] = normalizeOrderBook('zerodha', 'trades', [{trade_id: 'T1', order_id: 'O1', fill_timestamp: '2026-12-12 10:01:00', tradingsymbol: 'INFY', exchange: 'NSE', transaction_type: 'SELL', product: 'CNC', quantity: 2, average_price: '1500.25'}, null, 7]);
  assert.deepEqual(t, {tradeId: 'T1', orderId: 'O1', time: Date.parse('2026-12-12T10:01:00+05:30'), symbol: 'INFY', exchange: 'NSE', side: 'SELL', product: 'CNC', quantity: 2, pricePaise: '150025'});
  assert.equal(normalizeOrderBook('zerodha', 'trades', [{transaction_type: 'SHORT', average_price: -1}])[0].side, null);
  assert.throws(() => normalizeOrderBook('upstox', 'orders', {data: []}), /Invalid broker orders response/);
});

test('order book is read through the documented read-only endpoint', async () => {
  const seen = [];
  const a = new BrokerAdapter('upstox', async (url, opts) => { seen.push([url, opts.method ?? 'GET']); return Response.json({status: 'success', data: []}); });
  assert.deepEqual(await a.read({apiKey: 'k'}, 't', 'orders'), []);
  assert.deepEqual(await a.read({apiKey: 'k'}, 't', 'trades'), []);
  assert.deepEqual(seen.map(s => s[0].replace('https://api.upstox.com', '')), ['/v2/order/retrieve-all', '/v2/order/trades/get-trades-for-day']);
  assert.ok(seen.every(s => s[1] === 'GET'));
});
