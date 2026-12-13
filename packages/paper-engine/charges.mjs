// Indian statutory charges for NSE cash-market equity trades, in integer paise.
// Rates are fractions of traded value expressed per crore (1e7): a rate of 307 means
// Rs 307 per Rs 1 crore of traded value, which is also 307 paise per 1e7 paise.

const CRORE = 10000000n;
const ceilDiv = (a, b) => (a + b - 1n) / b;

export const NSE_EQ_CHARGE_SCHEDULE = Object.freeze({
  id: 'NSE_EQ_2026_03',
  verifiedFrom: '2026-03-01',
  sources: Object.freeze([
    Object.freeze({item: 'Exchange transaction charges and IPFT', ref: 'NSE/FA/73061', issued: '2026-02-27', url: 'https://nsearchives.nseindia.com/content/circulars/FA73061.pdf', note: 'Cash market Rs 306.99 + IPFT Rs 0.01 per crore, each side, from 1 March 2026'}),
    Object.freeze({item: 'Securities transaction tax', ref: 'NSE/FATAX/73524', issued: '2026-03-31', url: 'https://nsearchives.nseindia.com/content/circulars/FATAX73524.pdf', note: 'Finance Act 2026; equity delivery 0.1% each side and intraday sale 0.025% unchanged from 1 April 2026'}),
    Object.freeze({item: 'SEBI turnover fee', ref: 'SEBI (Payment of Fees) Regulations', url: 'https://www.nseindia.com/static/invest/first-time-investor-sebi-turnover-fees-stt-other-levies', note: '0.0001% (Rs 10 per crore) on purchases and sales other than debt'}),
    Object.freeze({item: 'Stamp duty', ref: 'Indian Stamp Act 1899, Schedule I Art. 56A (from 1 July 2020)', url: 'https://www.nseindia.com/static/invest/first-time-investor-stamp-duty-charges-taxes', note: 'Buyer only: 0.015% delivery, 0.003% non-delivery'}),
    Object.freeze({item: 'GST and DP charges', ref: 'Upstox charges (help article 257195)', url: 'https://help.upstox.com/support/solutions/articles/257195-how-are-the-charges-calculated-', note: '18% GST on brokerage, transaction charges, SEBI fees and DP charges; DP charge per scrip per day on delivery sells'})
  ]),
  perCrore: Object.freeze({
    exchange: 307n,
    sebi: 10n,
    stt: Object.freeze({DELIVERY: Object.freeze({BUY: 10000n, SELL: 10000n}), INTRADAY: Object.freeze({BUY: 0n, SELL: 2500n})}),
    stamp: Object.freeze({DELIVERY: Object.freeze({BUY: 1500n, SELL: 0n}), INTRADAY: Object.freeze({BUY: 300n, SELL: 0n})})
  }),
  gstPercent: 18n
});

const exact = (v, keys) => v && typeof v === 'object' && !Array.isArray(v) && Object.keys(v).length === keys.length && keys.every(k => Object.hasOwn(v, k));
const paiseLimit = (v, max) => Number.isSafeInteger(v) && v >= 0 && v <= max;

// Cost model accepted by backtests: statutory NSE charges plus a broker's own brokerage plan.
// brokerage = clamp(value x bps / 10000, minPaise, maxPaise), per order. Use zeros for
// zero-brokerage delivery, {bps: 0, minPaise: 2000, maxPaise: 2000} for a flat Rs 20.
// dpSellPaise is the depository charge on each delivery sell (0 for intraday or none).
export function validateCostModel(model) {
  if (!exact(model, ['kind', 'product', 'brokerage', 'dpSellPaise']) || !paiseLimit(model.dpSellPaise, 100000) || model.kind !== 'NSE_EQ_STATUTORY' || !['DELIVERY', 'INTRADAY'].includes(model.product)) throw Error('Invalid cost model');
  const b = model.brokerage;
  if (!exact(b, ['bps', 'minPaise', 'maxPaise']) || !Number.isInteger(b.bps) || b.bps < 0 || b.bps > 1000 || !paiseLimit(b.minPaise, 1e7) || !paiseLimit(b.maxPaise, 1e7) || b.minPaise > b.maxPaise) throw Error('Invalid brokerage plan');
  return {kind: model.kind, product: model.product, brokerage: {bps: b.bps, minPaise: b.minPaise, maxPaise: b.maxPaise}, dpSellPaise: model.dpSellPaise};
}

export function brokerageFor(valuePaise, plan) {
  const pct = ceilDiv(valuePaise * BigInt(plan.bps), 10000n);
  const capped = pct > BigInt(plan.maxPaise) ? BigInt(plan.maxPaise) : pct;
  return capped < BigInt(plan.minPaise) ? BigInt(plan.minPaise) : capped;
}

// Charges for one fill. Each component is rounded up to the paise, so the simulation never
// charges less than the exact amount. Brokers round some items (such as STT, to the rupee)
// per contract note, so a real note can differ by a few paise.
export function equityCharges({side, valuePaise, model, schedule = NSE_EQ_CHARGE_SCHEDULE}) {
  if (!['BUY', 'SELL'].includes(side) || typeof valuePaise !== 'bigint' || valuePaise <= 0n) throw Error('Invalid charge input');
  const m = validateCostModel(model), r = schedule.perCrore;
  const rate = perCrore => ceilDiv(valuePaise * perCrore, CRORE);
  const brokerage = brokerageFor(valuePaise, m.brokerage);
  const exchange = rate(r.exchange), sebi = rate(r.sebi);
  const stt = rate(r.stt[m.product][side]), stamp = rate(r.stamp[m.product][side]);
  const dp = m.product === 'DELIVERY' && side === 'SELL' ? BigInt(m.dpSellPaise) : 0n;
  const gst = ceilDiv((brokerage + exchange + sebi + dp) * schedule.gstPercent, 100n);
  return {brokerage, stt, exchange, sebi, stamp, dp, gst, total: brokerage + stt + exchange + sebi + stamp + dp + gst};
}

export const CHARGE_KEYS = ['brokerage', 'stt', 'exchange', 'sebi', 'stamp', 'dp', 'gst'];

export function emptyCharges() {
  return Object.fromEntries(CHARGE_KEYS.map(k => [k, 0n]));
}

export function addCharges(total, part) {
  for (const k of CHARGE_KEYS) total[k] += part[k];
  return total;
}

export function chargesView(c) {
  const out = Object.fromEntries(CHARGE_KEYS.map(k => [k, String(c[k])]));
  out.total = String(CHARGE_KEYS.reduce((a, k) => a + c[k], 0n));
  return out;
}

export function costModelAssumption(model, firstTimestamp) {
  const m = validateCostModel(model);
  const early = Number.isSafeInteger(firstTimestamp) && firstTimestamp < Date.parse(NSE_EQ_CHARGE_SCHEDULE.verifiedFrom + 'T00:00:00+05:30');
  return `NSE equity ${m.product.toLowerCase()} charges (schedule ${NSE_EQ_CHARGE_SCHEDULE.id}): STT, exchange transaction charges with IPFT, SEBI fee, buyer stamp duty, the configured brokerage and delivery-sell DP charge, and 18% GST on brokerage, transaction, SEBI and DP charges; each rounded up to the paise per fill. Other broker-specific charges are not included.` + (early ? ` Candles before ${NSE_EQ_CHARGE_SCHEDULE.verifiedFrom} use the same rates, which may differ from those in force then.` : '');
}
