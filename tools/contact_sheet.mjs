// Dev helper: render a labelled contact sheet of Poly Haven thumbnails so texture choices can be made by eye.
//   node tools/contact_sheet.mjs out.png id1,id2,...
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const [out, list] = process.argv.slice(2);
const ids = (list || '').split(',').map((s) => s.trim()).filter(Boolean);
const chrome = [
  process.env.CHROME_PATH,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
].find((p) => p && fs.existsSync(p));
const cols = Number(process.env.COLS || 6), size = Number(process.env.TILE || 220);
const html = `<!doctype html><meta charset="utf-8"><style>
body{margin:0;background:#222;color:#eee;font:12px/1.2 sans-serif}
.g{display:grid;grid-template-columns:repeat(${cols},${size}px);gap:6px;padding:6px}
.c{width:${size}px} .c img{width:${size}px;height:${size}px;object-fit:cover;display:block;background:#000}
.c div{padding:2px 2px 4px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
</style><div class="g">${ids.map((id) => `<div class="c"><img data-id="${id}" src="https://cdn.polyhaven.com/asset_img/thumbs/${id}.png?width=${size}&height=${size}" onerror="this.onerror=null;this.src='https://cdn.polyhaven.com/asset_img/primary/${id}.png?height=${size}'"><div>${id}</div></div>`).join('')}</div>`;
const browser = await puppeteer.launch({ executablePath: chrome, headless: 'new', args: ['--hide-scrollbars'] });
const page = await browser.newPage();
await page.setViewport({ width: cols * (size + 6) + 6, height: 800 });
await page.setContent(html, { waitUntil: 'load' });
await page.waitForFunction('Array.from(document.images).every((i) => i.complete)', { timeout: 60000 }).catch(() => {});
const bad = await page.evaluate(() => Array.from(document.images).filter((i) => !i.naturalWidth).map((i) => i.dataset.id));
await page.screenshot({ path: path.resolve(root, out), fullPage: true });
await browser.close();
console.log('wrote ' + out + (bad.length ? '  (no thumbnail: ' + bad.join(', ') + ')' : ''));
