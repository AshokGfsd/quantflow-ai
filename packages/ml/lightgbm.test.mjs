import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {parseLightGBM, predictRaw, calibrate, researchFeatures, RESEARCH_FEATURES} from './lightgbm.mjs';

// Fixture written by services/ml-engine/export_fixture.py with LightGBM 4.6.0 and NumPy.
const text = readFileSync(new URL('./fixtures/model.txt', import.meta.url), 'utf8');
const expected = JSON.parse(readFileSync(new URL('./fixtures/expected.json', import.meta.url), 'utf8'));

test('fixture is the model the expectations were computed from', () => {
  assert.equal(createHash('sha256').update(text).digest('hex'), expected.modelSha256);
  assert.deepEqual(expected.features, [...RESEARCH_FEATURES]);
});

test('features match the Python implementation', () => {
  for (const c of expected.cases) {
    const x = researchFeatures(expected.candles, c.index);
    x.forEach((v, k) => assert.ok(Math.abs(v - c.features[k]) <= 1e-12 * Math.max(1, Math.abs(c.features[k])), `feature ${k} at ${c.index}: ${v} vs ${c.features[k]}`));
  }
});

test('raw and calibrated probabilities match LightGBM to 1e-12', () => {
  const model = parseLightGBM(text, RESEARCH_FEATURES);
  assert.equal(model.trees.length, (text.match(/^Tree=/gm) || []).length);
  for (const c of expected.cases) {
    const p = predictRaw(model, c.features);
    assert.ok(Math.abs(p - c.raw) < 1e-12, `raw at ${c.index}: ${p} vs ${c.raw}`);
    assert.ok(Math.abs(calibrate(p, expected.calibration) - c.calibrated) < 1e-12, `calibrated at ${c.index}`);
  }
  for (const c of expected.cases) assert.ok(Math.abs(predictRaw(model, researchFeatures(expected.candles, c.index)) - c.raw) < 1e-9);
});

test('unsupported or tampered models are refused', () => {
  assert.throws(() => parseLightGBM(text, ['a', 'b']), /Incompatible model features/);
  assert.throws(() => parseLightGBM(text.replace('objective=binary sigmoid:1', 'objective=regression'), RESEARCH_FEATURES), /Unsupported LightGBM objective/);
  assert.throws(() => parseLightGBM(text.replace('num_cat=0', 'num_cat=1'), RESEARCH_FEATURES), /categorical or linear/);
  assert.throws(() => parseLightGBM(text.replace(/decision_type=2/, 'decision_type=3'), RESEARCH_FEATURES), /Unsupported LightGBM split/);
  assert.throws(() => parseLightGBM('not a model', RESEARCH_FEATURES), /Invalid LightGBM model text/);
  assert.throws(() => predictRaw(parseLightGBM(text, RESEARCH_FEATURES), [1, 2]), /Invalid feature vector/);
  assert.throws(() => researchFeatures(expected.candles, 19), /21 candles/);
  assert.throws(() => calibrate(0.5, {method: 'ISOTONIC'}), /Invalid calibration/);
});

test('missing values follow LightGBM missing types', () => {
  const tree = d => ({features: ['f'], sigmoid: 1, trees: [{internal: 1, leafValue: [-1, 1], feature: [0], threshold: [0.5], decision: [d], left: [-1], right: [-2]}]});
  const side = (d, v) => predictRaw(tree(d), [v]) < 0.5 ? 'L' : 'R';
  assert.equal(side(0, NaN), 'L', 'None: NaN becomes 0, which is <= 0.5');
  assert.equal(side(8, NaN), 'R', 'NaN type, default right');
  assert.equal(side(10, NaN), 'L', 'NaN type, default left');
  assert.equal(side(4, 0), 'R', 'Zero type, default right');
  assert.equal(side(4, 0.7), 'R');
  assert.equal(side(4, 0.2), 'L');
});
