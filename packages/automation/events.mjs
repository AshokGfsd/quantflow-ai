// Event kinds recorded in automation_events. Telegram receives only the fixed text below,
// never instrument names, prices, account data or credentials.
export const EVENT_CATALOG = Object.freeze({
  PAPER_FILL: 'QuantFlow: simulated paper fill recorded.',
  DAILY_REPORT: 'QuantFlow: daily paper activity report available.',
  EMERGENCY_STOP: 'QuantFlow: paper execution paused.',
  PAPER_RESUME: 'QuantFlow: paper execution resumed.',
  BROKER_AUTH_REQUIRED: 'QuantFlow: broker login required. Authorize it in Connections before the session.',
  AI_SERVER_DOWN: 'QuantFlow: AI server unreachable. AI features are paused; paper risk controls keep running on Core.',
  AI_SERVER_RESTORED: 'QuantFlow: AI server reachable again.',
  MARKET_FEED_FAILURE: 'QuantFlow: market price feed stopped during the session. Paper automation waits for fresh quotes.',
  RISK_LIMIT_HIT: 'QuantFlow: a paper risk limit blocked new entries.',
  ORDER_REJECTED: 'QuantFlow: an automated paper order was rejected or blocked. Review the decisions.',
  RECONCILIATION_FAILURE: 'QuantFlow: paper ledger reconciliation failed. New entries stay blocked until it is resolved.',
  TRAINING_FINISHED: 'QuantFlow: a model training job finished. Review it in ML Research.',
  STORAGE_LOW: 'QuantFlow: free disk space is low on the Trading Core.',
  ENTRIES_STOPPED: 'QuantFlow: new paper entries stopped by the owner. Exits stay available.',
  ENTRIES_RESUMED: 'QuantFlow: new paper entries resumed.',
  STRATEGIES_PAUSED: 'QuantFlow: automated paper strategies and pending matching paused.',
  PENDING_CANCELLED: 'QuantFlow: pending paper orders cancelled by the owner.',
  POSITIONS_CLOSED: 'QuantFlow: paper position exit requested by the owner. Check the result for anything not closed.',
  AI_SERVER_MAINTENANCE: 'QuantFlow: AI server maintenance requested from the Cluster page.',
  COMPLIANCE_CHANGED: 'QuantFlow: compliance settings changed and need your review.',
  BROKER_TOKEN_REQUESTED: 'QuantFlow: Upstox login requested. Approve it in the Upstox app or WhatsApp.',
  BROKER_AUTHORIZED: 'QuantFlow: Upstox authorized for today.',
  ANALYTICS_TOKEN_EXPIRING: 'QuantFlow: the Upstox analytics token expires soon.',
  AUTOMATION_STARTED: 'QuantFlow: paper automation started with Start All. Live execution stays locked.',
  AUTOMATION_STOPPED: 'QuantFlow: paper automation stopped with Stop All.',
  AUTOMATION_CHECKS_FAILED: 'QuantFlow: the morning automation checks found a problem. Open Automation for details.',
  PAPER_ACCOUNT_RESET: 'QuantFlow: the virtual account was reset. The previous ledger is archived.',
  DATABASE_QUOTA_NEAR: 'QuantFlow: the database is near its storage quota. Review retention in Settings.'
});

export const TELEGRAM_KINDS = Object.freeze(Object.keys(EVENT_CATALOG));

const LIMITS = [
  ['daily-orders', /daily order limit reached/, 'daily order limit'],
  ['open-positions', /open position limit reached/, 'open position limit'],
  ['gross-cost', /gross cost limit reached/, 'open cost limit'],
  ['daily-buy-value', /daily buy value limit reached/, 'daily buy value limit'],
  ['daily-realized-loss', /daily realized loss limit reached/, 'daily realized loss limit'],
  ['daily-marked-loss', /daily marked loss limit reached/, 'daily marked loss limit'],
  ['instrument-cost', /instrument cost concentration limit reached/, 'per-instrument cost limit'],
  ['open-loss', /gross open unrealized loss limit reached/, 'open unrealized loss limit'],
  ['risk-per-trade', /risk per trade limit reached/, 'risk per trade limit'],
  ['order-rate', /order rate limit reached/, 'order rate limit'],
  ['price-band', /price deviation limit reached/, 'price deviation limit'],
  ['circuit-breaker', /circuit breaker tripped/, 'losing-streak circuit breaker']
];

// Which paper risk limit an execution error reports, or null when it is not a risk limit.
export function riskLimitFrom(error) {
  const message = typeof error?.message === 'string' ? error.message : '';
  const hit = LIMITS.find(([, pattern]) => pattern.test(message));
  return hit ? {key: hit[0], label: hit[2]} : null;
}

// One RISK_LIMIT_HIT per limit per IST day; event ids deduplicate repeats.
export async function recordRiskLimit(event, error, day) {
  const limit = riskLimitFrom(error);
  if (!limit || !event) return false;
  await event('RISK_LIMIT_HIT', `Paper entries blocked: ${limit.label} reached.`, `risk:${limit.key}:${day}`).catch(() => {});
  return true;
}
