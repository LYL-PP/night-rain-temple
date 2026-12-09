// temporary: why does the capture bot never launch into the air?
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';

const here = path.dirname(fileURLToPath(import.meta.url));
const port = 8799;
const chrome = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe'].find((p) => fs.existsSync(p));
const srv = spawn(process.execPath, [path.join(here, 'serve.mjs'), String(port)], { stdio: ['ignore', 'pipe', 'inherit'] });
await new Promise((res) => { srv.stdout.on('data', (d) => { if (String(d).includes('http://')) res(); }); });
const browser = await puppeteer.launch({ executablePath: chrome, headless: 'new', args: ['--use-gl=angle', '--use-angle=d3d11', '--enable-gpu', '--mute-audio'], defaultViewport: { width: 480, height: 270, deviceScaleFactor: 1 }, protocolTimeout: 10 * 60 * 1000 });
try {
  const page = await browser.newPage();
  page.on('pageerror', (e) => console.log('[pageerror] ' + e.message));
  await page.goto(`http://127.0.0.1:${port}/?bot=1&manual=1&scale=0.3&seed=7`, { waitUntil: 'load', timeout: 300000 });
  await page.waitForFunction('window.__shotReady === true || window.__fatal', { timeout: 300000, polling: 250 });
  const res = await page.evaluate(() => {
    const D = window.__dbg, g = D.game, p = g.player, b = g.boss;
    D.sim(4.0); D.press('Enter'); D.sim(1 / 60); D.release('Enter');
    const stat = { frames: 0, lastLight: 0, state: 0, combo: 0, shadow: 0, soonish: 0, airAt: 0, cancel: 0, ok: 0, samples: [] };
    for (let i = 0; i < 60 * 45; i++) {
      D.bot(1 / 60);
      if (g.state !== 'fight') continue;
      stat.frames++;
      if (p.state !== 'attack' || p.atkHeavy || p.combo !== p.W.light.length - 1) continue;
      stat.lastLight++;
      const atk = b.state === 'attack' ? b.atk : null, bt = atk ? b.hero.anim.t : 0;
      const hit = atk ? atk.hits.find((h) => bt < h.t1) : null;
      const soon = hit && bt > hit.t0 - 0.12 && Math.hypot(b.pos.x - p.pos.x, b.pos.z - p.pos.z) < hit.range + 0.8;
      if (p.shadow) stat.shadow++;
      if (soon) stat.soonish++;
      if (p.hero.anim.t < p.atk.cancel - 0.05) stat.cancel++;
      if (!p.shadow && !soon && p.hero.anim.t >= p.atk.cancel - 0.05) { stat.ok++; if (stat.samples.length < 8) stat.samples.push({ t: +g.time.toFixed(2), clip: p.atk.clip, combo: p.combo, animT: +p.hero.anim.t.toFixed(2), cancel: p.atk.cancel, weapon: p.weapon, bossState: b.state }); }
    }
    return stat;
  });
  console.log(JSON.stringify(res, null, 1));
} finally { await browser.close(); srv.kill(); }
