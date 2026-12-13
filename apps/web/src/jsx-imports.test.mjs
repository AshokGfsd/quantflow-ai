import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readdirSync, readFileSync} from 'node:fs';

// The build does not fail when a component is used without being imported; the page just crashes when it renders.
// This catches that: every <Capitalised> element in a .jsx file must be imported or defined in the same file.
const dirs = [new URL('./', import.meta.url), new URL('./glass/', import.meta.url)];
test('every component used in JSX is imported or defined', () => {
  const missing = [];
  for (const dir of dirs) for (const f of readdirSync(dir).filter(n => n.endsWith('.jsx'))) {
    const src = readFileSync(new URL(f, dir), 'utf8');
    const used = new Set([...src.matchAll(/<([A-Z][A-Za-z0-9]*)[\s/>]/g)].map(m => m[1]));
    for (const name of used) {
      if (name === 'React') continue;
      const known = new RegExp(`import\\s[^;]*\\b${name}\\b|(?:function|const|class)\\s+${name}\\b|:\\s*${name}\\b`).test(src);
      if (!known) missing.push(`${f}: ${name}`);
    }
  }
  assert.deepEqual(missing, []);
});
