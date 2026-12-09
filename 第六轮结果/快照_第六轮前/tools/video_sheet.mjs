// Contact sheets from a recorded video (no ffmpeg): plays the WebM in headless Chrome, seeks to evenly spaced times
// and draws the frames into labelled sheets, so the capture can be reviewed as stills.
//   node tools/video_sheet.mjs [--video 第一轮结果/游玩视频.webm] [--out 第一轮结果/视频抽帧] [--every 2.5]
//                              [--cols 4] [--rows 4] [--thumb 400x225] [--start 0] [--end <seconds>]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const argv = process.argv.slice(2);
const opt = (k, d) => { const i = argv.indexOf('--' + k); return i >= 0 ? argv[i + 1] : d; };

const video = path.resolve(root, opt('video', path.join('第一轮结果', '游玩视频.webm')));
const outDir = path.resolve(root, opt('out', path.join('第一轮结果', '视频抽帧')));
const every = Number(opt('every', 2.5));
const cols = Number(opt('cols', 4)), rows = Number(opt('rows', 4));
const [TW, TH] = opt('thumb', '400x225').split('x').map(Number);
const start = Number(opt('start', 0)), endOpt = opt('end', null);

const chrome = [
  process.env.CHROME_PATH,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
].find((p) => p && fs.existsSync(p));
if (!chrome) { console.error('No Chrome/Edge found; set CHROME_PATH'); process.exit(2); }
if (!fs.existsSync(video)) { console.error('video not found: ' + video); process.exit(2); }

fs.mkdirSync(outDir, { recursive: true });
const browser = await puppeteer.launch({ executablePath: chrome, headless: 'new', args: ['--autoplay-policy=no-user-gesture-required', '--mute-audio'], protocolTimeout: 10 * 60 * 1000 });
let failed = false;
try {
  const page = await browser.newPage();
  await page.setContent('<!doctype html><html><body style="margin:0;background:#000"></body></html>');
  const b64 = fs.readFileSync(video).toString('base64');
  const meta = await page.evaluate(async (b64) => {
    const bin = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    const v = document.createElement('video');
    v.muted = true; v.preload = 'auto';
    v.src = URL.createObjectURL(new Blob([bin], { type: 'video/webm' }));
    document.body.appendChild(v);
    await new Promise((res, rej) => {
      const to = setTimeout(() => rej(new Error('video did not load in 120 s (readyState ' + v.readyState + ')')), 120000);
      v.onloadeddata = () => { clearTimeout(to); res(); };
      v.onerror = () => { clearTimeout(to); rej(new Error('video error ' + (v.error && v.error.message))); };
    });
    window.__v = v;
    return { duration: v.duration, w: v.videoWidth, h: v.videoHeight };
  }, b64);
  console.log(`${path.relative(root, video)}: ${meta.w}x${meta.h}, ${meta.duration.toFixed(2)} s, ${(fs.statSync(video).size / 1048576).toFixed(1)} MB`);
  const end = endOpt !== null ? Math.min(Number(endOpt), meta.duration - 0.05) : meta.duration - 0.05;
  const times = [];
  for (let t = start; t <= end + 1e-6; t += every) times.push(+t.toFixed(3));
  const per = cols * rows;
  const sheets = [];
  for (let s = 0; s * per < times.length; s++) {
    const part = times.slice(s * per, (s + 1) * per);
    const png = await page.evaluate(async (part, cols, rows, TW, TH) => {
      const v = window.__v;
      const c = document.createElement('canvas');
      c.width = cols * TW; c.height = rows * TH;
      const g = c.getContext('2d');
      g.fillStyle = '#000'; g.fillRect(0, 0, c.width, c.height);
      g.font = '14px monospace'; g.textBaseline = 'top';
      // seeking to where we already are fires no 'seeked' event, so skip it and never wait forever
      const seek = async (t) => {
        if (Math.abs(v.currentTime - t) < 0.02) return;
        await new Promise((res) => { const to = setTimeout(res, 8000); v.onseeked = () => { clearTimeout(to); res(); }; v.currentTime = t; });
      };
      for (let i = 0; i < part.length; i++) {
        await seek(part[i]);
        await new Promise((res) => setTimeout(res, 120));
        const x = (i % cols) * TW, y = Math.floor(i / cols) * TH;
        g.drawImage(v, x, y, TW, TH);
        g.fillStyle = 'rgba(0,0,0,0.6)'; g.fillRect(x, y, 62, 18);
        g.fillStyle = '#fff'; g.fillText(part[i].toFixed(1) + 's', x + 4, y + 2);
      }
      return c.toDataURL('image/png').split(',')[1];
    }, part, cols, rows, TW, TH);
    const file = path.join(outDir, `sheet_${String(s + 1).padStart(2, '0')}.png`);
    fs.writeFileSync(file, Buffer.from(png, 'base64'));
    sheets.push(path.relative(root, file));
  }
  console.log(`wrote ${sheets.length} sheet(s): ${sheets.join(', ')}`);
} catch (e) {
  failed = true;
  console.error('video_sheet failed: ' + (e.stack || e.message));
} finally {
  await browser.close();
}
process.exit(failed ? 1 : 0);
