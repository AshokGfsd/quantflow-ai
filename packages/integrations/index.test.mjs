import {test} from 'node:test';
import assert from 'node:assert/strict';
import {IntegrationCenter, probe} from './index.mjs';

const json = (status, body) => async () => new Response(JSON.stringify(body), {status});

test('every plan service has a card, and unsupported ones are never shown as connected', async () => {
  const center = new IntegrationCenter({origin: 'http://127.0.0.1:4000'});
  const cards = await center.cards();
  assert.deepEqual(cards.map(c => c.id), ['upstox', 'zerodha', 'upstox-feed', 'upstox-history', 'upstox-sandbox', 'upstox-mcp', 'ollama', 'huggingface', 'telegram', 'github', 'instabox']);
  assert.equal(cards.find(c => c.id === 'upstox-mcp').status, 'NOT_AVAILABLE');
  assert.ok(cards.every(c => c.status !== 'CONNECTED'), 'nothing configured, nothing connected');
  assert.ok(cards.every(c => c.status === 'CONNECTED' || c.remediation), 'every card that is not connected says what to do');
  await assert.rejects(center.test('instabox'), /not a public HTTPS URL/);
  await assert.rejects(center.test('zerodha'), /Invalid integration test/);
});

test('broker and AI cards reflect the real status', async () => {
  const center = new IntegrationCenter({origin: 'https://trade.example.com', broker: {status: async () => [{provider: 'upstox', configured: true, authorized: false, dataAuthorized: true, analytics: {valid: true, expiresAt: '2027-06-01T00:00:00Z'}}]},
    ai: {status: async () => ({paired: true, reachable: true, models: ['qwen3.5:4b'], latencyMs: 30})}, sentiment: async () => ({available: false, loaded: false})});
  const by = Object.fromEntries((await center.cards()).map(c => [c.id, c]));
  assert.deepEqual([by.upstox.status, by['upstox-history'].status, by['upstox-history'].expiresAt], ['PARTIAL', 'CONNECTED', '2027-06-01T00:00:00Z']);
  assert.deepEqual([by.ollama.status, by.ollama.capabilities], ['CONNECTED', ['Model qwen3.5:4b']]);
  assert.equal(by.huggingface.status, 'NOT_CONNECTED');
  assert.match(by.huggingface.remediation, /runtime\/ai\/finbert/);
});

test('the Instabox test fetches both public URLs and remembers the last success', async () => {
  const seen = [];
  const fetcher = async (url, init) => { seen.push([url, init.redirect]); return url.endsWith('/api/health') ? new Response('{"service":"ready"}') : new Response('{"gateway":"ready"}'); };
  let t = 1000;
  const center = new IntegrationCenter({origin: 'https://trade.example.com', aiOrigin: 'https://ai.example.com', fetcher, clock: () => t});
  const r = await center.test('instabox');
  assert.equal(r.ok, true);
  assert.deepEqual(seen, [['https://trade.example.com/api/health', 'error'], ['https://ai.example.com/health', 'error']]);
  let card = (await center.cards()).find(c => c.id === 'instabox');
  assert.deepEqual([card.status, card.lastSuccessAt], ['CONNECTED', 1000]);
  t = 2000; center.fetcher = async () => new Response('<html>parked</html>', {status: 200});
  assert.equal((await center.test('instabox')).ok, false);
  card = (await center.cards()).find(c => c.id === 'instabox');
  assert.deepEqual([card.status, card.lastSuccessAt], ['ERROR', 1000]);
});

test('probe explains failures', async () => {
  assert.match((await probe(json(502, {}), 'https://x', () => true)).detail, /HTTP 502/);
  assert.match((await probe(async () => { throw Object.assign(Error('fetch failed'), {cause: {code: 'UNABLE_TO_VERIFY_LEAF_SIGNATURE_CERT'}}); }, 'https://x', () => true)).detail, /TLS certificate/);
  assert.match((await probe(async () => { throw Object.assign(Error('x'), {cause: {code: 'ENOTFOUND'}}); }, 'https://x', () => true)).detail, /not reachable \(ENOTFOUND\)/);
});
