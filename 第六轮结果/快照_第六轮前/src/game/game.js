// Game flow and glue: title -> roam -> boss intro -> fight -> death / victory, time scale (hitstop, slow-mo),
// player <-> boss separation, HUD wiring and the event hooks the two controllers call.
import * as THREE from 'three';
import { PLAYER, BOSS, WEAPONS, clamp } from './combat.js';
import { Player } from './player.js';
import { Boss } from './enemy.js';
import { CameraRig } from './camera.js';
import { Fx } from './fx.js';
import { Hero } from '../char/hero.js';
import { Boss as BossChar } from '../char/boss.js';

const _v = new THREE.Vector3(), _d = new THREE.Vector3();
const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3(), _e = new THREE.Vector3();
const _c1 = new THREE.Vector3(), _c2 = new THREE.Vector3(), _w = new THREE.Vector3();

/** Closest points on the segments p1-q1 and p2-q2 (Ericson, Real-Time Collision Detection). Returns the gap between them. */
function segSeg(p1, q1, p2, q2, c1, c2) {
  const d1x = q1.x - p1.x, d1y = q1.y - p1.y, d1z = q1.z - p1.z;
  const d2x = q2.x - p2.x, d2y = q2.y - p2.y, d2z = q2.z - p2.z;
  const rx = p1.x - p2.x, ry = p1.y - p2.y, rz = p1.z - p2.z;
  const a = d1x * d1x + d1y * d1y + d1z * d1z, e = d2x * d2x + d2y * d2y + d2z * d2z, f = d2x * rx + d2y * ry + d2z * rz;
  let s = 0, t = 0;
  if (a > 1e-9 || e > 1e-9) {
    if (a <= 1e-9) t = clamp(f / e, 0, 1);
    else {
      const c = d1x * rx + d1y * ry + d1z * rz;
      if (e <= 1e-9) s = clamp(-c / a, 0, 1);
      else {
        const b = d1x * d2x + d1y * d2y + d1z * d2z, den = a * e - b * b;
        s = den > 1e-9 ? clamp((b * f - c * e) / den, 0, 1) : 0;
        t = (b * s + f) / e;
        if (t < 0) { t = 0; s = clamp(-c / a, 0, 1); } else if (t > 1) { t = 1; s = clamp((b - c) / a, 0, 1); }
      }
    }
  }
  c1.set(p1.x + d1x * s, p1.y + d1y * s, p1.z + d1z * s);
  c2.set(p2.x + d2x * t, p2.y + d2y * t, p2.z + d2z * t);
  return c1.distanceTo(c2);
}

export class Game {
  constructor(o) {
    Object.assign(this, o);                       // scene, camera, renderer, level, tex, matlib, input, hud, audio, sky
    this.fx = new Fx(this.scene, this.tex, this.level);
    this.hero = new Hero(this.matlib, this.scene);
    this.hero.initGhosts(6);
    this.bossChar = new BossChar(this.matlib, this.scene);
    const gy = (x, z) => this.level.heightAt(x, z);
    this.hero.groundY = gy; this.bossChar.groundY = gy;
    this.cam = new CameraRig(this.camera, this.level);
    this.boss = new Boss(this.bossChar, this);
    this.player = new Player(this.hero, this);
    this.state = 'title'; this.stateT = 0; this.time = 0; this.realTime = 0;
    this.paused = false; this.triggered = false; this.endShown = false; this.introName = false; this.execKilled = false;
    this.slowT = 0; this.slowScale = 1; this.slowCur = 1; this.hitstop = 0; this.hurt = 0; this.heroNear = false;
    this.flashV = new THREE.Vector3(); this.focus = new THREE.Vector3(); this.glow = 0;
    // two-frame history of the hero's blade tips: playerHitBoss reads the difference to find the direction of a cut
    this.tipR = [new THREE.Vector3(), new THREE.Vector3()]; this.tipL = [new THREE.Vector3(), new THREE.Vector3()]; this.tipValid = false;
    this.stats = this.newStats();
    this.input.canvas.addEventListener('mousedown', () => {
      if ((this.state === 'roam' || this.state === 'fight') && !this.paused && !this.input.locked) this.input.requestLock();
    });
    // Browsers differ on when an AudioContext may start: resume it inside the gesture itself, not only from the
    // frame loop (Safari refuses a resume that happens outside a key / click handler).
    const wake = () => { if (this.state !== 'title') this.audio.start(); };
    window.addEventListener('keydown', wake);
    this.input.canvas.addEventListener('mousedown', wake);
    this.enterTitle();
  }

  // ------------------------------------------------------------------ flow
  /** What the result screen reports: how the duel went. */
  newStats() { return { t0: 0, dur: 0, parry: 0, perfect: 0, execute: 0, hurt: 0, hits: 0 }; }
  enterTitle() {
    this.state = 'title'; this.stateT = 0;
    this.hud.setHud(false); this.hud.setHint(false); this.hud.show('title');
    this.hero.setVisible(false);                  // the establishing shot shows the temple alone
    const c = this.level.cameras.gate;
    const pos = c ? c.pos : new THREE.Vector3(0, 1.72, 13.4), target = c ? c.target : new THREE.Vector3(0, 2.7, -4);
    this.cam.snap(this.player);
    this.cam.setShot({ pos, target, fov: (c && c.fov) || 50, blend: 0.01, dur: 40, driftPos: new THREE.Vector3(0, 0.35, -1.6), driftTarget: new THREE.Vector3(0, 0.2, 0) });
  }
  beginRoam() {
    this.state = 'roam'; this.stateT = 0;
    this.hero.setVisible(true);
    this.hud.show(null); this.hud.setHud(true); this.hud.setHint(true);
    this.cam.clearShot(2.0);
    this.input.requestLock();
    this.audio.start();
  }
  beginIntro() {
    this.triggered = true; this.state = 'intro'; this.stateT = 0; this.introName = false;
    const p = this.player, b = this.boss;
    p.frozen = true; p.invuln = true;
    b.wake();
    const dx = b.pos.x - p.pos.x, dz = b.pos.z - p.pos.z, d = Math.hypot(dx, dz) || 1, nx = dx / d, nz = dz / d;
    // low shot from behind the player's shoulder, drifting towards the boss
    this.cam.setShot({
      pos: new THREE.Vector3(p.pos.x - nx * 2.7 + nz * 1.5, p.pos.y + 1.2, p.pos.z - nz * 2.7 - nx * 1.5),
      target: new THREE.Vector3(b.pos.x, b.pos.y + 1.9, b.pos.z), fov: 36, blend: 1.1, dur: 3.8,
      driftPos: new THREE.Vector3(nx * 2.4, 0.35, nz * 2.4), driftTarget: new THREE.Vector3(0, 0.15, 0),
    });
    this.hud.setLetterbox(true); this.hud.setHud(false); this.hud.setHint(false);
  }
  beginFight() {
    this.state = 'fight'; this.stateT = 0;
    const p = this.player;
    p.frozen = false; p.invuln = false; p.locked = true;
    this.stats = this.newStats(); this.stats.t0 = this.time;
    this.cam.clearShot(1.1);
    this.hud.setLetterbox(false); this.hud.setHud(true); this.hud.setBossVisible(true);
    this.audio.setMusic(1);
  }
  restart() {
    this.state = 'fadeout'; this.stateT = 0;
    this.hud.show(null); this.hud.setFade(true); this.input.exitLock();
  }
  doReset() {
    this.player.reset(); this.boss.reset();
    this.tipValid = false;                              // the tips jumped: do not read a cut direction from the teleport
    this.triggered = false; this.endShown = false; this.paused = false; this.slowT = 0; this.slowScale = 1; this.hitstop = 0; this.hurt = 0;
    this.state = 'roam'; this.stateT = 0;
    this.stats = this.newStats();
    this.fx.clearBlood();
    this.cam.clearShot(0.01); this.cam.snap(this.player);
    this.hud.setFade(false); this.hud.setHud(true); this.hud.setBossVisible(false); this.hud.setHint(true);
    this.audio.setMusic(0); this.audio.setPaused(false);
    this.input.requestLock();
  }
  togglePause() {
    this.paused = !this.paused;
    this.audio.setPaused(this.paused);
    if (this.paused) { this.hud.toast('暂 停'); this.input.exitLock(); } else this.input.requestLock();
  }
  /** Stretch time for `dur` real seconds. */
  slow(dur, scale) { this.slowT = dur; this.slowScale = scale; }

  // ------------------------------------------------------------------ events from the player
  /**
   * A player attack connected.  `atk` is the tuning entry that produced it (light / branch / heavy / shadow dash),
   * which carries how far the blow shoves the target (`kb`) and how hard its body jolts (`shake`).
   * `sha` = 杀气 gained, `counter` = it was a counter, `shadowDash` = 影袭.
   */
  playerHitBoss(dmg, posture, heavy, stop, sha = 0, counter = false, shadowDash = false, atk = null) {
    const p = this.player, b = this.boss, h = this.hero;
    const dx = b.pos.x - p.pos.x, dz = b.pos.z - p.pos.z, d = Math.max(1e-3, Math.hypot(dx, dz));
    const kb = atk ? (atk.kb || 0) : (heavy ? 3 : 1.4), shake = atk ? (atk.shake || 0.5) : (heavy ? 1 : 0.5);
    // which blade did the cutting: the twin blades alternate hands, so the bite has to follow the trail
    const left = !!atk && atk.hand === 'L';
    // where the blade bites: the outer part of the hero's blade, pushed out to the boss's surface
    h.bonePos(left ? 'handL' : 'handR', left ? h.bladeBaseL : h.bladeBase, _a); h.bonePos(left ? 'handL' : 'handR', left ? h.bladeTipL : h.bladeTip, _b);
    _w.copy(_a).lerp(_b, 0.72);
    const ox = _w.x - b.pos.x, oz = _w.z - b.pos.z, od = Math.max(1e-3, Math.hypot(ox, oz));
    _v.set(b.pos.x + (ox / od) * b.radius * 0.85, clamp(_w.y, b.pos.y + 0.55, b.pos.y + 2.0), b.pos.z + (oz / od) * b.radius * 0.85);
    // which way the cut travels: the blade's own motion over the last frame, bent towards the line of the blow.
    // Sparks and blood then leave along the swing instead of always spraying straight ahead.
    _c.copy(_b).sub((left ? this.tipL : this.tipR)[1]);
    const tl = Math.hypot(_c.x, _c.z);
    if (this.tipValid && tl > 0.03) _d.set((_c.x / tl) * 0.7 + (dx / d) * 0.3, 0.3, (_c.z / tl) * 0.7 + (dz / d) * 0.3).normalize();
    else _d.set(dx / d, 0.35, dz / d).normalize();
    // the effect scales with the blow, not with the weapon model: a heavy blade throws chips and a dull flare,
    // a twin-blade flick barely marks the armour
    const pw = 0.55 + 0.45 * shake;
    if (p.shadow || shadowDash) this.fx.shadowBurst(_v, _d, heavy ? 1.5 : 1); else this.fx.slash(_v, _d, pw);
    if (kb >= 3) this.fx.chips(_v, _d, 0.6 + 0.4 * shake);
    this.fx.bleed(_v, _d, pw);
    this.stats.hits++;
    this.audio.hit(heavy ? 1 : 0);
    this.cam.addTrauma(0.1 + 0.14 * shake);
    if (heavy) this.cam.kick(-1.2 * shake);
    this.hitstop = Math.max(this.hitstop, stop);
    if (shadowDash) { this.slow(0.3, 0.45); this.hud.flash('shadow', 0.45); }
    p.addSha(sha + (counter ? PLAYER.sha.gainCounter : 0));
    b.takeHit(dmg, posture, { dx: dx / d, dz: dz / d, kb, shake, heavy: !!heavy });
  }
  onWeapon(id) {
    this.hud.setWeapon(id);
    this.hud.callout(WEAPONS[id].name, true);
    // the draw glints: a short cold flare where the new blade leaves the scabbard
    const h = this.hero; h.bonePos('handR', h.bladeTip, _v);
    this.fx.flares.add(_v, 0.3, [0.7, 0.85, 1.0], 0.18, 2.2);
  }
  onShadow(on) {
    const p = this.player;
    _v.set(p.pos.x, p.pos.y + 1.1, p.pos.z);
    this.fx.ink(_v, 8, 1.4);
    this.hud.flash('shadow', on ? 0.9 : 0.25);
    this.audio.shadow(on);
    // the body answers the blade: the chest opens as it catches, sags as it gutters out
    this.hero.surge(on ? 'on' : 'off', 1);
    if (on) { this.hud.callout('影子武装', true); this.cam.kick(2.2); }
  }
  onShadowDash() {
    const p = this.player;
    _v.set(p.pos.x, p.pos.y + 1.0, p.pos.z);
    this.fx.ink(_v, 7, 1.8);
    this.hud.flash('shadow', 0.5);
    this.audio.dodge(); this.audio.swing(1);
  }
  onHealStart() { this.audio.gourd(); }
  onHeal() {
    const p = this.player;
    this.hud.flash('heal', 0.9); this.hud.callout('气血回复', true);
    this.audio.heal();
    _v.set(p.pos.x, p.pos.y + 1.1, p.pos.z);
    this.fx.flares.add(_v, 0.9, [0.4, 1.0, 0.65], 0.5, 1.6);
  }
  onCounter() { this.hud.callout('反击', true); }
  onChargeReady() {
    const h = this.hero;
    h.bonePos('handR', h.bladeTip, _v);
    this.fx.flares.add(_v, 0.5, [0.6, 0.75, 1.0], 0.3, 3);
    this.audio.chargeReady();
  }
  onPlayerDead() {
    if (this.state === 'dead') return;
    this.state = 'dead'; this.stateT = 0; this.endShown = false;
    this.slow(1.6, 0.3); this.hud.setBossVisible(false); this.hud.setHint(false); this.hud.setHud(false);
    this.audio.defeat();
  }
  /**
   * Where the two weapons actually meet. When the blades are not close (the blow landed on the body, or passed
   * wide) it falls back to the point of the enemy's edge nearest the hero, so sparks never sit on the hero's arm.
   */
  bladeContact(out) {
    const h = this.hero, k = this.bossChar;
    h.bonePos('handR', h.bladeBase, _a); h.bonePos('handR', h.bladeTip, _b);
    k.bonePos('handR', k.bladeBase, _c); k.bonePos('handR', k.bladeTip, _e);
    const gap = segSeg(_a, _b, _c, _e, _c1, _c2);
    if (gap < 1.1) return out.copy(_c1).lerp(_c2, 0.5);
    _w.set(this.player.pos.x, this.player.pos.y + 1.15, this.player.pos.z);
    return out.copy(_c2).lerp(_w, 0.35);
  }

  // ------------------------------------------------------------------ events from the boss
  onBossReady() { /* the intro timer in update() hands control back to the player */ }
  onBossTelegraph(A) {
    const h = this.bossChar;
    h.bonePos('handR', h.bladeTip, _v);
    // the cue is a glint on the tip of the weapon, never a cloud over the body: it must not hide the wind-up
    if (A.unblockable) { this.fx.flares.add(_v, 0.26, [1.0, 0.12, 0.06], 0.42, 5); this.audio.warn(); }
    else this.fx.flares.add(_v, 0.15, [1.0, 0.9, 0.72], 0.2, 3);
  }
  onBossLeap() { this.audio.leap(); }
  onBossLanded(A) {
    const b = this.boss;
    this.fx.shock(b.pos.x, b.pos.z, A.hits[0].range * 0.85, 1);
    this.cam.addTrauma(0.75); this.audio.slam();
  }
  onBossPhase2() {
    this.hud.toast('铁面 · 怒');
    this.audio.roar(1); this.audio.setMusic(2);
    this.cam.addTrauma(0.5);
  }
  onBossStaggered() {
    this.hud.toast('破势'); this.audio.stagger();
    this.slow(0.5, 0.4); this.cam.addTrauma(0.3);
  }
  onBossHit(res, A) {
    const p = this.player, b = this.boss, G = p.W.guard, S = PLAYER.sha;
    const dx = p.pos.x - b.pos.x, dz = p.pos.z - b.pos.z, d = Math.max(1e-3, Math.hypot(dx, dz));
    // the clash happens where the weapons meet, not on the hero's arm
    this.bladeContact(_v);
    _d.set(dx / d, 0.4, dz / d).normalize();
    switch (res) {
      case 'hit': case 'kill':
        this.fx.slash(_v, _d, 1.3); this.fx.bleed(_v, _d, 1.3); this.audio.hurt();
        this.hud.flash('hurt', 0.9); this.hurt = 1; this.stats.hurt++;
        this.cam.addTrauma(A.heavy ? 0.7 : 0.45); this.hitstop = Math.max(this.hitstop, 0.07);
        break;
      case 'block':
        this.fx.block(_v, _d, 1); this.audio.block(0);
        this.cam.addTrauma(0.22); this.hitstop = Math.max(this.hitstop, 0.05);
        b.addPosture(G.blockPosture); p.addSha(3);
        break;
      case 'break':
        this.fx.block(_v, _d, 1.5); this.audio.block(1);
        this.hud.flash('hurt', 0.5); this.cam.addTrauma(0.6); this.hitstop = Math.max(this.hitstop, 0.08);
        b.addPosture(G.blockPosture);
        break;
      case 'parry':                                   // 弹反: the boss is thrown off balance and a counter window opens
        this.fx.parry(_v, _d, 1); this.audio.parry();
        this.hud.flash('parry', 0.8); this.flashV.set(0.07, 0.06, 0.05); this.hud.callout('完美格挡', true);
        this.cam.addTrauma(0.4); this.cam.kick(-3); this.hitstop = Math.max(this.hitstop, 0.12);
        this.slow(0.45, 0.5);
        // the spear is knocked wide: the boss's own weapon arm is thrown back, on top of its parried recoil clip
        this.bossChar.hitReact(-dx / d, -dz / d, 1.3); this.bossChar.setFlash(0.22);
        b.addPosture(G.parryPosture * (A.heavy ? 1.5 : 1));
        p.addSha(S.gainParry); p.counterT = PLAYER.counter.window;
        this.stats.parry++;
        break;
      case 'perfect':                                 // 完美闪避: time slows, the boss's posture suffers, a counter window opens
        this.hud.flash('perfect', 0.7); this.audio.perfect(); this.hud.callout('完美闪避', true);
        this.slow(PLAYER.dodge.slow, PLAYER.dodge.slowScale); this.cam.kick(4);
        _v.set(p.pos.x, p.pos.y + 1.0, p.pos.z);                  // the step leaves an ink afterimage where the blade passed
        this.fx.ink(_v, 8, 1.4); this.fx.flares.add(_v, 0.4, [0.35, 0.55, 1.0], 0.26, 1.3);
        // 残影: the body stays where it was, frozen, while the real one is already gone
        this.hero.spawnGhost([0.42, 0.62, 1.0], 0.55, 0.45);
        p.perfectT = 0.42;                                      // the rest of the dodge leaves brighter afterimages
        b.addPosture(PLAYER.dodge.posture);
        p.addSha(S.gainDodge); p.counterT = PLAYER.counter.window;
        this.stats.perfect++;
        break;
      default: break;
    }
  }
  executeHit() {
    const p = this.player, b = this.boss;
    const dx = b.pos.x - p.pos.x, dz = b.pos.z - p.pos.z, d = Math.max(1e-3, Math.hypot(dx, dz));
    _v.set(b.pos.x - (dx / d) * 0.3, b.pos.y + 1.0, b.pos.z - (dz / d) * 0.3);
    _d.set(dx / d, 0.2, dz / d).normalize();
    this.execKilled = b.executeHit();
    this.fx.slash(_v, _d, 1.8); this.fx.bleed(_v, _d, 1.5); this.audio.stab();
    this.hud.flash('parry', 0.5); this.cam.addTrauma(0.5);
    this.hitstop = Math.max(this.hitstop, 0.16); this.slow(0.7, 0.3);
    p.addSha(PLAYER.sha.gainExecute);
    this.stats.execute++;
  }
  executeRip() {
    const b = this.boss;
    _v.set(b.pos.x, b.pos.y + 1.1, b.pos.z); _d.set(0, 0.6, 0).normalize();
    this.fx.slash(_v, _d, 1.6); this.fx.splash(b.pos.x, b.pos.z, 0.8, 5);
    this.fx.bleed(_v, _d, 2.0); this.fx.blood.add(b.pos.x, b.pos.z, 1.15, 0.95);       // the pool that stays under the body
    this.audio.rip(); this.cam.addTrauma(0.6); this.hitstop = Math.max(this.hitstop, 0.1);
    b.executeRip(this.execKilled);
  }
  /** The boss tears free of an execution: a shock ring, and the hero is thrown out of reach. */
  onBossBreakFree() {
    const p = this.player, b = this.boss;
    this.hud.toast('铁面 · 震'); this.audio.roar(0);
    this.fx.shock(b.pos.x, b.pos.z, 4.4, 1.3); this.cam.addTrauma(0.65);
    const dx = p.pos.x - b.pos.x, dz = p.pos.z - b.pos.z, d = Math.max(1e-3, Math.hypot(dx, dz));
    p.kb.set(dx / d, 0, dz / d).multiplyScalar(9.5);
  }
  onBossDead() {
    if (this.state === 'dead') return;
    this.state = 'victory'; this.stateT = 0; this.endShown = false;
    this.player.locked = false; this.player.invuln = true;
    this.slow(2.0, 0.3); this.hud.setBossVisible(false); this.hud.setHint(false);
    this.hud.setHud(false);                           // the combat HUD leaves with the fight
    this.stats.dur = this.time - this.stats.t0;
    this.audio.victory();
    // a slow orbit on the fallen boss, taken from whichever side of the duel is not walled or pillared off; the
    // camera looks at the middle of the pair so that both the body and the victor stay inside the frame
    const b = this.boss, p = this.player;
    const dx = b.pos.x - p.pos.x, dz = b.pos.z - p.pos.z, d = Math.max(1e-3, Math.hypot(dx, dz)), nx = dx / d, nz = dz / d;
    const mx = (b.pos.x + p.pos.x) / 2, mz = (b.pos.z + p.pos.z) / 2, back = 4.4 + d * 0.4;
    const trySide = (s) => {
      const cx = mx - nz * s * back, cz = mz + nx * s * back;
      let ok = !this.cam.blocked(cx, cz, 0.7, 1.9);
      for (let i = 1; ok && i <= 6; i++) {
        const t = i / 7;
        if (this.cam.blocked(cx + (b.pos.x - cx) * t, cz + (b.pos.z - cz) * t, 0.35, 1.2)) ok = false;      // to the body
        if (this.cam.blocked(cx + (p.pos.x - cx) * t, cz + (p.pos.z - cz) * t, 0.35, 1.2)) ok = false;      // and to the hero
      }
      return { cx, cz, ok };
    };
    let c = null;
    for (const s of [1, -1, 0.7, -0.7]) { c = trySide(s); if (c.ok) break; }
    if (!c.ok) c = trySide(1);
    this.cam.setShot({
      pos: new THREE.Vector3(c.cx, b.pos.y + 2.0, c.cz), target: new THREE.Vector3(mx, b.pos.y + 0.9, mz),
      fov: 42, blend: 2.4, dur: 9, driftPos: new THREE.Vector3(-nx * 0.9, 0.5, -nz * 0.9), driftTarget: new THREE.Vector3(0, -0.15, 0),
    });
  }

  // ------------------------------------------------------------------ frame
  update(dtReal) {
    const inp = this.input, hud = this.hud, R = this.renderer.u, p = this.player, b = this.boss;
    this.realTime += dtReal; this.stateT += dtReal;

    switch (this.state) {
      case 'title': if (inp.takeAny()) this.beginRoam(); break;
      case 'roam': if (!this.triggered && p.pos.z < this.level.spawn.triggerZ) this.beginIntro(); break;
      case 'intro':
        if (!this.introName && this.stateT > 1.9) { this.introName = true; hud.toast('守寺人 · 铁面'); this.audio.bell(); }
        if (this.stateT > 3.4) this.beginFight();
        break;
      case 'dead':
        if (!this.endShown && this.stateT > 2.8) { this.endShown = true; hud.show('death'); inp.exitLock(); }
        if (this.endShown && this.stateT > 3.6 && inp.takeAny()) this.restart();
        break;
      case 'victory':
        if (!this.endShown && this.stateT > 4.2) { this.endShown = true; hud.setResult(this.stats); hud.show('victory'); inp.exitLock(); }
        if (this.endShown && this.stateT > 5.0 && inp.takeAny()) this.restart();
        break;
      case 'fadeout': if (this.stateT > 0.9) this.doReset(); break;
      default: break;                               // debug
    }
    if (this.state === 'roam' || this.state === 'fight') { if (inp.consume('pause')) this.togglePause(); }
    if (this.paused) { inp.takeAny(); hud.update(dtReal); return; }

    // ---- time scale: slow-mo stretches the simulation, hitstop nearly freezes it
    let scale = 1;
    if (this.slowT > 0) { this.slowT -= dtReal; scale = this.slowScale; }
    this.slowCur += (scale - this.slowCur) * Math.min(1, dtReal * 12);
    let dt = dtReal * this.slowCur;
    if (this.hitstop > 0) { this.hitstop -= dtReal; dt *= 0.05; }
    this.time += dt;
    const slow = 1 - this.slowCur;

    // ---- simulate
    p.update(dt); b.update(dt);
    if (!b.airborne) {                              // the two bodies never overlap; the player gives way
      const dx = p.pos.x - b.pos.x, dz = p.pos.z - b.pos.z, d = Math.hypot(dx, dz), min = PLAYER.radius + BOSS.radius;
      if (d < min) {
        if (d < 1e-3) { p.pos.x -= Math.sin(p.yaw) * min; p.pos.z -= Math.cos(p.yaw) * min; }
        else { const k = (min - d) / d; p.pos.x += dx * k; p.pos.z += dz * k; }
        this.level.resolve(p.pos, PLAYER.radius);
      }
    }
    this.hero.update(dt, this.time); this.bossChar.update(dt, this.time);
    this.tipR[1].copy(this.tipR[0]); this.hero.bonePos('handR', this.hero.bladeTip, this.tipR[0]);
    this.tipL[1].copy(this.tipL[0]); this.hero.bonePos('handL', this.hero.bladeTipL, this.tipL[0]);
    this.tipValid = true;
    p.late(dt); b.late(dt);
    this.fx.update(dt);

    // ---- camera
    const free = this.state === 'roam' || this.state === 'fight';
    this.cam.update(dtReal, p, b, free ? inp.lookDelta() : null, p.locked && b.alive);
    // squeezed right up against the hero's back (a wall behind, a corner): hide the body instead of filling the screen with cloth
    const near = this.cam.pos.distanceTo(_v.set(p.pos.x, p.pos.y + 1.3, p.pos.z)) < 0.9;
    if (free && near !== this.heroNear) { this.heroNear = near; this.hero.setVisible(!near); }

    // ---- HUD
    hud.setPlayer(p.hp, PLAYER.hp);
    hud.setSha(p.sha / PLAYER.sha.max, p.shadow);
    hud.setHeal(p.healN, PLAYER.heal.charges);
    hud.setWeapon(p.weapon);
    hud.setBoss(b.hp, BOSS.hp, b.posture, BOSS.posture);
    // the infused blade glows while the shadow armament burns
    this.glow += ((p.shadow ? 1 : 0) - this.glow) * Math.min(1, dtReal * 8);
    this.hero.setShadowGlow(this.glow * (0.8 + 0.2 * Math.sin(this.realTime * 9)));
    const exec = this.state === 'fight' && b.canExecute && Math.hypot(b.pos.x - p.pos.x, b.pos.z - p.pos.z) < PLAYER.execute.range;
    if (this.state === 'fight' && b.alive && (p.locked || exec)) {
      _v.set(b.pos.x, b.pos.y + (exec ? 1.15 : 1.6), b.pos.z).project(this.camera);
      const on = _v.z < 1 && Math.abs(_v.x) < 1.1 && Math.abs(_v.y) < 1.1;
      hud.setReticle((_v.x * 0.5 + 0.5) * window.innerWidth, (-_v.y * 0.5 + 0.5) * window.innerHeight, on, exec);
    } else hud.setReticle(0, 0, false, false);
    // unblockable attack: the red "危" glyph stays over the boss's head until the blow lands
    const danger = this.state === 'fight' && b.state === 'attack' && b.atk && b.atk.unblockable && b.hero.anim.t < b.atk.hits[0].t0;
    if (danger) {
      _v.set(b.pos.x, b.pos.y + 2.5, b.pos.z).project(this.camera);
      hud.setDanger((_v.x * 0.5 + 0.5) * window.innerWidth, (-_v.y * 0.5 + 0.5) * window.innerHeight, _v.z < 1);
    } else hud.setDanger(0, 0, false);
    hud.setPrompt(exec ? 'F' : null, '处决');
    hud.update(dtReal);

    // ---- post-processing driven by combat events
    this.hurt = Math.max(0, this.hurt - dtReal * 1.7);
    R.uHurt.value = this.hurt;
    this.flashV.multiplyScalar(Math.max(0, 1 - dtReal * 10));
    R.uFlash.value.copy(this.flashV);
    R.uSat.value = 0.92 - 0.32 * slow;
    R.uContrast.value = 1.06 + 0.08 * slow;

    this.focus.copy(this.debugFocus || (this.state === 'intro' ? b.pos : p.pos));
    this.audio.update(dtReal, this.focus);
  }

  // ------------------------------------------------------------------ debug / screenshots
  /**
   * Put the scene into a fixed, deterministic state for a screenshot. Returns the number of 1/60 s steps to run
   * before calling freeze() (so trails and particles have formed).
   */
  debugShot(name) {
    const lv = this.level, p = this.player, b = this.boss;
    this.state = 'debug';
    // ?shot=...&hud=1 keeps the combat HUD on, so the interface can be reviewed from stills as well as from video
    const hudOn = typeof location !== 'undefined' && new URLSearchParams(location.search).has('hud');
    this.hud.show(null); this.hud.setHud(hudOn); this.hud.setHint(hudOn); this.hud.setLetterbox(false);
    this.hero.setVisible(true);
    p.frozen = true;
    this.debugTick = null;                            // optional (i) => {} run before every simulation step
    this.debugFocus = null;                           // where the light pool and the character probe look in a fixed shot
    const mid = new THREE.Vector3(0, 0, -1.4);
    const shot = (pos, target, fov) => { this.cam.setShot({ pos, target, fov, blend: 0.01 }); this.debugFocus = new THREE.Vector3(target.x, 0, target.z); };
    const face = () => {
      p.pos.set(mid.x, 0, mid.z + 1.3); b.pos.set(mid.x, 0, mid.z - 1.3);
      p.pos.y = lv.heightAt(p.pos.x, p.pos.z); b.pos.y = lv.heightAt(b.pos.x, b.pos.z);
      p.yaw = Math.PI; b.yaw = 0;
    };
    if (name === 'victory') {                        // the result screen: the boss falls and the camera settles on him
      this.state = 'fight'; this.hud.setBossVisible(true);
      this.stats = { t0: this.time - 41, dur: 0, parry: 3, perfect: 1, execute: 1, hurt: 2, hits: 18 };
      face(); b.state = 'pose'; b.hero.anim.stop(0);
      b.hp = 0; b.die();
      return 290;                                     // past the 4.2 s at which the screen comes up
    }
    if (name === 'lock' || name === 'lockclose') {    // the real lock-on camera, to check that the hero never hides the enemy
      this.state = 'fight'; this.cam.clearShot(0.01);
      if (hudOn) this.hud.setBossVisible(true);
      const gap = name === 'lockclose' ? 1.8 : 3.4;
      p.pos.set(mid.x, 0, mid.z + gap / 2); b.pos.set(mid.x, 0, mid.z - gap / 2);
      p.pos.y = lv.heightAt(p.pos.x, p.pos.z); b.pos.y = lv.heightAt(b.pos.x, b.pos.z);
      p.yaw = Math.PI; b.yaw = 0; p.locked = true;
      b.state = 'pose'; b.hero.anim.stop(0);
      this.cam.snap(p);
      return 150;                                    // long enough for the rig to settle on the lock-on framing
    }
    if (name === 'combat' || name === 'shadow') {
      this.state = 'fight';                           // a live fight state: the cut really lands (blood, sparks, hitstop)
      if (hudOn) this.hud.setBossVisible(true);
      face(); b.state = 'pose'; b.hero.anim.stop(0);
      if (name === 'shadow') { p.sha = PLAYER.sha.max; p.shadow = true; p.paintTrails(); this.glow = 1; }
      p.startLight(0); b.hero.anim.play(b.hero.clips.sweep, { fade: 0.1, start: 0.38 });
      shot(new THREE.Vector3(mid.x + 3.5, 1.5, mid.z + 1.7), new THREE.Vector3(mid.x, 1.15, mid.z), 44);   // more side-on: the hero's hat stays clear of the boss
      return 13;
    }
    if (name === 'parry') {
      this.state = 'fight';
      if (hudOn) this.hud.setBossVisible(true);
      face(); b.startAttack('thrust');                // the real thrust: the guard raised at the last moment parries it
      p.frozen = false;
      this.debugTick = (i) => { if (i === 33) this.input.down.add('KeyL'); };
      shot(new THREE.Vector3(mid.x - 3.3, 1.45, mid.z + 0.7), new THREE.Vector3(mid.x, 1.2, mid.z), 42);   // profile: the clash is not hidden behind the hero
      return 42;                                    // just after the blade meets the guard (before the boss recoils)
    }
    if (name === 'execute') {
      face(); b.state = 'pose'; b.poseIkFeet = 0; b.hero.ikFeet = 0; b.hero.anim.stop(0);
      b.hero.anim.play(b.hero.clips.stagger, { fade: 0, start: 1.2 });
      p.startExecute();
      shot(new THREE.Vector3(mid.x + 2.0, 1.25, mid.z + 1.7), new THREE.Vector3(mid.x, 1.0, mid.z), 38);
      return 27;
    }
    if (name === 'thrust' || name === 'spin' || name === 'cross' || name === 'cleave') {   // 派生技: the branch moves, caught on the hit
      this.state = 'fight';
      if (hudOn) this.hud.setBossVisible(true);
      face(); b.state = 'pose'; b.hero.anim.stop(0);
      if (name === 'cross') p.setWeapon('twin', true); else if (name === 'cleave') p.setWeapon('great', true);
      p.frozen = false;
      const n = name === 'spin' ? 2 : 1, want = { thrust: 'jianThrust', spin: 'jianSpin', cross: 'twinHeavy', cleave: 'greatHeavy' }[name];
      let k = 0, stop = -1;
      this.debugTick = () => {
        if (stop >= 0) { if (--stop <= 0) this.paused = true; return; }
        if (p.state === 'move' && k < n) { p.startLight(k); k++; return; }
        // a real chain: the heavy button goes down at the cancel point of the last light cut
        if (p.state === 'attack' && p.atk && p.W.light.includes(p.atk) && k >= n && p.hero.anim.t >= p.atk.cancel - 0.03) { p.buf = 'heavy'; p.bufT = 0.3; return; }
        if (p.state === 'attack' && p.atk && p.atk.clip === want && p.hitIdx > 0) stop = 3;
      };
      shot(new THREE.Vector3(mid.x + 3.4, 1.5, mid.z + 1.6), new THREE.Vector3(mid.x, 1.15, mid.z), 44);
      return 150;                                   // the tick stops itself two frames after the branch move lands
    }
    if (name === 'block') {                          // 普通格挡: the guard was already up - compare it with the parry burst
      this.state = 'fight';
      if (hudOn) this.hud.setBossVisible(true);
      face(); b.startAttack('thrust');
      p.frozen = false;
      this.debugTick = (i) => { if (i === 3) this.input.down.add('KeyL'); };
      shot(new THREE.Vector3(mid.x - 3.3, 1.45, mid.z + 0.7), new THREE.Vector3(mid.x, 1.2, mid.z), 42);
      return 42;
    }
    if (name === 'ghost') {                          // 完美闪避: the frozen afterimages the step leaves behind
      this.state = 'fight';
      if (hudOn) this.hud.setBossVisible(true);
      face(); b.startAttack('leap');
      p.frozen = false;
      let pressed = false, stop = -1;
      this.debugTick = () => {
        if (stop >= 0) { if (--stop <= 0) this.paused = true; return; }
        const a = b.atk;
        if (!pressed && a && b.state === 'attack' && b.hero.anim.t >= a.hits[0].t0 - 0.1) { pressed = true; this.input.pressed.add('Space'); this.input.down.add('Space'); }
        if (p.perfectT > 0) stop = 9;
      };
      shot(new THREE.Vector3(mid.x - 4.6, 1.7, mid.z + 2.4), new THREE.Vector3(mid.x, 1.1, mid.z + 0.6), 48);
      return 150;
    }
    if (name === 'blood') {                         // ground review: a few cuts and an execution have stained the stone
      face(); b.state = 'pose'; b.hero.anim.stop(0);
      for (const [ox, oz] of [[0.5, 0.4], [-0.7, 0.2], [0.2, -0.5], [1.0, -0.3], [-0.4, 0.9], [0.1, 0.1]]) {
        _v.set(b.pos.x + ox, b.pos.y + 1.2, b.pos.z + oz); _d.set(ox, 0.4, oz).normalize();
        this.fx.bleed(_v, _d, 1.4);
      }
      this.fx.blood.add(b.pos.x, b.pos.z, 1.15, 0.95);                              // the pool under the body
      shot(new THREE.Vector3(mid.x + 2.4, 2.5, mid.z + 2.7), new THREE.Vector3(mid.x, 0.25, mid.z), 40);
      return 90;                                     // long enough for every pool to finish spreading
    }
    if (name === 'boss') {                          // character review: the boss under the lantern light
      b.pos.set(0, 0, -1.4); b.pos.y = lv.heightAt(0, -1.4); b.yaw = 0.35; b.state = 'pose'; b.hero.anim.stop(0);
      p.pos.set(0, 0, 9.5); p.pos.y = lv.heightAt(0, 9.5); p.yaw = Math.PI;
      shot(new THREE.Vector3(1.7, 1.5, 3.3), new THREE.Vector3(0, 1.25, -1.4), 36);
      return 70;
    }
    if (name === 'heroback') {                      // character review: the hero's cloak and hair from behind, as in play
      p.pos.set(0, 0, 6.0); p.pos.y = lv.heightAt(0, 6.0); p.yaw = Math.PI - 0.35;
      b.pos.set(0, 0, -5.6); b.pos.y = lv.heightAt(0, -5.6);
      shot(new THREE.Vector3(0.75, 1.62, 8.35), new THREE.Vector3(0, 1.18, 6.0), 40);
      return 70;
    }
    if (name === 'herofront' || name === 'hero' || name === 'twin' || name === 'great') {   // character review, under the lantern
      p.pos.set(0, 0, -1.4); p.pos.y = lv.heightAt(0, -1.4); p.yaw = 0.3;
      b.pos.set(0, 0, -5.6); b.pos.y = lv.heightAt(0, -5.6);
      p.setWeapon(name === 'twin' ? 'twin' : name === 'great' ? 'great' : 'jian', true);
      if (name === 'herofront') shot(new THREE.Vector3(0.32, 1.46, 0.1), new THREE.Vector3(0, 1.62, -1.4), 30);   // from below the brim: the face reads
      else if (name === 'hero') {          // the official shot: standing by the west stone lantern, three-quarter front, its warm light on the face
        p.pos.set(-2.2, 0, -2.3); p.pos.y = lv.heightAt(-2.2, -2.3); p.yaw = -1.75;
        shot(new THREE.Vector3(-4.6, 1.45, -0.8), new THREE.Vector3(-2.2, 1.12, -2.3), 40);       // far enough back to keep the hat and the hem in frame
      } else shot(new THREE.Vector3(1.6, 1.25, 0.95), new THREE.Vector3(0, 0.98, -1.4), 42);
      return 70;
    }
    if (name === 'heal') {
      p.pos.set(0, 0, -1.4); p.pos.y = lv.heightAt(0, -1.4); p.yaw = 0.5;
      b.pos.set(0, 0, -5.6); b.pos.y = lv.heightAt(0, -5.6);
      p.hp = 40; p.startHeal();
      shot(new THREE.Vector3(1.9, 1.7, 0.6), new THREE.Vector3(0, 1.15, -1.4), 40);       // wide enough for the gourd, the arm and the green flash
      return 38;
    }
    if (name === 'spawn') {                         // the roam camera at the spawn point: the gate wall is right behind the hero
      this.state = 'roam'; this.cam.clearShot(0.01);
      p.pos.set(lv.spawn.player.x, 0, lv.spawn.player.z); p.pos.y = lv.heightAt(p.pos.x, p.pos.z); p.yaw = Math.PI;
      b.pos.set(0, 0, -5.6); b.pos.y = lv.heightAt(0, -5.6);
      this.cam.snap(p);
      return 120;                                   // long enough for the boom and the swing-to-open-space to settle
    }
    if (name === 'wall') {                          // backed against the west wall: the boom is cut, the rig swings to open space
      this.state = 'roam'; this.cam.clearShot(0.01);
      p.pos.set(-10.2, 0, 4.0); p.pos.y = lv.heightAt(-10.2, 4.0); p.yaw = Math.PI / 2;
      b.pos.set(0, 0, -5.6); b.pos.y = lv.heightAt(0, -5.6);
      this.cam.snap(p);
      return 150;
    }
    if (name === 'hurt') {                         // taking a hit, through the real lock-on camera: the red must stay at the frame edges
      this.state = 'fight'; this.cam.clearShot(0.01);
      if (hudOn) this.hud.setBossVisible(true);
      p.pos.set(mid.x, 0, mid.z + 1.3); b.pos.set(mid.x, 0, mid.z - 1.3);
      p.pos.y = lv.heightAt(p.pos.x, p.pos.z); b.pos.y = lv.heightAt(b.pos.x, b.pos.z);
      p.yaw = Math.PI; b.yaw = 0; p.locked = true;
      b.startAttack('thrust'); p.frozen = false;
      this.cam.snap(p);
      return 44;                                    // a few frames after the blade lands
    }
    if (name === 'perfect') {                      // 完美闪避: the leap lands where the hero stood; the step out of it lands inside the i-frames
      this.state = 'fight';
      if (hudOn) this.hud.setBossVisible(true);
      face(); b.startAttack('leap');
      p.frozen = false;
      let pressed = false;
      this.debugTick = () => {
        const a = b.atk;
        if (!pressed && a && b.state === 'attack' && b.hero.anim.t >= a.hits[0].t0 - 0.1) { pressed = true; this.input.pressed.add('Space'); this.input.down.add('Space'); }
      };
      shot(new THREE.Vector3(mid.x - 5.2, 1.9, mid.z + 1.9), new THREE.Vector3(mid.x, 1.1, mid.z + 0.5), 50);   // wide: the hero's step out of the landing stays in frame
      return 68;                                    // a few frames after the landing: the ink afterimage, the callout, the slowed time
    }
    if (name === 'switch') {                       // 换武器: the sheathe-and-draw flourish, twin blades in hand afterwards
      p.pos.set(0, 0, -1.4); p.pos.y = lv.heightAt(0, -1.4); p.yaw = 0.3;
      b.pos.set(0, 0, -5.6); b.pos.y = lv.heightAt(0, -5.6);
      p.setWeapon('jian', true); p.frozen = false;
      this.debugTick = (i) => { if (i === 3) this.input.pressed.add('Digit2'); };
      shot(new THREE.Vector3(1.6, 1.3, 0.95), new THREE.Vector3(0, 1.05, -1.4), 42);
      return 13;                                    // just after the new weapon is drawn (switchAt 0.15 s)
    }
    const c = lv.cameras[name];
    if (c) shot(c.pos, c.target, c.fov || 45);
    if (name === 'gate') this.hero.setVisible(false);        // the title composition: the courtyard seen from the gate
    return 30;
  }
  /** Skip the title and the intro and go straight into the fight (testing). */
  debugFight() {
    const p = this.player, b = this.boss;
    this.beginRoam();
    p.pos.set(0, 0, 1.2); p.pos.y = this.level.heightAt(p.pos.x, p.pos.z);
    b.wake(); b.state = 'chase'; b.stateT = 0; b.cool = 1.0; b.hero.anim.stop(0);
    this.triggered = true;
    this.beginFight();
  }
  /** Stop both characters on their current pose. */
  freeze() {
    this.player.hero.anim.speed = 0; this.bossChar.anim.speed = 0;
    // keep the blade's ribbon in a frozen swing; in any other pose a forced ribbon is a sheet of light with no
    // swing behind it (the weapon-switch still used to show a pale slab on the ground)
    this.player.forceTrail = ['attack', 'charge', 'shadowdash', 'execute'].includes(this.player.state);
  }
}
