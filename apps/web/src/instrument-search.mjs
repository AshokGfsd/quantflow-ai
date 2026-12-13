// Pure helpers for the instrument picker, so the stale-result rule and the labels are testable without a browser.
export const INSTRUMENT_KEY = /^NSE_EQ\|[A-Z0-9]{12}$/;

// Only the newest request may update the list: answers that arrive late for an older query are dropped.
export function latestOnly() {
  let latest = 0;
  return {begin: () => ++latest, current: id => id === latest, cancel: () => { latest++; }};
}

// What the user reads for a stock: the company name first, the exchange symbol second. The key never appears.
export function instrumentLabel(item) {
  if (!item) return '';
  const name = typeof item.name === 'string' && item.name.trim() ? item.name.trim() : '';
  const symbol = typeof item.symbol === 'string' ? item.symbol.trim() : '';
  if (name && symbol && name.toUpperCase() !== symbol.toUpperCase()) return `${name} (${symbol})`;
  return name || symbol || 'Unknown company';
}

// Only complete NSE equity keys are accepted; anything else coming back from a search is ignored.
export function usableResults(items) {
  return (Array.isArray(items) ? items : []).filter(i => i && INSTRUMENT_KEY.test(i.instrument)).slice(0, 30);
}

export function shortQuery(q) { return typeof q !== 'string' || q.trim().length < 2; }

// Adds a selection without losing earlier ones and without duplicates, capped at `max`.
export function addSelection(list, item, max = 25) {
  if (!item || !INSTRUMENT_KEY.test(item.instrument)) return {list, added: false, reason: 'not-an-equity'};
  if (list.some(x => x.instrument === item.instrument)) return {list, added: false, reason: 'duplicate'};
  if (list.length >= max) return {list, added: false, reason: 'full'};
  return {list: [...list, item], added: true};
}
export const removeSelection = (list, key) => list.filter(x => x.instrument !== key);

// Resolves a company label for a key from a names map, falling back to a neutral word, never the raw key.
export function labelForKey(names, key) {
  const n = names?.[key];
  return n ? instrumentLabel(n) : 'Company name loading';
}
