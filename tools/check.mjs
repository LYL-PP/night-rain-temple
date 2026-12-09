// Syntax-check every source file:   node tools/check.mjs
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const files = [];
const walk = (dir) => {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.name === 'node_modules' || e.name === 'vendor' || e.name === '_wt') continue;      // _wt: leftover working-copy junk, not sources
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p); else if (/\.(m?js)$/.test(e.name)) files.push(p);
  }
};
walk(path.join(root, 'app', 'src')); walk(path.join(root, 'tools'));
let bad = 0;
for (const f of files) {
  const r = spawnSync(process.execPath, ['--check', f], { encoding: 'utf8' });
  if (r.status !== 0) { bad++; console.log(`FAIL ${path.relative(root, f)}\n${r.stderr.trim().split('\n').slice(0, 6).join('\n')}`); }
}
console.log(`${files.length - bad}/${files.length} files parse`);
process.exit(bad ? 1 : 0);
