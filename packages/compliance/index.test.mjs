import test from 'node:test';
import assert from 'node:assert/strict';
import {DEFAULT_COMPLIANCE, OrderRateLimiter, checkStaticIp, complianceGate, validateCompliance} from './index.mjs';

const settings = (patch = {}) => ({...structuredClone(DEFAULT_COMPLIANCE), ...patch});

test('defaults are valid and every limit is capped at the regulatory bounds', () => {
  assert.deepEqual(validateCompliance(settings()), DEFAULT_COMPLIANCE);
  const ok = validateCompliance(settings({staticIps: {primary: '203.0.113.10', backup: '2001:db8::1'}, maxOrdersPerSecond: 10, orderTag: 'QF_ALGO-1'}));
  assert.equal(ok.staticIps.backup, '2001:db8::1');
  const bad = (patch, pattern) => assert.throws(() => validateCompliance(settings(patch)), pattern);
  bad({maxOrdersPerSecond: 11}, /1–10/);
  bad({maxOrdersPerSecond: 0}, /1–10/);
  bad({orderTypes: ['MARKET']}, /market orders are not permitted/);
  bad({orderTypes: ['LIMIT', 'MARKET']}, /orderTypes/);
  bad({staticIps: {primary: '999.1.1.1', backup: null}}, /primary must be an IP/);
  bad({staticIps: {primary: null, backup: '203.0.113.10'}}, /primary before a backup/);
  bad({staticIps: {primary: '203.0.113.10', backup: '203.0.113.10'}}, /differ/);
  bad({ipCheckUrl: 'http://api.ipify.org'}, /https/);
  bad({ipCheckUrl: 'https://user:pw@example.com'}, /https without credentials/);
  bad({orderTag: 'has space'}, /orderTag/);
  bad({segments: ['NSE_FO']}, /segments/);
  bad({extra: 1}, /unknown field extra/);
  assert.throws(() => validateCompliance({}), /missing field version.*missing field notes/s);
});

test('static IP check parses JSON or plain text and compares with the registered IPs', async () => {
  const s = settings({staticIps: {primary: '203.0.113.10', backup: '198.51.100.7'}});
  const reply = body => async (url, opts) => { assert.equal(opts.redirect, 'error'); return new Response(body); };
  assert.deepEqual(await checkStaticIp(s, {fetcher: reply('{"ip":"198.51.100.7"}'), clock: () => 5}), {observedIp: '198.51.100.7', expected: ['203.0.113.10', '198.51.100.7'], matches: true, checkedAt: 5, error: null});
  assert.equal((await checkStaticIp(s, {fetcher: reply('192.0.2.1\n')})).matches, false);
  assert.match((await checkStaticIp(s, {fetcher: reply('<html>blocked</html>')})).error, /not an IP address/);
  assert.match((await checkStaticIp(s, {fetcher: async () => new Response('x', {status: 503})})).error, /503/);
  assert.match((await checkStaticIp(s, {fetcher: async () => { throw Error('network down'); }})).error, /network down/);
});

test('the gate lists every reason API order flow would not be allowed', () => {
  const s = settings({staticIps: {primary: '203.0.113.10', backup: null}}), now = 100_000_000;
  const fresh = {observedIp: '203.0.113.10', matches: true, checkedAt: now - 1000, error: null};
  assert.deepEqual(complianceGate({settings: s, reviewed: true, staticIp: fresh, now}), []);
  assert.match(complianceGate({settings: s, reviewed: false, staticIp: fresh, now})[0], /not been reviewed/);
  assert.match(complianceGate({settings: settings(), reviewed: true, staticIp: null, now})[0], /No static IP registered/);
  assert.match(complianceGate({settings: s, reviewed: true, staticIp: null, now})[0], /not checked yet/);
  assert.match(complianceGate({settings: s, reviewed: true, staticIp: {...fresh, matches: false, observedIp: '192.0.2.1'}, now})[0], /192\.0\.2\.1 is not a registered static IP/);
  assert.match(complianceGate({settings: s, reviewed: true, staticIp: {...fresh, checkedAt: now - 25 * 3_600_000}, now})[0], /older than 24 hours/);
  assert.match(complianceGate({settings: s, reviewed: true, staticIp: {...fresh, error: 'timeout'}, now})[0], /failed: timeout/);
});

test('order rate limiter counts actions in a rolling second', () => {
  let now = 0; const l = new OrderRateLimiter({maxPerSecond: 3, clock: () => now});
  l.take(); now = 400; l.take(); now = 900; l.take();
  assert.throws(() => l.take(), /3 per second/);
  now = 1000; l.take();
  now = 1300; assert.throws(() => l.take(), /3 per second/);
  now = 1400; l.take();
});
