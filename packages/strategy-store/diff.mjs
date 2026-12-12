// Pure comparison of two strategy configs; no Node-only imports, so the web app can use it too.
const canonical = v => Array.isArray(v) ? '[' + v.map(canonical).join(',') + ']' : v && typeof v === 'object' ? '{' + Object.keys(v).sort().map(k => JSON.stringify(k) + ':' + canonical(v[k])).join(',') + '}' : JSON.stringify(v);
// Leaf-level differences between two configs, as dotted paths.
export function diffConfigs(a, b, path = '') {
  if (canonical(a) === canonical(b)) return [];
  const objects = x => x && typeof x === 'object';
  if (!objects(a) || !objects(b) || Array.isArray(a) !== Array.isArray(b)) return [{path: path || '(whole config)', before: a, after: b}];
  const keys = [...new Set([...Object.keys(a), ...Object.keys(b)])].sort((x, y) => Array.isArray(a) ? Number(x) - Number(y) : x.localeCompare(y));
  return keys.flatMap(k => diffConfigs(a[k], b[k], path ? `${path}.${k}` : k));
}
