// Strategy files and comparisons. A file carries one revision's validated config with a checksum, so a file that
// was edited or damaged after export is noticed on import.
import {createHash} from 'node:crypto';
import {validateStrategy} from '../strategy-engine/index.mjs';

export const FORMAT = 'quantflow-strategy';
const canonical = v => Array.isArray(v) ? '[' + v.map(canonical).join(',') + ']' : v && typeof v === 'object' ? '{' + Object.keys(v).sort().map(k => JSON.stringify(k) + ':' + canonical(v[k])).join(',') + '}' : JSON.stringify(v);
export const configSha256 = config => createHash('sha256').update(canonical(config)).digest('hex');

export function exportStrategy(s, now = Date.now()) {
  return {format: FORMAT, formatVersion: 1, name: s.name, sourceId: s.id, version: s.version, state: s.state, exportedAt: new Date(now).toISOString(), config: s.config, configSha256: configSha256(s.config)};
}

export function parseStrategyFile(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw) || raw.format !== FORMAT || raw.formatVersion !== 1) throw Error('Invalid strategy file: not a QuantFlow strategy export');
  if (typeof raw.name !== 'string' || !raw.name.trim() || raw.name.length > 120) throw Error('Invalid strategy file: name');
  if (typeof raw.configSha256 !== 'string' || raw.configSha256 !== configSha256(raw.config)) throw Error('Invalid strategy file: the rules were changed or damaged after export (checksum mismatch)');
  return {name: raw.name.trim(), config: validateStrategy(raw.config)};
}
export {diffConfigs} from './diff.mjs';
