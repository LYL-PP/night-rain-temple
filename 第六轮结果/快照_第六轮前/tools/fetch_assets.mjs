// Downloads the CC0 texture sets (Poly Haven) and OFL fonts the level uses.
//   node tools/fetch_assets.mjs            (textures + fonts)
//   node tools/fetch_assets.mjs --list     (only print which Poly Haven asset each material would use)
//   node tools/fetch_assets.mjs --force    (re-download)
//
// Everything fetched here is third-party DATA (images / fonts).  It is written to app/assets/textures and
// app/assets/fonts only; no downloaded file is ever executed or imported by the build tools.
//
// Poly Haven assets are CC0 (https://polyhaven.com/license).  Fonts are SIL OFL 1.1 (see app/assets/CREDITS.md).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const texDir = path.join(root, 'app', 'assets', 'textures');
const fontDir = path.join(root, 'app', 'assets', 'fonts');
const args = process.argv.slice(2);
const LIST = args.includes('--list');
const FORCE = args.includes('--force');

// material -> candidate descriptions.  Each candidate is a list of keywords that must ALL appear in the
// asset's id / name / tags / categories (case-insensitive).  The first candidate with a match wins; within a
// candidate the asset with the most "prefer" words wins.
const WANT = {
  stone_slab:   { res: '2k', cands: [['floor', 'stone'], ['paving', 'stone'], ['stone', 'floor'], ['cobblestone'], ['slab']], prefer: ['old', 'worn', 'large', 'medieval', 'rough'] },
  stone_block:  { res: '2k', cands: [['stone', 'wall'], ['rock', 'wall'], ['castle'], ['medieval']], prefer: ['old', 'rough', 'block', 'slate', 'dark'] },
  stone_carved: { res: '2k', cands: [['rock'], ['stone', 'rough'], ['granite'], ['concrete', 'worn']], prefer: ['rough', 'weathered', 'grey', 'gray', 'old'] },
  plaster:      { res: '2k', cands: [['plaster'], ['stucco']], prefer: ['old', 'worn', 'weathered', 'cracked', 'dirty', 'wall'] },
  brick:        { res: '1k', cands: [['brick'], ['bricks']], prefer: ['old', 'red', 'worn', 'dark', 'weathered'] },
  wood_red:     { res: '2k', cands: [['wood', 'plank'], ['planks'], ['wood', 'painted'], ['wood']], prefer: ['dark', 'old', 'worn', 'weathered', 'red', 'painted', 'brown'] },
  wood_raw:     { res: '2k', cands: [['wood', 'plank'], ['planks'], ['wood']], prefer: ['weathered', 'old', 'rough', 'grey', 'gray', 'worn'] },
  wood_under:   { res: '1k', cands: [['wood', 'plank'], ['planks'], ['wood']], prefer: ['dark', 'old', 'rough', 'brown'] },
  roof_tile:    { res: '2k', cands: [['roof'], ['clay', 'tile'], ['slate']], prefer: ['old', 'dark', 'weathered', 'tile', 'grey', 'gray', 'moss'] },
  roof_base:    { res: '1k', cands: [['wood', 'plank'], ['planks']], prefer: ['dark', 'old', 'rough'] },
  bronze:       { res: '1k', cands: [['metal'], ['bronze'], ['brass'], ['copper']], prefer: ['old', 'rust', 'patina', 'worn', 'green', 'oxidized'] },
  iron:         { res: '1k', cands: [['metal'], ['iron'], ['rust']], prefer: ['rust', 'rusty', 'old', 'worn', 'dark'] },
  bark:         { res: '1k', cands: [['bark']], prefer: ['old', 'rough', 'dead', 'dark', 'pine', 'tree'] },
  cloth_banner: { res: '1k', cands: [['fabric'], ['cloth'], ['canvas'], ['burlap'], ['hessian']], prefer: ['rough', 'old', 'worn', 'coarse', 'linen', 'pattern'] },
  cloth_red:    { res: '1k', cands: [['fabric'], ['cloth'], ['silk'], ['velvet']], prefer: ['red', 'rough', 'worn', 'linen'] },
  dirt:         { res: '2k', cands: [['mud'], ['dirt'], ['ground', 'leaves'], ['soil'], ['forest', 'ground']], prefer: ['wet', 'dark', 'brown', 'rough', 'leaves'] },
  charcoal:     { res: '1k', cands: [['coal'], ['charcoal'], ['burnt'], ['ash'], ['rock', 'dark']], prefer: ['black', 'dark', 'burn', 'rough'] },
  ash:          { res: '1k', cands: [['ash'], ['sand'], ['gravel']], prefer: ['fine', 'grey', 'gray', 'light'] },
  ceramic:      { res: '1k', cands: [['ceramic'], ['clay'], ['pottery'], ['glazed']], prefer: ['old', 'dark', 'cracked', 'glaze', 'brown'] },
  ground_far:   { res: '2k', cands: [['mud'], ['dirt'], ['forest', 'ground'], ['rocks', 'ground'], ['terrain']], prefer: ['dark', 'wet', 'rough', 'leaves', 'moss'] },
  hero_cloth:   { res: '1k', cands: [['fabric'], ['cloth'], ['denim'], ['linen']], prefer: ['dark', 'rough', 'black', 'grey', 'gray', 'coarse'] },
  hero_leather: { res: '1k', cands: [['leather']], prefer: ['dark', 'old', 'worn', 'brown', 'black'] },
  hero_steel:   { res: '1k', cands: [['metal'], ['steel'], ['iron']], prefer: ['steel', 'scratched', 'worn', 'dark', 'brushed'] },
  hero_hat:     { res: '1k', cands: [['straw'], ['wicker'], ['bamboo'], ['wood']], prefer: ['woven', 'old', 'rough', 'dry'] },
  hero_sash:    { res: '1k', cands: [['fabric'], ['cloth'], ['silk']], prefer: ['red', 'rough', 'worn', 'linen'] },
  boss_metal:   { res: '1k', cands: [['metal'], ['iron']], prefer: ['dark', 'rust', 'old', 'worn', 'scratched', 'steel'] },
  boss_leather: { res: '1k', cands: [['leather']], prefer: ['dark', 'old', 'worn', 'black', 'brown'] },
  boss_cloth:   { res: '1k', cands: [['fabric'], ['cloth'], ['burlap'], ['hessian']], prefer: ['dark', 'rough', 'worn', 'coarse', 'brown', 'red'] },
  boss_bead:    { res: '1k', cands: [['wood']], prefer: ['dark', 'smooth', 'polished', 'red', 'brown'] },
};
const OVERRIDES = path.join(root, 'raw', 'texture_overrides.json');   // { "material": "polyhaven_asset_id" }

async function getJSON(url) {
  const r = await fetch(url, { headers: { 'User-Agent': 'yeyu-huangsi-asset-fetch/1.0' } });
  if (!r.ok) throw new Error(`${r.status} ${url}`);
  return r.json();
}
async function download(url, file) {
  const r = await fetch(url, { headers: { 'User-Agent': 'yeyu-huangsi-asset-fetch/1.0' } });
  if (!r.ok) throw new Error(`${r.status} ${url}`);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, Buffer.from(await r.arrayBuffer()));
}

const assets = await getJSON('https://api.polyhaven.com/assets?t=textures');
const all = Object.entries(assets).map(([id, a]) => ({
  id, text: [id, a.name, ...(a.tags || []), ...(a.categories || [])].join(' ').toLowerCase(),
}));
const overrides = fs.existsSync(OVERRIDES) ? JSON.parse(fs.readFileSync(OVERRIDES, 'utf8')) : {};
const chosen = {};
for (const [mat, w] of Object.entries(WANT)) {
  if (overrides[mat]) {
    if (!assets[overrides[mat]]) { console.log(`  !! override for ${mat}: unknown Poly Haven id "${overrides[mat]}"`); continue; }
    chosen[mat] = overrides[mat];
    continue;
  }
  let best = null;
  for (const cand of w.cands) {
    const hits = all.filter((a) => cand.every((k) => a.text.includes(k)));
    if (!hits.length) continue;
    hits.sort((a, b) => (w.prefer.filter((p) => b.text.includes(p)).length - w.prefer.filter((p) => a.text.includes(p)).length)
      || (assets[b.id].download_count || 0) - (assets[a.id].download_count || 0));
    best = hits[0];
    break;
  }
  chosen[mat] = best ? best.id : null;
}
console.log('texture choices (override in raw/texture_overrides.json):');
for (const [m, id] of Object.entries(chosen)) console.log(`  ${m.padEnd(14)} ${id || '!! none found'}`);
if (LIST) process.exit(0);

fs.mkdirSync(texDir, { recursive: true });
const manifest = {};
for (const [mat, id] of Object.entries(chosen)) {
  if (!id) continue;
  const res = WANT[mat].res;
  const files = await getJSON('https://api.polyhaven.com/files/' + id);
  const pick = (keys) => { for (const k of keys) { const e = files[k] && files[k][res]; if (e && e.jpg) return e.jpg.url; } return null; };
  const maps = { col: pick(['Diffuse', 'diffuse', 'Color', 'col_1', 'col_01']), nrm: pick(['nor_gl', 'Normal', 'nor']), arm: pick(['arm', 'ARM']) };
  manifest[mat] = { id, res, source: 'https://polyhaven.com/a/' + id, license: 'CC0' };
  for (const [kind, url] of Object.entries(maps)) {
    if (!url) { console.log(`  !! ${mat}: no ${kind} map for ${id}`); continue; }
    const file = path.join(texDir, `${mat}_${kind}.jpg`);
    if (fs.existsSync(file) && !FORCE) continue;
    await download(url, file);
    console.log(`  ${mat}_${kind}.jpg  <- ${path.basename(new URL(url).pathname)}`);
  }
}
fs.writeFileSync(path.join(texDir, 'manifest.json'), JSON.stringify(manifest, null, 1));

// fonts (SIL OFL 1.1) from the google/fonts repository
const FONTS = [
  ['MaShanZheng-Regular.ttf', 'https://github.com/google/fonts/raw/main/ofl/mashanzheng/MaShanZheng-Regular.ttf'],
  ['ZCOOLXiaoWei-Regular.ttf', 'https://github.com/google/fonts/raw/main/ofl/zcoolxiaowei/ZCOOLXiaoWei-Regular.ttf'],
  ['OFL-MaShanZheng.txt', 'https://github.com/google/fonts/raw/main/ofl/mashanzheng/OFL.txt'],
  ['OFL-ZCOOLXiaoWei.txt', 'https://github.com/google/fonts/raw/main/ofl/zcoolxiaowei/OFL.txt'],
];
fs.mkdirSync(fontDir, { recursive: true });
for (const [name, url] of FONTS) {
  const file = path.join(fontDir, name);
  if (fs.existsSync(file) && !FORCE) continue;
  try { await download(url, file); console.log('  font ' + name); } catch (e) { console.log('  !! font ' + name + ': ' + e.message); }
}
console.log('done');
