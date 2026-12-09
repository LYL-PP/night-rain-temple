// Temporary diagnostic: load the page, wait, and evaluate a JS expression in it.
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const port = 8791;
const js = process.argv[2];
const query = process.argv[3] || 'shot=gate';
const srv = spawn(process.execPath, [path.join(here, 'serve.mjs'), String(port)], { stdio: ['ignore', 'pipe', 'inherit'] });
await new Promise((res) => { srv.stdout.on('data', (d) => { if (String(d).includes('http://')) res(); }); });
const browser = await puppeteer.launch({
  executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: 'new',
  args: ['--use-gl=angle', '--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--window-size=800,450', '--mute-audio'],
  defaultViewport: { width: 800, height: 450, deviceScaleFactor: 1 },
});
try {
  const page = await browser.newPage();
  page.on('console', (m) => { if (m.type() === 'error') console.log('[console.error]', m.text().slice(0, 300)); });
  await page.goto(`http://127.0.0.1:${port}/?${query}`, { waitUntil: 'load', timeout: 120000 });
  await new Promise((r) => setTimeout(r, Number(process.argv[4] || 6000)));
  const out = await page.evaluate(`(async () => { ${js} })()`);
  console.log(typeof out === 'string' ? out : JSON.stringify(out, null, 1));
} finally { await browser.close(); srv.kill(); }
