// Corporate actions are not fetched from any feed. Upstox adjusts its historical candles itself, but only after the
// event, so candles archived earlier can still be unadjusted. This finds the overnight jumps that look like a split or
// a bonus so a backtest can say its results are not reliable across that date. It is a heuristic and never edits prices.
const IST_MS = 19800000, DAY_MS = 86400000;
const dayKey = ts => Math.floor((ts + IST_MS) / DAY_MS);
const dayText = key => new Date(key * DAY_MS).toISOString().slice(0, 10);
// Price ratios (new / old) that common actions produce, with what they usually are.
const RATIOS = [
  [1 / 2, 'a 1:1 bonus or a 2-for-1 split'], [1 / 3, 'a 2:1 bonus or a 3-for-1 split'], [2 / 3, 'a 1:2 bonus'],
  [1 / 4, 'a 3:1 bonus or a 4-for-1 split'], [3 / 4, 'a 1:3 bonus'], [1 / 5, 'a 5-for-1 split'], [1 / 10, 'a 10-for-1 split'],
  [2, 'a 1-for-2 reverse split'], [3, 'a 1-for-3 reverse split'], [5, 'a 1-for-5 reverse split'], [10, 'a 1-for-10 reverse split'],
];
// NSE equities have price bands of 20% or less, so a larger overnight move is unusual; stocks without bands can still do it.
const LOW = 0.78, HIGH = 1.28, TOLERANCE = 0.04;
export function suspectedActions(rows, {max = 5} = {}) {
  const days = [];
  for (const c of rows) {
    const k = dayKey(c.timestamp), last = days.at(-1);
    if (!last || last.key !== k) days.push({key: k, open: c.open, close: c.close}); else last.close = c.close;
  }
  const found = [];
  for (let i = 1; i < days.length; i++) {
    const ratio = days[i].open / days[i - 1].close;
    if (ratio > LOW && ratio < HIGH) continue;
    const match = RATIOS.find(([r]) => Math.abs(ratio / r - 1) <= TOLERANCE);
    found.push({date: dayText(days[i].key), ratio: Math.round(ratio * 1000) / 1000, likely: match ? match[1] : null});
  }
  return found.slice(0, max);
}
export function actionWarnings(rows) {
  return suspectedActions(rows).map(f => `Possible unadjusted corporate action on ${f.date}: the price opened at ${f.ratio} times the previous close${f.likely ? ', which looks like ' + f.likely : ''}. Results across this date are not reliable until this instrument's candles are fetched again from the broker. This is a heuristic, not a data feed.`);
}
