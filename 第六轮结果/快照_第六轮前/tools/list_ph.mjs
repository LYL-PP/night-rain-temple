// Dev helper: list Poly Haven texture ids whose id / name / tags / categories contain any of the given keywords.
//   node tools/list_ph.mjs slab,paving,cobble
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const cache = path.join(root, 'raw', 'polyhaven_textures.json');
let assets;
if (fs.existsSync(cache)) assets = JSON.parse(fs.readFileSync(cache, 'utf8'));
else {
  const r = await fetch('https://api.polyhaven.com/assets?t=textures', { headers: { 'User-Agent': 'yeyu-huangsi-asset-fetch/1.0' } });
  assets = await r.json();
  fs.mkdirSync(path.dirname(cache), { recursive: true });
  fs.writeFileSync(cache, JSON.stringify(assets));
}
const kws = (process.argv[2] || '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
const rows = Object.entries(assets).map(([id, a]) => ({
  id, dl: a.download_count || 0, cats: (a.categories || []).join('/'), tags: (a.tags || []).join(','),
  text: [id, a.name, ...(a.tags || []), ...(a.categories || [])].join(' ').toLowerCase(),
}));
const hits = rows.filter((r) => kws.some((k) => r.text.includes(k))).sort((a, b) => b.dl - a.dl);
for (const r of hits.slice(0, Number(process.argv[3] || 40))) console.log(`${r.id.padEnd(38)} ${String(r.dl).padStart(8)}  [${r.cats}]  ${r.tags.slice(0, 110)}`);
console.log(`(${hits.length} hits)`);
