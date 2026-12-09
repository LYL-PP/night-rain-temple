// Logic smoke test (headless, no rendering): scripted checks of every player mechanic, then a bot-driven fight
// with event counters.   node tools/smoke.mjs [--port 8791] [--fight 90]
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';
import { round6Scripted } from './round6_checks.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const argv = process.argv.slice(2);
const opt = (k, d) => { const i = argv.indexOf('--' + k); return i >= 0 ? argv[i + 1] : d; };
const port = Number(opt('port', 8791));
const fightSec = Number(opt('fight', 90));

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

/** Runs in the page: one clean duel per check (the boss holds still 3 m in front of the player). */
function scripted() {
  const D = window.__dbg, g = D.game, p = g.player, b = g.boss, inp = D.input;
  const out = [];
  const check = (name, ok, detail) => out.push({ name, ok: !!ok, detail: String(detail) });
  const reset = () => {
    p.reset(); b.reset(); b.state = 'pose'; b.active = true;
    p.pos.set(0, 0, 1.2); b.pos.set(0, 0, -1.8);
    p.pos.y = g.level.heightAt(p.pos.x, p.pos.z); b.pos.y = g.level.heightAt(b.pos.x, b.pos.z);
    p.yaw = Math.PI; b.yaw = 0; p.locked = true;
    g.state = 'fight'; g.paused = false; g.slowT = 0; g.slowCur = 1; g.hitstop = 0; g.time = 0;
    inp.down.clear(); inp.pressed.clear();
    D.sim(0.1);
  };
  const hit = (o = {}) => { const r = p.takeHit(Object.assign({ dmg: 20, dx: 0, dz: 1 }, o)); g.onBossHit(r, o); return r; };
  const vis = (k) => p.hero.weaponMeshes[k].every((m) => m.visible);

  // ---- 换武器
  reset(); inp.pressed.add('Digit2'); D.sim(0.5);
  check('weapon switch -> 双刀', p.weapon === 'twin' && p.hero.twin && vis('twin') && !vis('jian'), p.weapon);
  reset(); inp.pressed.add('Digit3'); D.sim(0.5);
  check('weapon switch -> 重刃', p.weapon === 'great' && vis('great') && !vis('twin'), p.weapon);
  reset(); inp.pressed.add('Digit1'); D.sim(0.5);
  check('weapon switch -> 长剑', p.weapon === 'jian' && vis('jian'), p.weapon);
  // wheel
  reset(); inp.wheel = 1; D.sim(0.5);
  check('mouse wheel cycles the weapon', p.weapon === 'twin', p.weapon);
  // switch strike
  reset(); inp.pressed.add('Digit2'); D.sim(0.25); inp.pressed.add('KeyJ'); D.sim(1 / 60);
  check('switch strike (posture x1.5)', p.state === 'attack' && Math.abs(p.atkPosture - p.W.light[0].posture * 1.5) < 1e-6, `${p.state} posture=${p.atkPosture}`);

  // ---- 喝药
  reset(); p.hp = 40; inp.pressed.add('KeyR'); D.sim(0.3);
  const gourd = p.hero.gourdMeshes.every((m) => m.visible), mid = p.hp; D.sim(1.1);
  check('喝药 (+45 HP, 3 -> 2 charges, gourd in hand)', gourd && mid === 40 && Math.abs(p.hp - 85) < 1e-6 && p.healN === 2 && p.state === 'move', `hp ${mid} -> ${p.hp}, charges ${p.healN}, gourd ${gourd}`);
  reset(); p.healN = 0; p.hp = 40; inp.pressed.add('KeyR'); D.sim(0.3);
  check('喝药 with no charges does nothing', p.state === 'move' && p.hp === 40, `${p.state} hp=${p.hp}`);

  // ---- 杀气 / 影子武装 / 影袭
  reset(); p.sha = 20; p.setShadow(true);
  check('影子武装 refused below the threshold', !p.shadow, `sha=${p.sha}`);
  reset(); p.sha = 100; inp.pressed.add('KeyV'); D.sim(1 / 60);
  const on = p.shadow, s0 = p.sha; D.sim(1.0);
  check('影子武装 (toggle on, drains 9/s)', on && Math.abs((s0 - p.sha) - 9) < 0.3, `shadow=${on} sha ${s0.toFixed(1)} -> ${p.sha.toFixed(1)}`);
  check('影子武装 surge is over after 1 s', !p.hero.surgeV && p.hero.anim.add.chest[0] === 0, `surgeV=${JSON.stringify(p.hero.surgeV)} chest=${p.hero.anim.add.chest[0]}`);
  reset(); p.sha = 100; inp.pressed.add('KeyV'); D.sim(1 / 60);
  check('影子武装 surge starts on ignition', p.hero.surgeV && p.hero.surgeV.kind === 'on', JSON.stringify(p.hero.surgeV));
  p.startLight(0);
  check('影子武装 damage x1.35', Math.abs(p.atkDmg - p.W.light[0].dmg * 1.35) < 1e-6, `dmg=${p.atkDmg}`);
  reset(); p.sha = 100; p.setShadow(true); b.pos.set(0, 0, p.pos.z - 6); b.pos.y = g.level.heightAt(b.pos.x, b.pos.z);
  let hp0 = b.hp; inp.pressed.add('KeyK'); D.sim(1.0);
  check('影袭 (shadow dash cut)', hp0 - b.hp > 50 && p.state === 'move', `boss hp ${hp0} -> ${b.hp.toFixed(1)}, state ${p.state}, gap ${Math.hypot(b.pos.x - p.pos.x, b.pos.z - p.pos.z).toFixed(2)} m`);
  reset(); p.sha = 100; p.setShadow(true); b.pos.set(0, 0, p.pos.z - 6); p.sha = 0.5; D.sim(0.2);
  check('影子武装 gutters out when 杀气 is spent', !p.shadow, `shadow=${p.shadow}`);

  // ---- 格挡 / 弹反 / 反击
  reset(); inp.down.add('KeyL'); D.sim(1 / 60);
  let r = hit({ dmg: 18 });
  check('弹反 (perfect parry)', r === 'parry' && p.counterT > 0 && p.sha > 0 && p.hp === 100, `${r} counterT=${p.counterT.toFixed(2)} sha=${p.sha.toFixed(1)}`);
  D.sim(0.3); inp.pressed.add('KeyJ'); D.sim(0.3);                 // the parry's hitstop + slow-mo stretch the real time
  check('反击 (counter after parry)', p.state === 'attack' && p.atkCounter && p.atkDmg > p.W.light[0].dmg * 1.5, `${p.state} counter=${p.atkCounter} dmg=${p.atkDmg}`);
  reset(); inp.down.add('KeyL'); D.sim(0.5);
  r = hit({ dmg: 20 });
  check('格挡 (block: chip damage only)', r === 'block' && p.hp < 100 && p.hp > 90, `${r} hp=${p.hp}`);
  reset(); inp.down.add('KeyL'); D.sim(0.5);
  r = hit({ dmg: 30, heavy: true });
  check('破防 (heavy attack breaks a held guard)', r === 'break' && p.state === 'stagger', `${r} ${p.state}`);
  reset(); inp.down.add('KeyL'); D.sim(0.1);
  r = hit({ dmg: 20, unblockable: true });
  check('unblockable attack goes through guard', r === 'hit', r);

  // ---- 闪避 / 完美闪避
  reset(); inp.pressed.add('Space'); D.sim(0.1);
  r = hit();
  check('完美闪避 (perfect dodge)', r === 'perfect' && p.counterT > 0 && p.hp === 100, `${r} counterT=${p.counterT.toFixed(2)}`);
  reset(); inp.pressed.add('Space'); D.sim(0.26);
  r = hit();
  check('late dodge still evades (i-frames)', r === 'miss' && p.hp === 100, `${r} hp=${p.hp}`);
  reset(); D.sim(0.5);
  r = hit();
  check('undodged hit hurts', r === 'hit' && p.hp === 80, `${r} hp=${p.hp}`);

  // ---- 处决
  reset(); hp0 = b.hp; b.addPosture(1e6); D.sim(0.8);
  const can = b.canExecute; inp.pressed.add('KeyF'); D.sim(2.6);
  check('处决 (execution on a staggered boss)', can && hp0 - b.hp >= 150 - 1e-6, `canExecute=${can} boss hp ${hp0} -> ${b.hp.toFixed(1)}`);

  // ---- 派生技: the heavy button inside a light chain is a branch move, not a charge
  reset(); inp.pressed.add('KeyJ'); D.sim(0.4); inp.pressed.add('KeyK'); D.sim(1 / 60);
  check('派生技: 长剑 一段 + 重击 = 突刺', p.state === 'attack' && p.atk && p.atk.clip === 'jianThrust', `${p.state} ${p.atk && p.atk.clip}`);
  reset(); inp.pressed.add('KeyJ'); D.sim(0.4); inp.pressed.add('KeyJ'); D.sim(0.4); inp.pressed.add('KeyK'); D.sim(1 / 60);
  check('派生技: 长剑 二段 + 重击 = 回身斩', p.state === 'attack' && p.atk && p.atk.clip === 'jianSpin', `${p.state} ${p.atk && p.atk.clip} combo=${p.combo} t=${p.stateT.toFixed(2)} buf=${p.buf}`);
  reset(); inp.pressed.add('Digit2'); D.sim(0.5); inp.pressed.add('KeyJ'); D.sim(0.36); inp.pressed.add('KeyK'); D.sim(1 / 60);
  check('派生技: 双刀 任意段 + 重击 = 十字斩 (no charge)', p.state === 'attack' && p.atk && p.atk.clip === 'twinHeavy' && p.atkHeavy, `${p.state} ${p.atk && p.atk.clip}`);
  reset(); inp.pressed.add('Digit3'); D.sim(0.5); inp.pressed.add('KeyJ'); D.sim(0.3); inp.pressed.add('KeyK'); D.sim(0.45);
  check('派生技: 重刃 一段 + 重击 = 重劈 (no charge)', p.state === 'attack' && p.atk && p.atk.clip === 'greatHeavy' && p.atkHeavy, `${p.state} ${p.atk && p.atk.clip}`);

  // ---- 敌人反馈: every blow shoves the body and snaps the torso, a heavy one forces a flinch early
  reset(); p.startLight(0); D.sim(0.2);
  check('命中反馈: 受击位移 + 躯干受击 + 闪白', Math.hypot(b.kb.x, b.kb.z) > 0.05 && !!g.bossChar.react && g.bossChar.flashV > 0, `kb=${Math.hypot(b.kb.x, b.kb.z).toFixed(2)} react=${!!g.bossChar.react} flash=${g.bossChar.flashV.toFixed(2)}`);
  reset(); b.state = 'chase'; b.flinchCd = 1.5;
  let f1 = b.takeHit(5, 2, { dx: 0, dz: -1, kb: 1.6, shake: 0.45, heavy: false }).flinch;
  let f2 = b.takeHit(5, 2, { dx: 0, dz: -1, kb: 5.2, shake: 1.3, heavy: true }).flinch;
  check('敌人反馈: 重击在硬直冷却未走完时也能打出硬直', !f1 && f2 && b.state === 'flinch', `light flinch=${!!f1} heavy flinch=${!!f2} ${b.state}`);

  // ---- 残影
  reset(); inp.pressed.add('Space'); D.sim(0.1); r = hit();
  const ghosts = p.hero.ghosts ? p.hero.ghosts.filter((q) => q.t < q.life).length : 0;
  check('完美闪避 leaves frozen afterimages', r === 'perfect' && ghosts > 0, `${r} ghosts alive=${ghosts}`);

  // ---- clips exist for every weapon
  const need = ['light1', 'light2', 'light3', 'charge', 'heavy', 'dodge', 'guard', 'parry', 'guardHit', 'hit', 'stagger', 'death', 'execute', 'heal', 'switch', 'shadowdash',
    'jianThrust', 'jianSpin',
    'twin1', 'twin2', 'twin3', 'twin4', 'twinCharge', 'twinHeavy', 'twin_guard', 'twin_parry', 'twin_guardHit', 'twin_switch', 'great1', 'great2', 'great3', 'greatCharge', 'greatHeavy'];
  const missing = need.filter((k) => !p.hero.clips[k]);
  check('all hero clips compiled', missing.length === 0, missing.length ? 'missing: ' + missing.join(',') : need.length + ' clips');
  return out;
}

/** Runs in the page: wrap the game's events with counters. */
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
  // round 6: what the bot duel exercised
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
  // diagnostics for unblockable attacks: what was the player doing as the grab came in, and how did it end
  T.unblock = []; window.__trace = [];
  const up = g.update.bind(g);
  g.update = (dt) => {
    const b = g.boss, p = g.player, A = b.state === 'attack' && b.atk && b.atk.unblockable && b.atk.hits.length ? b.atk : null;
    const pre = A ? { bt: +b.hero.anim.t.toFixed(2), ps: p.state, d: +Math.hypot(b.pos.x - p.pos.x, b.pos.z - p.pos.z).toFixed(2), buf: p.buf } : null;
    const r = up(dt);
    if (pre && pre.bt > A.hits[0].t0 - 0.3 && pre.bt < A.hits[0].t1) window.__trace.push(pre);
    return r;
  };
  const obh = g.onBossHit.bind(g);
  g.onBossHit = (res, A) => { if (A && A.unblockable) T.unblock.push(res); return obh(res, A); };
  // a timeline of the duel (every 0.5 s) — what the bot was doing, and how far apart the two were
  T.timeline = []; T.frames = {};
  const up2 = g.update.bind(g);
  let tick = 0;
  g.update = (dt) => {
    const r = up2(dt);
    if (g.state === 'fight') {
      const b = g.boss, p = g.player;
      const key = p.state + (p.atk ? ':' + (p.atk.clip || '?') : '') + (p.airKind ? ':' + p.airKind : '');
      T.frames[key] = (T.frames[key] || 0) + 1;
      if ((tick++ % 30) === 0) {
        const ang = Math.abs(((Math.atan2(b.pos.x - p.pos.x, b.pos.z - p.pos.z) - p.yaw + Math.PI * 3) % (Math.PI * 2)) - Math.PI) * 57.3;
        T.timeline.push(`${g.time.toFixed(1)} ${key} hp${Math.round(p.hp)} g${p.healN} | ${b.state}${b.atk ? ':' + (b.atk.clip || '') : ''} hp${Math.round(b.hp)} | d${Math.hypot(b.pos.x - p.pos.x, b.pos.z - p.pos.z).toFixed(1)} ang${ang.toFixed(0)}`);
      }
    }
    return r;
  };
}

let failed = false;
const logs = [];
const botOnly = argv.includes('--bot-only'), brief = argv.includes('--brief');     // seed search: --bot-only --brief --seed N
const watch = (page) => {
  page.on('console', (m) => { if (m.type() === 'error') logs.push('[error] ' + m.text()); });
  page.on('pageerror', (e) => logs.push('[pageerror] ' + (e.stack || e.message)));
  page.on('response', (r) => { if (r.status() >= 400) logs.push(`[http ${r.status()}] ${r.url()}`); });
};
try {
  let page = null;
  if (!botOnly) {
    // ---- part 1: scripted mechanic checks
    page = await browser.newPage();
    watch(page);
    await page.goto(`http://127.0.0.1:${port}/?state=fight&manual=1&scale=0.3`, { waitUntil: 'load', timeout: 300000 });
    await page.waitForFunction('window.__shotReady === true || window.__fatal', { timeout: 300000, polling: 250 });
    const fatal = await page.evaluate('window.__fatal || null');
    if (fatal) throw new Error('page fatal: ' + fatal);
    const res = await page.evaluate(scripted);
    console.log('--- scripted mechanic checks');
    for (const c of res) { console.log(`${c.ok ? 'PASS' : 'FAIL'}  ${c.name}  (${c.detail})`); if (!c.ok) failed = true; }
    // ---- part 1b: the round-6 mechanics (same page; tools/round6.mjs runs exactly these on their own)
    const res6 = await page.evaluate(round6Scripted);
    console.log('--- round-6 mechanic checks');
    for (const c of res6) { console.log(`${c.ok ? 'PASS' : 'FAIL'}  ${c.name}  (${c.detail})`); if (!c.ok) failed = true; }
    for (const l of logs.splice(0, 20)) { console.log('      ' + l); }
    await page.close();
  }

  // ---- part 2: the bot plays the fight through the real flow (title -> walk in -> duel), exactly as the video capture does
  page = await browser.newPage();
  watch(page);
  const seed = opt('seed', '');
  await page.goto(`http://127.0.0.1:${port}/?bot=1&manual=1&scale=0.3${seed ? '&seed=' + seed : ''}`, { waitUntil: 'load', timeout: 300000 });
  await page.waitForFunction('window.__shotReady === true || window.__fatal', { timeout: 300000, polling: 250 });
  const fatal2 = await page.evaluate('window.__fatal || null');
  if (fatal2) throw new Error('page fatal: ' + fatal2);
  await page.evaluate(installCounters);
  await page.evaluate(() => { const D = window.__dbg; D.sim(4.0); D.press('Enter'); D.sim(1 / 60); D.release('Enter'); });   // title screen, then start
  console.log(`--- bot fight (up to ${fightSec} s of game time${seed ? ', seed ' + seed : ''})`);
  let info = null;
  for (let t = 0; t < fightSec; t += 10) {
    info = await page.evaluate(() => window.__dbg.bot(10));
    if (!brief) console.log(`  t=${String(info.time).padStart(6)}  ${info.state.padEnd(8)} ${info.p} | ${info.b}`);
    if (info.state === 'victory' || info.state === 'dead') break;
  }
  const T = await page.evaluate('window.__t');
  // the duel timeline and the state histogram are debugging aids: --trace prints them
  if (argv.includes('--trace')) {
    console.log('  timeline (every 0.5 s):\n    ' + T.timeline.join('\n    '));
    console.log('  hero state frames: ' + JSON.stringify(T.frames));
    console.log('  unblockable trace: ' + JSON.stringify(await page.evaluate('window.__trace.slice(0, 60)')));
  }
  delete T.timeline; delete T.frames; delete T.unblock;
  console.log('  events: ' + JSON.stringify(T));
  const weapons = Object.keys(T.weapon).length;
  const checks = [
    ['bot switched weapons', weapons >= 2],
    ['bot lit the shadow armament', T.shadow >= 1],
    ['bot cut through with 影袭', T.dash >= 1],
    ['bot parried or perfectly dodged', T.parry + T.perfect >= 1],
    ['bot drank', T.heal >= 1],
    ['bot landed hits', T.hitsOnBoss >= 3],
    ['fight reached an ending', info && (info.state === 'victory' || info.state === 'dead')],
  ];
  for (const [name, ok] of checks) { console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}`); if (!ok) failed = true; }
  for (const l of logs.splice(0, 20)) { console.log('      ' + l); }
  await page.close();
} catch (e) {
  failed = true;
  console.error('smoke failed: ' + (e.stack || e.message));
} finally {
  await browser.close();
  srv.kill();
}
process.exit(failed ? 1 : 0);
