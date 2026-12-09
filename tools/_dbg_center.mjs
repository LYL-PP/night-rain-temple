// temporary: run the bot duel with ?center=1 and report where the fight actually happens
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';

const here = path.dirname(fileURLToPath(import.meta.url));
const argv = process.argv.slice(2);
const opt = (k, d) => { const i = argv.indexOf('--' + k); return i >= 0 ? argv[i + 1] : d; };
const port = Number(opt('port', 8796));
const seed = opt('seed', '3');
const extra = opt('query', 'center=1');
const chrome = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const srv = spawn(process.execPath, [path.join(here, 'serve.mjs'), String(port)], { stdio: ['ignore', 'pipe', 'inherit'] });
await new Promise((res) => srv.stdout.on('data', (d) => { if (String(d).includes('http://')) res(); }));
const browser = await puppeteer.launch({ executablePath: chrome, headless: 'new', args: ['--use-gl=angle', '--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--enable-webgl', '--window-size=640,360'], defaultViewport: { width: 640, height: 360 }, protocolTimeout: 900000 });
try {
  const page = await browser.newPage();
  await page.goto(`http://127.0.0.1:${port}/?bot=1&manual=1&scale=0.3&seed=${seed}&${extra}`, { waitUntil: 'load', timeout: 300000 });
  await page.waitForFunction('window.__shotReady === true || window.__fatal', { timeout: 300000, polling: 250 });
  await page.evaluate(() => { const D = window.__dbg; D.sim(4.0); D.press('Enter'); D.sim(1 / 60); D.release('Enter'); });
  let info = null, maxR = 0, sumR = 0, n = 0;
  for (let t = 0; t < 90; t += 1) {
    const r = await page.evaluate(() => {
      const D = window.__dbg, g = D.game, i = D.bot(1);
      return { i, p: [g.player.pos.x, g.player.pos.z], b: [g.boss.pos.x, g.boss.pos.z], cam: [g.cam.pos.x, g.cam.pos.z], boom: g.cam.curDist, dist: g.cam.dist };
    });
    info = r.i;
    const px = r.p[0], pz = r.p[1];
    const rr = Math.hypot(px - 0, pz - 7.0);
    if (info.state === 'fight') { maxR = Math.max(maxR, rr); sumR += rr; n++; }
    console.log(`t=${String(info.time).padStart(6)} ${info.state.padEnd(8)} ${info.p.padEnd(14)} | ${info.b.padEnd(14)} hero(${px.toFixed(1)},${pz.toFixed(1)}) boss(${r.b[0].toFixed(1)},${r.b[1].toFixed(1)}) cam(${r.cam[0].toFixed(1)},${r.cam[1].toFixed(1)}) boom ${r.boom.toFixed(2)}/${r.dist.toFixed(2)}`);
    if (info.state === 'victory' || info.state === 'dead') break;
  }
  console.log(`hero distance from home (0,7.0) while fighting: mean ${(sumR / Math.max(1, n)).toFixed(2)} m, max ${maxR.toFixed(2)} m`);
} finally { await browser.close(); srv.kill(); }
