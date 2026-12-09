// Humanoid rig, pose authoring, clip sampling, the animator and two-bone IK.
//
// Rest pose: standing, arms hanging straight down, every bone has an identity rest rotation.
// Pose spec (all optional):
//   hips/spine/chest/neck/head/shoulderL/shoulderR : [pitch, yaw, roll] in degrees, local to the parent
//        pitch + = lean forward, yaw + = turn to the character's left (+X), roll + = lean to the right
//   hipsPos : [x, y, z] offset of the pelvis in character space (metres)
//   armL/armR, foreL/foreR, thighL/thighR, shinL/shinR : direction the bone points, in CHARACTER space
//        (the elbow / knee hinge is derived from the pair, so limbs always bend anatomically)
//   handL/handR : { blade: [x, y, z] } = direction the held weapon points (character space), or [pitch, yaw, roll]
//   footL/footR : [pitch, yaw, roll] absolute in character space (pitch + = toes down)
import * as THREE from 'three';

const D2R = Math.PI / 180;
const V = () => new THREE.Vector3();
const _e = new THREE.Euler(), _m = new THREE.Matrix4();
const _x = V(), _y = V(), _z = V(), _u = V(), _f = V(), _h = V(), _v = V();
const _q1 = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _qi = new THREE.Quaternion();
const _A = V(), _B = V(), _C = V(), _d = V(), _N = V(), _p = V(), _pq = new THREE.Quaternion(), _ps = V(), _pp = V();
const _qU = new THREE.Quaternion(), _qL = new THREE.Quaternion(), _lU = new THREE.Quaternion(), _lL = new THREE.Quaternion();

export const BONE_DEFS = [
  ['root', null, 0, 0, 0],
  ['hips', 'root', 0, 0.98, 0],
  ['spine', 'hips', 0, 0.11, 0],
  ['chest', 'spine', 0, 0.17, 0],
  ['neck', 'chest', 0, 0.22, 0],
  ['head', 'neck', 0, 0.08, 0],
  ['shoulderL', 'chest', 0.085, 0.15, 0],
  ['upperArmL', 'shoulderL', 0.105, 0, 0],
  ['foreArmL', 'upperArmL', 0, -0.28, 0],
  ['handL', 'foreArmL', 0, -0.26, 0],
  ['shoulderR', 'chest', -0.085, 0.15, 0],
  ['upperArmR', 'shoulderR', -0.105, 0, 0],
  ['foreArmR', 'upperArmR', 0, -0.28, 0],
  ['handR', 'foreArmR', 0, -0.26, 0],
  ['thighL', 'hips', 0.09, -0.05, 0],
  ['shinL', 'thighL', 0, -0.44, 0],
  ['footL', 'shinL', 0, -0.42, 0],
  ['thighR', 'hips', -0.09, -0.05, 0],
  ['shinR', 'thighR', 0, -0.44, 0],
  ['footR', 'shinR', 0, -0.42, 0],
];
export const B = {};
BONE_DEFS.forEach((d, i) => { B[d[0]] = i; });
const PARENT = BONE_DEFS.map((d) => (d[1] ? B[d[1]] : -1));
const TORSO = ['hips', 'spine', 'chest', 'neck', 'head', 'shoulderL', 'shoulderR'];

export function makeRig(scale = 1, widen = 1) {
  const bones = [], byName = {}, rest = [];
  for (const [name, parent, x, y, z] of BONE_DEFS) {
    const b = new THREE.Bone();
    b.name = name;
    if (parent) { b.position.set(x * widen * scale, y * scale, z * widen * scale); bones[B[parent]].add(b); }
    bones.push(b); byName[name] = b;
  }
  bones[0].updateMatrixWorld(true);
  for (const b of bones) rest.push(b.getWorldPosition(V()));
  return { bones, root: bones[0], byName, rest, scale, widen, n: bones.length };
}

export class Pose {
  constructor(n) { this.q = []; for (let i = 0; i < n; i++) this.q.push(new THREE.Quaternion()); this.hipsPos = V(); }
  copy(p) { for (let i = 0; i < this.q.length; i++) this.q[i].copy(p.q[i]); this.hipsPos.copy(p.hipsPos); return this; }
  lerp(a, b, t) { for (let i = 0; i < this.q.length; i++) this.q[i].slerpQuaternions(a.q[i], b.q[i], t); this.hipsPos.lerpVectors(a.hipsPos, b.hipsPos, t); return this; }
}

function eulerQ(a, out) { _e.set(a[0] * D2R, a[1] * D2R, a[2] * D2R, 'YXZ'); return out.setFromEuler(_e); }
/** Quaternion of the frame whose +Y is `Y` (unit) and whose +X is as close as possible to `X`. */
function basisQ(X, Y, out) {
  _x.copy(X).addScaledVector(Y, -X.dot(Y));
  if (_x.lengthSq() < 1e-8) _x.set(1, 0, 0).addScaledVector(Y, -Y.x);
  _x.normalize();
  _z.crossVectors(_x, Y);
  _m.makeBasis(_x, Y, _z);
  return out.setFromRotationMatrix(_m);
}
function limb(ui, li, dU, dF, sign, pose, W) {
  if (!dU) { pose.q[ui].identity(); W[ui].copy(W[PARENT[ui]]); pose.q[li].identity(); W[li].copy(W[ui]); return; }
  _u.fromArray(dU).normalize();
  if (dF) _f.fromArray(dF).normalize(); else _f.copy(_u);
  _h.crossVectors(_f, _u).multiplyScalar(sign);
  if (_h.lengthSq() < 1e-5) { _h.set(1, 0, 0); _h.addScaledVector(_u, -_h.dot(_u)); if (_h.lengthSq() < 1e-5) _h.set(0, 0, 1); }
  _h.normalize();
  basisQ(_h, _y.copy(_u).negate(), W[ui]);
  basisQ(_h, _y.copy(_f).negate(), W[li]);
  pose.q[ui].copy(_qi.copy(W[PARENT[ui]]).invert()).multiply(W[ui]);
  pose.q[li].copy(_qi.copy(W[ui]).invert()).multiply(W[li]);
}

const _W = []; for (let i = 0; i < BONE_DEFS.length; i++) _W.push(new THREE.Quaternion());
const _dirF = { L: V(), R: V() };
export function compilePose(spec, rig, pose) {
  const W = _W;
  pose.hipsPos.set(0, 0, 0);
  if (spec.hipsPos) pose.hipsPos.fromArray(spec.hipsPos).multiplyScalar(rig.scale);   // authored for a 1 m rig
  W[0].identity(); pose.q[0].identity();
  for (const name of TORSO) {
    const i = B[name], e = spec[name];
    if (e) eulerQ(e, pose.q[i]); else pose.q[i].identity();
    W[i].multiplyQuaternions(W[PARENT[i]], pose.q[i]);
  }
  for (const s of ['L', 'R']) {
    const ui = B['upperArm' + s], li = B['foreArm' + s], hi = B['hand' + s];
    _dirF[s].set(0, -1, 0);
    limb(ui, li, spec['arm' + s], spec['fore' + s], 1, pose, W);
    if (spec['arm' + s]) _dirF[s].copy(_f);
    const hs = spec['hand' + s];
    if (hs && !Array.isArray(hs)) {
      _v.fromArray(hs.blade).normalize();                       // weapon direction = hand +Z
      _u.copy(_dirF[s]).addScaledVector(_v, -_dirF[s].dot(_v));  // hand -Y follows the forearm
      if (_u.lengthSq() < 0.03) { _u.set(0, -1, 0).addScaledVector(_v, _v.y); if (_u.lengthSq() < 0.03) _u.set(1, 0, 0); }
      _u.normalize().negate();                                   // +Y
      _x.crossVectors(_u, _v);
      _m.makeBasis(_x, _u, _v);
      W[hi].setFromRotationMatrix(_m);
      pose.q[hi].copy(_qi.copy(W[li]).invert()).multiply(W[hi]);
    } else {
      if (hs) eulerQ(hs, pose.q[hi]); else pose.q[hi].identity();
      W[hi].multiplyQuaternions(W[li], pose.q[hi]);
    }
    const ti = B['thigh' + s], si = B['shin' + s], fi = B['foot' + s];
    limb(ti, si, spec['thigh' + s], spec['shin' + s], -1, pose, W);
    const fs = spec['foot' + s];
    if (fs) eulerQ(fs, W[fi]); else W[fi].identity();
    pose.q[fi].copy(_qi.copy(W[si]).invert()).multiply(W[fi]);
  }
  return pose;
}

const EASE = {
  lin: (u) => u,
  in: (u) => u * u,
  out: (u) => 1 - (1 - u) * (1 - u),
  io: (u) => u * u * (3 - 2 * u),
  snap: (u) => 1 - Math.pow(1 - u, 3),
  hold: () => 0,
};

export function makeClip(rig, name, duration, keys, opts = {}) {
  return {
    name, duration, loop: !!opts.loop,
    keys: keys.map((k) => ({ t: k.t, pose: compilePose(k.p, rig, new Pose(rig.n)), e: EASE[k.e || 'io'] })),
  };
}
export function sampleClip(clip, t, out) {
  const ks = clip.keys;
  if (t <= ks[0].t) return out.copy(ks[0].pose);
  for (let i = 0; i < ks.length - 1; i++) {
    const a = ks[i], b = ks[i + 1];
    if (t < b.t) return out.lerp(a.pose, b.pose, b.e((t - a.t) / Math.max(1e-5, b.t - a.t)));
  }
  return out.copy(ks[ks.length - 1].pose);
}

export class Animator {
  constructor(rig) {
    this.rig = rig;
    this.pose = new Pose(rig.n); this.from = new Pose(rig.n); this.cur = new Pose(rig.n);
    compilePose({}, rig, this.pose);
    this.clip = null; this.time = 0; this.speed = 1;
    this.fadeT = 1; this.fadeDur = 0.1;
    this.base = null;                 // procedural base layer: (pose, dt) => void
    this.add = { chest: [0, 0, 0], spine: [0, 0, 0], head: [0, 0, 0], hips: [0, 0, 0] };
  }
  play(clip, opt = {}) {
    this.from.copy(this.pose);
    this.clip = clip; this.time = opt.start || 0; this.speed = opt.speed || 1;
    this.fadeT = 0; this.fadeDur = opt.fade !== undefined ? opt.fade : 0.1;
  }
  stop(fade = 0.15) { if (!this.clip) return; this.from.copy(this.pose); this.clip = null; this.fadeT = 0; this.fadeDur = fade; }
  get done() { return !!this.clip && !this.clip.loop && this.time >= this.clip.duration; }
  get t() { return this.time; }
  update(dt) {
    this.fadeT += dt;
    if (this.clip) {
      this.time += dt * this.speed;
      let t = this.time;
      if (this.clip.loop) t %= this.clip.duration;
      sampleClip(this.clip, t, this.cur);
    } else if (this.base) this.base(this.cur, dt);
    const k = this.fadeDur > 0 ? Math.min(1, this.fadeT / this.fadeDur) : 1;
    this.pose.lerp(this.from, this.cur, k * k * (3 - 2 * k));
  }
  /** Write the pose to the bones and add the small procedural overlays (breathing, flinch, look). */
  apply() {
    const b = this.rig.bones, p = this.pose, a = this.add;
    for (let i = 1; i < this.rig.n; i++) b[i].quaternion.copy(p.q[i]);
    b[1].position.copy(this.rig.rest[1]).add(p.hipsPos);
    for (const name of ['hips', 'spine', 'chest', 'head']) {
      const v = a[name];
      if (v[0] || v[1] || v[2]) { eulerQ(v, _q1); b[B[name]].quaternion.multiply(_q1); }
    }
  }
}

/**
 * Two-bone IK. `upper` is the root joint, `lower` the middle joint, `end` the effector.
 * target / pole are world-space vectors; sign = +1 for arms (elbow towards the pole), -1 for legs.
 * Returns the new world quaternion of the middle joint in `outMidQ` when given.
 */
export function solveTwoBone(upper, lower, end, target, pole, weight, sign, outMidQ) {
  if (weight <= 0.001) return;
  const parent = upper.parent;
  parent.updateWorldMatrix(true, false);
  parent.matrixWorld.decompose(_pp, _pq, _ps);
  _A.copy(upper.position).applyMatrix4(parent.matrixWorld);
  const lab = lower.position.length() * _ps.x, lcb = end.position.length() * _ps.x;
  _d.subVectors(target, _A);
  let lat = _d.length();
  if (lat < 1e-4) return;
  _d.multiplyScalar(1 / lat);
  lat = Math.min(Math.max(lat, Math.abs(lab - lcb) + 0.01), lab + lcb - 0.002);
  _N.crossVectors(_d, pole);
  if (_N.lengthSq() < 1e-6) _N.set(1, 0, 0);
  _N.normalize();
  _p.crossVectors(_N, _d);
  if (_p.dot(pole) < 0) _p.negate();
  const cosA = Math.min(1, Math.max(-1, (lab * lab + lat * lat - lcb * lcb) / (2 * lab * lat)));
  const sinA = Math.sqrt(1 - cosA * cosA);
  _u.copy(_d).multiplyScalar(cosA).addScaledVector(_p, sinA);
  _B.copy(_A).addScaledVector(_u, lab);
  _C.copy(_A).addScaledVector(_d, lat);
  _f.subVectors(_C, _B).normalize();
  _h.crossVectors(_f, _u).multiplyScalar(sign);
  if (_h.lengthSq() < 1e-6) _h.copy(_N);
  _h.normalize();
  basisQ(_h, _y.copy(_u).negate(), _qU);
  basisQ(_h, _y.copy(_f).negate(), _qL);
  _lU.copy(_qi.copy(_pq).invert()).multiply(_qU);
  _lL.copy(_qi.copy(_qU).invert()).multiply(_qL);
  upper.quaternion.slerp(_lU, weight);
  lower.quaternion.slerp(_lL, weight);
  if (outMidQ) outMidQ.copy(_qL);
}
