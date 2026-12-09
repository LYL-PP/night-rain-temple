// Copies the three.js files the game needs from node_modules into app/vendor/three (so the site runs with no bundler).
//   npm install && node tools/vendor_three.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const src = path.join(root, 'node_modules', 'three');
const dst = path.join(root, 'app', 'vendor', 'three');
if (!fs.existsSync(src)) { console.error('node_modules/three not found — run `npm install` first'); process.exit(1); }

const files = [
  ['build/three.module.js', 'build/three.module.js'],
  ['build/three.core.js', 'build/three.core.js'],
  ['examples/jsm/loaders/GLTFLoader.js', 'examples/jsm/loaders/GLTFLoader.js'],
  ['examples/jsm/loaders/HDRLoader.js', 'examples/jsm/loaders/HDRLoader.js'],
  ['examples/jsm/loaders/RGBELoader.js', 'examples/jsm/loaders/RGBELoader.js'],
  ['examples/jsm/utils/BufferGeometryUtils.js', 'examples/jsm/utils/BufferGeometryUtils.js'],
  ['examples/jsm/math/SimplexNoise.js', 'examples/jsm/math/SimplexNoise.js'],
  ['LICENSE', 'LICENSE'],
];
let n = 0;
for (const [a, b] of files) {
  const from = path.join(src, a);
  if (!fs.existsSync(from)) { console.log('skip (not in this three version): ' + a); continue; }
  const to = path.join(dst, b);
  fs.mkdirSync(path.dirname(to), { recursive: true });
  fs.copyFileSync(from, to);
  n++;
}
const ver = JSON.parse(fs.readFileSync(path.join(src, 'package.json'), 'utf8')).version;
console.log(`vendored three@${ver}: ${n} files -> ${dst}`);
