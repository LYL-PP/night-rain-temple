// Frame-rate probe: plays the level with the bot in a real requestAnimationFrame loop at a real resolution and
// reports fps / internal render size, so the "性能与稳定" score can be based on a measurement instead of a guess.
//   node tools/perf.mjs [--size 1920x1080] [--seconds 30] [--query "scale=1"] [--port 8793]
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';

const here = path.dirname(fileURLToPath(import.meta.url));
const argv = process.argv.slice(2);
const opt = (k, d) => { const i = argv.indexOf('--' + k); return i >= 0 ? argv[i + 1] : d; };
const port = Number(opt('port', 8793));
const [W, H] = opt('size', '1920x1080').split('x').map(Number);
const seconds = Number(opt('seconds', 30));
const query = opt('query', '');

const chrome = [
  process.env.CHROME_PATH,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
].find((p) => p && fs.existsSync(p));
if (!chrome) { console.error('No Chrome/Edge found; set CHROME_PATH'); process.exit(2); }

const srv = spawn(process.execPath, [path.join(here, 'serve.mjs'), String(port)], { stdio: ['ignore', 'pipe', 'inherit'] });
await new Promise((res, rej) => {
  srv.stdout.on('data', (d) => { if (String(d).includes('http://')) res(); });
  srv.on('exit', (c) => rej(new Error('server exited ' + c)));
  setTimeout(() => rej(new Error('server start timeout')), 8000);
});

// vsync left ON: we want the rate a player would actually see, not an uncapped one
const browser = await puppeteer.launch({
  executablePath: chrome, headless: 'new',
  args: ['--use-gl=angle', '--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--enable-webgl', '--mute-audio',
    '--disable-background-timer-throttling', '--disable-renderer-backgrounding', `--window-size=${W},${H}`, '--hide-scrollbars'],
  defaultViewport: { width: W, height: H, deviceScaleFactor: 1 },
  protocolTimeout: 10 * 60 * 1000,
});

let failed = false;
try {
  const page = await browser.newPage();
  const logs = [];
  page.on('console', (m) => { if (m.type() === 'error') logs.push('[error] ' + m.text()); });
  page.on('pageerror', (e) => logs.push('[pageerror] ' + (e.stack || e.message)));
  page.on('response', (r) => { if (r.status() >= 400) logs.push(`[http ${r.status()}] ${r.url()}`); });

  await page.goto(`http://127.0.0.1:${port}/?bot=1${query ? '&' + query : ''}`, { waitUntil: 'load', timeout: 300000 });
  // (no ?manual here: the page runs its own rAF loop, so __shotReady is never set — wait for the debug handle instead)
  await page.waitForFunction('window.__fatal || (window.__dbg && window.__dbg.game)', { timeout: 300000, polling: 250 });
  const fatal = await page.evaluate('window.__fatal || null');
  if (fatal) throw new Error('page fatal: ' + fatal);

  const gpu = await page.evaluate(() => {
    const gl = window.__dbg.renderer.r.getContext();
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    return ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : 'unknown';
  });
  console.log(`viewport ${W}x${H}  query "${query}"  gpu: ${gpu}`);

  // count presented frames, and start the game (the title screen waits for Enter)
  await new Promise((r) => setTimeout(r, 1500));
  await page.evaluate(() => {
    window.__fc = 0; window.__ft = performance.now();
    const loop = () => { window.__fc++; requestAnimationFrame(loop); };
    requestAnimationFrame(loop);
    window.__dbg.press('Enter');
  });

  const rows = [];
  let prev = await page.evaluate('({ n: window.__fc, t: performance.now() })');
  for (let s = 0; s < seconds; s += 5) {
    await new Promise((r) => setTimeout(r, 5000));
    const cur = await page.evaluate('({ n: window.__fc, t: performance.now(), i: window.__dbg.info(), st: window.__dbg.game.state })');
    const fps = (cur.n - prev.n) / ((cur.t - prev.t) / 1000);
    prev = cur;
    rows.push({ fps: +fps.toFixed(1), w: cur.i.w, h: cur.i.h, scale: cur.i.scale, calls: cur.i.calls, tris: cur.i.tris, state: cur.st });
    console.log(`  +${String(s + 5).padStart(2)}s  ${fps.toFixed(1).padStart(5)} fps  internal ${cur.i.w}x${cur.i.h} (scale ${cur.i.scale})  calls ${cur.i.calls}  tris ${cur.i.tris}  ${cur.st}`);
  }
  const f = rows.map((r) => r.fps);
  console.log(`fps min ${Math.min(...f)}  max ${Math.max(...f)}  mean ${(f.reduce((a, b) => a + b, 0) / f.length).toFixed(1)}  internal ${rows[rows.length - 1].w}x${rows[rows.length - 1].h}`);
  for (const l of logs.slice(0, 20)) console.log('      ' + l);
  if (logs.length) failed = true;
} catch (e) {
  failed = true;
  console.error('perf failed: ' + (e.stack || e.message));
} finally {
  await browser.close();
  srv.kill();
}
process.exit(failed ? 1 : 0);
