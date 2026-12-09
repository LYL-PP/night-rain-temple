// temporary: dump the courtyard colliders so the recording bot knows where the open middle is
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';

const here = path.dirname(fileURLToPath(import.meta.url));
const port = 8797;
const chrome = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find((p) => process.env.CHROME_PATH === p || p);
const srv = spawn(process.execPath, [path.join(here, 'serve.mjs'), String(port)], { stdio: ['ignore', 'pipe', 'inherit'] });
await new Promise((res) => srv.stdout.on('data', (d) => { if (String(d).includes('http://')) res(); }));
const browser = await puppeteer.launch({ executablePath: chrome, headless: 'new', args: ['--use-gl=angle', '--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--enable-webgl', '--window-size=640,360'], defaultViewport: { width: 640, height: 360 }, protocolTimeout: 600000 });
try {
  const page = await browser.newPage();
  await page.goto(`http://127.0.0.1:${port}/?manual=1&bot=1&scale=0.3`, { waitUntil: 'load', timeout: 300000 });
  await page.waitForFunction('window.__shotReady === true || window.__fatal', { timeout: 300000, polling: 250 });
  const r = await page.evaluate(() => {
    const L = window.__dbg.level;
    const f = (v) => +v.toFixed(2);
    return {
      boxes: L.boxes.map((b) => ({ x0: f(b.x0), x1: f(b.x1), z0: f(b.z0), z1: f(b.z1), top: b.top })),
      circles: L.circles.map((c) => ({ x: f(c.x), z: f(c.z), r: c.r, top: c.top })),
      camWalls: window.__dbg.game.cam.walls.length,
      spawn: L.spawn,
    };
  });
  console.log(JSON.stringify(r, null, 1));
} finally { await browser.close(); srv.kill(); }
