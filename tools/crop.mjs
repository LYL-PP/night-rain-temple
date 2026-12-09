// Crop (and optionally upscale) a region of a PNG, for looking at detail at full resolution.
//   node tools/crop.mjs --in shots/r3/boss.png --out shots/diag/boss_crop.png --x 560 --y 380 --w 520 --h 460 [--scale 2]
import fs from 'node:fs';
import path from 'node:path';
import puppeteer from 'puppeteer-core';

const argv = process.argv.slice(2);
const opt = (k, d) => { const i = argv.indexOf('--' + k); return i >= 0 ? argv[i + 1] : d; };
const inp = path.resolve(opt('in', '')), out = path.resolve(opt('out', 'shots/diag/crop.png'));
const x = Number(opt('x', 0)), y = Number(opt('y', 0)), w = Number(opt('w', 400)), h = Number(opt('h', 300)), scale = Number(opt('scale', 2));
if (!fs.existsSync(inp)) { console.error('no input', inp); process.exit(2); }
const chrome = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find((p) => fs.existsSync(p));
const b64 = fs.readFileSync(inp).toString('base64');
const browser = await puppeteer.launch({ executablePath: chrome, headless: 'new', args: ['--no-sandbox'], defaultViewport: { width: Math.round(w * scale), height: Math.round(h * scale) } });
const page = await browser.newPage();
await page.setContent(`<body style="margin:0;background:#000;overflow:hidden"><canvas id="c" width="${Math.round(w * scale)}" height="${Math.round(h * scale)}"></canvas></body>`);
await page.evaluate(async (b64, x, y, w, h, s) => {
  const img = new Image(); img.src = 'data:image/png;base64,' + b64; await img.decode();
  const c = document.getElementById('c').getContext('2d');
  c.imageSmoothingEnabled = true; c.imageSmoothingQuality = 'high';
  c.drawImage(img, x, y, w, h, 0, 0, w * s, h * s);
}, b64, x, y, w, h, scale);
await page.screenshot({ path: out, type: 'png' });
await browser.close();
console.log('ok', out);
