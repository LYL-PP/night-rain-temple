// Player controller: camera-relative movement, weapon switching, light combos, charged heavies, the shadow
// armament (杀气 gauge, shadow dash), healing gourd, dodge with i-frames, guard / parry, counters and execution.
// Round 6 adds the aerial wuxia moves (launcher, air slashes, air dash, plunge), one ultimate per weapon,
// dodge variants that follow the stick, and the held state used by the boss's two-handed grab.
import * as THREE from 'three';
import { PLAYER, WEAPONS, WEAPON_ORDER, AIR, ULTS, angDiff, turnTo, yawTo, inArc, clamp, lerp } from './combat.js';

const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3();
const BUFFERED = ['light', 'heavy', 'dodge', 'execute', 'heal'];
const SHADOW_TRAIL = [0.72, 0.22, 1.0];
// 刀光: the crescent each weapon leaves in the air.  长剑 = a long cold needle of an arc, 双刀 = short cyan fans,
// 重刃 = a wide, heavy orange crescent.  (Round 6b, read off the reference recording at 1:16 / 2:36 / 2:44.)
const ARC = {
  jian: { radius: 1.9, span: 2.3, width: 0.26, color: [0.86, 0.94, 1.0], intensity: 1.5 },
  twin: { radius: 1.55, span: 2.1, width: 0.2, color: [0.6, 0.92, 1.0], intensity: 1.3 },
  great: { radius: 2.4, span: 2.8, width: 0.42, color: [1.0, 0.74, 0.42], intensity: 1.7 },
};

export class Player {
  constructor(hero, game) {
    this.hero = hero; this.game = game;
    this.pos = hero.pos;
    this.vel = new THREE.Vector3(); this.kb = new THREE.Vector3(); this.dir = new THREE.Vector3(0, 0, -1);
    this.trail = game.fx.trail({ color: [0.42, 0.58, 1.0], intensity: 0.78, life: 0.14 });
    this.trailL = game.fx.trail({ color: [0.42, 0.58, 1.0], intensity: 0.78, life: 0.14 });
    this.trailDark = game.fx.trail({ color: [0.015, 0.0, 0.04], intensity: 0.92, life: 0.24, dark: true });
    this.trailDarkL = game.fx.trail({ color: [0.015, 0.0, 0.04], intensity: 0.92, life: 0.24, dark: true });
    this.stepPh = 0; this.inkT = 0;
    this.reset();
  }

  get alive() { return this.state !== 'dead'; }
  get busy() { return this.state !== 'move'; }
  get W() { return WEAPONS[this.weapon]; }
  /** Height above the stone: a real number, driven by vy and gravity (or by an ultimate's scripted arc). */
  get height() { return this.pos.y - this.game.level.heightAt(this.pos.x, this.pos.z); }

  reset() {
    const g = this.game, s = g.level.spawn;
    this.pos.set(s.player.x, 0, s.player.z); this.pos.y = g.level.heightAt(this.pos.x, this.pos.z);
    this.vel.set(0, 0, 0); this.kb.set(0, 0, 0);
    this.yaw = yawTo(this.pos.x, this.pos.z, s.boss.x, s.boss.z);
    this.hero.face(this.yaw);
    this.hp = PLAYER.hp;
    this.state = 'move'; this.stateT = 0; this.combo = -1; this.atk = null;
    this.atkHeavy = false; this.atkCounter = false; this.atkDmg = 0; this.atkPosture = 0; this.atkRange = 0; this.hitIdx = 0; this.execStage = 0;
    this.arcDone = false;
    this.buf = null; this.bufT = 0; this.charge = 0; this.chargeMax = 1; this.chargeCue = false;
    this.iframes = 0; this.guarding = false; this.guardT = 9; this.guardOff = 9; this.counterT = 0;
    this.ghostT = 0; this.perfectT = 0;
    this.locked = false; this.invuln = false; this.frozen = false; this.forceTrail = false;
    this.sha = 0; this.shadow = false; this.healN = PLAYER.heal.charges; this.healed = false;
    this.nextWeapon = 'jian'; this.switched = false; this.dashDist = 0;
    // round 6
    this.vy = 0; this.airborne = false; this.airMode = 'phys'; this.airKind = null; this.airHit = false; this.dashT = 0;
    this.ult = 0; this.ultW = null; this.ultIdx = 0; this.ultSlow = false; this.ultShake = false; this.ultAirSet = false;
    this.ultFrom = new THREE.Vector3(); this.ultTo = new THREE.Vector3();
    this.spinYaw = 0; this.through = false; this.heldBy = null; this.dashCd = 0; this.lockKeep = false;
    this.hero.anim.stop(0); this.hero.ikHand = 0; this.hero.ikFeet = 1; this.hero.vx = 0; this.hero.vz = 0;
    this.setWeapon('jian', true);
    this.trail.samples.length = 0; this.trailL.samples.length = 0; this.trailDark.samples.length = 0; this.trailDarkL.samples.length = 0;
  }

  setState(s) { this.state = s; this.stateT = 0; }
  toMove(fade) { this.setState('move'); this.guarding = false; this.spinYaw = 0; this.through = false; this.hero.anim.stop(fade); }

  // ------------------------------------------------------------------ weapons / 杀气 / 药 / 绝技
  paintTrails() {
    const col = this.shadow ? SHADOW_TRAIL : this.W.trail;
    this.trail.mat.uniforms.uColor.value.fromArray(col); this.trailL.mat.uniforms.uColor.value.fromArray(col);
  }
  setWeapon(id, silent) {
    this.weapon = id; this.hero.setWeapon(id); this.paintTrails();
    this.trailL.samples.length = 0; this.trailDarkL.samples.length = 0;
    if (!silent) this.game.onWeapon(id);
  }
  canSwitch() {
    switch (this.state) {
      case 'move': case 'charge': return true;
      case 'attack': return this.hero.anim.t >= this.atk.cancel;
      case 'dodge': return this.stateT >= 0.3;
      case 'parry': return this.stateT >= 0.16;
      case 'land': return this.stateT >= AIR.land.cancel;
      case 'heal': return this.healed;
      default: return false;
    }
  }
  startSwitch(id) {
    this.setState('switch'); this.nextWeapon = id; this.switched = false; this.guarding = false;
    this.hero.anim.play(this.hero.clip('switch'), { fade: 0.06 });
    this.game.audio.sheath();
  }
  addSha(v) { this.sha = clamp(this.sha + v, 0, PLAYER.sha.max); }
  addUlt(v) { this.ult = clamp(this.ult + v, 0, PLAYER.ult.max); }
  setShadow(on) {
    if (on === this.shadow) return;
    if (on && this.sha < PLAYER.sha.min) { this.game.hud.callout('杀气不足'); this.game.audio.tick(); return; }
    this.shadow = on; this.paintTrails();
    this.game.onShadow(on);
  }
  startHeal() {
    const g = this.game;
    if (this.healN <= 0) { g.hud.callout('药已尽'); return; }
    if (this.hp >= PLAYER.hp - 0.5) { g.hud.callout('气血充盈'); return; }
    this.setState('heal'); this.healed = false; this.guarding = false;
    this.hero.anim.play(this.hero.clips.heal, { fade: 0.1 });
    g.onHealStart();
  }

  // ------------------------------------------------------------------ actions
  /** Start an attack from its tuning entry `a`.  o: { combo, counter, switchAtk, heavy, dmg, posture, speed, fade } */
  startMove(a, o = {}) {
    const W = this.W, P = PLAYER, counter = !!o.counter;
    const mul = (this.shadow ? P.sha.dmg : 1) * (counter ? P.counter.dmg : 1);
    const pm = (this.shadow ? P.sha.posture : 1) * (counter ? P.counter.posture : 1) * (o.switchAtk ? P.switchPosture : 1);
    this.setState('attack'); this.combo = o.combo === undefined ? -1 : o.combo;
    this.atk = a; this.atkHeavy = !!o.heavy; this.atkCounter = counter; this.hitIdx = 0; this.guarding = false;
    this.arcDone = false;
    this.spinYaw = 0;
    this.atkDmg = (o.dmg !== undefined ? o.dmg : a.dmg) * mul; this.atkPosture = (o.posture !== undefined ? o.posture : a.posture) * pm;
    this.atkRange = a.range + W.reach + (this.shadow ? P.sha.reach : 0);
    this.trailHand = a.hand || 'R';
    this.hero.anim.play(this.hero.clips[a.clip], { fade: o.fade !== undefined ? o.fade : 0.07, speed: (o.speed || W.speed) * (this.shadow ? P.sha.speed : 1) * (counter ? 1.15 : 1) });
    this.game.audio.swing(o.heavy ? 1 : 0);
    if (a.ground) this.game.onGroundHit(a.ground, this.pos.x + Math.sin(this.yaw) * (a.range * 0.7), this.pos.z + Math.cos(this.yaw) * (a.range * 0.7), a);
    if (counter) this.game.onCounter();
  }
  startLight(i, o = {}) { this.startMove(this.W.light[i], Object.assign({ combo: i }, o)); }
  /**
   * 派生技: the heavy button pressed inside a light chain.  Returns false when this chain step has no branch
   * (the caller then falls back to the charged heavy).
   */
  startBranch(i) {
    const b = this.W.branch && this.W.branch[i];
    if (!b) return false;
    if (b.heavy !== undefined) {
      const a = this.W.heavy, k = b.heavy;
      this.startMove(a, { heavy: true, dmg: lerp(a.dmg[0], a.dmg[1], k), posture: lerp(a.posture[0], a.posture[1], k), speed: b.speed, fade: 0.05 });
      return true;
    }
    this.startMove(b, { heavy: false, fade: 0.06 });
    this.game.hud.callout(b.name, true);
    return true;
  }
  startCharge() {
    const W = this.W;
    this.setState('charge'); this.charge = 0; this.chargeMax = W.charge.time; this.chargeCue = false; this.guarding = false;
    this.hero.anim.play(this.hero.clips[W.charge.clip], { fade: 0.12 });
    this.game.audio.charge();
  }
  startHeavy(k) {
    const a = this.W.heavy;
    this.startMove(a, { heavy: true, dmg: lerp(a.dmg[0], a.dmg[1], k), posture: lerp(a.posture[0], a.posture[1], k), fade: 0.05 });
  }
  /** 影袭: while the shadow armament burns, the heavy button becomes a dash cut through the target. */
  startShadowDash() {
    const S = PLAYER.shadowDash, b = this.game.boss, g = this.game;
    const dx = b.pos.x - this.pos.x, dz = b.pos.z - this.pos.z, d = Math.hypot(dx, dz) || 1;
    if (b.alive && g.state === 'fight' && d < 11) { this.yaw = Math.atan2(dx, dz); this.dashDist = clamp(d - 1.35, 1.2, S.dist); } else this.dashDist = S.dist;
    this.setState('shadowdash'); this.guarding = false; this.iframes = S.dur + 0.05; this.hitDone = false; this.trailHand = 'RL'; this.ghostT = 0;
    this.dashCd = S.cd || 0;
    this.hero.anim.play(this.hero.clips.shadowdash, { fade: 0.05 });
    g.onShadowDash();
  }
  startDodge(mx, mz, moving) {
    if (moving) this.dir.set(mx, 0, mz).normalize(); else this.dir.set(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
    this.setState('dodge'); this.guarding = false; this.ghostT = 0; this.spinYaw = 0;
    if (!this.locked && moving) this.yaw = Math.atan2(this.dir.x, this.dir.z);
    // 身法: the step follows the stick - a back-step, a side-step or a forward roll - instead of one clip for all
    const fwd = moving ? this.dir.x * Math.sin(this.yaw) + this.dir.z * Math.cos(this.yaw) : -1;
    const clip = !moving || fwd < -0.45 ? 'dodgeBack' : Math.abs(fwd) < 0.45 ? 'dodgeSide' : 'dodge';
    this.hero.anim.play(this.hero.clips[clip], { fade: 0.06 });
    this.game.audio.dodge();
    this.game.fx.splash(this.pos.x, this.pos.z, 0.8, 4);
  }
  startExecute() {
    const b = this.game.boss;
    this.setState('execute'); this.invuln = true; this.guarding = false; this.execStage = 0; this.locked = false; this.trailHand = 'R';
    this.yaw = yawTo(this.pos.x, this.pos.z, b.pos.x, b.pos.z);
    this.hero.anim.play(this.hero.clips.execute, { fade: 0.1 });
    this.game.audio.execute();
  }

  // ------------------------------------------------------------------ aerial moves
  /** kind: 'rise' (腾空斩, launches the hero) | 'slash' (空中斩, keeps him aloft) | 'plunge' (下劈) */
  startAir(kind) {
    const A = AIR[kind], g = this.game;
    this.setState('air'); this.airKind = kind; this.airHit = false; this.guarding = false; this.atk = null; this.spinYaw = 0;
    this.arcDone = false;
    this.airborne = true; this.airMode = 'phys';
    if (kind === 'rise') this.vy = A.vy; else if (kind === 'slash') this.vy = Math.max(this.vy, A.hang); else this.vy = A.vy;
    this.vy = Math.min(this.vy, AIR.maxUp);
    this.trailHand = A.hand;
    this.hero.anim.play(this.hero.clips[A.clip], { fade: 0.06 });
    g.audio.swing(kind === 'plunge' ? 1 : 0);
    g.onAirStart(kind);
  }
  startAirDash(mx, mz, moving) {
    const D = AIR.dash;
    if (moving) this.dir.set(mx, 0, mz).normalize(); else this.dir.set(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
    this.setState('air'); this.airKind = 'dash'; this.dashT = 0; this.airHit = true; this.vy = D.vy; this.iframes = D.dur + 0.06; this.ghostT = 0;
    this.hero.anim.play(this.hero.clips.dodge, { fade: 0.06, speed: 1.2 });
    this.game.audio.dodge();
  }
  /** Back on the stone. A plunge lands with a radial shock. */
  land() {
    const g = this.game, plunge = this.state === 'air' && this.airKind === 'plunge';
    this.airborne = false; this.vy = 0; this.pos.y = g.level.heightAt(this.pos.x, this.pos.z);
    if (this.state === 'ult') return;
    if (plunge && !this.airHit) {
      const A = AIR.plunge, b = g.boss;
      this.airHit = true;
      if (b.alive && g.state === 'fight' && inArc(this.pos.x, this.pos.z, this.yaw, b.pos.x, b.pos.z, b.radius, A.range + this.W.reach, 6.3)) {
        g.playerHitBoss(A.dmg * (this.shadow ? PLAYER.sha.dmg : 1), A.posture * (this.shadow ? PLAYER.sha.posture : 1), true, A.stop, A.sha, false, false, A);
      }
    }
    this.setState('land'); this.airKind = null;
    this.hero.anim.play(this.hero.clips.land, { fade: 0.05 });
    g.onLand(plunge);
  }

  // ------------------------------------------------------------------ ultimate (绝技)
  canUlt() {
    switch (this.state) {
      case 'move': case 'charge': case 'land': return true;
      case 'attack': return this.hero.anim.t >= this.atk.cancel;
      case 'dodge': return this.stateT >= 0.3;
      case 'parry': return this.stateT >= 0.16;
      default: return false;
    }
  }
  startUlt() {
    const g = this.game, U = ULTS[this.weapon];
    if (this.ult < PLAYER.ult.max) { g.hud.callout('绝技未满'); g.audio.tick(); return false; }
    const b = g.boss;
    this.ult = 0; this.ultW = U; this.setState('ult'); this.invuln = true; this.guarding = false; this.spinYaw = 0;
    this.ultIdx = 0; this.ultSlow = false; this.ultShake = false; this.ultAirSet = false; this.trailHand = this.weapon === 'twin' ? 'RL' : 'R';
    this.ultArcs = {};
    if (b.alive && g.state === 'fight') this.yaw = yawTo(this.pos.x, this.pos.z, b.pos.x, b.pos.z);
    this.hero.anim.play(this.hero.clips[U.clip], { fade: 0.08, speed: 1 });
    g.onUltStart(this.weapon, U);
    return true;
  }

  // ------------------------------------------------------------------ grabbed by the boss
  /** 擒拿: the boss has both hands on the hero. The boss drives the position until it throws him. */
  grabbed() {
    // lock-on is not lost by being grabbed: the player keeps his target through the throw (it is dropped only while held,
    // because the boss drives the body) and gets it back the moment he is on his feet again
    this.lockKeep = this.locked;
    this.setState('held'); this.guarding = false; this.locked = false; this.vy = 0; this.airborne = false; this.spinYaw = 0;
    this.vel.set(0, 0, 0); this.kb.set(0, 0, 0); this.buf = null;
    this.hero.anim.play(this.hero.clips.held, { fade: 0.1 });
  }
  /** 擒拿判定: true when the boss's hands close on the hero. Dodge i-frames, an ultimate and real height evade it. */
  tryGrab() {
    const P = PLAYER;
    if (this.state === 'dead' || this.invuln || this.state === 'held' || this.state === 'ult') return false;
    if (this.airborne && this.height > 0.9) return false;
    if (this.state === 'dodge' && this.stateT >= P.dodge.i0 && this.stateT <= P.dodge.i1) return false;
    if (this.iframes > 0) return false;
    this.grabbed();
    return true;
  }
  /** Thrown clear: the damage of the throw, then a long stumble. */
  thrown(dx, dz, dist, dmg) {
    const g = this.game;
    this.hp -= dmg;
    if (this.hp <= 0) { this.die(); return; }
    this.setState('hit'); this.iframes = 0.9; this.heldBy = null;
    this.locked = !!this.lockKeep && g.boss.alive;
    this.kb.set(dx, 0, dz).multiplyScalar(dist * 7);        // kb decays at 7/s, so the body travels about `dist` metres
    this.yaw = Math.atan2(-dx, -dz);
    this.hero.anim.play(this.hero.clips.hit, { fade: 0.05 });
  }

  die() {
    this.hp = 0; this.setState('dead'); this.guarding = false; this.locked = false; this.invuln = false;
    this.airborne = false; this.vy = 0; this.spinYaw = 0; this.through = false;
    if (this.shadow) { this.shadow = false; this.paintTrails(); }
    this.hero.anim.play(this.hero.clips.death, { fade: 0.08 });
    this.game.onPlayerDead();
  }

  /**
   * An enemy attack connects. Returns 'miss' | 'perfect' | 'parry' | 'block' | 'break' | 'hit' | 'kill'.
   * a = { dmg, dx, dz (unit, attacker -> player), unblockable, heavy, air }
   */
  takeHit(a) {
    const P = PLAYER, g = this.game, h = this.hero, G = this.W.guard;
    if (this.state === 'dead' || this.invuln || this.state === 'held') return 'miss';
    // a blade swung along the ground passes under a body that is really in the air; an aerial attack does not
    if (this.airborne && this.height > 1.15 && !a.air) return 'miss';
    if (this.state === 'dodge' && this.stateT >= P.dodge.i0 && this.stateT <= P.dodge.i1) return this.stateT <= P.dodge.perfect ? 'perfect' : 'miss';
    if (this.iframes > 0) return 'miss';
    const from = Math.atan2(-a.dx, -a.dz);                       // direction that faces the attacker
    const front = Math.abs(angDiff(from, this.yaw)) < 1.3;
    if (this.guarding && front && !a.unblockable) {
      if (this.guardT <= this.parryWindow) {
        this.setState('parry');
        h.anim.play(h.clip('parry'), { fade: 0.03 });
        return 'parry';
      }
      this.hp -= a.dmg * G.chip;
      this.kb.set(a.dx, 0, a.dz).multiplyScalar(a.heavy ? 5.2 : 3.2);
      if (this.hp <= 0) { this.die(); return 'kill'; }
      if (a.heavy) {
        this.setState('stagger'); this.guarding = false;
        h.anim.play(h.clips.stagger, { fade: 0.06 });
        return 'break';
      }
      this.setState('guardHit');
      h.anim.play(h.clip('guardHit'), { fade: 0.03 });
      return 'block';
    }
    this.hp -= a.dmg; this.guarding = false;
    this.kb.set(a.dx, 0, a.dz).multiplyScalar(a.heavy ? 7.5 : 4.6);
    this.yaw = from;
    if (this.hp <= 0) { this.die(); return 'kill'; }
    this.setState('hit'); this.iframes = P.hitIFrames; this.airborne = false; this.vy = 0;
    h.anim.play(h.clips.hit, { fade: 0.05 });
    return 'hit';
  }
  get parryWindow() { return this.guardOff < 0.35 ? PLAYER.guard.window * 0.4 : PLAYER.guard.window; }

  // ------------------------------------------------------------------ per-frame
  update(dt) {
    const g = this.game, inp = g.input, h = this.hero, P = PLAYER, lv = g.level, boss = g.boss;
    this.stateT += dt; this.iframes = Math.max(0, this.iframes - dt); this.counterT = Math.max(0, this.counterT - dt); this.perfectT = Math.max(0, this.perfectT - dt);
    this.dashCd = Math.max(0, this.dashCd - dt);
    this.guardT += dt; this.guardOff += dt;
    this.bufT -= dt; if (this.bufT <= 0) this.buf = null;
    if (this.shadow) { this.sha -= P.sha.drain * dt; if (this.sha <= 0) { this.sha = 0; this.setShadow(false); } }

    const bx = boss.pos.x, bz = boss.pos.z, dB = Math.hypot(bx - this.pos.x, bz - this.pos.z);
    const foe = boss.alive && g.state === 'fight';
    if (!this.frozen && inp.consume('lock')) { if (foe) { this.locked = !this.locked; g.audio.tick(); } }
    if (this.locked && !foe) this.locked = false;

    // camera-relative stick
    const ax = this.frozen ? { x: 0, y: 0 } : inp.moveAxis();
    const cy = g.cam.yaw, sn = Math.sin(cy), cs = Math.cos(cy);
    let mx = -sn * ax.y + cs * ax.x, mz = -cs * ax.y - sn * ax.x;
    const ml = Math.hypot(mx, mz);
    if (ml > 1) { mx /= ml; mz /= ml; }
    const moving = ml > 0.12;
    // the buffer has to outlast the slowest wind-up in the game (the great blade's first cut, hitstop included),
    // or a branch pressed early in a heavy swing is silently dropped
    if (!this.frozen) for (const a of BUFFERED) if (inp.wasPressed(a)) { this.buf = a; this.bufT = 0.36; }
    const take = (a) => { if (this.buf === a) { this.buf = null; return true; } return false; };
    const canExec = () => boss.canExecute && dB < P.execute.range;
    const light = (i) => { if (this.counterT > 0) { this.counterT = 0; this.startLight(i, { counter: true }); } else this.startLight(i); };
    // 影袭 has a cooldown of its own: while it is recharging the heavy button is a plain (uncharged) heavy cut
    const heavy = () => { if (this.shadow) { if (this.dashCd <= 0) this.startShadowDash(); else this.startHeavy(0.5); } else this.startCharge(); };

    // weapon switching, shadow armament, ultimate: edge inputs that work from the states that allow a cancel
    if (!this.frozen) {
      let sw = null;
      for (let i = 0; i < WEAPON_ORDER.length; i++) if (inp.consume('weapon' + (i + 1))) sw = WEAPON_ORDER[i];
      const wheel = inp.takeWheel(), cur = WEAPON_ORDER.indexOf(this.weapon);
      if (inp.consume('weaponNext') || wheel > 0) sw = WEAPON_ORDER[(cur + 1) % WEAPON_ORDER.length];
      else if (wheel < 0) sw = WEAPON_ORDER[(cur + WEAPON_ORDER.length - 1) % WEAPON_ORDER.length];
      if (sw && sw !== this.weapon && this.canSwitch()) this.startSwitch(sw);
      if (inp.consume('shadow')) this.setShadow(!this.shadow);
      if (inp.consume('ult') && this.canUlt()) this.startUlt();
    }

    let wantVx = 0, wantVz = 0, faceYaw = null, turnRate = P.turn, ikTarget = 0, trailOn = false;
    this.trailOn = false;

    switch (this.state) {
      case 'move': {
        const wantGuard = !this.frozen && inp.isDown('guard');
        if (wantGuard && !this.guarding) { this.guarding = true; this.guardT = 0; h.anim.play(h.clip('guard'), { fade: 0.08 }); }
        else if (!wantGuard && this.guarding) { this.guarding = false; this.guardOff = 0; h.anim.stop(0.16); }
        const sp = this.guarding ? P.guardWalk : this.locked ? P.lockRun : P.run;
        wantVx = mx * sp; wantVz = mz * sp;
        if (this.locked) faceYaw = yawTo(this.pos.x, this.pos.z, bx, bz);
        else if (moving) faceYaw = Math.atan2(mx, mz);
        ikTarget = this.guarding && this.weapon !== 'twin' ? 1 : 0;
        if (this.frozen) break;
        if (take('execute') && canExec()) { this.startExecute(); break; }
        if (take('heal')) { this.startHeal(); break; }
        if (take('dodge')) { this.startDodge(mx, mz, moving); break; }
        if (take('light')) { light(0); break; }
        if (take('heavy')) { heavy(); break; }
        break;
      }
      case 'attack': {
        const a = this.atk, t = h.anim.t, hits = a.hits || [{ t0: a.t0, t1: a.t1 }], last = hits[hits.length - 1];
        if (t < last.t1) {
          if (this.locked || (foe && dB < 4.5 && !moving)) faceYaw = yawTo(this.pos.x, this.pos.z, bx, bz);
          else if (moving) faceYaw = Math.atan2(mx, mz);
          turnRate = 10;
        }
        const l0 = 0.04, l1 = last.t1;                               // forward lunge, eased, stopping short of the target
        if (t > l0 && t < l1) {
          let v = (a.lunge / (l1 - l0)) * 1.5708 * Math.sin(Math.PI * (t - l0) / (l1 - l0));
          if (foe) v *= clamp((dB - 1.05) / 0.9, 0, 1);
          wantVx = Math.sin(this.yaw) * v; wantVz = Math.cos(this.yaw) * v;
        }
        // a whole-body spin cannot be authored with slerped pose keys: the object turns instead
        if (a.spin && t >= a.spin[0] && t < a.spin[1]) this.spinYaw += (Math.PI * 2 * a.spin[2]) * dt / (a.spin[1] - a.spin[0]);
        trailOn = t >= a.trail[0] && t <= a.trail[1];
        // 刀光: one crescent per swing, in the plane the blade is actually moving in (round 6b, reference 1:16 / 2:36).
        // The blade is still at the end of its wind-up when the hit window opens, so the crescent waits for the swing
        // to start and gives up shortly after the blow lands.
        if (!this.arcDone && t >= hits[0].t0 - 0.03) {
          const st = ARC[this.weapon] || ARC.jian, big = this.atkHeavy || this.atkCounter;
          const drawn = g.heroArc({
            left: a.hand === 'L', radius: st.radius * (big ? 1.15 : 1), span: st.span, width: st.width * (big ? 1.4 : 1),
            color: this.shadow ? [0.74, 0.52, 1.0] : st.color, intensity: st.intensity * (big ? 1.3 : 1),
          });
          if (drawn || t >= hits[0].t0 + 0.03) this.arcDone = true;
        }
        const hw = hits[this.hitIdx];
        if (hw && t >= hw.t0 && t <= hw.t1 && foe && inArc(this.pos.x, this.pos.z, this.yaw, bx, bz, boss.radius, this.atkRange, a.arc)) {
          this.hitIdx++;
          g.playerHitBoss(this.atkDmg, this.atkPosture, this.atkHeavy || this.atkCounter, a.stop, a.sha || 0, this.atkCounter, false, a);
        }
        if (this.frozen) break;
        if (t >= a.cancel) {
          if (take('execute') && canExec()) { this.startExecute(); break; }
          if (take('dodge')) { this.startDodge(mx, mz, moving); break; }
          if (this.buf === 'light') {
            this.buf = null;                                          // one press, one cut: never let a stale buffer advance the chain twice
            if (this.atkHeavy || this.combo < 0) light(0); else light((this.combo + 1) % this.W.light.length);
            break;
          }
          if (this.buf === 'heavy') {
            // inside a light chain the heavy button is a branch move, not a charge (the shadow dash still wins);
            // after the LAST cut of the chain it launches the hero into the air instead
            this.buf = null;
            const lastLight = !this.atkHeavy && this.combo === this.W.light.length - 1;
            // 腾空 wins over 影袭 at the end of a chain: the aerial chain is the answer to a boss that keeps his distance
            if (lastLight) this.startAir('rise');
            else if (this.shadow) { if (this.dashCd <= 0) this.startShadowDash(); else this.startHeavy(0.5); }
            else if (!(!this.atkHeavy && this.combo >= 0 && this.startBranch(this.combo))) heavy();
            break;
          }
          if (take('heal')) { this.startHeal(); break; }
          if (inp.isDown('guard')) { this.toMove(0.1); break; }
          if (moving && t >= a.cancel + 0.08) { this.toMove(0.18); break; }
        }
        if (h.anim.done) this.toMove(0.2);
        break;
      }
      case 'air': {
        const K = this.airKind, A = AIR[K];
        if (foe && dB < 9) { faceYaw = yawTo(this.pos.x, this.pos.z, bx, bz); turnRate = 9; }
        if (K === 'dash') {
          const D = AIR.dash;
          this.dashT += dt;
          if (this.dashT < D.dur) { const v = D.dist / D.dur; wantVx = this.dir.x * v; wantVz = this.dir.z * v; this.vel.x = wantVx; this.vel.z = wantVz; }
          this.ghostT -= dt;
          if (this.ghostT <= 0 && this.dashT < D.dur) { this.ghostT = 0.05; h.spawnGhost([0.3, 0.36, 0.5], 0.22, 0.2); }
          if (this.dashT >= D.dur) this.airKind = 'fall';
          break;
        }
        if (A) {
          // drift towards the target while rising, so the air chain does not whiff on a boss that steps back
          if (foe && K !== 'plunge') { const v = clamp((dB - 1.2) / 0.6, 0, 1) * 3.4; wantVx = Math.sin(this.yaw) * v; wantVz = Math.cos(this.yaw) * v; }
          if (K === 'plunge') { wantVx = Math.sin(this.yaw) * 2.0; wantVz = Math.cos(this.yaw) * 2.0; }
          trailOn = h.anim.t >= A.t0 - 0.04 && h.anim.t <= A.t1 + 0.06;
          // 空中刀光: the reference's airborne cut is a tall, thin, bright crescent (1:38)
          if (!this.arcDone && h.anim.t >= A.t0 - 0.03) {
            const st = ARC[this.weapon] || ARC.jian, pl = K === 'plunge';
            const drawn = g.heroArc({
              left: A.hand === 'L', radius: st.radius * (pl ? 1.3 : 1.1), span: st.span * (pl ? 1.25 : 1.05), width: st.width * 1.5,
              color: this.shadow ? [0.74, 0.52, 1.0] : st.color, intensity: st.intensity * 1.35, y: 1.0,
            });
            if (drawn || h.anim.t >= A.t0 + 0.03) this.arcDone = true;
          }
          if (!this.airHit && h.anim.t >= A.t0 && h.anim.t <= A.t1 && foe && inArc(this.pos.x, this.pos.z, this.yaw, bx, bz, boss.radius, A.range + this.W.reach, A.arc)) {
            this.airHit = true;
            g.playerHitBoss(A.dmg * (this.shadow ? P.sha.dmg : 1), A.posture * (this.shadow ? P.sha.posture : 1), K === 'plunge', A.stop, A.sha, false, false, A);
          }
          if (h.anim.t >= A.dur && K !== 'plunge') this.airKind = 'fall';
        }
        if (!this.frozen && (!A || h.anim.t >= A.cancel)) {
          if (this.buf === 'light') { this.buf = null; this.startAir('slash'); break; }
          if (this.buf === 'heavy') { this.buf = null; this.startAir('plunge'); break; }
          if (take('dodge')) { this.startAirDash(mx, mz, moving); break; }
        }
        break;
      }
      case 'land': {
        const L = AIR.land, t = this.stateT;
        if (!this.frozen && t >= L.cancel) {
          if (take('dodge')) { this.startDodge(mx, mz, moving); break; }
          if (this.buf === 'light') { this.buf = null; light(0); break; }
          if (this.buf === 'heavy') { this.buf = null; heavy(); break; }
          if (moving && t >= L.cancel + 0.08) { this.toMove(0.14); break; }
        }
        if (t >= L.dur) this.toMove(0.15);
        break;
      }
      case 'ult': {
        const U = this.ultW, t = h.anim.t, mul = this.shadow ? P.sha.dmg : 1;
        if (t < U.ready && foe) { faceYaw = yawTo(this.pos.x, this.pos.z, bx, bz); turnRate = 12; }
        trailOn = t >= U.trail[0] && t <= U.trail[1];
        // 一线天: one line through the target
        if (U.dash) {
          const d0 = U.dash[0], d1 = U.dash[1];
          this.through = t >= d0 && t < d1 + 0.05;
          if (t >= d0 && t < d1) {
            const v = U.dash[2] / (d1 - d0);
            wantVx = Math.sin(this.yaw) * v; wantVz = Math.cos(this.yaw) * v;
            this.vel.x = wantVx; this.vel.z = wantVz;
            this.ghostT -= dt;
            if (this.ghostT <= 0) { this.ghostT = 0.03; h.spawnGhost([0.5, 0.72, 1.0], 0.34, 0.4); }
          }
        }
        // 乱刃: three full turns with both blades out
        if (U.spin && t >= U.spin[0] && t < U.spin[1]) this.spinYaw += (Math.PI * 2 * U.spin[2]) * dt / (U.spin[1] - U.spin[0]);
        // 崩山: leap, hang, come down
        if (U.air) {
          const a0 = U.air[0], a1 = U.air[1];
          if (!this.ultAirSet && t >= a0) {
            this.ultAirSet = true; this.airborne = true; this.airMode = 'script';
            this.ultFrom.copy(this.pos);
            const k = Math.max(0, dB - 1.5);
            this.ultTo.set(this.pos.x + Math.sin(this.yaw) * k, 0, this.pos.z + Math.cos(this.yaw) * k);
            lv.resolve(this.ultTo, P.radius);
            g.onUltLeap(this.weapon);
          }
          if (this.airborne && t >= a1) { this.airborne = false; this.airMode = 'phys'; this.pos.y = lv.heightAt(this.pos.x, this.pos.z); g.onUltLand(this.weapon, U); }
        }
        for (let i = this.ultIdx; i < U.hits.length; i++) {
          const hw = U.hits[i];
          if (t < hw.t0) break;
          // 绝技刀光: one crescent per cut of the ultimate - a line for 一线天, a ring of them for 乱刃, a huge one for 崩山
          if (!this.ultArcs[i]) {
            const st = ARC[this.weapon] || ARC.jian;
            const drawn = g.heroArc({
              left: U.kind === 'flurry' ? i % 2 === 1 : false, radius: st.radius * 1.5, span: U.kind === 'line' ? 1.1 : st.span * 1.3,
              width: st.width * 2.0, color: st.color, intensity: st.intensity * 1.6, life: 0.34,
            });
            if (drawn || t > hw.t0 + 0.03) this.ultArcs[i] = true;
          }
          if (t > hw.t1) { this.ultIdx = i + 1; continue; }
          // a dash-through is a line, not a cone: the blade has to reach the target from either side of it
          const arc = U.kind === 'line' ? 6.3 : hw.arc;
          if (foe && inArc(this.pos.x, this.pos.z, this.yaw, bx, bz, boss.radius, hw.range + this.W.reach, arc)) {
            this.ultIdx = i + 1;
            g.playerHitBoss(hw.dmg * mul, hw.posture * (this.shadow ? P.sha.posture : 1), true, hw.stop, 0, false, false, hw);
            g.onUltHit(this.weapon, U, i);
          }
        }
        if (!this.ultShake && t >= U.shakeAt) { this.ultShake = true; g.onUltImpact(this.weapon, U); }
        if (h.anim.done || this.stateT >= U.dur + 0.1) { this.invuln = false; this.toMove(0.2); }
        break;
      }
      case 'charge': {
        this.charge = Math.min(this.chargeMax, this.charge + dt);
        if (this.locked || (foe && dB < 6)) faceYaw = yawTo(this.pos.x, this.pos.z, bx, bz);
        else if (moving) faceYaw = Math.atan2(mx, mz);
        turnRate = 8;
        if (!this.chargeCue && this.charge >= this.chargeMax) {
          this.chargeCue = true;
          g.onChargeReady();
        }
        if (this.frozen) break;
        if (take('dodge')) { this.startDodge(mx, mz, moving); break; }
        if (this.shadow) { if (this.dashCd <= 0) this.startShadowDash(); else this.startHeavy(0.5); break; }   // lit mid-charge: 影袭 unless it is still cooling down
        if (!inp.isDown('heavy') || this.stateT > this.chargeMax + 0.7) this.startHeavy(this.charge / this.chargeMax);
        break;
      }
      case 'shadowdash': {
        const S = P.shadowDash, t = this.stateT;
        if (t < S.move) {
          const v = (this.dashDist / S.move) * (1.6 - 1.2 * t / S.move);
          wantVx = Math.sin(this.yaw) * v; wantVz = Math.cos(this.yaw) * v;
          this.vel.x = wantVx; this.vel.z = wantVz;             // the dash is a blur: it is not held back by the run-up acceleration
        }
        trailOn = t > 0.04 && t < 0.36;
        // the dash is a blur: frozen violet copies of the body mark the path it took
        if (t < S.move) {
          this.ghostT -= dt;
          if (this.ghostT <= 0) { this.ghostT = 0.045; h.spawnGhost([0.55, 0.25, 1.0], 0.36, 0.34); }
        }
        if (!this.hitDone && t >= S.hit && foe && dB < S.range + boss.radius) {
          this.hitDone = true;
          g.playerHitBoss(S.dmg * (this.shadow ? P.sha.dmg : 1), S.posture * (this.shadow ? P.sha.posture : 1), true, S.stop, S.sha, false, true, S);
        }
        if (h.anim.done || t >= S.dur) this.toMove(0.15);
        break;
      }
      case 'switch': {
        const t = this.stateT;
        if (this.locked) faceYaw = yawTo(this.pos.x, this.pos.z, bx, bz);
        else if (moving) faceYaw = Math.atan2(mx, mz);
        turnRate = 10;
        if (!this.switched && t >= P.switchAt) { this.switched = true; this.setWeapon(this.nextWeapon); }
        if (!this.frozen && t >= P.switchAt + 0.05) {
          if (take('dodge')) { this.startDodge(mx, mz, moving); break; }
          if (this.buf === 'light') { this.buf = null; this.startLight(0, { switchAtk: true }); break; }
          if (this.buf === 'heavy') { heavy(); break; }
        }
        if (h.anim.done || t >= P.switchDur) this.toMove(0.12);
        break;
      }
      case 'heal': {
        const H = P.heal, t = this.stateT;
        wantVx = mx * H.walk; wantVz = mz * H.walk;
        if (this.locked || (foe && dB < 6)) faceYaw = yawTo(this.pos.x, this.pos.z, bx, bz);
        else if (moving) faceYaw = Math.atan2(mx, mz);
        turnRate = 6;
        if (!this.healed && t >= H.at) {
          this.healed = true; this.healN--;
          this.hp = Math.min(P.hp, this.hp + H.amount);
          g.onHeal();
        }
        if (!this.frozen && this.healed && t >= H.at + 0.08) {
          if (take('dodge')) { this.startDodge(mx, mz, moving); break; }
          if (take('light')) { light(0); break; }
          if (inp.isDown('guard')) { this.toMove(0.12); break; }
          if (moving && t >= H.at + 0.2) { this.toMove(0.16); break; }
        }
        if (h.anim.done || t >= H.dur) this.toMove(0.18);
        break;
      }
      case 'dodge': {
        const d = P.dodge, t = this.stateT;
        if (t < d.move) {
          const v = (d.dist / d.move) * (1.5 - t / d.move);
          wantVx = this.dir.x * v; wantVz = this.dir.z * v;
        }
        // 残影: while the i-frames run the body leaves frozen copies of itself behind; a perfect dodge makes them
        // brighter and bluer than an ordinary one, so the two are told apart without reading the HUD
        if (t < d.i1) {
          this.ghostT -= dt;
          if (this.ghostT <= 0) {
            this.ghostT = 0.065;
            const pf = this.perfectT > 0;
            h.spawnGhost(pf ? [0.4, 0.62, 1.0] : [0.3, 0.36, 0.5], pf ? 0.42 : 0.22, pf ? 0.36 : 0.18);
          }
        }
        if (this.locked) faceYaw = yawTo(this.pos.x, this.pos.z, bx, bz);
        if (!this.frozen && t >= 0.3) {
          if (this.buf === 'light') { this.buf = null; light(0); break; }
          if (this.buf === 'heavy') { this.buf = null; heavy(); break; }
          if (take('dodge') && t >= 0.4) { this.startDodge(mx, mz, moving); break; }
        }
        if (t >= d.dur) this.toMove(0.14);
        break;
      }
      case 'hit': {
        if (!this.frozen && this.stateT >= 0.34 && take('dodge')) { this.startDodge(mx, mz, moving); break; }
        if (h.anim.done || this.stateT >= 0.42) this.toMove(0.15);
        break;
      }
      case 'held': break;                                          // the boss drives the body until it throws him
      case 'guardHit': {
        ikTarget = this.weapon === 'twin' ? 0 : 1;
        if (!this.frozen && this.stateT >= 0.22 && take('dodge')) { this.startDodge(mx, mz, moving); break; }
        if (h.anim.done || this.stateT >= 0.3) {              // guard stays up if the button is still held
          this.setState('move');
          if (inp.isDown('guard')) h.anim.play(h.clip('guard'), { fade: 0.08 }); else { this.guarding = false; this.guardOff = 0; h.anim.stop(0.12); }
        }
        break;
      }
      case 'parry': {
        ikTarget = this.weapon === 'twin' ? 0 : 1;
        if (!this.frozen && this.stateT >= 0.16) {
          if (take('light')) { light(0); break; }
          if (take('heavy')) { heavy(); break; }
          if (take('dodge')) { this.startDodge(mx, mz, moving); break; }
        }
        if (h.anim.done || this.stateT >= 0.34) {
          this.setState('move');
          if (inp.isDown('guard')) h.anim.play(h.clip('guard'), { fade: 0.08 }); else { this.guarding = false; this.guardOff = 0; h.anim.stop(0.12); }
        }
        break;
      }
      case 'stagger': {
        if (h.anim.done) this.toMove(0.2);
        break;
      }
      case 'execute': {
        const e = P.execute, t = h.anim.t;
        if (t > 0.26 && t < e.hit) {                            // step into the thrust
          const v = 2.6 * clamp((dB - 1.15) / 0.6, 0, 1);
          wantVx = Math.sin(this.yaw) * v; wantVz = Math.cos(this.yaw) * v;
        }
        trailOn = (t > 0.3 && t < 0.5) || (t > 0.86 && t < 1.08);
        if (this.execStage === 0 && t >= e.hit) { this.execStage = 1; g.executeHit(); }
        if (this.execStage === 1 && t >= e.rip) { this.execStage = 2; g.executeRip(); }
        if (h.anim.done || this.stateT >= e.dur) { this.invuln = false; this.toMove(0.2); }
        break;
      }
      default: break;                                           // dead
    }
    this.trailOn = trailOn || this.forceTrail;

    // ---- facing, velocity, collision
    if (faceYaw !== null && this.state !== 'held') this.yaw = turnTo(this.yaw, faceYaw, turnRate * dt);
    if (this.spinYaw) { h.yaw = this.yaw; h.group.rotation.y = this.yaw + this.spinYaw; } else h.face(this.yaw);
    const fast = this.state === 'attack' || this.state === 'dodge' || this.state === 'execute' || this.state === 'shadowdash' || this.state === 'air' || this.state === 'ult';
    const acc = fast ? 70 : P.accel;
    const dv = Math.hypot(wantVx - this.vel.x, wantVz - this.vel.z);
    if (this.state !== 'held' && dv > 1e-5) { const k = Math.min(1, acc * dt / dv); this.vel.x += (wantVx - this.vel.x) * k; this.vel.z += (wantVz - this.vel.z) * k; }
    if (this.state !== 'held') {
      this.pos.x += (this.vel.x + this.kb.x) * dt; this.pos.z += (this.vel.z + this.kb.z) * dt;
      this.kb.multiplyScalar(Math.max(0, 1 - 7 * dt));
      lv.resolve(this.pos, P.radius);
    }
    // ---- height: real vertical motion, or the scripted arc of an ultimate
    const gy = lv.heightAt(this.pos.x, this.pos.z);
    if (this.airborne) {
      if (this.airMode === 'script') {
        const U = this.ultW, u = clamp((h.anim.t - U.air[0]) / (U.air[1] - U.air[0]), 0, 1), e = u * u * (3 - 2 * u);
        this.pos.x = lerp(this.ultFrom.x, this.ultTo.x, e); this.pos.z = lerp(this.ultFrom.z, this.ultTo.z, e);
        this.pos.y = gy + U.height * 4 * u * (1 - u);
      } else {
        this.vy -= AIR.gravity * dt; this.pos.y += this.vy * dt;
        if (this.pos.y <= gy) this.land();
      }
    } else if (this.state !== 'held') this.pos.y = gy;            // while held, the boss owns the body

    // ---- animation inputs
    const s2 = Math.sin(this.yaw), c2 = Math.cos(this.yaw), wx = this.vel.x, wz = this.vel.z;
    h.vz = wx * s2 + wz * c2;                                   // forward
    h.vx = wx * c2 - wz * s2;                                   // left
    // the great blade is carried and swung with both hands
    if (this.weapon === 'great' && this.state !== 'heal' && this.state !== 'switch' && this.state !== 'dead' && this.state !== 'held') ikTarget = 1;
    h.ikHand += (ikTarget - h.ikHand) * Math.min(1, dt * 14);
    h.setGourd(this.state === 'heal');
  }

  /** After the character matrices are updated: weapon trails, shadow ink and footsteps. */
  late(dt) {
    const h = this.hero, g = this.game, on = this.trailOn, hand = this.trailHand || 'R';
    const useR = on && hand !== 'L', useL = on && hand !== 'R';
    h.bonePos('handR', h.bladeBase, _a); h.bonePos('handR', h.bladeTip, _b);
    _a.lerp(_b, 0.42);                                         // the trail is drawn by the outer blade only: a tight arc, not a sheet
    this.trail.update(dt, _a, _b, useR); this.trailDark.update(dt, _a, _b, useR && this.shadow);
    if (this.shadow) {                                          // ink curling off the infused blade
      this.inkT -= dt;
      if (this.inkT <= 0) { this.inkT = 0.05; g.fx.ink(_c.lerpVectors(_a, _b, 0.25 + 0.75 * Math.random()), 1, 0.8); }
    }
    if (this.weapon === 'twin') {
      h.bonePos('handL', h.bladeBaseL, _a); h.bonePos('handL', h.bladeTipL, _b);
      _a.lerp(_b, 0.42);
      this.trailL.update(dt, _a, _b, useL); this.trailDarkL.update(dt, _a, _b, useL && this.shadow);
    } else { this.trailL.update(dt, _a, _b, false); this.trailDarkL.update(dt, _a, _b, false); }
    if (this.state === 'move') {
      const ph = Math.floor(h.loco.phase / Math.PI);
      if (ph !== this.stepPh) {
        this.stepPh = ph;
        const sp = Math.hypot(this.vel.x, this.vel.z);
        if (sp > 1.2) { g.audio.step(sp / PLAYER.run); if (sp > 3) g.fx.splash(this.pos.x, this.pos.z, 0.45, 2); }
      }
    }
  }
}
