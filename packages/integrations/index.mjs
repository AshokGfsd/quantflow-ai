// Integration center (master plan §10): one card per third-party service with its real status,
// capabilities, limits and what to do next. Every status comes from an existing service; a
// provider that is not supported is shown as such, never as connected.
const STATES = ['CONNECTED', 'PARTIAL', 'NOT_CONNECTED', 'NOT_AVAILABLE', 'ERROR'];
const card = (c) => { if (!STATES.includes(c.status)) throw Error('Invalid card status'); return {lastSuccessAt: null, expiresAt: null, remediation: null, limitations: null, actions: [], ...c}; };
const short = e => String(e?.message ?? e ?? '').replace(/^Invalid operation: /, '').slice(0, 160);

// Fetches a public URL from the Core, as a visitor would through the Instabox port forwarding.
export async function probe(fetcher, url, expect) {
  const started = Date.now();
  try {
    const r = await fetcher(url, {redirect: 'error', signal: AbortSignal.timeout(8000), headers: {accept: 'application/json'}});
    const text = await r.text();
    let body = null; try { body = JSON.parse(text.slice(0, 4096)); } catch { /* not JSON */ }
    if (!r.ok || !expect(body)) return {ok: false, detail: `answered HTTP ${r.status} but not as QuantFlow`, ms: Date.now() - started};
    return {ok: true, detail: 'answered', ms: Date.now() - started};
  } catch (e) {
    const cause = String(e?.cause?.code ?? e?.name ?? 'error');
    return {ok: false, detail: /CERT|TLS|SSL/.test(cause) ? 'TLS certificate not trusted' : cause === 'TimeoutError' ? 'no answer within 8 seconds' : 'not reachable (' + cause.slice(0, 40) + ')', ms: Date.now() - started};
  }
}

export class IntegrationCenter {
  constructor({origin, aiOrigin = null, broker = null, market = null, ai = null, sentiment = null, telegram = null, pool = null, buildCommit = 'unknown', fetcher = fetch, clock = Date.now}) {
    Object.assign(this, {origin, aiOrigin, broker, market, ai, sentiment, telegram, pool, buildCommit, fetcher, clock});
    this.tests = new Map();
  }
  remember(id, result) { const prior = this.tests.get(id); this.tests.set(id, {at: this.clock(), ...result, lastSuccessAt: result.ok ? this.clock() : prior?.lastSuccessAt ?? null}); }

  async cards() {
    const safe = async (fn, fallback = null) => { try { return await fn(); } catch { return fallback; } };
    const brokers = this.broker ? await safe(() => this.broker.status(), []) : [];
    const upstox = brokers.find(b => b.provider === 'upstox'), zerodha = brokers.find(b => b.provider === 'zerodha');
    const feed = this.market?.snapshot() ?? null;
    const ai = this.ai ? await safe(() => this.ai.status(), null) : null;
    const finbert = this.sentiment ? await safe(() => this.sentiment(), null) : null;
    const telegram = this.telegram ? await safe(() => this.telegram.status(), null) : null;
    const [sandboxRows] = this.pool ? await safe(() => this.pool.execute('SELECT last_request_ms FROM sandbox_credentials WHERE id=1'), [[]]) : [[]];
    const instabox = this.tests.get('instabox') ?? null;
    const noBroker = 'Set QF_BROKER_ENCRYPTION_KEY on the Trading Core (the installer creates it).';
    return [
      card({id: 'upstox', name: 'Upstox', purpose: 'Primary broker: account data and market data', method: 'Official OAuth', capabilities: ['Holdings, positions, funds and order history (read only)', 'Market data', 'Daily token request'],
        status: !this.broker ? 'NOT_CONNECTED' : upstox?.authorized ? 'CONNECTED' : upstox?.dataAuthorized ? 'PARTIAL' : 'NOT_CONNECTED', expiresAt: upstox?.expiresAt ?? null,
        remediation: !this.broker ? noBroker : upstox?.authorized ? null : upstox?.configured ? 'Authorize today in Broker connections (tokens expire at 03:30 IST).' : 'Add your Upstox app in Broker connections.',
        limitations: 'Orders are never placed from this application.', actions: ['authorize']}),
      card({id: 'zerodha', name: 'Zerodha', purpose: 'Secondary broker: account data', method: 'Official Kite Connect login', capabilities: ['Holdings, positions, funds and order history (read only)'],
        status: !this.broker ? 'NOT_CONNECTED' : zerodha?.authorized ? 'CONNECTED' : 'NOT_CONNECTED', expiresAt: zerodha?.expiresAt ?? null,
        remediation: zerodha?.authorized ? null : 'Add your Kite Connect app in Broker connections and log in.', limitations: 'Read-only; a Kite Connect subscription is needed for market data.', actions: ['authorize']}),
      card({id: 'upstox-feed', name: 'Upstox market feed', purpose: 'Live prices', method: 'Authorized WebSocket', capabilities: ['Last traded price and close for up to 100 NSE equities'],
        status: !feed ? 'NOT_CONNECTED' : feed.state === 'CONNECTED' ? 'CONNECTED' : ['CONNECTING', 'RECONNECTING'].includes(feed.state) ? 'PARTIAL' : feed.state === 'ERROR' ? 'ERROR' : 'NOT_CONNECTED',
        remediation: feed?.state === 'CONNECTED' ? null : 'Start the feed in Market Watch after authorizing Upstox.', limitations: 'NSE equities only in this release.', actions: []}),
      card({id: 'upstox-history', name: 'Upstox historical API', purpose: 'Historical candles', method: 'Authorized API', capabilities: ['1m to monthly candles, long ranges split automatically'],
        status: upstox?.dataAuthorized ? 'CONNECTED' : 'NOT_CONNECTED', expiresAt: upstox?.analytics?.expiresAt ?? upstox?.expiresAt ?? null,
        remediation: upstox?.dataAuthorized ? null : 'Authorize Upstox or add an analytics token in Broker connections.', actions: []}),
      card({id: 'upstox-sandbox', name: 'Upstox sandbox', purpose: 'Order testing against the broker sandbox', method: 'Sandbox credentials', capabilities: ['Place, modify and cancel sandbox orders (no real money)'],
        status: sandboxRows.length ? 'CONNECTED' : 'NOT_CONNECTED', lastSuccessAt: sandboxRows[0]?.last_request_ms ? Number(sandboxRows[0].last_request_ms) : null,
        remediation: sandboxRows.length ? null : 'Add a sandbox token in Read-only account data → Sandbox.', limitations: 'Subject to the compliance settings; never touches a live account.', actions: []}),
      card({id: 'upstox-mcp', name: 'Upstox MCP', purpose: 'Optional read-only account context for the AI', method: 'Official authorization', capabilities: [],
        status: 'NOT_AVAILABLE', remediation: 'QuantFlow does not use it. Upstox offers an official MCP server (read-only holdings, orders, positions and funds, with a daily login) for an AI assistant you run yourself; add it there, not here. Account context for QuantFlow\'s AI comes from the read-only broker connection above, inside Core, and the AI never reaches order APIs.', actions: []}),
      card({id: 'ollama', name: 'Ollama', purpose: 'Private AI inference on the AI server', method: 'Internal model gateway (signed requests)', capabilities: ai?.models?.length ? ai.models.map(m => 'Model ' + m) : ['Research chat and explanations'],
        status: !this.ai ? 'NOT_CONNECTED' : !ai?.paired ? 'NOT_CONNECTED' : ai.reachable ? 'CONNECTED' : 'ERROR',
        remediation: !this.ai ? 'Set QF_AI_ORIGIN on the Trading Core.' : !ai?.paired ? 'Pair the AI server in AI Workspace.' : ai.reachable ? null : 'The AI server is paired but not answering; check it on the Cluster page.', actions: ['test']}),
      card({id: 'huggingface', name: 'Hugging Face', purpose: 'FinBERT weights for news sentiment', method: 'Model files provisioned on the AI server', capabilities: ['Offline FinBERT news sentiment'],
        status: finbert === null ? 'NOT_CONNECTED' : finbert.available ? 'CONNECTED' : 'NOT_CONNECTED',
        remediation: finbert?.available ? null : 'Download the FinBERT safetensors and config into runtime/ai/finbert on the AI server, then run ./deploy.sh sentiment-enable.',
        limitations: 'No Hugging Face token is stored and nothing is downloaded automatically; language models come from the Ollama library.', actions: ['test']}),
      card({id: 'telegram', name: 'Telegram', purpose: 'Notifications', method: 'Bot setup wizard', capabilities: ['Generic alert texts'],
        status: telegram?.configured ? 'CONNECTED' : telegram?.bot ? 'PARTIAL' : 'NOT_CONNECTED', remediation: telegram?.configured ? null : 'Set it up in Settings → Notifications.', actions: ['test']}),
      card({id: 'github', name: 'GitHub', purpose: 'Repository and updates', method: 'Read-only deploy key on each server', capabilities: ['Updates to an approved, CI-tested commit'],
        status: this.buildCommit !== 'unknown' ? 'CONNECTED' : 'PARTIAL', details: {coreCommit: this.buildCommit},
        remediation: 'Updates run on each server: ./deploy.sh update-core or update-ai with an approved commit. ./deploy.sh setup-deploy-key sets up read-only access to the private repository.',
        limitations: 'The dashboard never stores GitHub credentials and cannot update the servers itself.', actions: []}),
      card({id: 'instabox', name: 'Instabox', purpose: 'Public HTTPS endpoints for both servers', method: 'Existing port forwarding', capabilities: ['Dashboard URL ' + this.origin, ...(this.aiOrigin ? ['AI gateway URL ' + this.aiOrigin] : [])],
        status: !/^https:/.test(this.origin) ? 'NOT_CONNECTED' : !instabox ? 'NOT_CONNECTED' : instabox.ok ? 'CONNECTED' : 'ERROR', lastSuccessAt: instabox?.lastSuccessAt ?? null, details: instabox ? {checks: instabox.checks, testedAt: instabox.at} : null,
        remediation: !/^https:/.test(this.origin) ? 'This Core runs on a local address; publish it through Instabox and set QF_ORIGIN to the HTTPS URL.' : instabox?.ok ? null : 'Run Test to check the public URLs through Instabox.',
        limitations: 'Only the Core and AI gateway ports should be forwarded; MySQL, Redis and Ollama stay private.', actions: ['test']}),
    ];
  }

  async test(id) {
    let result;
    if (id === 'instabox') {
      if (!/^https:/.test(this.origin)) throw Error('Invalid operation: QF_ORIGIN is not a public HTTPS URL');
      const checks = [{name: 'Dashboard', url: this.origin + '/api/health', ...await probe(this.fetcher, this.origin + '/api/health', b => b?.service === 'ready')}];
      if (this.aiOrigin) checks.push({name: 'AI gateway', url: this.aiOrigin + '/health', ...await probe(this.fetcher, this.aiOrigin + '/health', b => b?.gateway === 'ready')});
      result = {ok: checks.every(c => c.ok), checks};
    } else if (id === 'ollama') {
      if (!this.ai) throw Error('Invalid operation: AI server not configured');
      const s = await this.ai.status();
      result = {ok: Boolean(s.reachable), checks: [{name: 'AI gateway', ok: Boolean(s.reachable), detail: s.reachable ? `${s.models.length} model(s)` : s.paired ? 'not answering' : 'not paired', ms: s.latencyMs ?? null}]};
    } else if (id === 'huggingface') {
      if (!this.sentiment) throw Error('Invalid operation: AI server not configured');
      try { const s = await this.sentiment(); result = {ok: Boolean(s.available), checks: [{name: 'FinBERT worker', ok: Boolean(s.available), detail: s.available ? (s.loaded ? 'loaded' : 'available') : 'weights not provisioned'}]}; }
      catch (e) { result = {ok: false, checks: [{name: 'FinBERT worker', ok: false, detail: short(e)}]}; }
    } else if (id === 'telegram') {
      if (!this.telegram) throw Error('Invalid operation: Telegram unavailable');
      try { await this.telegram.test(); result = {ok: true, checks: [{name: 'Test message', ok: true, detail: 'delivered'}]}; }
      catch (e) { result = {ok: false, checks: [{name: 'Test message', ok: false, detail: short(e)}]}; }
    } else throw Error('Invalid integration test');
    this.remember(id, result);
    return {id, ...result, testedAt: this.clock()};
  }
}
