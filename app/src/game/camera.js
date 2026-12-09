// Third-person camera: follow with shoulder offset, lock-on framing, wall collision, trauma shake, FOV kicks
// and cinematic shots that blend in and out.
import * as THREE from 'three';
import { angDiff, clamp } from './combat.js';

const _p = new THREE.Vector3(), _t = new THREE.Vector3(), _d = new THREE.Vector3(), _f = new THREE.Vector3(), _r = new THREE.Vector3(), _g = new THREE.Vector3();
const ZERO = new THREE.Vector3();
const ease = (x) => x * x * (3 - 2 * x);

export class CameraRig {
  constructor(camera, level) {
    this.cam = camera; this.level = level;
    this.yaw = 0; this.pitch = 0.2; this.dist = 4.6; this.curDist = 4.6; this.lift = 0;
    this.focus = new THREE.Vector3(); this.pos = new THREE.Vector3(); this.target = new THREE.Vector3();
    // shot blending: k = 0 follows the player, k = 1 is fully in the shot
    this.shot = null; this.shotT = 0; this.k = 0; this.kTarget = 0; this.kRate = 1;
    this.fromPos = new THREE.Vector3(); this.fromTarget = new THREE.Vector3(); this.fromFov = 50;
    this.trauma = 0; this.fov = 50; this.fovKick = 0; this.t = 0; this.baseFov = 50;
    // only tall / large colliders block the boom; small props would make it pop
    this.walls = level.boxes.filter((b) => { const w = b.x1 - b.x0, d = b.z1 - b.z0; return w * d > 3.0 || Math.min(w, d) > 1.0; });
    this.pillars = level.circles.filter((c) => c.r >= 0.5);
    // camera-only blocker: the gate passage (roof, posts, door leaves) is open to the hero but the boom must not enter it
    this.walls.push({ x0: -11.6, x1: 11.6, z0: 12.9, z1: 16 });
  }

  /** Is (x, z) inside a collider? `y` is the height of the point: low props (a `top` below it) do not count. */
  blocked(x, z, m, y = Infinity) {
    for (const b of this.walls) if ((b.top === undefined || b.top > y) && x > b.x0 - m && x < b.x1 + m && z > b.z0 - m && z < b.z1 + m) return true;
    for (const c of this.pillars) if ((c.top === undefined || c.top > y) && (x - c.x) * (x - c.x) + (z - c.z) * (z - c.z) < (c.r + m) * (c.r + m)) return true;
    return false;
  }

  /** Length of the boom from the focus along `dir` before a wall cuts it. */
  boom(dir, dist) {
    for (let i = 1; i <= 16; i++) {
      const t = (i / 16) * dist;
      // the boom climbs as it goes out, so it clears the low props of the courtyard
      if (this.blocked(this.focus.x + dir.x * t, this.focus.z + dir.z * t, 0.28, this.focus.y + dir.y * t - 0.3)) return Math.max(0.9, t - 0.25);
    }
    return dist;
  }

  /** Unit vector from the focus towards the camera for a yaw / pitch. */
  dirOf(yaw, pitch, out) {
    const cp = Math.cos(pitch);
    return out.set(Math.sin(yaw) * cp, Math.sin(pitch), Math.cos(yaw) * cp);
  }

  /** Jump straight behind the player (after a reset). */
  snap(player) {
    this.yaw = player.yaw + Math.PI; this.pitch = 0.16; this.curDist = this.dist = 4.3; this.lift = 0;
    this.focus.set(0, 0, 0);
  }
  addTrauma(v) { this.trauma = Math.min(1, this.trauma + v); }
  kick(v) { this.fovKick += v; }

  /**
   * Cinematic shot: { pos, target, fov, blend (seconds to blend in), dur (seconds the drift lasts),
   * driftPos, driftTarget (offsets reached with easing over dur) }.
   */
  setShot(s) {
    this.shot = s; this.shotT = 0; this.k = 0; this.kTarget = 1; this.kRate = 1 / (s.blend || 1);
    this.fromPos.copy(this.pos); this.fromTarget.copy(this.target); this.fromFov = this.fov;
  }
  clearShot(blend = 1.2) {
    if (!this.shot) return;
    this.shot = null; this.k = 1; this.kTarget = 0; this.kRate = 1 / blend;
    this.fromPos.copy(this.pos); this.fromTarget.copy(this.target); this.fromFov = this.fov;
  }

  update(dt, player, boss, look, lock) {
    this.t += dt;
    const cam = this.cam;

    // ---- follow pose
    let sep = 0;
    if (lock && boss) {
      const dx = boss.pos.x - player.pos.x, dz = boss.pos.z - player.pos.z;
      sep = Math.hypot(dx, dz);
      // orbit off the player-boss axis: the closer the two stand, the more side-on the camera goes, so the hero's
      // back and hat never cover the enemy's body; it stays low, the way the genre frames a duel
      const side = clamp(0.30 + (3.4 - sep) * 0.2, 0.30, 0.72);
      this.yaw += angDiff(Math.atan2(-dx, -dz) + side, this.yaw) * Math.min(1, dt * 5.5);
      this.pitch += (clamp(0.19 + (3.2 - sep) * 0.035, 0.16, 0.28) - this.pitch) * Math.min(1, dt * 2.2);
    } else if (look) {
      this.yaw -= look.x;
      this.pitch = clamp(this.pitch + look.y, -0.2, 1.05);
    }
    // a duel is framed tight: the two fighters fill the middle of the picture instead of sitting in a wide courtyard
    const wantDist = lock ? clamp(3.2 + sep * 0.2, 3.6, 5.0) : 4.3;
    this.dist += (wantDist - this.dist) * Math.min(1, dt * 3);

    const sn = Math.sin(this.yaw), cs = Math.cos(this.yaw), cp = Math.cos(this.pitch), sp = Math.sin(this.pitch);
    _f.set(player.pos.x, player.pos.y + 1.42, player.pos.z);
    if (lock && boss) { _f.x += (boss.pos.x - player.pos.x) * 0.34; _f.z += (boss.pos.z - player.pos.z) * 0.34; _f.y += 0.16; }
    _r.set(cs, 0, -sn);
    _f.addScaledVector(_r, lock && boss ? 0.5 : 0.38);
    if (this.focus.lengthSq() === 0) this.focus.copy(_f);
    else {
      const k = Math.min(1, dt * 12), ky = Math.min(1, dt * 7);
      this.focus.x += (_f.x - this.focus.x) * k; this.focus.z += (_f.z - this.focus.z) * k; this.focus.y += (_f.y - this.focus.y) * ky;
    }
    _d.set(sn * cp, sp, cs * cp);
    let maxD = this.boom(_d, this.dist);
    // squeezed against a wall with nobody steering: swing round to whichever side has room
    const steering = !!look && (Math.abs(look.x) + Math.abs(look.y)) > 1e-4;
    if (!lock && !steering && maxD < this.dist * 0.6) {
      let best = maxD, bestYaw = this.yaw;
      for (const o of [0.55, -0.55, 1.1, -1.1, 1.65, -1.65, 2.2, -2.2]) {
        const y = this.yaw + o, d = this.boom(this.dirOf(y, this.pitch, _g), this.dist);
        if (d > best + 0.5) { best = d; bestYaw = y; }
      }
      if (bestYaw !== this.yaw) this.yaw += angDiff(bestYaw, this.yaw) * Math.min(1, dt * 3.5);
    }
    // a cut boom climbs a little over the hero's shoulder instead of collapsing into the cloak
    const wantLift = clamp((this.dist - maxD) / this.dist, 0, 1) * 0.3;
    this.lift += (wantLift - this.lift) * Math.min(1, dt * (wantLift > this.lift ? 6 : 2.5));
    if (this.lift > 0.01) {
      this.dirOf(this.yaw, Math.min(1.2, this.pitch + this.lift), _d);
      maxD = Math.max(maxD, this.boom(_d, this.dist));
    }
    maxD = Math.max(maxD, 0.3);                            // never push the camera through a wall; the hero fades out instead (game.js)
    if (maxD < this.curDist) this.curDist = maxD; else this.curDist += (maxD - this.curDist) * Math.min(1, dt * 4);
    this.pos.copy(this.focus).addScaledVector(_d, this.curDist);
    const gy = this.level.heightAt(this.pos.x, this.pos.z) + 0.4;
    if (this.pos.y < gy) this.pos.y = gy;
    this.target.copy(this.focus);
    if (lock && boss) {
      // aim between the two fighters instead of at the hero: the enemy sits near the centre, the hero on the left third
      _g.set(boss.pos.x, boss.pos.y + 1.3, boss.pos.z);
      this.target.lerp(_g, 0.4);
    }
    let fov = this.baseFov;

    // ---- shot pose and blend
    if (this.k !== this.kTarget) {
      const step = dt * this.kRate;
      this.k = this.kTarget > this.k ? Math.min(1, this.k + step) : Math.max(0, this.k - step);
    }
    if (this.shot) {
      const s = this.shot;
      this.shotT += dt;
      const u = s.dur > 0 ? clamp(this.shotT / s.dur, 0, 1) : 0, e = ease(u);
      _p.copy(s.pos).addScaledVector(s.driftPos || ZERO, e); _t.copy(s.target).addScaledVector(s.driftTarget || ZERO, e);
    }
    if (this.k > 0 && this.shot) {
      const e = ease(this.k);
      _p.lerpVectors(this.fromPos, _p, e); _t.lerpVectors(this.fromTarget, _t, e);
      this.pos.copy(_p); this.target.copy(_t);
      fov = this.fromFov + ((this.shot.fov || 45) - this.fromFov) * e;
    } else if (this.k > 0) {
      const e = ease(1 - this.k);
      _p.lerpVectors(this.fromPos, this.pos, e); _t.lerpVectors(this.fromTarget, this.target, e);
      this.pos.copy(_p); this.target.copy(_t);
      fov = this.fromFov + (this.baseFov - this.fromFov) * e;
    }
    this.fov = fov;

    // ---- apply, shake, FOV kick
    cam.position.copy(this.pos);
    cam.lookAt(this.target);
    this.trauma = Math.max(0, this.trauma - dt * 1.5);
    const s2 = this.trauma * this.trauma, t = this.t;
    if (s2 > 0.0005) {
      const n = (a, b) => Math.sin(t * a) * 0.6 + Math.sin(t * b + 1.7) * 0.4;
      cam.position.x += n(43, 71) * 0.1 * s2; cam.position.y += n(37, 59) * 0.1 * s2; cam.position.z += n(47, 67) * 0.1 * s2;
      cam.rotateX(n(41, 53) * 0.022 * s2); cam.rotateY(n(31, 61) * 0.022 * s2); cam.rotateZ(n(29, 43) * 0.03 * s2);
    }
    this.fovKick *= Math.max(0, 1 - dt * 5);
    const f = fov + this.fovKick;
    if (Math.abs(cam.fov - f) > 0.01) { cam.fov = f; cam.updateProjectionMatrix(); }
    cam.updateMatrixWorld();
  }
}
