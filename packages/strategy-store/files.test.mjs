import test from 'node:test';
import assert from 'node:assert/strict';
import {diffConfigs, exportStrategy, parseStrategyFile, configSha256} from './files.mjs';

const config = {entry: {left: {kind: 'close'}, op: 'crossAbove', right: {kind: 'sma', period: 20}}, exit: {left: {kind: 'close'}, op: 'crossBelow', right: {kind: 'sma', period: 20}}, quantity: 1, maxOrderValue: 100000, feeBps: 5, slippageBps: 2};

test('export and import round-trip with a checksum that ignores key order', () => {
  const file = exportStrategy({id: 'a', name: 'SMA cross', version: 3, state: 'DRAFT', config}, Date.parse('2026-12-12T10:00:00Z'));
  assert.equal(file.format, 'quantflow-strategy'); assert.equal(file.exportedAt, '2026-12-12T10:00:00.000Z');
  const parsed = parseStrategyFile(JSON.parse(JSON.stringify(file)));
  assert.equal(parsed.name, 'SMA cross'); assert.deepEqual(parsed.config.entry, config.entry);
  const reordered = {slippageBps: 2, feeBps: 5, maxOrderValue: 100000, quantity: 1, exit: config.exit, entry: config.entry};
  assert.equal(configSha256(reordered), configSha256(config));
});

test('changed, foreign or invalid files are refused', () => {
  const file = exportStrategy({id: 'a', name: 'SMA cross', version: 1, state: 'DRAFT', config});
  assert.throws(() => parseStrategyFile({...file, config: {...config, quantity: 500}}), /checksum mismatch/);
  assert.throws(() => parseStrategyFile({...file, format: 'other'}), /not a QuantFlow strategy export/);
  assert.throws(() => parseStrategyFile({...file, name: ''}), /name/);
  const bad = {...config, quantity: 0};
  assert.throws(() => parseStrategyFile({...file, config: bad, configSha256: configSha256(bad)}));
});

test('diff lists leaf changes by path', () => {
  const b = {...config, entry: {...config.entry, right: {kind: 'sma', period: 50}}, feeBps: 10};
  assert.deepEqual(diffConfigs(config, b), [{path: 'entry.right.period', before: 20, after: 50}, {path: 'feeBps', before: 5, after: 10}]);
  assert.deepEqual(diffConfigs(config, structuredClone(config)), []);
  const any = {...config, entry: {any: [config.entry, config.exit]}};
  assert.deepEqual(diffConfigs(config, any).map(d => d.path), ['entry.any', 'entry.left', 'entry.op', 'entry.right']);
});
