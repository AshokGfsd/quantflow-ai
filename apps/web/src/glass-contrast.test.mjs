import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const css = readFileSync(new URL('./glass.css', import.meta.url), 'utf8');
const block = /:root\[data-theme=glass\]\{([\s\S]*?)\n\}/.exec(css)?.[1] ?? '';
const token = name => new RegExp('--' + name + ':(#[0-9a-fA-F]{6}|rgba\\([^)]*\\))').exec(block)?.[1];
const rgb = c => c.startsWith('#') ? [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16)) : c.slice(5, -1).split(',').map(Number).slice(0, 3);
const alpha = c => c.startsWith('rgba') ? Number(c.slice(5, -1).split(',')[3]) : 1;
const over = (top, under) => rgb(top).map((v, i) => Math.round(v * alpha(top) + under[i] * (1 - alpha(top))));
const lum = ([r, g, b]) => { const f = v => { v /= 255; return v <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; }; return .2126 * f(r) + .7152 * f(g) + .0722 * f(b); };
const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + .05) / (y + .05); };

// The lightest the backdrop gets: the page colour plus the strongest gradient glow behind a glass panel.
const brightBackdrop = over('rgba(91,170,190,.22)', rgb(token('bg')));
const surfaces = {
  'solid surface': rgb(token('surface')),
  'strong glass over the brightest backdrop': over(token('glass-fill-strong'), brightBackdrop),
  'blurred glass over the brightest backdrop': over(token('glass-fill'), brightBackdrop)
};

test('every glass token the tests read exists', () => {
  for (const n of ['bg', 'surface', 'ink', 'muted', 'accent', 'accent-ink', 'warning', 'error', 'up', 'down', 'line-strong', 'glass-fill', 'glass-fill-strong']) assert.ok(token(n), n);
});
test('body text, muted text and status colours reach 4.5:1 on every glass surface', () => {
  for (const [label, bg] of Object.entries(surfaces)) for (const n of ['ink', 'muted', 'accent', 'warning', 'error', 'up', 'down'])
    assert.ok(ratio(rgb(token(n)), bg) >= 4.5, `${n} on ${label}: ${ratio(rgb(token(n)), bg).toFixed(2)}`);
});
test('button text reaches 4.5:1 and field borders 3:1', () => {
  assert.ok(ratio(rgb(token('accent-ink')), rgb(token('accent'))) >= 4.5);
  assert.ok(ratio(rgb(token('active-ink')), rgb(token('active'))) >= 4.5);
  assert.ok(ratio(rgb(token('line-strong')), rgb(token('surface'))) >= 3);
});
test('blur is switched off for reduced transparency and forced colours', () => {
  assert.match(css, /prefers-reduced-transparency:no-preference/);
  assert.match(css, /forced-colors:active/);
  assert.match(css, /prefers-reduced-motion:reduce/);
});
