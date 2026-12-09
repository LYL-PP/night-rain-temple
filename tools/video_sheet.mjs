// Contact sheets (and single stills) from a recorded video, without ffmpeg: the file is served over a local
// HTTP server with Range support, headless Chrome seeks to the requested times and draws the frames.
//   node tools/video_sheet.mjs [--video 第一轮结果/游玩视频.webm] [--out 第一轮结果/视频抽帧] [--every 2.5]
//                              [--cols 4] [--rows 4] [--thumb 400x225] [--start 0] [--end <seconds>]
//                              [--stills 12.5,30.2] [--stillWidth 1280] [--stillQuality 0.9]
// --stills writes one full-size frame per listed time (seconds) as still_<time>.jpg instead of the sheets.
// The video may live anywhere on disk; it is only read, never executed.
import fs from 'node:fs';
import http from 'node:http';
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
const stills = opt('stills', null);
const stillWidth = Number(opt('stillWidth', 1280)), stillQuality = Number(opt('stillQuality', 0.9));

const chrome = [
  process.env.CHROME_PATH,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
].find((p) => p && fs.existsSync(p));
if (!chrome) { console.error('No Chrome/Edge found; set CHROME_PATH'); process.exit(2); }
if (!fs.existsSync(video)) { console.error('video not found: ' + video); process.exit(2); }

const MIME = { '.webm': 'video/webm', '.mp4': 'video/mp4', '.m4v': 'video/mp4', '.mov': 'video/mp4', '.mkv': 'video/x-matroska' };
const mime = MIME[path.extname(video).toLowerCase()] || 'video/webm';
const size = fs.statSync(video).size;

// the page and the video come from the same origin, so the frames can be drawn into a canvas and read back
const srv = http.createServer((req, res) => {
  const url = (req.url || '/').split('?')[0];
  if (url === '/v') {
    const m = /bytes=(\d*)-(\d*)/.exec(req.headers.range || '');
    if (m) {
      const s = m[1] ? parseInt(m[1], 10) : 0, e = m[2] ? Math.min(parseInt(m[2], 10), size - 1) : size - 1;
      res.writeHead(206, { 'Content-Type': mime, 'Content-Range': `bytes ${s}-${e}/${size}`, 'Accept-Ranges': 'bytes', 'Content-Length': e - s + 1 });
      fs.createReadStream(video, { start: s, end: e }).pipe(res);
    } else {
      res.writeHead(200, { 'Content-Type': mime, 'Accept-Ranges': 'bytes', 'Content-Length': size });
      fs.createReadStream(video).pipe(res);
    }
    return;
  }
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
  res.end('<!doctype html><html><body style="margin:0;background:#000"></body></html>');
});

fs.mkdirSync(outDir, { recursive: true });
await new Promise((r) => srv.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${srv.address().port}`;
const browser = await puppeteer.launch({ executablePath: chrome, headless: 'new', args: ['--autoplay-policy=no-user-gesture-required', '--mute-audio'], protocolTimeout: 20 * 60 * 1000 });
let failed = false;
try {
  const page = await browser.newPage();
  await page.goto(base + '/', { waitUntil: 'load' });
  const meta = await page.evaluate(async (src) => {
    const v = document.createElement('video');
    v.muted = true; v.preload = 'auto'; v.src = src;
    document.body.appendChild(v);
    await new Promise((res, rej) => {
      const to = setTimeout(() => rej(new Error('video did not load in 180 s (readyState ' + v.readyState + ')')), 180000);
      v.onloadeddata = () => { clearTimeout(to); res(); };
      v.onerror = () => { clearTimeout(to); rej(new Error('video error ' + (v.error && v.error.message))); };
    });
    window.__v = v;
    return { duration: v.duration, w: v.videoWidth, h: v.videoHeight };
  }, base + '/v');
  console.log(`${path.relative(root, video)}: ${meta.w}x${meta.h}, ${meta.duration.toFixed(2)} s, ${(size / 1048576).toFixed(1)} MB`);

  // seeking to where we already are fires no 'seeked' event, so skip it and never wait forever
  const seek = `(t) => { const v = window.__v; if (Math.abs(v.currentTime - t) < 0.02) return Promise.resolve();
    return new Promise((res) => { const to = setTimeout(res, 12000); v.onseeked = () => { clearTimeout(to); res(); }; v.currentTime = t; }); }`;

  if (stills) {
    const times = stills.split(',').map((s) => Number(s.trim())).filter((t) => Number.isFinite(t));
    const written = [];
    for (const t of times) {
      const tt = Math.max(0, Math.min(t, meta.duration - 0.05));
      const b64 = await page.evaluate(`(async () => {
        const seek = ${seek}; const v = window.__v;
        await seek(${tt}); await new Promise((r) => setTimeout(r, 150));
        const k = Math.min(1, ${stillWidth} / v.videoWidth), c = document.createElement('canvas');
        c.width = Math.round(v.videoWidth * k); c.height = Math.round(v.videoHeight * k);
        c.getContext('2d').drawImage(v, 0, 0, c.width, c.height);
        return c.toDataURL('image/jpeg', ${stillQuality}).split(',')[1];
      })()`);
      const file = path.join(outDir, `still_${tt.toFixed(2).padStart(7, '0')}.jpg`);
      fs.writeFileSync(file, Buffer.from(b64, 'base64'));
      written.push(path.relative(root, file));
    }
    console.log(`wrote ${written.length} still(s): ${written.join(', ')}`);
  } else {
    const end = endOpt !== null ? Math.min(Number(endOpt), meta.duration - 0.05) : meta.duration - 0.05;
    const times = [];
    for (let t = start; t <= end + 1e-6; t += every) times.push(+t.toFixed(3));
    const per = cols * rows;
    const sheets = [];
    for (let s = 0; s * per < times.length; s++) {
      const part = times.slice(s * per, (s + 1) * per);
      const png = await page.evaluate(`(async () => {
        const seek = ${seek}; const v = window.__v;
        const cols = ${cols}, rows = ${rows}, TW = ${TW}, TH = ${TH}, part = ${JSON.stringify(part)};
        const c = document.createElement('canvas');
        c.width = cols * TW; c.height = rows * TH;
        const g = c.getContext('2d');
        g.fillStyle = '#000'; g.fillRect(0, 0, c.width, c.height);
        g.font = '14px monospace'; g.textBaseline = 'top';
        for (let i = 0; i < part.length; i++) {
          await seek(part[i]);
          await new Promise((r) => setTimeout(r, 150));
          const x = (i % cols) * TW, y = Math.floor(i / cols) * TH;
          g.drawImage(v, x, y, TW, TH);
          g.fillStyle = 'rgba(0,0,0,0.6)'; g.fillRect(x, y, 62, 18);
          g.fillStyle = '#fff'; g.fillText(part[i].toFixed(1) + 's', x + 4, y + 2);
        }
        return c.toDataURL('image/png').split(',')[1];
      })()`);
      const file = path.join(outDir, `sheet_${String(s + 1).padStart(2, '0')}.png`);
      fs.writeFileSync(file, Buffer.from(png, 'base64'));
      sheets.push(path.relative(root, file));
    }
    console.log(`wrote ${sheets.length} sheet(s): ${sheets.join(', ')}`);
  }
} catch (e) {
  failed = true;
  console.error('video_sheet failed: ' + (e.stack || e.message));
} finally {
  await browser.close();
  srv.close();
}
process.exit(failed ? 1 : 0);
