// Headless screenshot / smoke-test harness.
//   node tools/shots.mjs --shots gate,hero,lantern,hall,corner [--size 1600x900] [--out shots] [--gpu d3d11|swiftshader]
//   node tools/shots.mjs --shot combat:"__dbg.act('light1')"      (name:js evaluated in the page before the capture)
//   node tools/shots.mjs --query "dbg=1&cam=hall" --name custom  (arbitrary URL query)
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const argv = process.argv.slice(2);
const opt = (k, d) => { const i = argv.indexOf('--' + k); return i >= 0 ? argv[i + 1] : d; };
const flag = (k) => argv.includes('--' + k);

const port = Number(opt('port', 8788));
const [W, H] = opt('size', '1600x900').split('x').map(Number);
const outDir = path.resolve(root, opt('out', 'shots'));
const gpu = opt('gpu', 'd3d11');
const timeout = Number(opt('timeout', 180)) * 1000;
const query = opt('query', '');
const entries = [];
for (const s of (opt('shots', '') || '').split(',').filter(Boolean)) entries.push([s, '']);
for (const s of argv.flatMap((a, i) => (a === '--shot' ? [argv[i + 1]] : []))) {
  const k = s.indexOf(':');
  entries.push(k > 0 ? [s.slice(0, k), s.slice(k + 1)] : [s, '']);
}
if (opt('name', null)) entries.push([opt('name'), opt('eval', '')]);
if (!entries.length) entries.push(['gate', '']);

const chrome = [
  process.env.CHROME_PATH,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
].find((p) => p && fs.existsSync(p));
if (!chrome) { console.error('No Chrome/Edge found; set CHROME_PATH'); process.exit(2); }

fs.mkdirSync(outDir, { recursive: true });
const srv = spawn(process.execPath, [path.join(here, 'serve.mjs'), String(port)], { stdio: ['ignore', 'pipe', 'inherit'] });
await new Promise((res, rej) => {
  srv.stdout.on('data', (d) => { if (String(d).includes('http://')) res(); });
  srv.on('exit', (c) => rej(new Error('server exited ' + c)));
  setTimeout(() => rej(new Error('server start timeout')), 8000);
});

const gpuArgs = gpu === 'swiftshader'
  ? ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist']
  : ['--use-gl=angle', '--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--disable-gpu-vsync'];
const browser = await puppeteer.launch({
  executablePath: chrome, headless: 'new',
  args: [...gpuArgs, '--enable-webgl', '--disable-background-timer-throttling', '--disable-renderer-backgrounding',
    '--autoplay-policy=no-user-gesture-required', `--window-size=${W},${H}`, '--hide-scrollbars', '--mute-audio'],
  defaultViewport: { width: W, height: H, deviceScaleFactor: 1 },
  protocolTimeout: timeout + 60000,
});

let failed = false;
try {
  for (const [name, js] of entries) {
    const page = await browser.newPage();
    const logs = [];
    page.on('console', (m) => { const t = m.text(); if (m.type() === 'error' || m.type() === 'warning' || flag('verbose')) logs.push(`[${m.type()}] ${t}`); });
    page.on('pageerror', (e) => logs.push('[pageerror] ' + (e.stack || e.message)));
    page.on('requestfailed', (r) => logs.push('[requestfailed] ' + r.url()));
    const url = `http://127.0.0.1:${port}/?shot=${encodeURIComponent(name)}${query ? '&' + query : ''}`;
    const t0 = Date.now();
    let ok = true;
    try {
      await page.goto(url, { waitUntil: 'load', timeout });
      await page.waitForFunction('window.__shotReady === true || window.__fatal', { timeout, polling: 250 });
      const fatal = await page.evaluate('window.__fatal || null');
      if (fatal) throw new Error('page fatal: ' + fatal);
      if (js) { await page.evaluate('window.__shotReady = false'); await page.evaluate(`(async () => { ${js} })()`); }
      await page.waitForFunction('window.__shotReady === true', { timeout, polling: 250 });
      const info = await page.evaluate('window.__dbg && window.__dbg.info ? window.__dbg.info() : null');
      const file = path.join(outDir, name.replace(/[^\w.-]/g, '_') + '.png');
      await page.screenshot({ path: file, type: 'png' });
      console.log(`ok   ${name}  ${((Date.now() - t0) / 1000).toFixed(1)}s  ${file}` + (info ? '  ' + JSON.stringify(info) : ''));
    } catch (e) {
      ok = false; failed = true;
      console.log(`FAIL ${name}: ${e.message}`);
      try { await page.screenshot({ path: path.join(outDir, name.replace(/[^\w.-]/g, '_') + '_fail.png') }); } catch {}
    }
    for (const l of logs.slice(0, 40)) console.log('     ' + l);
    await page.close();
    if (!ok && flag('stop-on-fail')) break;
  }
} finally {
  await browser.close();
  srv.kill();
}
process.exit(failed ? 1 : 0);
