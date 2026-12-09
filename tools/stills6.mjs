// Round-6 verification stills: drives the real game into each new moment and saves a rendered frame.
//   node tools/stills6.mjs [--out 第六轮结果/截图] [--size 1280x720] [--only ult_jian,grab_hold] [--port 8793]
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const argv = process.argv.slice(2);
const opt = (k, d) => { const i = argv.indexOf('--' + k); return i >= 0 ? argv[i + 1] : d; };
const port = Number(opt('port', 8793));
const [W, H] = opt('size', '1280x720').split('x').map(Number);
const outDir = path.resolve(root, opt('out', path.join('第六轮结果', '截图')));
const only = (opt('only', '') || '').split(',').filter(Boolean);

const chrome = [
  process.env.CHROME_PATH,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
].find((p) => p && fs.existsSync(p));
if (!chrome) { console.error('No Chrome/Edge found; set CHROME_PATH'); process.exit(2); }

const PAGE_HELPERS = `(() => {
  const D = window.__dbg, g = D.game, p = g.player, b = g.boss, inp = D.input;
  const drive = (sec, fn) => { const n = Math.max(1, Math.round(sec * 60)); for (let i = 0; i < n; i++) { if (fn) fn(i); D.sim(1 / 60); } };
  const until = (fn, max = 3) => { let t = 0; while (!fn() && t < max) { D.sim(1 / 60); t += 1 / 60; } return t; };
  // A patch of open courtyard for the duel: the whole strip from the boss (3.4 m ahead) to the camera (4.8 m behind)
  // must be free of colliders, so the stills are not shot through the incense burner on the centre line.
  const L = g.level;
  const clear = (x, z, ahead) => {
    if (Math.abs(L.heightAt(x, z)) > 0.01) return false;
    for (const o of [-0.9, 0, 0.9]) for (let s = -ahead; s <= 4.8; s += 0.3) if (L.blocked(x + o, z + s, x + o + 0.01, z + s + 0.01)) return false;
    return true;
  };
  const SPOT = { x: 0, z: 5 };
  for (const ahead of [8.2, 6.2, 3.6]) {          // the widest lane the courtyard allows; the boss stands a few metres ahead
    let best = -1e9;
    for (let x = -8; x <= 8; x += 0.5) for (let z = -3; z <= 11; z += 0.5) {
      if (!clear(x, z, ahead)) continue;
      const sc = -Math.abs(x) * 0.6 - Math.abs(z - 5.5) * 0.4;
      if (sc > best) { best = sc; SPOT.x = x; SPOT.z = z; }
    }
    if (best > -1e8) break;
  }
  const reset = (gap = 3.0) => {
    p.reset(); b.reset(); b.state = 'pose'; b.active = true;
    p.pos.set(SPOT.x, 0, SPOT.z); b.pos.set(SPOT.x, 0, SPOT.z - gap);
    p.pos.y = g.level.heightAt(p.pos.x, p.pos.z); b.pos.y = g.level.heightAt(b.pos.x, b.pos.z);
    p.yaw = Math.PI; b.yaw = 0; p.locked = true;
    g.state = 'fight'; g.paused = false; g.slowT = 0; g.slowCur = 1; g.hitstop = 0; g.time = 0;
    g.dist.length = 0; g.radial = 0; g.cine = null; g.cam.clearShot(0.01); g.hud.setLetterbox(false);
    g.envSurge(0); g.envAsh(0);
    g.ink = 0; g.burst = 0; g.caKick = 0; g.cineGrade = 0; g.heat = 0;      // round 6b screen grades
    g.hud.el.toast.classList.remove('show'); g.hud.el.toast.textContent = '';   // a toast from the previous still would linger
    g.hud.setSubtitle('', '');
    inp.down.clear(); inp.pressed.clear();
    g.fx.arcs.items.length = 0; g.fx.stars.items.length = 0;
    D.sim(1.4);                                   // let the camera settle on the new spot before the moment is staged
  };
  const hit = (o = {}) => { const r = p.takeHit(Object.assign({ dmg: 20, dx: 0, dz: 1 }, o)); g.onBossHit(r, o); return r; };
  // the HUD fades and the letterbox slides in on CSS transitions: D.sim() does not advance them, so a still taken
  // right after a state change would show the old interface
  // Keyframe animations (toasts, pulses) are left where the game put them unless a time is given: finishing them
  // would hide a toast that is still on screen.
  const settle = (ms = 1500, animMs = null) => { void document.body.offsetHeight; for (const a of document.getAnimations()) {
    const isTr = typeof CSSTransition !== 'undefined' && a instanceof CSSTransition;
    if (!isTr && animMs === null) continue;
    if (a.playState === 'running') a.pause();
    const end = a.effect ? a.effect.getComputedTiming().endTime : null, t = isTr ? (Number(a.currentTime) || 0) + ms : animMs;
    if (end !== null && Number.isFinite(end) && t >= end) a.finish(); else a.currentTime = t;
  } };
  const hgt = (q) => q.pos.y - g.level.heightAt(q.pos.x, q.pos.z);
  const chainToLast = () => { p.startLight(0); drive(0.7); p.startLight(1); drive(0.7); p.startLight(2); until(() => p.hero.anim.t >= p.atk.cancel + 0.01); };
  const t0 = (a) => (a.hits ? a.hits[0].t0 : a.t0);
  const S = {
    hud_ult_ready() { reset(4.0); p.ult = 100; drive(0.4); return '绝技槽满，HUD 点亮'; },
    ult_jian() { reset(4.0); p.ult = 100; inp.pressed.add('KeyO'); until(() => p.state === 'ult' && p.hero.anim.t >= 0.71, 2.5); return '一线天: 贯穿突进 + 慢动作 + 空间扭曲'; },
    ult_twin() { reset(2.6); p.setWeapon('twin', true); p.ult = 100; inp.pressed.add('KeyO'); until(() => p.state === 'ult' && p.hero.anim.t >= 1.27, 3); return '乱刃: 回旋斩 + 终结一击'; },
    ult_great() { reset(4.4); p.setWeapon('great', true); p.ult = 100; inp.pressed.add('KeyO'); until(() => p.state === 'ult' && p.hero.anim.t >= 1.26, 3.5); return '崩山: 落地重击 + 地面破坏'; },
    air_rise() { reset(2.2); chainToLast(); p.buf = 'heavy'; p.bufT = 0.3; drive(1 / 60); until(() => p.height > 1.2, 1); return '腾空斩'; },
    air_slash() { reset(2.2); chainToLast(); p.buf = 'heavy'; p.bufT = 0.3; drive(1 / 60); until(() => p.height > 1.3, 1); until(() => p.hero.anim.t >= 0.26, 1); p.buf = 'light'; p.bufT = 0.3; drive(0.2); return '空中连斩'; },
    air_plunge() { reset(2.2); chainToLast(); p.buf = 'heavy'; p.bufT = 0.3; drive(1 / 60); until(() => p.height > 1.3, 1); until(() => p.hero.anim.t >= 0.26, 1); p.buf = 'light'; p.bufT = 0.3; drive(0.2); until(() => p.hero.anim.t >= 0.3, 1); p.buf = 'heavy'; p.bufT = 0.3; until(() => p.state === 'land', 2); drive(0.05); return '下劈 + 落地冲击'; },
    parry_distort() { reset(2.4); inp.down.add('KeyL'); D.sim(1 / 60); const r = hit({ dmg: 18 }); D.sim(1 / 60); D.sim(1 / 60); return '完美格挡: ' + r + ' 接触点波纹'; },
    perfect_dodge() { reset(2.4); inp.pressed.add('Space'); drive(0.1); const r = hit({ dmg: 20 }); drive(0.1); return '完美闪避: ' + r; },
    boss_dive() { reset(5.7); b.startAttack('dive'); until(() => b.airborne && hgt(b) > 2.5, 3); return 'Boss 空中悬停'; },
    boss_dive_land() { reset(5.7); b.startAttack('dive'); until(() => b.hero.anim.t >= 1.3, 3); return 'Boss 俯冲落地冲击'; },
    boss_wave() { reset(7.7); b.startAttack('wave'); until(() => b.waves.length > 0, 2); drive(0.22); return '气刃飞行'; },
    boss_rift() { reset(4.2); b.phase2 = true; b.startAttack('rift'); until(() => b.hero.anim.t >= 1.75, 4); return '裂空: 落地 + 扩散环'; },
    grab_hold() { reset(2.1); b.startAttack('grab'); until(() => b.state === 'hold' && p.state === 'held', 3); drive(0.55); return '擒拿: 双手控制 + 双人特写'; },
    grab_throw() { reset(2.1); b.startAttack('grab'); until(() => b.state === 'hold' && p.state === 'held', 3); until(() => p.state !== 'held', 3); drive(0.12); return '擒拿: 甩投'; },
    phase2() { reset(4.0); b.state = 'chase'; b.hp = 399; b.cool = 6; drive(1.0); return '阶段转换: 觉醒演出 + 环境响应'; },
    finisher() { reset(2.4); b.addPosture(1e6); drive(0.8); inp.pressed.add('KeyF'); until(() => p.state === 'execute' && p.hero.anim.t >= 1.02, 3); return '终结技: 第二镜'; },
    // ---- round 6b: what the reference recording shows and the earlier rounds did not have
    arc_jian() { reset(2.4); p.startLight(0); until(() => g.fx.arcs.items.length > 0, 1); drive(0.07); return '刀光 · 长剑'; },
    arc_twin() { reset(2.4); p.setWeapon('twin', true); p.startLight(0); until(() => g.fx.arcs.items.length > 0, 1); drive(0.07); return '刀光 · 双刀'; },
    arc_great() { reset(2.4); p.setWeapon('great', true); p.startLight(0); until(() => g.fx.arcs.items.length > 0, 1); drive(0.07); return '刀光 · 重刃'; },
    arc_air() { reset(2.2); chainToLast(); p.buf = 'heavy'; p.bufT = 0.3; drive(1 / 60); until(() => p.height > 1.3, 1); until(() => p.hero.anim.t >= 0.26, 1);
      until(() => g.fx.arcs.items.length === 0, 0.6); p.buf = 'light'; p.bufT = 0.3; drive(1 / 60);
      until(() => g.fx.arcs.items.length > 0, 0.8); drive(0.07); return '刀光 · 空中斩'; },
    arc_boss() { reset(3.0); b.startAttack('smash'); until(() => g.fx.arcs.items.length > 0, 3); drive(0.07); return '刀光 · 铁面'; },
    ink_dodge() { reset(2.4); inp.pressed.add('Space'); drive(0.1); const r = hit({ dmg: 20 }); drive(0.06); return '水墨屏 · 完美闪避: ' + r; },
    ink_ult() { reset(4.0); p.ult = 100; inp.pressed.add('KeyO'); until(() => p.state === 'ult' && p.hero.anim.t >= 0.4, 2.5); return '水墨屏 · 绝技起手'; },
    parry_star() { reset(2.4); inp.down.add('KeyL'); D.sim(1 / 60); const r = hit({ dmg: 18 }); drive(0.05); return '完美格挡 · 星芒 + 色差: ' + r; },
    burst_finisher() { reset(2.4); b.addPosture(1e6); drive(0.8); inp.pressed.add('KeyF'); until(() => p.state === 'execute' && p.hero.anim.t >= 1.0, 3); drive(0.05); return '终结红雾'; },
    heat_phase2() { reset(4.0); b.state = 'chase'; b.hp = 399; b.cool = 6; drive(3.4); return '二阶段 · 火海色调'; },
    // ---- round 6c: 火柱雨 (reference 1:48)
    pillars_warn() { reset(5.0); b.phase2 = true; g.heat = 1; b.startAttack('pillars'); until(() => b.pillars.length > 0, 3); drive(0.55); return '火柱雨 · 落点预警'; },
    // the same pillars, staged out in the courtyard where the camera can see them whole
    pillars_field() {
      reset(5.0); b.phase2 = true; g.heat = 1; b.startAttack('pillars'); until(() => b.pillarQueue, 3);
      const P = b.pillarQueue.P; b.pillarQueue = null; b.pillars.length = 0;
      const s = p.pos, f = { x: b.pos.x - s.x, z: b.pos.z - s.z }, l = Math.hypot(f.x, f.z);
      b.spawnPillar(P, 0, { x: s.x + f.x / l * 2.6, z: s.z + f.z / l * 2.6 });
      b.spawnPillar(P, 0, { x: s.x + f.x / l * 4.2 + f.z / l * 2.4, z: s.z + f.z / l * 4.2 - f.x / l * 2.4 });
      b.spawnPillar(P, 0, { x: s.x + f.x / l * 3.4 - f.z / l * 2.6, z: s.z + f.z / l * 3.4 + f.x / l * 2.6 });
      b.pillars[0].t = 0.35; b.pillars[1].t = 0.62; b.pillars[2].t = 0.2;
      drive(0.42); return '火柱雨 · 预警与火柱';
    },
    pillars_land() {
      reset(5.0); b.phase2 = true; g.heat = 1; b.startAttack('pillars'); until(() => b.pillarQueue, 3);
      const P = b.pillarQueue.P; b.pillarQueue = null; b.pillars.length = 0;
      const s = p.pos, f = { x: b.pos.x - s.x, z: b.pos.z - s.z }, l = Math.hypot(f.x, f.z);
      b.spawnPillar(P, 0, { x: s.x + f.x / l * 3.0, z: s.z + f.z / l * 3.0 });
      b.spawnPillar(P, 0, { x: s.x + f.x / l * 4.6 - f.z / l * 2.2, z: s.z + f.z / l * 4.6 + f.x / l * 2.2 });
      b.pillars[0].t = P.lead - 0.04; b.pillars[1].t = P.lead - 0.3;
      drive(0.14); return '火柱雨 · 落地';
    },
    // ---- round 6c: 火海 (reference 1:48, the burning hall behind the duel)
    blaze_phase2() { reset(4.0); b.state = 'chase'; b.hp = 399; b.cool = 6; drive(5.6); g.heat = 1; return '二阶段 · 火海: 大殿与院墙起火'; },
    blaze_hall() {
      reset(4.0); g.envBlaze(1); g.envSurge(1); g.envAsh(1); b.phase2 = true; drive(4.2);
      const T = window.__dbg.THREE;
      g.cam.setShot({ pos: new T.Vector3(0.5, 2.1, 7.5), target: new T.Vector3(0, 3.4, -12), fov: 55, blend: 0.01, dur: 6 });
      drive(0.5); return '火海 · 大殿燃烧';
    },
    // ---- round 6c: 开场对峙 (reference 3:02-4:50)
    intro_shoulder() { reset(7.0); g.beginIntro(); drive(1.7); settle(); return '开场对峙 · 过肩镜头 + 字幕'; },
    intro_mask() { reset(7.0); g.beginIntro(); drive(3.7); settle(1500, 620); return '开场对峙 · 铁面特写 + 名牌'; },
    intro_hero() { reset(7.0); g.beginIntro(); drive(7.0); settle(); return '开场对峙 · 孤锋应答'; },
    intro_wide() { reset(7.0); g.beginIntro(); drive(8.9); settle(); return '开场对峙 · 双人全景'; },
  };
  window.__s6 = { S, names: Object.keys(S), spot: SPOT.x + ',' + SPOT.z };
})()`;

fs.mkdirSync(outDir, { recursive: true });
const srv = spawn(process.execPath, [path.join(here, 'serve.mjs'), String(port)], { stdio: ['ignore', 'pipe', 'inherit'] });
await new Promise((res, rej) => {
  srv.stdout.on('data', (d) => { if (String(d).includes('http://')) res(); });
  srv.on('exit', (c) => rej(new Error('server exited ' + c)));
  setTimeout(() => rej(new Error('server start timeout')), 8000);
});
const browser = await puppeteer.launch({
  executablePath: chrome, headless: 'new',
  args: ['--use-gl=angle', '--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--disable-gpu-vsync', '--enable-webgl',
    '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--autoplay-policy=no-user-gesture-required',
    `--window-size=${W},${H}`, '--hide-scrollbars', '--mute-audio'],
  defaultViewport: { width: W, height: H, deviceScaleFactor: 1 },
  protocolTimeout: 20 * 60 * 1000,
});

let failed = false;
const index = [];
try {
  const page = await browser.newPage();
  page.on('pageerror', (e) => console.log('[pageerror] ' + (e.stack || e.message)));
  page.on('console', (m) => { if (m.type() === 'error') console.log('[error] ' + m.text()); });
  await page.goto(`http://127.0.0.1:${port}/?state=fight&manual=1&scale=1`, { waitUntil: 'load', timeout: 300000 });
  await page.waitForFunction('window.__shotReady === true || window.__fatal', { timeout: 300000, polling: 250 });
  const fatal = await page.evaluate('window.__fatal || null');
  if (fatal) throw new Error('page fatal: ' + fatal);
  await page.evaluate(PAGE_HELPERS);
  const names = (await page.evaluate('window.__s6.names')).filter((n) => !only.length || only.includes(n));
  for (const name of names) {
    const t0 = Date.now();
    const label = await page.evaluate((n) => { const s = window.__s6.S[n](); window.__dbg.frame(1, 1 / 60); return s; }, name);
    const file = path.join(outDir, name + '.png');
    await page.screenshot({ path: file, type: 'png' });
    const info = await page.evaluate('window.__dbg.info()');
    const dbg = await page.evaluate(`(() => { const g = window.__dbg.game, c = g.camera.position, f = (v) => [v.x, v.y, v.z].map((n) => +n.toFixed(2)).join(',');
      return 'hero ' + f(g.player.pos) + ' cam ' + f(c) + ' arcs ' + g.fx.arcs.items.length + ' stars ' + g.fx.stars.items.length + ' spot ' + window.__s6.spot + ' dbg ' + JSON.stringify(g.arcDbg); })()`);
    console.log(`${name.padEnd(16)} ${label}  | ${info.p} | ${info.b} | ${info.cam} | ${dbg}  (${((Date.now() - t0) / 1000).toFixed(1)} s)`);
    index.push({ name, label, file: path.relative(root, file) });
  }
  fs.writeFileSync(path.join(outDir, 'index.json'), JSON.stringify(index, null, 1));
} catch (e) {
  failed = true;
  console.error('stills6 failed: ' + (e.stack || e.message));
} finally {
  await browser.close();
  srv.kill();
}
process.exit(failed ? 1 : 0);
