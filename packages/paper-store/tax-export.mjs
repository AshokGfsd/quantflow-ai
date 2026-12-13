// Trade-wise P&L of the paper ledger for a financial year: FIFO lots with charges allocated by quantity.
// Simulated trades only. It follows the shape of a capital-gains statement, but it is not a tax document.
const IST = 19_800_000, DAY = 86_400_000;
export const CATEGORIES = Object.freeze({INTRADAY: 'Intraday (bought and sold the same day)', SHORT_TERM: 'Short term (held 12 months or less)', LONG_TERM: 'Long term (held more than 12 months)'});

export const istDay = ms => new Date(ms + IST).toISOString().slice(0, 10);
// Indian financial year of a date: 1 April to 31 March, labelled like 2026-27.
export function financialYear(ms) {
  const d = new Date(ms + IST), y = d.getUTCFullYear(), start = d.getUTCMonth() >= 3 ? y : y - 1;
  return `${start}-${String((start + 1) % 100).padStart(2, '0')}`;
}
export function fyBounds(fy) {
  if (typeof fy !== 'string' || !/^\d{4}-\d{2}$/.test(fy) || Number(fy.slice(5)) !== (Number(fy.slice(0, 4)) + 1) % 100) throw Error('Invalid financial year (use for example 2026-27)');
  const start = Number(fy.slice(0, 4));
  return [Date.UTC(start, 3, 1) - IST, Date.UTC(start + 1, 3, 1) - IST];
}
// More than 12 months: the sell date is after the first anniversary of the buy date (IST calendar dates).
function category(buyMs, sellMs) {
  const b = istDay(buyMs), s = istDay(sellMs);
  if (b === s) return 'INTRADAY';
  const anniversary = `${Number(b.slice(0, 4)) + 1}${b.slice(4)}`;
  return s > anniversary ? 'LONG_TERM' : 'SHORT_TERM';
}

// Charges are split across lots by quantity; the part that closes a fill takes the remainder, so parts add up exactly.
export function closedLots(fills) {
  const ordered = fills.map((f, i) => ({...f, i})).sort((a, b) => Number(a.executedAtMs) - Number(b.executedAtMs) || a.i - b.i);
  const open = new Map(), lots = [], unmatched = [];
  for (const f of ordered) {
    const q = BigInt(f.quantity), price = BigInt(f.price), fee = BigInt(f.feePaise ?? 0), stt = f.charges?.stt === undefined ? null : BigInt(f.charges.stt);
    if (f.side === 'BUY') { const queue = open.get(f.instrument) ?? []; queue.push({orderId: f.orderId, time: Number(f.executedAtMs), remaining: q, quantity: q, price, fee, feeLeft: fee, stt, sttLeft: stt}); open.set(f.instrument, queue); continue; }
    let left = q, sellFeeLeft = fee, sellSttLeft = stt;
    const queue = open.get(f.instrument) ?? [];
    while (left > 0n && queue.length) {
      const b = queue[0], take = left < b.remaining ? left : b.remaining;
      const buyCloses = take === b.remaining, sellCloses = take === left;
      const buyFee = buyCloses ? b.feeLeft : b.fee * take / b.quantity, sellFee = sellCloses ? sellFeeLeft : fee * take / q;
      const buyStt = b.stt === null ? null : buyCloses ? b.sttLeft : b.stt * take / b.quantity, sellStt = stt === null ? null : sellCloses ? sellSttLeft : stt * take / q;
      b.feeLeft -= buyFee; sellFeeLeft -= sellFee; if (buyStt !== null) b.sttLeft -= buyStt; if (sellStt !== null) sellSttLeft -= sellStt;
      const buyValue = b.price * take, sellValue = price * take, time = Number(f.executedAtMs);
      lots.push({instrument: f.instrument, quantity: take, buyOrderId: b.orderId, buyTime: b.time, buyPricePaise: b.price, buyValuePaise: buyValue, sellOrderId: f.orderId, sellTime: time, sellPricePaise: price, sellValuePaise: sellValue,
        buyChargesPaise: buyFee, sellChargesPaise: sellFee, sttPaise: buyStt === null && sellStt === null ? null : (buyStt ?? 0n) + (sellStt ?? 0n),
        netPaise: sellValue - buyValue - buyFee - sellFee, holdingDays: Math.round((Date.parse(istDay(time)) - Date.parse(istDay(b.time))) / DAY), category: category(b.time, time), financialYear: financialYear(time)});
      b.remaining -= take; left -= take;
      if (b.remaining === 0n) queue.shift();
    }
    if (left > 0n) unmatched.push({orderId: f.orderId, instrument: f.instrument, quantity: left, time: Number(f.executedAtMs)});
  }
  const stillOpen = [...open.entries()].flatMap(([instrument, q]) => q.map(b => ({instrument, orderId: b.orderId, quantity: b.remaining, time: b.time})));
  return {lots, open: stillOpen, unmatched};
}

export function taxReport(fills, fy) {
  const [from, to] = fyBounds(fy), {lots, open, unmatched} = closedLots(fills);
  const inYear = lots.filter(l => l.sellTime >= from && l.sellTime < to);
  const summary = Object.keys(CATEGORIES).map(c => {
    const xs = inYear.filter(l => l.category === c), sum = k => xs.reduce((a, l) => a + l[k], 0n);
    return {category: c, label: CATEGORIES[c], lots: xs.length, buyValuePaise: String(sum('buyValuePaise')), sellValuePaise: String(sum('sellValuePaise')), chargesPaise: String(sum('buyChargesPaise') + sum('sellChargesPaise')), netPaise: String(sum('netPaise'))};
  });
  const str = l => Object.fromEntries(Object.entries(l).map(([k, v]) => [k, typeof v === 'bigint' ? String(v) : v]));
  return {financialYear: fy, from, to, mode: 'PAPER', lots: inYear.map(str), summary,
    openAtExport: open.map(str), unmatchedSells: unmatched.map(str),
    method: 'FIFO per instrument; charges of each fill split across lots by quantity; lots counted in the year of the sell; intraday = bought and sold on the same IST date; long term = sold after the first anniversary of the buy date.',
    disclaimer: 'Simulated paper trades. Not a tax statement or tax advice; for real trades use your broker\'s statements and a tax professional.'};
}

const rupees = p => { const n = BigInt(p), a = n < 0n ? -n : n; return (n < 0n ? '-' : '') + (a / 100n) + '.' + String(a % 100n).padStart(2, '0'); };
// Text that a spreadsheet would run as a formula gets a leading apostrophe; then quote if needed.
const cell = v => {
  let s = v === null || v === undefined ? '' : String(v);
  if (/^[=+\-@\t\r]/.test(s) && !/^-?\d/.test(s)) s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
export function taxCsv(report) {
  const head = ['Financial year', 'Category', 'Instrument', 'Quantity', 'Buy date', 'Buy price (₹)', 'Buy value (₹)', 'Sell date', 'Sell price (₹)', 'Sell value (₹)', 'Buy charges (₹)', 'Sell charges (₹)', 'STT (₹)', 'Net P&L (₹)', 'Holding days', 'Buy order', 'Sell order'];
  const rows = report.lots.map(l => [l.financialYear, l.category, l.instrument, l.quantity, istDay(l.buyTime), rupees(l.buyPricePaise), rupees(l.buyValuePaise), istDay(l.sellTime), rupees(l.sellPricePaise), rupees(l.sellValuePaise), rupees(l.buyChargesPaise), rupees(l.sellChargesPaise), l.sttPaise === null ? '' : rupees(l.sttPaise), rupees(l.netPaise), l.holdingDays, l.buyOrderId, l.sellOrderId]);
  const totals = report.summary.map(s => [report.financialYear, s.category + ' total', '', '', '', '', rupees(s.buyValuePaise), '', '', rupees(s.sellValuePaise), '', '', '', rupees(s.netPaise), '', '', '']);
  return [`# ${report.disclaimer}`, `# ${report.method}`, head, ...rows, ...totals].map(r => Array.isArray(r) ? r.map(cell).join(',') : r).join('\n') + '\n';
}
