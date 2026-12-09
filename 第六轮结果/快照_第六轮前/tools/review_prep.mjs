// Prepare images for an independent reviewer: re-encode PNG screenshots as downscaled JPEGs.
// The review gateway rejects some raw PNG payloads ("input new_sensitive"), and a rejected image kills the whole
// review run, so every picture a reviewer is asked to read goes through here first.
//   node tools/review_prep.mjs --out 第一轮结果/评审图_第二轮 [--maxw 1280] [--quality 88] [--halves] <files...>
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const argv = process.argv.slice(2);
const opt = (k, d) => { const i = argv.indexOf('--' + k); return i >= 0 ? argv[i + 1] : d; };
const flag = (k) => argv.includes('--' + k);
const outDir = path.resolve(root, opt('out', path.join('第一轮结果', '评审图_第二轮')));
const maxW = Number(opt('maxw', 1280));
const quality = Number(opt('quality', 88)) / 100;
const halves = flag('halves');
const VALUE_OPTS = new Set(['out', 'maxw', 'quality']);
const files = argv.filter((a, i) => {
  if (a.startsWith('--')) return false;
  const prev = i > 0 ? argv[i - 1] : '';
  return !(prev.startsWith('--') && VALUE_OPTS.has(prev.slice(2)));
});

const chrome = [
  process.env.CHROME_PATH,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
].find((p) => p && fs.existsSync(p));
if (!chrome) { console.error('No Chrome/Edge found; set CHROME_PATH'); process.exit(2); }
if (!files.length) { console.error('no input files'); process.exit(2); }

fs.mkdirSync(outDir, { recursive: true });
const browser = await puppeteer.launch({ executablePath: chrome, headless: 'new', protocolTimeout: 10 * 60 * 1000 });
let failed = false;
try {
  const page = await browser.newPage();
  await page.setContent('<!doctype html><html><body style="margin:0;background:#000"></body></html>');
  for (const f of files) {
    const src = path.resolve(root, f);
    if (!fs.existsSync(src)) { console.log(`MISSING ${f}`); failed = true; continue; }
    const b64 = fs.readFileSync(src).toString('base64');
    const mime = src.toLowerCase().endsWith('.jpg') || src.toLowerCase().endsWith('.jpeg') ? 'image/jpeg' : 'image/png';
    const out = await page.evaluate(async (b64, mime, maxW, quality, halves) => {
      const img = new Image();
      img.src = `data:${mime};base64,${b64}`;
      await img.decode();
      const s = Math.min(1, maxW / img.naturalWidth);
      const w = Math.round(img.naturalWidth * s), h = Math.round(img.naturalHeight * s);
      const c = document.createElement('canvas');
      c.width = w; c.height = h;
      const g = c.getContext('2d');
      g.imageSmoothingQuality = 'high';
      g.drawImage(img, 0, 0, w, h);
      const res = { full: c.toDataURL('image/jpeg', quality).split(',')[1], w, h, srcW: img.naturalWidth, srcH: img.naturalHeight };
      if (halves) {
        // left / right halves at source resolution, for reading fine detail without a huge payload
        for (const [k, x0] of [['L', 0], ['R', img.naturalWidth >> 1]]) {
          const cw = img.naturalWidth >> 1, ch = img.naturalHeight;
          const c2 = document.createElement('canvas'); c2.width = cw; c2.height = ch;
          c2.getContext('2d').drawImage(img, -x0, 0);
          res[k] = c2.toDataURL('image/jpeg', quality).split(',')[1];
        }
      }
      return res;
    }, b64, mime, maxW, quality, halves);
    const base = path.basename(src).replace(/\.[^.]+$/, '');
    const tag = path.basename(path.dirname(src)).replace(/[^\w一-龥-]/g, '');
    const name = `${tag}__${base}.jpg`;
    fs.writeFileSync(path.join(outDir, name), Buffer.from(out.full, 'base64'));
    let extra = '';
    if (halves) {
      for (const k of ['L', 'R']) { fs.writeFileSync(path.join(outDir, `${tag}__${base}_${k}.jpg`), Buffer.from(out[k], 'base64')); }
      extra = '  + L/R halves';
    }
    console.log(`ok  ${f}  ->  ${name}  ${out.w}x${out.h} (from ${out.srcW}x${out.srcH})${extra}`);
  }
} catch (e) {
  failed = true;
  console.error('review_prep failed: ' + (e.stack || e.message));
} finally {
  await browser.close();
}
process.exit(failed ? 1 : 0);
