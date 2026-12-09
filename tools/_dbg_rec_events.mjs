// temporary: replay the capture pipeline (frame-stepped, rendered, no encode) to recover the event counters of the
// recorded run — tools/record.mjs printed them to a log that was lost to output buffering
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';

const here = path.dirname(fileURLToPath(import.meta.url));
const argv = process.argv.slice(2);
const opt = (k, d) => { const i = argv.indexOf('--' + k); return i >= 0 ? argv[i + 1] : d; };
const port = Number(opt('port', 8795));
const fps = 30, seconds = Number(opt('seconds', 78)), W = 1280, H = 720;
const chrome = 'C:/Program Files/Google/Chrome/Application/chrome.exe';

function installCounters() {
  const g = window.__dbg.game, T = window.__t = { weapon: {}, atk: {}, shadow: 0, dash: 0, heal: 0, counter: 0, parry: 0, perfect: 0, block: 0, break: 0, hit: 0, kill: 0, stagger: 0, execute: 0, playerDead: 0, bossDead: 0, hitsOnBoss: 0, shadowHits: 0 };
  const wrap = (name, fn) => { const o = g[name].bind(g); g[name] = (...a) => { fn(...a); return o(...a); }; };
  wrap('onWeapon', (id) => { T.weapon[id] = (T.weapon[id] || 0) + 1; });
  wrap('onShadow', (on) => { if (on) T.shadow++; });
  wrap('onShadowDash', () => { T.dash++; });
  wrap('onHeal', () => { T.heal++; });
  wrap('onCounter', () => { T.counter++; });
  wrap('onBossHit', (res) => { if (T[res] !== undefined) T[res]++; });
  wrap('onBossStaggered', () => { T.stagger++; });
  wrap('executeHit', () => { T.execute++; });
  wrap('onPlayerDead', () => { T.playerDead++; T.endAt = +g.time.toFixed(2); });
  wrap('onBossDead', () => { T.bossDead++; T.endAt = +g.time.toFixed(2); });
  wrap('beginFight', () => { T.fightAt = +g.time.toFixed(2); });
  wrap('playerHitBoss', (d, po, heavy, stop, sha, counter, dash) => { T.hitsOnBoss++; if (g.player.shadow || dash) T.shadowHits++; });
  T.ult = {}; T.air = {}; T.plunge = 0; T.grab = 0; T.grabThrow = 0; T.phase2 = 0; T.wave = 0; T.dive = 0; T.distort = 0;
  wrap('onUltStart', (w) => { T.ult[w] = (T.ult[w] || 0) + 1; });
  wrap('onAirStart', (k) => { T.air[k] = (T.air[k] || 0) + 1; });
  wrap('onLand', (plunge) => { if (plunge) T.plunge++; });
  wrap('onGrabStart', () => { T.grab++; });
  wrap('onGrabThrow', () => { T.grabThrow++; });
  wrap('onBossPhase2', () => { T.phase2++; });
  wrap('onBossWave', () => { T.wave++; });
  wrap('onBossDive', () => { T.dive++; });
  wrap('distort', () => { T.distort++; });
  const sa = g.boss.startAttack.bind(g.boss);
  g.boss.startAttack = (name) => { T.atk[name] = (T.atk[name] || 0) + 1; return sa(name); };
}

const srv = spawn(process.execPath, [path.join(here, 'serve.mjs'), String(port)], { stdio: ['ignore', 'pipe', 'inherit'] });
await new Promise((res) => srv.stdout.on('data', (d) => { if (String(d).includes('http://')) res(); }));
const browser = await puppeteer.launch({
  executablePath: chrome, headless: 'new',
  args: ['--use-gl=angle', '--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--disable-gpu-vsync', '--enable-webgl',
    '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--autoplay-policy=no-user-gesture-required',
    `--window-size=${W},${H}`, '--hide-scrollbars', '--mute-audio'],
  defaultViewport: { width: W, height: H, deviceScaleFactor: 1 }, protocolTimeout: 30 * 60 * 1000,
});
try {
  const page = await browser.newPage();
  await page.goto(`http://127.0.0.1:${port}/?manual=1&bot=1&scale=1&seed=3&center=1`, { waitUntil: 'load', timeout: 300000 });
  await page.waitForFunction('window.__shotReady === true || window.__fatal', { timeout: 300000, polling: 250 });
  await page.evaluate(installCounters);
  await page.evaluate(() => { const g = window.__dbg.game; g.audio.log = []; });
  const total = Math.round(fps * seconds), pressAt = Math.round(4 * fps);
  let stopAt = total;
  for (let i = 0; i < total; i++) {
    if (i === pressAt) await page.evaluate(() => window.__dbg.press('Enter'));
    await page.evaluate(() => window.__dbg.frame(2, 1 / 60));
    if (i === pressAt + 1) await page.evaluate(() => window.__dbg.release('Enter'));
    if (i % 60 === 59) {
      const info = await page.evaluate('window.__dbg.info()');
      console.log(`frame ${i + 1}/${total}  ${info.state} t=${info.time}  ${info.p} | ${info.b}`);
      if ((info.state === 'victory' || info.state === 'dead') && stopAt === total) stopAt = Math.min(total, i + 1 + fps * 7);
    }
    if (i + 1 >= stopAt) break;
  }
  console.log('events: ' + JSON.stringify(await page.evaluate('window.__t')));
  console.log('audio calls: ' + await page.evaluate('window.__dbg.game.audio.log.length'));
} finally { await browser.close(); srv.kill(); }
