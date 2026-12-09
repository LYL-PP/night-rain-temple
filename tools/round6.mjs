// Round-6 mechanic checks (headless, no rendering): aerial moves, the three ultimates, the boss's aerial dive,
// two-handed grab, travelling blade of force, phase-2 ring, cooldown-driven attack choice, phase transition,
// spatial distortion / slow motion and the audio events that go with them.
//   node tools/round6.mjs [--port 8798]
// The checks themselves live in tools/round6_checks.mjs, which tools/smoke.mjs runs as well.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';
import { round6Scripted } from './round6_checks.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const argv = process.argv.slice(2);
const opt = (k, d) => { const i = argv.indexOf('--' + k); return i >= 0 ? argv[i + 1] : d; };
const port = Number(opt('port', 8798));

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

const browser = await puppeteer.launch({
  executablePath: chrome, headless: 'new',
  args: ['--use-gl=angle', '--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--enable-webgl', '--mute-audio'],
  defaultViewport: { width: 640, height: 360, deviceScaleFactor: 1 },
  protocolTimeout: 20 * 60 * 1000,
});

let failed = false;
const logs = [];
try {
  const page = await browser.newPage();
  page.on('console', (m) => { if (m.type() === 'error') logs.push('[error] ' + m.text()); });
  page.on('pageerror', (e) => logs.push('[pageerror] ' + (e.stack || e.message)));
  await page.goto(`http://127.0.0.1:${port}/?state=fight&manual=1&scale=0.3`, { waitUntil: 'load', timeout: 300000 });
  await page.waitForFunction('window.__shotReady === true || window.__fatal', { timeout: 300000, polling: 250 });
  const fatal = await page.evaluate('window.__fatal || null');
  if (fatal) throw new Error('page fatal: ' + fatal);
  const res = await page.evaluate(round6Scripted);
  console.log('--- round-6 mechanic checks');
  for (const c of res) { console.log(`${c.ok ? 'PASS' : 'FAIL'}  ${c.name}  (${c.detail})`); if (!c.ok) failed = true; }
  for (const l of logs.splice(0, 20)) console.log('      ' + l);
  await page.close();
} catch (e) {
  failed = true;
  console.error('round6 failed: ' + (e.stack || e.message));
} finally {
  await browser.close();
  srv.kill();
}
process.exit(failed ? 1 : 0);
