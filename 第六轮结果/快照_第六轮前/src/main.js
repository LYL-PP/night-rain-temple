// Entry point: boot the renderer, load / generate assets, build the world and run the frame loop.
import * as THREE from 'three';
import { Renderer } from './core/renderer.js';
import { Assets } from './core/assets.js';
import { Input } from './core/input.js';
import { GameAudio } from './core/audio.js';
import { TextureLib } from './world/textures.js';
import { MaterialLib, shared, installShaderPatches } from './world/materials.js';
import { Level } from './world/level.js';
import { Sky } from './world/sky.js';
import { Weather } from './world/weather.js';
import { Fires } from './world/fire.js';
import { Hud } from './ui/hud.js';
import { Game } from './game/game.js';
import { WEAPON_ORDER } from './game/combat.js';

const CHAR_MATS = ['hero_cloth', 'hero_leather', 'hero_sash', 'hero_skin', 'hero_robe', 'hero_hair', 'hero_dark', 'hero_gourd', 'hero_steel', 'hero_hat', 'hero_wrap',
  'boss_metal', 'boss_leather', 'boss_cloth', 'boss_bead', 'boss_eye'];
const params = new URLSearchParams(location.search);
const shot = params.get('shot');                    // fixed-camera screenshot mode (see tools/shots.mjs)
const $ = (s) => document.querySelector(s);

function fatal(e) {
  const m = e && (e.stack || e.message || String(e));
  console.error(m);
  window.__fatal = m;
  const t = $('.loading-text');
  if (t) t.textContent = '加载失败：' + (e && e.message ? e.message : e);
}
window.addEventListener('error', (e) => fatal(e.error || e.message));
window.addEventListener('unhandledrejection', (e) => fatal(e.reason));

/**
 * Dev-only scripted player used by the smoke test and the gameplay capture (?bot=1): walks in, guards and parries,
 * attacks, switches weapons, drinks when hurt, lights the shadow armament, dashes with it and executes.
 */
const bot = { t0: -1, lastState: '', lastBt: 0, swings: 0, dashAt: 0, lx: 0, lz: 0, stuck: 0, side: 0, sideKey: 'KeyD' };
function botStep(g, inp) {
  const p = g.player, dt = 1 / 60;
  const hold = (c, on) => { if (on) inp.down.add(c); else inp.down.delete(c); };
  // walking into something (the incense burner stands on the centre line): step sideways for a moment
  const moved = Math.hypot(p.pos.x - bot.lx, p.pos.z - bot.lz);
  bot.lx = p.pos.x; bot.lz = p.pos.z;
  if (bot.side > 0) { bot.side -= dt; hold(bot.sideKey, true); }
  else if (inp.down.has('KeyW') && moved < dt * 1.2 && g.slowCur > 0.9 && g.hitstop <= 0) {
    bot.stuck += dt;
    if (bot.stuck > 0.3) { bot.stuck = 0; bot.side = 0.7; bot.sideKey = bot.sideKey === 'KeyD' ? 'KeyA' : 'KeyD'; }
  } else bot.stuck = 0;
  if (g.state === 'roam') { inp.down.add('KeyW'); bot.t0 = -1; return; }
  if (g.state !== 'fight' || g.paused) return;
  const b = g.boss, t = g.time;
  if (bot.t0 < 0) { bot.t0 = t; bot.swings = 0; bot.dashAt = 0; }
  const tf = t - bot.t0;                                                     // seconds since the duel began
  const d = Math.hypot(b.pos.x - p.pos.x, b.pos.z - p.pos.z);
  const edge = (hz) => Math.floor(t * hz) !== Math.floor((t - dt) * hz);       // true once per 1/hz seconds
  const press = (c) => inp.pressed.add(c);
  hold('KeyW', false); hold('KeyS', false);

  // read the boss: which swing is still to come, and how close it is to landing
  const atk = b.state === 'attack' ? b.atk : null, bt = atk ? b.hero.anim.t : 0;
  if (atk && (bot.lastState !== 'attack' || bt < bot.lastBt)) bot.swings++;
  bot.lastState = b.state; bot.lastBt = bt;
  const fumble = atk && bot.swings % 4 === 3;                                // now and then the bot reacts late and is hit
  const slip = atk && !atk.unblockable && bot.swings % 4 === 1;               // every fourth swing is dodged instead of parried
  const hit = atk ? atk.hits.find((h) => bt < h.t1) : null;
  const soon = hit && bt > hit.t0 - 0.12 && d < hit.range + 0.8;

  if (b.canExecute && d < 3.2) { press('KeyF'); hold('KeyL', false); return; }
  if (soon && !fumble) {
    if (atk.unblockable || slip) { if (bt < hit.t0) press('Space'); return; }  // 完美闪避: step out as the blow lands
    if (!inp.down.has('KeyL')) press('KeyL');
    hold('KeyL', true); return;                                               // a guard raised at the last moment is a 弹反
  }
  hold('KeyL', false);
  if (atk && !fumble) p.buf = null;                                            // stop swinging and read the attack

  // hurt: back off, then drink
  if (p.hp < 70 && p.healN > 0) {
    if (p.state === 'heal') { hold('KeyS', true); return; }
    if (p.state !== 'move') return;
    if (d > 5.0 || b.state === 'stagger') { if (edge(4)) press('KeyR'); } else { hold('KeyS', true); if (edge(2)) press('Space'); }
    return;
  }

  // 换武器: a new blade every 7 s of the duel, drawn from a neutral stance
  const slot = Math.floor(tf / 7) % WEAPON_ORDER.length;
  if (p.weapon !== WEAPON_ORDER[slot]) {
    if (p.state === 'move') { hold('KeyW', d > 3.0); if (edge(4)) press('Digit' + (slot + 1)); }
    return;
  }

  // 影子武装: light it when the gauge allows, then make room and cut through with 影袭
  if (p.sha >= 60 && !p.shadow && edge(2)) { press('KeyV'); bot.dashAt = t + 2.5; }
  const dashDue = p.shadow && t >= bot.dashAt;
  if (dashDue && d <= 3.4 && !soon) { hold('KeyS', true); return; }
  hold('KeyW', d > 3.0); hold('KeyS', d < 1.5);
  if (p.shadow && d > 3.4 && d < 8 && (dashDue || edge(1.5))) { press('KeyK'); bot.dashAt = t + 5; }
  else if (d < 3.0 && edge(2.5)) press('KeyJ');
}

async function boot() {
  installShaderPatches();
  const canvas = $('#game');
  const renderer = new Renderer(canvas, {
    maxDpr: 1, scale: Number(params.get('scale')) || (shot ? 1.0 : 0.8), autoScale: !params.has('scale') && !shot, maxScale: 1,
    preserveDrawingBuffer: params.has('manual'),
  });
  const bar = $('#loading .loading-bar i');
  const assets = new Assets();
  assets.onProgress = (f) => { if (bar) bar.style.width = (f * 100).toFixed(1) + '%'; };

  const tex = new TextureLib(renderer, assets);
  await tex.initFonts();
  tex.buildSpecials();
  shared.uNoise.value = tex.special.noise || null;
  const matlib = new MaterialLib(tex);
  const level = new Level(assets, matlib);
  await level.load();
  await matlib.load(CHAR_MATS);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(50, window.innerWidth / Math.max(1, window.innerHeight), 0.1, 600);
  const sky = new Sky(renderer, scene, level, tex, matlib);
  const weather = new Weather(scene, level, tex);
  const fires = new Fires(scene, level, tex);
  scene.add(level.group);

  const input = new Input(canvas);
  const hud = new Hud($('#ui'));
  const audio = new GameAudio(level);
  const game = new Game({ scene, camera, renderer, level, tex, matlib, input, hud, audio, sky });
  if (params.has('seed')) game.boss.seed(Number(params.get('seed')) || 1);      // reproducible boss decisions for captures

  window.addEventListener('resize', () => { camera.aspect = window.innerWidth / Math.max(1, window.innerHeight); camera.updateProjectionMatrix(); renderer.resize(); });

  const bot = params.has('bot');
  const tick = (dt, time) => {
    input.pollPad();
    if (bot) botStep(game, input);
    game.update(dt);
    sky.update(dt, time, camera, game.focus);
    weather.update(dt, time, camera, sky);
    fires.update(dt, time, renderer.H);
  };

  let last = performance.now(), time = 0, pending = false;
  const advance = (dt) => {
    tick(dt, time += dt);
    renderer.u.uRays.value = sky.moonVis;
    renderer.u.uMoonUv.value.copy(sky.moonUv);
    renderer.render(scene, camera, time, dt);
    input.endFrame();
    if (pending) { pending = false; window.__shotReady = true; }
  };
  const frame = (now) => {
    requestAnimationFrame(frame);
    let dt = (now - last) / 1000; last = now;
    if (!(dt > 0)) dt = 1 / 60;
    if (dt > 0.05) dt = 0.05;
    advance(dt);
  };

  window.__dbg = {
    THREE, game, renderer, level, sky, input, hud, weather, fires, camera, scene, assets,
    info: () => ({
      ...renderer.info(), state: game.state, time: +game.time.toFixed(2),
      p: `${game.player.state} hp${Math.round(game.player.hp)}`, b: `${game.boss.state} hp${Math.round(game.boss.hp)} po${Math.round(game.boss.posture)}`,
      fallback: level.fallback, failed: assets.failed.length,
      cam: `yaw${game.cam.yaw.toFixed(2)} pitch${game.cam.pitch.toFixed(2)} lift${game.cam.lift.toFixed(2)} d${game.cam.curDist.toFixed(2)}`,
    }),
    /** Advance the simulation without rendering (logic tests). */
    sim: (sec, dt = 1 / 60) => { const n = Math.round(sec / dt); for (let i = 0; i < n; i++) { tick(dt, time += dt); input.endFrame(); } return window.__dbg.info(); },
    bot: (sec, dt = 1 / 60) => { const n = Math.round(sec / dt); for (let i = 0; i < n; i++) { tick(dt, time += dt); input.endFrame(); } return window.__dbg.info(); },   // tick() drives the bot when ?bot=1
    /**
     * One video frame: n simulation ticks of dt, then one render (frame-stepped capture: ?manual=1, see tools/record.mjs).
     * HUD CSS animations / transitions follow the stepped clock instead of wall time.
     */
    frame: (n = 2, dt = 1 / 60) => {
      for (let i = 0; i < n - 1; i++) { tick(dt, time += dt); input.endFrame(); }
      advance(dt);
      const ms = n * dt * 1000;
      for (const a of document.getAnimations()) {
        if (a.playState === 'running') a.pause();
        const end = a.effect ? a.effect.getComputedTiming().endTime : null;
        const t = (Number(a.currentTime) || 0) + ms;
        if (end !== null && Number.isFinite(end) && t >= end) a.finish(); else a.currentTime = t;
      }
    },
    press: (code) => { input.pressed.add(code); input.down.add(code); input.anyPressed = true; },
    release: (code) => { input.down.delete(code); input.released.add(code); },
  };

  if (shot) {
    const n = game.debugShot(shot);
    for (let i = 0; i < n; i++) { if (game.debugTick) game.debugTick(i); tick(1 / 60, time += 1 / 60); input.endFrame(); }
    game.freeze();
    pending = true;
  } else if (params.get('state') === 'fight') {
    game.debugFight();
  }
  const ld = $('#loading');
  if (shot || params.get('state') || params.has('manual')) { if (ld) ld.remove(); }      // debug captures: no fade-out over the picture
  else if (ld) ld.classList.add('hide');
  if (!params.has('manual')) requestAnimationFrame(frame);       // ?manual=1: the capture script drives the frames
  else window.__shotReady = true;
}

boot().catch(fatal);
