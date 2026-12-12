// Evaluates a LightGBM text model (model.txt, version v4) for binary classification in plain
// JavaScript, so Trading Core can score an approved model without the AI server or Python.
// Supports numerical splits only; a model using categorical splits, linear trees or any
// objective other than "binary sigmoid:<k>" is refused rather than evaluated approximately.

const K_ZERO = 1e-35;
const MAX_TEXT = 32 * 1024 * 1024;

function numbers(value, name, integer = false) {
  if (typeof value !== 'string') throw Error('Invalid LightGBM model: missing ' + name);
  const out = value.trim().split(/\s+/).map(Number);
  if (out.some(n => !Number.isFinite(n) || (integer && !Number.isInteger(n)))) throw Error('Invalid LightGBM model: bad ' + name);
  return out;
}

export function parseLightGBM(text, expectedFeatures) {
  if (typeof text !== 'string' || !text.startsWith('tree\n') || text.length > MAX_TEXT) throw Error('Invalid LightGBM model text');
  const blocks = text.split(/\n(?=Tree=\d+\n)/);
  const header = Object.fromEntries(blocks[0].split('\n').filter(l => l.includes('=')).map(l => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]));
  if (header.version !== 'v4' || header.num_class !== '1' || header.num_tree_per_iteration !== '1') throw Error('Unsupported LightGBM model: binary v4 models only');
  const objective = /^binary sigmoid:([0-9.eE+-]+)$/.exec(header.objective ?? '');
  const sigmoid = objective ? Number(objective[1]) : NaN;
  if (!Number.isFinite(sigmoid) || sigmoid <= 0) throw Error('Unsupported LightGBM objective');
  const features = (header.feature_names ?? '').split(' ');
  if (expectedFeatures && (features.length !== expectedFeatures.length || features.some((f, i) => f !== expectedFeatures[i]))) throw Error('Incompatible model features');
  const trees = blocks.slice(1).map(block => {
    const f = Object.fromEntries(block.split('\n').filter(l => l.includes('=')).map(l => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]));
    if (f.num_cat !== '0' || (f.is_linear ?? '0') !== '0') throw Error('Unsupported LightGBM tree: categorical or linear');
    const leaves = Number(f.num_leaves);
    if (!Number.isInteger(leaves) || leaves < 1 || leaves > 131072) throw Error('Invalid LightGBM tree size');
    const leafValue = numbers(f.leaf_value, 'leaf_value');
    if (leafValue.length !== leaves) throw Error('Invalid LightGBM leaves');
    if (leaves === 1) return {leafValue, internal: 0};
    const t = {leafValue, internal: leaves - 1, feature: numbers(f.split_feature, 'split_feature', true), threshold: numbers(f.threshold, 'threshold'), decision: numbers(f.decision_type, 'decision_type', true), left: numbers(f.left_child, 'left_child', true), right: numbers(f.right_child, 'right_child', true)};
    for (const k of ['feature', 'threshold', 'decision', 'left', 'right']) if (t[k].length !== t.internal) throw Error('Invalid LightGBM tree arrays');
    if (t.feature.some(i => i < 0 || i >= features.length) || t.decision.some(d => d & 1)) throw Error('Unsupported LightGBM split');
    if ([...t.left, ...t.right].some(c => c >= t.internal || c < -leaves)) throw Error('Invalid LightGBM tree links');
    return t;
  });
  if (!trees.length) throw Error('Invalid LightGBM model: no trees');
  return {features, sigmoid, trees};
}

// Follows LightGBM's numerical decision: missing type 0 (None) treats NaN as 0; type 1 (Zero)
// and type 2 (NaN) send the matching value to the default side.
function leaf(tree, x) {
  if (!tree.internal) return tree.leafValue[0];
  let node = 0;
  for (let steps = 0; steps <= tree.internal; steps++) {
    const d = tree.decision[node], missing = (d >> 2) & 3, defaultLeft = (d & 2) !== 0;
    let v = x[tree.feature[node]], goLeft;
    if (Number.isNaN(v) && missing !== 2) v = 0;
    if ((missing === 1 && Math.abs(v) <= K_ZERO) || (missing === 2 && Number.isNaN(v))) goLeft = defaultLeft;
    else goLeft = v <= tree.threshold[node];
    node = goLeft ? tree.left[node] : tree.right[node];
    if (node < 0) return tree.leafValue[~node];
  }
  throw Error('Invalid LightGBM tree: cycle');
}

export function predictRaw(model, x) {
  if (!Array.isArray(x) || x.length !== model.features.length) throw Error('Invalid feature vector');
  let score = 0;
  for (const t of model.trees) score += leaf(t, x);
  const p = 1 / (1 + Math.exp(-model.sigmoid * score));
  if (!Number.isFinite(p) || p < 0 || p > 1) throw Error('Invalid prediction');
  return p;
}

// Validation-fitted sigmoid calibration, identical to services/ml-engine/calibration.py.
export function calibrate(p, c) {
  if (c?.method !== 'REGULARIZED_SIGMOID' || !Number.isFinite(c.slope) || !Number.isFinite(c.intercept) || c.slope < 0 || c.slope > 10 || c.intercept < -10 || c.intercept > 10) throw Error('Invalid calibration parameters');
  const q = Math.min(Math.max(p, 1e-6), 1 - 1e-6), z = c.slope * (Math.log(q) - Math.log1p(-q)) + c.intercept;
  return 1 / (1 + Math.exp(-z));
}

export const RESEARCH_FEATURES = Object.freeze(['return_1', 'return_5', 'return_20', 'range_fraction', 'close_sma20', 'relative_volume', 'volatility20']);

// Port of services/ml-engine/research.py feature_at: uses candles i-20..i only, never later ones.
export function researchFeatures(rows, i) {
  if (!Array.isArray(rows) || !Number.isInteger(i) || i < 20 || i >= rows.length) throw Error('Need 21 candles ending at the scored candle');
  const window = rows.slice(i - 20, i + 1), close = rows[i].close;
  const prices = window.map(r => r.close), volumes = window.slice(0, -1).map(r => r.volume);
  const returns = prices.slice(1).map((p, k) => p / prices[k] - 1);
  const mean = a => a.reduce((s, v) => s + v, 0) / a.length;
  const avg = mean(volumes), m = mean(returns);
  const std = Math.sqrt(mean(returns.map(r => (r - m) ** 2)));
  return [returns.at(-1), close / rows[i - 5].close - 1, close / rows[i - 20].close - 1, (rows[i].high - rows[i].low) / close, close / mean(prices.slice(1)) - 1, avg > 0 ? rows[i].volume / avg : 0, std];
}
