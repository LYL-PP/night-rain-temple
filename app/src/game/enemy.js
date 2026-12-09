// Boss controller 「守寺人·铁面」: approach and circle, telegraphed attacks with root motion, posture / stagger, phase two.
// Round 6 adds cooldown- and range-driven attack selection that reads the player's behaviour, a real aerial
// dive (rise → hang and track → straight plunge → radial shock), a two-handed grab with a hold-and-throw
// sequence, a travelling blade of force, an expanding ground ring, and a revenge attack after being parried.
import * as THREE from 'three';
import { BOSS, PLAYER, angDiff, turnTo, yawTo, inArc, clamp, lerp } from './combat.js';

const _a = new THREE.Vector3(), _b = new THREE.Vector3();
const EYE = 9.0, EYE_RAGE = 15.0;
// how often each attack is offered when its range band and cooldown allow it
const WEIGHT = { smash: 4, sweep: 3.4, thrust: 3.2, rush: 2.6, grab: 1.7, leap: 2.4, spin: 2.2, dive: 3.0, wave: 2.4, rift: 2.0, pillars: 2.3 };

export class Boss {
  constructor(hero, game) {
    this.hero = hero; this.game = game;
    this.pos = hero.pos;
    this.vel = new THREE.Vector3(); this.kb = new THREE.Vector3();
    this.leapFrom = new THREE.Vector3(); this.leapTo = new THREE.Vector3();
    this.trail = game.fx.trail({ color: [1.0, 0.34, 0.14], intensity: 0.7, life: 0.16, n: 16 });
    this.done = [false, false, false];
    this.waves = [];
    this.pillars = [];                     // fire pillars in flight or burning (火柱雨)
    this.pillarQueue = null;               // how many are still to be called down, and when the next one is due
    this.burnCd = 0;                       // the hero cannot be burned again before this runs out
    this.rng = Math.random;                 // the boss's own dice; ?seed=N makes a capture reproducible
    this.reset();
  }
  /** Seed the boss's decisions (mulberry32) so that a scripted capture plays the same duel every time. */
  seed(n) {
    let a = (n >>> 0) || 1;
    this.rng = () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  }

  get radius() { return BOSS.radius; }
  get speedMul() { return this.phase2 ? BOSS.phase2Speed : 1; }
  /** The kneeling boss can be finished while the posture bar is broken. */
  get canExecute() { return this.alive && this.state === 'stagger' && !this.held && this.stateT > 0.3 && this.stateT < 3.0; }

  reset() {
    const g = this.game, s = g.level.spawn;
    this.pos.set(s.boss.x, 0, s.boss.z); this.pos.y = g.level.heightAt(this.pos.x, this.pos.z);
    this.vel.set(0, 0, 0); this.kb.set(0, 0, 0);
    this.yaw = yawTo(this.pos.x, this.pos.z, s.player.x, s.player.z);
    this.hero.face(this.yaw);
    this.hp = BOSS.hp; this.posture = 0; this.postureT = 0;
    this.phase2 = false; this.state = 'dormant'; this.stateT = 0; this.cool = 1.2;
    this.atk = null; this.atkName = null; this.last = null; this.cds = {};
    this.alive = true; this.active = false; this.held = false; this.holding = false; this.threw = false;
    this.standby = false;
    this.flinchCd = 0; this.strafe = 1; this.strafeT = 0; this.armorT = 0; this.chainNow = false; this.revenge = false;
    this.airborne = false; this.leapSet = false; this.diveSet = false; this.dustDone = false; this.warned = false; this.trailOn = false;
    this.eye = 5; this.poseIkFeet = 1; this.poseEye = EYE;
    this.waves.length = 0;
    this.pillars.length = 0; this.pillarQueue = null; this.burnCd = 0;
    this.hero.anim.stop(0); this.hero.ikFeet = 1; this.hero.ikHand = 0; this.hero.vx = 0; this.hero.vz = 0;
    this.hero.eyeMat.emissiveIntensity = this.eye;
    this.trail.samples.length = 0;
  }

  wake() {
    this.active = true; this.state = 'intro'; this.stateT = 0;
    this.hero.anim.play(this.hero.clips.roar, { fade: 0.25 });
    this.game.audio.roar(0);
  }

  // ------------------------------------------------------------------ attacks
  /**
   * Choose the next attack from the range bands and cooldowns in BOSS.attacks, weighted by how often each one
   * should appear, then bent by what the player is doing right now.
   */
  pickAttack(d) {
    const p2 = this.phase2, pl = this.game.player, w = {};
    for (const k in BOSS.attacks) {
      const A = BOSS.attacks[k];
      if (A.p2 && !p2) continue;
      if (d < A.band[0] || d > A.band[1]) continue;
      if ((this.cds[k] || 0) > 0) continue;
      w[k] = WEIGHT[k] || 1;
    }
    if (!Object.keys(w).length) return null;
    // reads of the player's behaviour
    if (pl.airborne && w.dive) w.dive *= 3;                       // a hero who stays in the air gets dived on
    if (pl.state === 'heal') { if (w.rush) w.rush += 2.2; if (w.wave) w.wave += 1.6; }
    if (pl.guarding && w.grab) w.grab *= 2.6;                      // a held guard is beaten by the grab
    if (d > 6 && w.rush) w.rush *= 1.6;
    if (p2 && w.rift) w.rift *= 1.3;
    // rarely repeat — and never when chaining straight out of the last attack
    if (this.last && w[this.last]) w[this.last] *= this.chainNow ? 0 : 0.25;
    let sum = 0; for (const k in w) sum += w[k];
    if (sum <= 0) return null;
    let r = this.rng() * sum;
    for (const k in w) { r -= w[k]; if (r <= 0) return k; }
    return Object.keys(w)[0];
  }
  /** 招架后反击: right after being deflected he answers with the fastest thing that reaches, cooldowns ignored. */
  pickRevenge(d) {
    const p2 = this.phase2, w = {};
    if (d < 4.6) { w.thrust = 3; w.sweep = 2.4; if (p2) w.spin = 2.6; }
    else { w.thrust = 3; if (d > 4.4) w.rush = 2; if (p2) w.dive = 2; }
    let sum = 0; for (const k in w) sum += w[k];
    let r = this.rng() * sum;
    for (const k in w) { r -= w[k]; if (r <= 0) return k; }
    return Object.keys(w)[0];
  }

  startAttack(name) {
    const A = BOSS.attacks[name];
    this.atk = A; this.atkName = name; this.state = 'attack'; this.stateT = 0;
    this.done.fill(false); this.leapSet = false; this.diveSet = false; this.dustDone = false; this.warned = false;
    this.arcDone = false;
    this.airborne = false; this.chainNow = false; this.revenge = false; this.holding = false;
    this.cds[name] = A.cd * (this.phase2 ? 0.8 : 1);
    this.hero.anim.play(this.hero.clips[A.clip], { fade: 0.12, speed: this.speedMul });
    this.game.audio.windup(A.sound);
  }
  endAttack() {
    this.state = 'chase'; this.stateT = 0; this.last = this.atkName; this.holding = false;
    // sometimes the recovery is cut short and a second, different attack follows at once
    this.chainNow = this.rng() < (this.phase2 ? BOSS.chainP2 : BOSS.chain);
    this.cool = this.chainNow ? 0.12 : (BOSS.cool[0] + this.rng() * (BOSS.cool[1] - BOSS.cool[0])) * (this.phase2 ? BOSS.coolP2 : 1);
    this.hero.anim.stop(this.chainNow ? 0.08 : 0.25);
  }
  /** The player deflected the weapon: recoil, leaving the boss open - and then he answers. */
  onParried() {
    this.airborne = false; this.pos.y = this.game.level.heightAt(this.pos.x, this.pos.z);
    this.state = 'flinch'; this.stateT = 0; this.cool = 0.5; this.vel.set(0, 0, 0);
    this.revenge = true;
    this.hero.anim.play(this.hero.clips.flinch, { fade: 0.04, speed: 0.42 });
  }
  enterStagger() {
    this.state = 'stagger'; this.stateT = 0; this.held = false; this.holding = false;
    this.pillarQueue = null;                                 // a broken stance cannot keep calling fire down
    this.airborne = false; this.pos.y = this.game.level.heightAt(this.pos.x, this.pos.z);
    this.vel.set(0, 0, 0); this.kb.set(0, 0, 0);
    this.hero.anim.play(this.hero.clips.stagger, { fade: 0.08 });
    this.game.onBossStaggered();
  }
  enterPhase2() {
    this.phase2 = true; this.state = 'roar'; this.stateT = 0;
    this.hero.anim.play(this.hero.clips.roar, { fade: 0.15 });
    this.game.onBossPhase2();
  }
  die() {
    this.hp = 0; this.alive = false; this.state = 'dead'; this.stateT = 0; this.held = false; this.holding = false;
    // a boss that dies with both hands on the hero lets go: he is dropped clear instead of being left hanging in the hold
    const pl = this.game.player;
    if (pl.state === 'held') { const dx = pl.pos.x - this.pos.x, dz = pl.pos.z - this.pos.z, d = Math.hypot(dx, dz) || 1; pl.thrown(dx / d, dz / d, 2.2, 0); }
    this.airborne = false; this.pos.y = this.game.level.heightAt(this.pos.x, this.pos.z);
    this.vel.set(0, 0, 0); this.kb.set(0, 0, 0);
    this.hero.anim.play(this.hero.clips.death, { fade: 0.14 });
    this.game.onBossDead();
  }

  // ------------------------------------------------------------------ damage
  /**
   * A player attack lands.  o = { dx, dz (unit, player -> boss), kb (knockback m/s), shake (0..2), heavy }.
   * Every blow shoves the body and snaps the torso (Character.hitReact) even when it does not interrupt the
   * boss's own swing; the flinch clip is reserved for the blows that actually break its rhythm.
   * Returns { killed | staggered | flinch } flags (or null when already dead).
   */
  takeHit(dmg, posture, o = {}) {
    if (!this.alive) return null;
    const h = this.hero, B = BOSS;
    const mult = this.state === 'roar' || this.state === 'intro' ? 0.25 : 1;
    this.hp -= dmg * mult;
    if (this.state !== 'stagger') { this.posture = Math.min(B.posture, this.posture + posture * B.hitPosture * (this.armorT > 0 ? B.armorMul : 1)); this.postureT = 0; }
    // the reaction: a boss winding up or mid-swing keeps its footing, one that is walking or standing is thrown
    if (o.dx !== undefined) {
      const grip = (this.state === 'attack' || this.state === 'hold' ? 0.5 : 1) * (this.armorT > 0 ? 0.6 : 1) * (this.state === 'stagger' ? 0.4 : 1);
      const kb = (o.kb || 0) * grip;
      if (kb > 0) { this.kb.x += o.dx * kb; this.kb.z += o.dz * kb; }
      h.hitReact(o.dx, o.dz, (o.shake || 0.5) * (this.state === 'attack' ? 0.7 : 1));
    }
    if (this.hp <= 0) { this.die(); return { killed: true }; }
    if (this.state === 'stagger' || this.state === 'hold') return {};
    if (this.posture >= B.posture) { this.enterStagger(); return { staggered: true }; }
    // a flinch breaks the rhythm: normally only once the cooldown has run out, but a heavy blow forces one as soon
    // as most of it has (heavyFlinch) - a finisher or a counter should never feel like it passed through the boss
    const open = this.state === 'chase' && this.armorT <= 0;
    if (open && (this.flinchCd <= 0 || (o.heavy && this.flinchCd <= B.heavyFlinch))) {
      this.state = 'flinch'; this.stateT = 0; this.flinchCd = B.flinchCd;
      h.anim.play(h.clips.flinch, { fade: 0.04, speed: 1 });
      return { flinch: true };
    }
    return {};
  }
  /** Posture damage from defence (parry, block, perfect dodge). Returns true when it broke the posture. */
  addPosture(p) {
    if (!this.alive || this.state === 'stagger') return false;
    this.posture = Math.min(BOSS.posture, this.posture + (this.armorT > 0 ? p * BOSS.armorMul : p)); this.postureT = 0;
    if (this.posture >= BOSS.posture) { this.enterStagger(); return true; }
    return false;
  }
  /** Execution: the blade goes in (returns true when it is the killing blow) ... */
  executeHit() {
    this.hp = Math.max(0, this.hp - PLAYER.execute.dmg); this.posture = 0; this.held = true;
    this.hero.anim.play(this.hero.clips.stagger, { start: 2.0, fade: 0.12 });     // hold the kneel until the blade is ripped out
    return this.hp <= 0;
  }
  /** ... and is ripped out. The boss tears free with a roar that throws the hero back, and shrugs off pressure for a while. */
  executeRip(killed) {
    if (killed) { this.die(); return; }
    const pl = this.game.player, dx = this.pos.x - pl.pos.x, dz = this.pos.z - pl.pos.z, d = Math.max(1e-3, Math.hypot(dx, dz));
    this.held = false; this.state = 'roar'; this.stateT = 0; this.cool = 0.15; this.flinchCd = 3.0;
    this.posture = 0; this.armorT = BOSS.armorTime;
    this.kb.set(dx / d, 0, dz / d).multiplyScalar(4.5);
    this.hero.anim.play(this.hero.clips.roar, { fade: 0.12, speed: 1.3 });
    this.game.onBossBreakFree();
  }

  // ------------------------------------------------------------------ 擒拿 (grab → hold → throw)
  startHold() {
    const A = this.atk;
    this.state = 'hold'; this.stateT = 0; this.threw = false; this.holding = true; this.airborne = false;
    this.vel.set(0, 0, 0); this.kb.set(0, 0, 0);
    this.hero.anim.play(this.hero.clips[A.hold.clip], { fade: 0.08 });
    this.game.player.heldBy = this;
    this.game.onGrabStart(A);
  }

  // ------------------------------------------------------------------ 气刃 (travelling blade of force)
  spawnWave(A) {
    const W = A.wave, s = Math.sin(this.yaw), c = Math.cos(this.yaw);
    const x = this.pos.x + s * 1.7, z = this.pos.z + c * 1.7;
    this.waves.push({
      x, z, y: this.game.level.heightAt(x, z), dx: s, dz: c, yaw: this.yaw, t: 0, age: 0, life: W.life, speed: W.speed,
      radius: W.radius, dmg: W.dmg, hit: false, color: this.phase2 ? [1.0, 0.22, 0.08] : [1.0, 0.4, 0.14], intensity: 3.4,
      atk: { dmg: W.dmg, wave: true, heavy: false, sound: 'wave' },
    });
    this.game.onBossWave(this.waves[this.waves.length - 1]);
  }
  updateWaves(dt) {
    const g = this.game, lv = g.level, pl = g.player;
    for (let i = this.waves.length - 1; i >= 0; i--) {
      const w = this.waves[i];
      w.t += dt; w.age = Math.min(1, w.t / w.life);
      w.x += w.dx * w.speed * dt; w.z += w.dz * w.speed * dt;
      _a.set(w.x, 0, w.z); lv.resolve(_a, 0.25);
      const wall = Math.hypot(_a.x - w.x, _a.z - w.z) > 0.02;      // it broke on the courtyard wall
      w.x = _a.x; w.z = _a.z; w.y = lv.heightAt(w.x, w.z);
      if (!w.hit && Math.hypot(pl.pos.x - w.x, pl.pos.z - w.z) < w.radius + PLAYER.radius) {
        w.hit = true;
        g.onBossHit(pl.takeHit({ dmg: w.dmg, dx: w.dx, dz: w.dz, heavy: false, air: false }), w.atk, 0);
      }
      if (w.t >= w.life || wall) { g.onWaveEnd(w, wall); this.waves.splice(i, 1); }
    }
    g.fx.waveDraw(this.waves);
  }

  // ------------------------------------------------------------------ 火柱雨 (pillars of fire called down from the sky)
  /** Call down one pillar. The first ones are aimed at where the hero is standing or is running to. */
  spawnPillar(P, i, at) {
    const g = this.game, lv = g.level, pl = g.player;
    let x = pl.pos.x, z = pl.pos.z;
    const moving = Math.hypot(pl.vel.x, pl.vel.z) > 1.0;
    if (at) { x = at.x; z = at.z; }
    else if (i % 3 === 1 && moving) {                              // lead the hero: where he will be in about half a second
      x += pl.vel.x * 0.5; z += pl.vel.z * 0.5;
    } else if (i % 3 !== 0) {                                      // and one scattered around him, to close the ground
      const a = this.rng() * Math.PI * 2, r = 2.0 + this.rng() * (P.spread - 2.0);
      x += Math.sin(a) * r; z += Math.cos(a) * r;
    }
    _a.set(x, 0, z); lv.resolve(_a, P.radius * 0.6);              // never inside a wall or a prop
    x = _a.x; z = _a.z;
    const k = {
      x, z, y: lv.heightAt(x, z), radius: P.radius, t: 0, lead: P.lead, linger: P.linger, dmg: P.dmg, landed: false,
      color: [1.0, 0.36, 0.1], seed: this.rng(),
      atk: { dmg: P.dmg, pillars: true, heavy: true, unblockable: true, sound: 'pillars' },
    };
    this.pillars.push(k);
    g.onPillarWarn(k);
  }
  updatePillars(dt) {
    const g = this.game, pl = g.player, Q = this.pillarQueue;
    this.burnCd = Math.max(0, this.burnCd - dt);
    if (Q) {
      Q.wait -= dt;
      while (Q.left > 0 && Q.wait <= 0) { this.spawnPillar(Q.P, Q.P.count - Q.left); Q.left--; Q.wait += Q.P.every; }
      if (Q.left <= 0) this.pillarQueue = null;
    }
    for (let i = this.pillars.length - 1; i >= 0; i--) {
      const k = this.pillars[i];
      k.t += dt;
      if (!k.landed && k.t >= k.lead) {
        k.landed = true;
        const dx = pl.pos.x - k.x, dz = pl.pos.z - k.z, d = Math.max(1e-3, Math.hypot(dx, dz));
        let res = 'miss';
        // fire from above: it reaches a body in the air as well, so jumping is not an answer - leaving the ring is.
        // One volley can burn the hero at most once every 0.9 s: the rest of the fire is there to keep him moving.
        if (d < k.radius + PLAYER.radius * 0.4 && this.burnCd <= 0) {
          res = pl.takeHit({ dmg: k.dmg, dx: dx / d, dz: dz / d, unblockable: true, heavy: true, air: true });
          if (res === 'hit' || res === 'kill') this.burnCd = 0.9;
        }
        g.onPillarLand(k, res);
      }
      if (k.t >= k.lead + k.linger) this.pillars.splice(i, 1);
    }
    g.fx.pillarDraw(this.pillars);
  }

  // ------------------------------------------------------------------ per-frame
  update(dt) {
    const g = this.game, h = this.hero, B = BOSS, lv = g.level, pl = g.player;
    // 开场对峙: he stands his ground and watches until the game lets the duel begin (beginFight clears it)
    if (this.standby) {
      this.stateT += dt;
      if (this.state === 'intro' && h.anim.done) { h.anim.stop(0.3); this.state = 'pose'; this.stateT = 0; }
      this.yaw = yawTo(this.pos.x, this.pos.z, pl.pos.x, pl.pos.z);
      h.face(this.yaw);
      h.eyeMat.emissiveIntensity = EYE_RAGE;
      return;
    }
    this.stateT += dt; this.flinchCd = Math.max(0, this.flinchCd - dt); this.armorT = Math.max(0, this.armorT - dt);
    for (const k in this.cds) this.cds[k] = Math.max(0, this.cds[k] - dt);
    this.updateWaves(dt);
    this.updatePillars(dt);
    const dx = pl.pos.x - this.pos.x, dz = pl.pos.z - this.pos.z, d = Math.max(1e-3, Math.hypot(dx, dz)), toP = Math.atan2(dx, dz);
    this.postureT += dt;
    if (this.state !== 'stagger' && this.postureT > B.postureDelay) this.posture = Math.max(0, this.posture - B.postureDecay * dt);

    let wantVx = 0, wantVz = 0, faceYaw = null, turnRate = B.turn, ikTarget = 0, ikFeet = 1, trailOn = false;
    let eye = this.phase2 ? EYE_RAGE : EYE;

    switch (this.state) {
      case 'dormant': eye = 5; break;
      case 'intro':
        eye = 13;
        if (h.anim.done) { this.state = 'chase'; this.stateT = 0; this.cool = 0.7; h.anim.stop(0.3); g.onBossReady(); }
        break;
      case 'chase': {
        if (pl.state === 'dead') break;
        faceYaw = toP; turnRate = B.turn * this.speedMul;
        this.cool -= dt;
        const err = Math.abs(angDiff(toP, this.yaw));
        this.strafeT -= dt;
        if (this.strafeT <= 0) { this.strafeT = 1.2 + this.rng() * 2.2; this.strafe = this.rng() < 0.25 ? 0 : (this.rng() < 0.5 ? 1 : -1); }
        if (d > B.keep + 0.5) {                                   // close in: run from afar, stride when near
          const sp = (d > 7 ? B.run : B.walk * (d > 4.2 ? 1.6 : 1.2)) * this.speedMul;
          wantVx = (dx / d) * sp; wantVz = (dz / d) * sp;
        } else if (d < B.keep - 0.9) {                            // too close: give ground
          wantVx = -(dx / d) * B.walk * 0.6; wantVz = -(dz / d) * B.walk * 0.6;
        } else {                                                  // in range: circle
          wantVx = (dz / d) * this.strafe * B.walk * 0.55; wantVz = -(dx / d) * this.strafe * B.walk * 0.55;
        }
        if (this.cool <= 0 && err < (this.chainNow ? 0.75 : 0.5)) {
          const name = this.revenge ? this.pickRevenge(d) : this.pickAttack(d);
          if (name) this.startAttack(name); else this.cool = 0.3;
        }
        if (this.state === 'chase' && !this.phase2 && this.hp <= B.hp * B.phase2At) this.enterPhase2();
        break;
      }
      case 'attack': {
        const A = this.atk, t = h.anim.t, n = A.hits.length;
        // an attack without blade hits: a blade of force (wave) or pillars of fire (pillars) - both have a cast time
        const cast = A.wave ? A.wave.at : A.pillars ? A.pillars.at : 0;
        const first = n ? A.hits[0].t0 : cast, last = n ? A.hits[n - 1].t1 : cast + 0.3;
        const reAim = n > 1 && t > A.hits[0].t1 + 0.04 && t < A.hits[1].t0 - 0.1;
        if (t < A.track || reAim) { faceYaw = toP; turnRate = B.turn * 1.7 * this.speedMul; }
        ikTarget = A.ik; eye += 3.5;
        if (!this.warned && t >= 0.2) { this.warned = true; g.onBossTelegraph(A); }
        // 刀光: one crescent per swing, in the plane the glaive is actually moving in (round 6b, reference 1:16).
        // The glaive is still winding up when the hit window opens, so the crescent waits for the swing to start.
        if (!this.arcDone && n && !A.hold && t >= first - 0.06) {
          const hot = A.rift || A.dive;
          const drawn = g.bossArc({ radius: hot ? 3.0 : 2.7, span: hot ? 3.0 : 2.6, width: hot ? 0.4 : 0.32, color: hot ? [1.0, 0.46, 0.2] : [1.0, 0.88, 0.72], intensity: hot ? 1.6 : 1.25, life: hot ? 0.34 : 0.28 });
          if (drawn || t >= first + 0.05) this.arcDone = true;
        }
        if (A.lunge > 0) {                                        // root motion, stopping short of the player
          const l0 = Math.max(0, first - 0.22), l1 = last;
          if (t > l0 && t < l1) {
            let v = (A.lunge / (l1 - l0)) * 1.5708 * Math.sin(Math.PI * (t - l0) / (l1 - l0));
            v *= clamp((d - 1.5) / 1.2, 0, 1) * this.speedMul;
            wantVx = Math.sin(this.yaw) * v; wantVz = Math.cos(this.yaw) * v;
            if (A.dust && !this.dustDone) { this.dustDone = true; g.onBossDust(A); }
          }
        }
        if (A.air) {
          const a0 = A.air[0], a1 = A.air[1];
          const plunging = !!(A.dive || A.rift), diveAt = a1 - 0.18;
          if (!this.leapSet && t >= a0) {
            this.leapSet = true; this.airborne = true;
            this.leapFrom.copy(this.pos);
            if (plunging) this.leapTo.copy(this.pos);            // a dive commits to its landing spot only when it plunges
            else {
              const k = Math.max(0, d - 1.7);
              this.leapTo.set(this.pos.x + (dx / d) * k, 0, this.pos.z + (dz / d) * k);
              lv.resolve(this.leapTo, B.radius);
              this.leapTo.y = lv.heightAt(this.leapTo.x, this.leapTo.z);
            }
            g.onBossLeap(A);
          }
          if (this.airborne) {
            if (!plunging) {
              if (t <= a1) {                                      // leap: a ballistic arc to where the player stood
                const u = clamp((t - a0) / (a1 - a0), 0, 1), e = u * u * (3 - 2 * u);
                this.pos.x = lerp(this.leapFrom.x, this.leapTo.x, e); this.pos.z = lerp(this.leapFrom.z, this.leapTo.z, e);
                this.pos.y = lerp(this.leapFrom.y, this.leapTo.y, e) + A.height * 4 * u * (1 - u);
                ikFeet = 0; faceYaw = null;
              } else {
                this.airborne = false; this.pos.y = lv.heightAt(this.pos.x, this.pos.z);
                g.onBossLanded(A);
              }
            } else if (t < diveAt) {
              // 空中蓄力: rise, then hang over the hero while the glaive is drawn back
              const rise = clamp((t - a0) / 0.26, 0, 1), k = clamp((t - a0) / (diveAt - a0), 0, 1);
              const tx = pl.pos.x - (dx / d) * 1.5, tz = pl.pos.z - (dz / d) * 1.5;
              this.pos.x = lerp(this.leapFrom.x, tx, k * 0.8); this.pos.z = lerp(this.leapFrom.z, tz, k * 0.8);
              this.pos.y = lv.heightAt(this.pos.x, this.pos.z) + A.height * (rise * rise * (3 - 2 * rise));
              ikFeet = 0;
            } else {
              // 俯冲: a straight, accelerating line down onto the spot he chose when he committed
              if (!this.diveSet) {
                this.diveSet = true; this.leapFrom.copy(this.pos);
                const k = Math.max(0, d - 1.3);
                this.leapTo.set(this.pos.x + (dx / d) * k, 0, this.pos.z + (dz / d) * k);
                lv.resolve(this.leapTo, B.radius);
                this.leapTo.y = lv.heightAt(this.leapTo.x, this.leapTo.z);
                g.onBossDive(A);
              }
              const u = clamp((t - diveAt) / (a1 - diveAt), 0, 1), e = u * u;
              this.pos.x = lerp(this.leapFrom.x, this.leapTo.x, e); this.pos.z = lerp(this.leapFrom.z, this.leapTo.z, e);
              this.pos.y = lerp(this.leapFrom.y, this.leapTo.y, e);
              ikFeet = 0; faceYaw = null;
              if (u >= 1) { this.airborne = false; this.pos.y = lv.heightAt(this.pos.x, this.pos.z); g.onBossLanded(A); }
            }
          }
        }
        if (A.spin && t >= A.spin[0] && t < A.spin[1]) this.yaw += (Math.PI * 2 * A.spin[2]) * (dt * this.speedMul) / (A.spin[1] - A.spin[0]);
        if (A.wave && !this.done[0] && t >= A.wave.at) { this.done[0] = true; this.spawnWave(A); }
        if (A.pillars && !this.done[0] && t >= A.pillars.at) {
          this.done[0] = true;
          this.pillarQueue = { P: A.pillars, left: A.pillars.count, wait: 0 };
          g.onPillarCast(A);
        }
        for (let i = 0; i < n; i++) {
          const hh = A.hits[i];
          if (this.done[i] || t < hh.t0 || t > hh.t1) continue;
          if (hh.ring) {
            // 裂空: a ring of force that grows along the ground - it has to reach the hero, so it can be
            // outrun, dodged through, or jumped over
            const r = (t - hh.t0) * hh.ring;
            if (d - PLAYER.radius > r || d + PLAYER.radius < r - 1.0) continue;
          } else if (!inArc(this.pos.x, this.pos.z, this.yaw, pl.pos.x, pl.pos.z, PLAYER.radius, hh.range, hh.arc)) continue;
          this.done[i] = true;
          if (A.hold) {                                            // 擒拿: no blade, two hands
            if (pl.tryGrab()) { this.startHold(); break; }
            const ev = pl.state === 'dodge' && pl.stateT <= PLAYER.dodge.perfect ? 'perfect' : 'miss';
            g.onBossHit(ev, A, i);
            continue;
          }
          const res = pl.takeHit({ dmg: A.dmg, dx: dx / d, dz: dz / d, unblockable: !!A.unblockable, heavy: !!A.heavy, air: !!A.air });
          g.onBossHit(res, A, i);
          if (res === 'parry' && this.state === 'attack') { this.onParried(); break; }
          if (!this.alive) break;
        }
        trailOn = t > first - 0.14 && t < last + 0.06;
        if (this.state === 'attack' && h.anim.done) this.endAttack();
        break;
      }
      case 'hold': {
        // 擒拿: the hero is hauled up by the head, swung round as the boss turns, then thrown
        const H = this.atk.hold, t = h.anim.t, s = Math.sin(this.yaw), c = Math.cos(this.yaw);
        eye += 6; ikTarget = 0;
        if (!this.threw) {
          if (t >= 0.9 && t < H.throwAt) this.yaw += 6.0 * dt * this.speedMul;                 // the turn that winds up the throw
          const lift = clamp(t / 0.35, 0, 1);
          pl.pos.set(this.pos.x + s * 0.82, lv.heightAt(this.pos.x, this.pos.z) + 0.34 * lift, this.pos.z + c * 0.82);
          lv.resolve(pl.pos, PLAYER.radius);
          pl.yaw = this.yaw + Math.PI; pl.hero.face(pl.yaw);
          if (t >= H.throwAt) {
            this.threw = true;
            pl.thrown(s, c, H.dist, H.dmg);
            g.onGrabThrow(this.atk, pl.pos);
          }
        }
        if (h.anim.done || this.stateT >= H.dur + 0.2) this.endAttack();
        break;
      }
      case 'flinch':
        if (h.anim.done) { this.state = 'chase'; this.stateT = 0; this.cool = this.revenge ? 0.12 : Math.max(this.cool, 0.4); h.anim.stop(0.2); }
        break;
      case 'stagger':
        ikFeet = 0; eye = 2.5 + 1.5 * Math.sin(g.time * 30);
        if (!this.held && h.anim.done) { this.posture = 0; this.state = 'chase'; this.stateT = 0; this.cool = 0.7; h.anim.stop(0.3); }
        break;
      case 'roar':
        eye = EYE_RAGE + 3;
        if (h.anim.done) { this.state = 'chase'; this.stateT = 0; this.cool = 0.4; h.anim.stop(0.3); }
        break;
      case 'pose': ikFeet = this.poseIkFeet; eye = this.poseEye; break;   // held by the screenshot harness
      default:                                                    // dead
        ikFeet = 0; eye = 0;
        break;
    }
    this.trailOn = trailOn;

    // ---- facing, velocity, collision
    if (faceYaw !== null) this.yaw = turnTo(this.yaw, faceYaw, turnRate * dt);
    h.face(this.yaw);
    const dv = Math.hypot(wantVx - this.vel.x, wantVz - this.vel.z);
    if (dv > 1e-5) { const k = Math.min(1, 14 * dt / dv); this.vel.x += (wantVx - this.vel.x) * k; this.vel.z += (wantVz - this.vel.z) * k; }
    if (!this.airborne && this.state !== 'hold') {
      this.pos.x += (this.vel.x + this.kb.x) * dt; this.pos.z += (this.vel.z + this.kb.z) * dt;
      this.kb.multiplyScalar(Math.max(0, 1 - 6 * dt));
      lv.resolve(this.pos, B.radius);
      this.pos.y = lv.heightAt(this.pos.x, this.pos.z);
    }
    const s2 = Math.sin(this.yaw), c2 = Math.cos(this.yaw);
    h.vz = this.vel.x * s2 + this.vel.z * c2;                    // forward
    h.vx = this.vel.x * c2 - this.vel.z * s2;                    // left
    h.ikHand += (ikTarget - h.ikHand) * Math.min(1, dt * 10);
    h.ikFeet += (ikFeet - h.ikFeet) * Math.min(1, dt * 12);
    this.eye += (eye - this.eye) * Math.min(1, dt * 6);
    h.eyeMat.emissiveIntensity = this.eye;
  }

  /** After the character matrices are updated: weapon trail. */
  late(dt) {
    const h = this.hero;
    h.bonePos('handR', h.bladeBase, _a); h.bonePos('handR', h.bladeTip, _b);
    _a.lerp(_b, 0.5);                                           // the spear head and the shaft below it, not the whole shaft
    this.trail.update(dt, _a, _b, this.trailOn);
  }
}
