// The boss 「守寺人·铁面」: iron mask, lamellar armour, prayer beads, glaive. Procedural skinned mesh and key-pose clips.
import * as THREE from 'three';
import { Character, Locomotion } from './character.js';
import { SkinBuilder } from './builder.js';
import { makeClip, B } from './rig.js';

export const B_IDLE = {
  hips: [3, -12, 0], spine: [4, -3, 0], chest: [3, -4, 0], neck: [0, 4, 0], head: [-4, 10, 0], hipsPos: [0, -0.05, 0],
  armR: [-0.25, -0.9, 0.2], foreR: [0.0, -0.3, 0.95], handR: { blade: [0.0, 1.0, 0.06] },
  armL: [0.32, -0.93, 0.05], foreL: [0.22, -0.9, 0.3], handL: [0, 0, 0],
  thighL: [0.2, -0.97, 0.12], shinL: [0.1, -0.98, -0.16], footL: [0, 12, 0],
  thighR: [-0.22, -0.97, -0.08], shinR: [-0.12, -0.97, -0.22], footR: [0, -24, 0],
};
const P = (o, b) => Object.assign({}, B_IDLE, b || null, o);
const K = (t, p, e) => ({ t, p, e });
const B_LUNGE = { thighL: [0.18, -0.8, 0.56], shinL: [0.08, -0.94, -0.1], footL: [0, 6, 0], thighR: [-0.2, -0.88, -0.42], shinR: [-0.1, -0.86, -0.5], footR: [0, -36, 0] };
const SMASH_UP = P({
  hips: [-8, -8, 0], spine: [-8, 0, 0], chest: [-10, 0, 0], head: [6, 8, 0], hipsPos: [0, 0.02, -0.06],
  armR: [-0.3, 0.85, 0.2], foreR: [-0.15, 0.7, -0.7], handR: { blade: [0.0, 0.55, -0.84] },
  armL: [0.3, 0.8, 0.25], foreL: [0.12, 0.72, -0.6],
});
const SMASH = P({
  hips: [26, 4, 0], spine: [14, 2, 0], chest: [12, 4, 0], head: [-28, -4, 0], hipsPos: [0, -0.2, 0.2],
  armR: [-0.18, -0.2, 0.96], foreR: [-0.02, -0.3, 0.95], handR: { blade: [0.0, -0.5, 0.87] },
  armL: [0.25, -0.3, 0.92], foreL: [0.05, -0.35, 0.93],
}, B_LUNGE);
const SW1_UP = P({
  hips: [4, -40, 0], spine: [4, -12, 0], chest: [4, -20, 0], head: [-2, 56, 0], hipsPos: [0, -0.08, -0.05],
  armR: [-0.85, -0.2, -0.4], foreR: [-0.6, 0.05, -0.8], handR: { blade: [-0.75, 0.12, -0.65] },
  armL: [0.5, -0.5, 0.7], foreL: [0.1, -0.2, 0.97],
});
const SW_MID = P({
  hips: [8, 0, 0], spine: [6, 2, 0], chest: [6, 6, 0], head: [-4, -4, 0], hipsPos: [0, -0.12, 0.12],
  armR: [-0.3, -0.25, 0.92], foreR: [-0.1, -0.15, 0.98], handR: { blade: [-0.2, -0.1, 0.97] },
  armL: [0.4, -0.6, 0.6], foreL: [0.0, -0.3, 0.95],
}, B_LUNGE);
const SW1_END = P({
  hips: [8, 36, 0], spine: [6, 12, 0], chest: [5, 22, 0], head: [-4, -50, 0], hipsPos: [0, -0.12, 0.16],
  armR: [0.55, -0.2, 0.8], foreR: [0.85, -0.05, 0.45], handR: { blade: [0.9, 0.0, -0.4] },
  armL: [0.6, -0.7, -0.3], foreL: [0.55, -0.6, -0.4],
}, B_LUNGE);
const SW2_UP = P({
  hips: [6, 44, 0], spine: [5, 14, 0], chest: [4, 24, 0], head: [-3, -60, 0], hipsPos: [0, -0.1, 0.1],
  armR: [0.6, 0.1, 0.75], foreR: [0.85, 0.25, 0.3], handR: { blade: [0.8, 0.3, -0.5] },
  armL: [0.55, -0.75, -0.1], foreL: [0.5, -0.7, 0.1],
}, B_LUNGE);
const SW2_END = P({
  hips: [6, -36, 0], spine: [4, -10, 0], chest: [4, -18, 0], head: [-3, 46, 0], hipsPos: [0, -0.1, 0.14],
  armR: [-0.9, -0.15, 0.35], foreR: [-0.95, 0.05, 0.0], handR: { blade: [-0.85, 0.15, -0.5] },
  armL: [0.45, -0.7, 0.5], foreL: [0.2, -0.4, 0.9],
}, B_LUNGE);
const TH_UP = P({
  hips: [6, -30, 0], spine: [5, -8, 0], chest: [4, -14, 0], head: [-3, 46, 0], hipsPos: [0, -0.12, -0.1],
  armR: [-0.5, -0.5, -0.7], foreR: [-0.25, -0.2, 0.95], handR: { blade: [0.0, 0.02, 1.0] },
  armL: [0.35, -0.4, 0.85], foreL: [0.05, 0.0, 1.0],
});
const TH_HIT = P({
  hips: [14, 14, 0], spine: [8, 4, 0], chest: [6, 8, 0], head: [-8, -22, 0], hipsPos: [0, -0.18, 0.3],
  armR: [-0.15, -0.12, 0.98], foreR: [-0.02, -0.05, 1.0], handR: { blade: [0.0, -0.03, 1.0] },
  armL: [0.5, -0.7, -0.3], foreL: [0.45, -0.6, -0.4],
}, B_LUNGE);
const GR_UP = P({
  hips: [6, 24, 0], spine: [5, 8, 0], chest: [4, 14, 0], head: [-2, -30, 0], hipsPos: [0, -0.1, -0.05],
  armR: [-0.4, -0.7, -0.5], foreR: [-0.3, -0.6, 0.6], handR: { blade: [-0.2, 0.5, -0.84] },
  armL: [0.6, 0.3, -0.7], foreL: [0.5, 0.6, -0.6],
});
const GR_HIT = P({
  hips: [16, -20, 0], spine: [10, -8, 0], chest: [8, -14, 0], head: [-10, 30, 0], hipsPos: [0, -0.16, 0.26],
  armR: [-0.5, -0.8, -0.2], foreR: [-0.3, -0.8, 0.3], handR: { blade: [-0.3, 0.3, -0.9] },
  armL: [0.1, -0.05, 1.0], foreL: [-0.15, 0.0, 0.99],
}, B_LUNGE);
const CROUCH = P({
  hips: [24, 0, 0], spine: [12, 0, 0], chest: [8, 0, 0], head: [-24, 0, 0], hipsPos: [0, -0.32, 0],
  armR: [-0.4, -0.7, -0.4], foreR: [-0.3, -0.3, -0.9], handR: { blade: [-0.1, 0.6, -0.8] },
  armL: [0.4, -0.7, 0.3], foreL: [0.3, -0.5, 0.8],
  thighL: [0.2, -0.6, 0.75], shinL: [0.1, -0.75, -0.65], footL: [0, 0, 0], thighR: [-0.2, -0.6, 0.75], shinR: [-0.1, -0.75, -0.65], footR: [0, 0, 0],
});
const AIR = P({
  hips: [-10, 0, 0], spine: [-8, 0, 0], chest: [-10, 0, 0], head: [10, 0, 0], hipsPos: [0, 0.05, 0],
  armR: [-0.25, 0.9, 0.1], foreR: [-0.1, 0.75, -0.65], handR: { blade: [0.0, 0.6, -0.8] },
  armL: [0.25, 0.9, 0.1], foreL: [0.1, 0.75, -0.65],
  thighL: [0.15, -0.7, 0.7], shinL: [0.08, -0.8, -0.6], footL: [30, 0, 0], thighR: [-0.15, -0.95, -0.2], shinR: [-0.08, -0.6, -0.8], footR: [40, 0, 0],
});
const SLAM = P({ hips: [34, 4, 0], spine: [16, 2, 0], chest: [14, 4, 0], head: [-30, -4, 0], hipsPos: [0, -0.3, 0.2] }, SMASH);
const SP_UP = P({
  hips: [6, -50, 0], spine: [4, -14, 0], chest: [4, -24, 0], head: [-2, 70, 0], hipsPos: [0, -0.1, 0],
  armR: [-0.9, -0.1, -0.3], foreR: [-0.8, 0.0, -0.6], handR: { blade: [-0.8, 0.05, -0.6] },
  armL: [0.6, -0.6, 0.4], foreL: [0.3, -0.3, 0.9],
});
const SP_MID = P({
  hips: [8, 0, 0], spine: [6, 0, 0], chest: [6, 0, 0], head: [-4, 0, 0], hipsPos: [0, -0.14, 0],
  armR: [-0.5, -0.2, 0.84], foreR: [-0.3, -0.15, 0.94], handR: { blade: [-0.3, -0.1, 0.95] },
  armL: [0.5, -0.6, 0.6], foreL: [0.2, -0.3, 0.93],
});
const STAG = P({
  hips: [18, 0, 0], spine: [14, 0, 0], chest: [12, 0, 0], neck: [10, 0, 0], head: [22, 0, 0], hipsPos: [0, -0.47, 0],
  armR: [-0.3, -0.6, 0.6], foreR: [-0.1, -0.2, 0.97], handR: { blade: [0.0, 0.97, 0.2] },
  armL: [0.35, -0.9, 0.1], foreL: [0.3, -0.9, 0.3],
  thighL: [0.15, -0.25, 0.95], shinL: [0.05, -0.98, -0.1], footL: [0, 10, 0],
  thighR: [-0.2, -0.8, 0.56], shinR: [-0.1, -0.3, -0.95], footR: [70, 0, 0],
});
const B_RECOIL = P({ hips: [-6, 10, 0], spine: [-6, 4, 0], chest: [-8, 8, 0], head: [-12, -6, 0], hipsPos: [0, -0.06, -0.08] });
const B_KNEEL = P({
  hips: [10, 0, 0], spine: [14, 0, 0], chest: [16, 0, 0], neck: [10, 0, 0], head: [26, 0, 0], hipsPos: [0, -0.47, 0.0],
  armR: [-0.4, -0.85, 0.2], foreR: [-0.3, -0.9, 0.25], handR: { blade: [0.3, -0.2, 0.93] }, armL: [0.3, -0.9, 0.2], foreL: [0.25, -0.95, 0.15],
  thighL: [0.16, -0.82, 0.55], shinL: [0.06, -0.35, -0.93], footL: [70, 0, 0], thighR: [-0.16, -0.82, 0.55], shinR: [-0.06, -0.35, -0.93], footR: [70, 0, 0],
});
const B_DOWN = P({
  hips: [78, 0, 0], spine: [8, 0, 0], chest: [6, 0, 0], neck: [-10, 0, 0], head: [-20, 24, 0], hipsPos: [0, -0.8, 0.35],
  armR: [-0.6, -0.2, 0.78], foreR: [-0.4, -0.1, 0.9], handR: { blade: [-0.5, -0.02, 0.86] }, armL: [0.5, -0.2, 0.84], foreL: [0.3, -0.1, 0.95],
  thighL: [0.2, -0.95, -0.25], shinL: [0.1, -0.1, -0.99], footL: [80, 0, 0], thighR: [-0.2, -0.95, -0.25], shinR: [-0.1, -0.1, -0.99], footR: [80, 0, 0],
});
const ROAR = P({
  hips: [-10, 0, 0], spine: [-10, 0, 0], chest: [-14, 0, 0], head: [-18, 0, 0], hipsPos: [0, 0.0, 0],
  armR: [-0.8, -0.2, 0.3], foreR: [-0.7, 0.2, 0.5], handR: { blade: [-0.5, 0.8, 0.3] },
  armL: [0.8, -0.3, 0.3], foreL: [0.7, 0.1, 0.5],
  thighL: [0.26, -0.95, 0.1], shinL: [0.14, -0.98, -0.12], thighR: [-0.26, -0.95, -0.05], shinR: [-0.14, -0.98, -0.16],
});
// ---- 空中俯冲 / 气刃 / 擒拿
const DIVE_HANG = P({
  hips: [-16, 0, 0], spine: [-12, 0, 0], chest: [-14, 0, 0], head: [16, 0, 0], hipsPos: [0, 0.06, 0],
  armR: [-0.2, 0.96, -0.15], foreR: [-0.1, 0.7, -0.7], handR: { blade: [0.0, 0.5, -0.87] },
  armL: [0.25, 0.9, 0.1], foreL: [0.1, 0.75, -0.65],
  thighL: [0.15, -0.5, 0.85], shinL: [0.08, -0.55, -0.83], footL: [35, 0, 0], thighR: [-0.15, -0.7, 0.7], shinR: [-0.08, -0.4, -0.9], footR: [45, 0, 0],
});
const DIVE_DOWN = P({
  hips: [46, 0, 0], spine: [18, 0, 0], chest: [14, 0, 0], head: [-30, 0, 0], hipsPos: [0, 0.0, 0.06],
  armR: [-0.1, -0.5, 0.86], foreR: [-0.02, -0.62, 0.78], handR: { blade: [0.0, -0.75, 0.66] },
  armL: [0.15, -0.5, 0.85], foreL: [0.03, -0.6, 0.8],
  thighL: [0.12, -0.35, -0.93], shinL: [0.06, -0.2, -0.98], footL: [55, 0, 0], thighR: [-0.12, -0.6, -0.8], shinR: [-0.06, -0.3, -0.95], footR: [55, 0, 0],
});
const HOLD_UP = P({
  hips: [-4, -10, 0], spine: [-4, -4, 0], chest: [-6, -6, 0], head: [-6, 12, 0], hipsPos: [0, 0.02, 0.04],
  armL: [0.3, 0.75, 0.6], foreL: [0.05, 0.9, 0.42],
  armR: [-0.7, -0.5, -0.4], foreR: [-0.6, -0.3, -0.74], handR: { blade: [-0.5, 0.2, -0.84] },
});
// 火柱雨: he drives the glaive into the stone and the sky answers
const CAST_UP = P({
  hips: [-6, 0, 0], spine: [-8, 0, 0], chest: [-10, 0, 0], head: [-16, 0, 0], hipsPos: [0, 0.03, 0],
  armR: [-0.15, 0.97, 0.1], foreR: [-0.05, 0.9, -0.3], handR: { blade: [0.0, 0.95, -0.3] },
  armL: [0.2, 0.95, 0.1], foreL: [0.1, 0.85, -0.3],
});
const CAST_DOWN = P({
  hips: [16, 0, 0], spine: [10, 0, 0], chest: [8, 0, 0], head: [-8, 0, 0], hipsPos: [0, -0.2, 0.05],
  armR: [-0.2, -0.3, 0.9], foreR: [-0.1, -0.2, 0.95], handR: { blade: [0.0, -0.9, 0.4] },
  armL: [0.25, -0.3, 0.9], foreL: [0.15, -0.2, 0.95],
});
const HOLD_TURN = P({
  hips: [4, 40, 0], spine: [4, 14, 0], chest: [4, 20, 0], head: [-4, -40, 0], hipsPos: [0, -0.06, 0.0],
  armL: [0.75, 0.35, 0.55], foreL: [0.9, 0.3, 0.2],
  armR: [-0.7, -0.5, -0.4], foreR: [-0.6, -0.3, -0.74], handR: { blade: [-0.5, 0.2, -0.84] },
});
const HOLD_THROW = P({
  hips: [14, -34, 0], spine: [10, -12, 0], chest: [8, -18, 0], head: [-10, 36, 0], hipsPos: [0, -0.16, 0.2],
  armL: [-0.3, -0.1, 0.95], foreL: [-0.5, -0.15, 0.85],
  armR: [-0.8, -0.3, -0.5], foreR: [-0.7, -0.2, -0.68], handR: { blade: [-0.6, 0.3, -0.74] },
}, B_LUNGE);

export const BOSS_CLIPS = {
  idle: [3.6, [K(0, B_IDLE), K(1.8, P({ chest: [5, -4, 0], hipsPos: [0, -0.065, 0] })), K(3.6, B_IDLE)], { loop: true }],
  smash: [1.75, [K(0, B_IDLE), K(0.5, SMASH_UP, 'io'), K(0.62, P({ hipsPos: [0, 0.04, -0.08] }, SMASH_UP), 'lin'), K(0.72, SMASH, 'in'), K(1.25, SMASH, 'lin'), K(1.75, B_IDLE)]],
  sweep: [1.9, [K(0, B_IDLE), K(0.45, SW1_UP, 'io'), K(0.6, SW_MID, 'in'), K(0.72, SW1_END, 'lin'), K(0.95, SW2_UP, 'io'), K(1.08, SW_MID, 'in'),
    K(1.2, SW2_END, 'lin'), K(1.45, SW2_END, 'out'), K(1.9, B_IDLE)]],
  thrust: [1.6, [K(0, B_IDLE), K(0.5, TH_UP, 'io'), K(0.62, TH_UP, 'lin'), K(0.72, TH_HIT, 'in'), K(1.1, TH_HIT, 'lin'), K(1.6, B_IDLE)]],
  grab: [2.0, [K(0, B_IDLE), K(0.7, GR_UP, 'io'), K(0.85, GR_UP, 'lin'), K(0.97, GR_HIT, 'in'), K(1.4, GR_HIT, 'lin'), K(2.0, B_IDLE)]],
  leap: [2.2, [K(0, B_IDLE), K(0.4, CROUCH, 'io'), K(0.6, AIR, 'out'), K(0.95, AIR, 'lin'), K(1.05, SLAM, 'in'), K(1.6, SLAM, 'lin'), K(2.2, B_IDLE)]],
  spin: [2.0, [K(0, B_IDLE), K(0.5, SP_UP, 'io'), K(0.8, SP_MID, 'in'), K(1.15, SW2_END, 'lin'), K(1.5, SW2_END, 'out'), K(2.0, B_IDLE)]],
  stagger: [3.6, [K(0, B_IDLE), K(0.25, STAG, 'snap'), K(1.8, P({ head: [26, 0, 0], hipsPos: [0, -0.485, 0] }, STAG), 'io'), K(3.2, STAG, 'io'), K(3.6, B_IDLE)]],
  flinch: [0.36, [K(0, B_IDLE), K(0.07, B_RECOIL, 'snap'), K(0.36, B_IDLE)]],
  roar: [1.9, [
    K(0, B_IDLE),
    K(0.5, P({ hips: [10, 0, 0], spine: [8, 0, 0], chest: [6, 0, 0], head: [12, 0, 0], hipsPos: [0, -0.22, 0],
      armR: [-0.5, -0.8, 0.2], foreR: [-0.3, -0.7, 0.5], handR: { blade: [-0.2, 0.9, 0.3] } }), 'io'),
    K(0.8, ROAR, 'snap'), K(1.45, ROAR, 'lin'), K(1.9, B_IDLE),
  ]],
  death: [2.6, [K(0, B_IDLE), K(0.35, B_RECOIL, 'snap'), K(1.0, B_KNEEL, 'io'), K(1.7, P({ head: [40, 0, 0] }, B_KNEEL), 'io'), K(2.6, B_DOWN, 'in')]],
  // 空中俯冲: crouch, leave the ground, hang with the glaive raised behind the head, then dive blade-first
  dive: [2.2, [
    K(0, B_IDLE), K(0.4, CROUCH, 'io'), K(0.62, AIR, 'out'), K(0.8, DIVE_HANG, 'io'), K(1.08, P({ hipsPos: [0, 0.1, -0.04] }, DIVE_HANG), 'lin'),
    K(1.18, DIVE_DOWN, 'in'), K(1.26, SLAM, 'snap'), K(1.7, SLAM, 'lin'), K(2.2, B_IDLE),
  ]],
  // 气刃: a wide horizontal cut that throws a blade of force
  wave: [1.5, [K(0, B_IDLE), K(0.45, SW1_UP, 'io'), K(0.62, SW1_UP, 'lin'), K(0.78, SW1_END, 'in'), K(1.1, SW1_END, 'lin'), K(1.5, B_IDLE)]],
  // 擒拿: he hauls the victim up by the head, turns, and throws him
  grabHold: [2.1, [K(0, GR_HIT), K(0.35, HOLD_UP, 'out'), K(0.9, HOLD_UP, 'lin'), K(1.12, HOLD_TURN, 'io'), K(1.3, HOLD_THROW, 'snap'), K(1.7, HOLD_THROW, 'lin'), K(2.1, B_IDLE)]],
  // 火柱雨: the glaive goes up, the sky catches, then he drives the blade into the stone
  cast: [2.9, [K(0, B_IDLE), K(0.5, CAST_UP, 'io'), K(1.3, P({ hipsPos: [0, 0.06, 0] }, CAST_UP), 'lin'), K(1.42, CAST_DOWN, 'in'), K(2.3, CAST_DOWN, 'lin'), K(2.9, B_IDLE)]],
};

export class Boss extends Character {
  constructor(matlib, scene) {
    super(matlib, scene, { name: 'boss', scale: 1.28, widen: 1.2 });
    this.buildMesh();
    this.clips = {};
    for (const k in BOSS_CLIPS) { const c = BOSS_CLIPS[k]; this.clips[k] = makeClip(this.rig, k, c[0], c[1], c[2]); }
    this.loco = new Locomotion(this.rig, {
      base: B_IDLE, stride: 0.34, runStride: 0.5, knee: 0.55, runKnee: 0.8, width: 0.17, bob: 0.016, runBob: 0.025, lean: 3, runLean: 6,
      hipYaw: 5, chestYaw: 5, armL: 0.26, armR: 0.0, elbow: 18, runElbow: 25, crouch: 0.01, runCrouch: 0.03, rate: 0.9,
    });
    this.vx = 0; this.vz = 0; this.maxSpeed = 3.4;
    this.anim.base = (pose, dt) => this.loco.update(dt, pose, this.vx, this.vz, this.maxSpeed);
    this.anim.play(this.clips.idle, { fade: 0 });
    this.ikHandLocal.set(0, -0.09, -0.42);
    this.bladeBase = new THREE.Vector3(0, -0.09, 1.45);
    this.bladeTip = new THREE.Vector3(0, -0.09, 2.15);
    this.eyeMat = this.mats.boss_eye;
  }

  buildMesh() {
    const b = new SkinBuilder(this.rig), R = this.rig.rest;
    const H = R[B.hips].y, SY = R[B.spine].y, CY = R[B.chest].y, NY = R[B.neck].y, HD = R[B.head].y;
    const shX = Math.abs(R[B.upperArmL].x), shY = R[B.upperArmL].y, elY = R[B.foreArmL].y, wrY = R[B.handL].y;
    const thX = Math.abs(R[B.thighL].x), thY = R[B.thighL].y, knY = R[B.shinL].y, anY = R[B.footL].y;
    const smooth = (a, b2, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b2 - a))); return t * t * (3 - 2 * t); };
    const skirtW = (a) => {
      const c = Math.cos(a), l = smooth(-0.15, 0.3, c), r = smooth(-0.15, 0.3, -c), k = 0.78;
      return { hips: 1 - k * (l + r), thighL: k * l, thighR: k * r };
    };
    /** Radial ripples growing down the loft (cloth folds). */
    const ripple = (amp, n, seed, t0 = 0.1, t1 = 1) => (p, a, r, R) => {
      const t = r / (R - 1), d = amp * smooth(t0, t1, t) * Math.sin(a * n + seed + 1.6 * Math.sin(t * 7 + seed * 2));
      p[0] += Math.cos(a) * d; p[2] += Math.sin(a) * d;
    };
    const mix = (...fns) => (p, a, r, R) => { for (const f of fns) f(p, a, r, R); };
    /**
     * Baked wear for the plates (vertex colour, needs `vertexColors` on the iron): the upper edge of a lame is rubbed
     * bright where it catches the light, the lower edge sits in the shadow of the lame below it, and a little noise
     * breaks the gradient up.  Rings are listed top to bottom.
     */
    const worn = (lo = 0.35, hi = 1.45, seed = 1) => (p, a, r, R) => {
      const t = R > 1 ? r / (R - 1) : 0.5, n = 0.5 + 0.5 * Math.sin(a * 7 + seed * 3.1 + r * 1.7);
      const k = hi + (lo - hi) * t + (n - 0.5) * 0.2;
      return [k, k, k * 1.02];
    };
    /**
     * A curved armour lame: a rectangular section (thickness th, height h) swept through +-phi around the vertical
     * arm axis at ax, on the outer side (sx = +1 left, -1 right).  flat-shaded, so the edges read as bevels.
     */
    const lame = (mat, ax, sx, y, r, h, th, phi, tilt, w, M = 8) => {
      const rings = [];
      for (let k = 0; k <= M; k++) {
        const p = -phi + 2 * phi * k / M, cx = Math.cos(p), sz = Math.sin(p);
        const up = [sx * cx * tilt, 1, sz * tilt], ul = Math.hypot(up[0], up[1], up[2]);
        rings.push({ c: [ax + sx * cx * r, y, sz * r], u: [sx * cx * th * 0.7071, 0, sz * th * 0.7071], v: up.map((q) => q / ul * h * 0.7071), w });
      }
      b.loft(mat, rings, { seg: 4, flat: true, capStart: true, capEnd: true, tile: 0.28, a0: Math.PI / 4, a1: Math.PI / 4 + Math.PI * 2 });
    };
    // cuirass (rounded, with raised lamellar bands)
    b.tube('boss_metal', [
      [H - 0.1, 0, 0, 0.25, 0.19, { hips: 1 }], [H + 0.02, 0, 0, 0.27, 0.2, { hips: 1 }], [H + 0.14, 0, 0, 0.25, 0.185, { hips: 0.6, spine: 0.4 }],
      [H + 0.28, 0, 0, 0.27, 0.2, { spine: 1 }], [H + 0.42, 0, 0.01, 0.31, 0.225, { spine: 0.5, chest: 0.5 }], [H + 0.55, 0, 0.012, 0.34, 0.24, { chest: 1 }],
      [H + 0.64, 0, 0.008, 0.32, 0.215, { chest: 1 }], [H + 0.7, 0, 0, 0.2, 0.16, { chest: 1 }], [H + 0.74, 0, 0, 0.13, 0.125, { chest: 0.5, neck: 0.5 }],
    ], { seg: 22, sub: 2, capStart: true, capEnd: true, tile: 0.28 });
    // lamellar bands across the cuirass
    const cu = [[-0.1, 0.25, 0.19], [0.02, 0.27, 0.2], [0.14, 0.25, 0.185], [0.28, 0.27, 0.2], [0.42, 0.31, 0.225], [0.55, 0.34, 0.24], [0.64, 0.32, 0.215], [0.7, 0.2, 0.16]];
    const cuAt = (y) => {
      for (let i = 0; i < cu.length - 1; i++) {
        const [ya, xa, za] = cu[i], [yb, xb, zb] = cu[i + 1];
        if (y >= ya && y <= yb) { const t = (y - ya) / (yb - ya); return [xa + (xb - xa) * t, za + (zb - za) * t]; }
      }
      return [cu[cu.length - 1][1], cu[cu.length - 1][2]];
    };
    const cuW = (y) => (y < 0.14 ? { hips: 1 } : y < 0.3 ? { hips: 0.5, spine: 0.5 } : y < 0.45 ? { spine: 1 } : { spine: 0.5, chest: 0.5 });
    for (const yy of [0.1, 0.23, 0.36, 0.49, 0.6]) {
      const ring = (dy, off) => { const [rx, rz] = cuAt(yy + dy), z = yy + dy > 0.4 ? 0.011 : 0; return [H + yy + dy, 0, z, rx + off, rz + off, cuW(yy + dy)]; };
      b.tube('boss_metal', [ring(0.045, 0.002), ring(0.02, 0.02), ring(-0.02, 0.02), ring(-0.045, 0.002)], { seg: 22, sub: 2, tile: 0.28, col: worn(0.34, 1.5, yy * 9) });
      // red lacing: a cord knot straddling every second lamella of the band (front half only - the back is under the cloak)
      const [rx, rz] = cuAt(yy), z = yy > 0.4 ? 0.011 : 0;
      for (const da of [-1.15, -0.76, -0.38, 0, 0.38, 0.76, 1.15]) {
        const a = Math.PI / 2 + da;
        b.box('boss_lace', [Math.cos(a) * (rx + 0.021), H + yy, z + Math.sin(a) * (rz + 0.021)], [0.021, 0.068, 0.021], cuW(yy), { tile: 0.1 });
      }
    }
    // six hanging tasset plates, with the cloth skirt showing between them
    for (let i = 0; i < 6; i++) {
      const ac = (i + 0.5) * Math.PI / 3, hw = 0.33, off = 0.016 + 0.008 * (i % 2);
      b.tube('boss_metal', [
        [H - 0.03, 0, 0, 0.30 + off, 0.23 + off, { hips: 1 }],
        [H - 0.36, 0, 0, 0.362 + off, 0.295 + off, skirtW],
        [H - 0.72 - 0.05 * (i % 2), 0, 0, 0.405 + off, 0.34 + off, skirtW],
      ], { seg: 4, flat: true, tile: 0.28, a0: ac - hw, a1: ac + hw, col: worn(0.34, 1.45, i * 1.7 + 0.4) });
      // two rivets where the plate hangs from the waist plate
      for (const da of [-0.2, 0.2]) {
        const a = ac + da;
        b.ellipsoid('boss_metal', [Math.cos(a) * (0.308 + off), H - 0.075, Math.sin(a) * (0.239 + off)], [0.018, 0.018, 0.018], { hips: 1 }, { seg: 5, rings: 3 });
      }
    }
    // belt
    b.tube('boss_leather', [[H - 0.05, 0, 0, 0.285, 0.215, { hips: 1 }], [H + 0.01, 0, 0, 0.292, 0.222, { hips: 1 }], [H + 0.07, 0, 0, 0.28, 0.212, { hips: 0.7, spine: 0.3 }]], { seg: 16, tile: 0.2 });
    // a red rope wound over the belt (the ring undulates, so it reads as twisted cord rather than a second strap)
    b.tube('boss_lace', [[H + 0.012, 0, 0, 0.299, 0.229, { hips: 1 }], [H + 0.034, 0, 0, 0.299, 0.229, { hips: 1 }]], { seg: 24, tile: 0.1, mod: (p, a) => { p[1] += 0.006 * Math.sin(a * 6); } });
    // short waist plate, then the long cloth skirt with deep vertical folds and a torn hem (no rigid slab)
    b.tube('boss_metal', [
      [H - 0.03, 0, 0, 0.288, 0.218, { hips: 1 }], [H - 0.12, 0, 0, 0.305, 0.236, { hips: 1 }], [H - 0.23, 0, 0, 0.322, 0.252, skirtW],
    ], { seg: 18, flat: true, tile: 0.28, jag: 0.03, seed: 5, col: worn(0.42, 1.4, 3.3) });
    b.tube('boss_cloth', [
      [H - 0.18, 0, 0, 0.305, 0.245, skirtW], [H - 0.42, 0, 0, 0.345, 0.285, skirtW], [H - 0.68, 0, 0, 0.378, 0.318, skirtW], [H - 0.98, 0, 0, 0.405, 0.345, skirtW],
    ], { seg: 28, sub: 3, tile: 0.16, jag: 0.075, seed: 7, mod: mix(ripple(0.034, 11, 1.3, 0.12), ripple(0.011, 23, 4.1, 0.35)) });
    for (const sx of [1, -1]) {
      const x = sx * thX, T = sx > 0 ? 'L' : 'R', ax = sx * shX;
      b.tube('boss_leather', [
        [thY - 0.01, x, 0, 0.15, 0.16, { hips: 0.6, ['thigh' + T]: 0.4 }], [thY - 0.19, x, 0, 0.145, 0.155, { ['thigh' + T]: 1 }], [thY - 0.44, x, 0, 0.125, 0.135, { ['thigh' + T]: 1 }],
        [knY + 0.02, x, 0.005, 0.112, 0.118, { ['thigh' + T]: 0.7, ['shin' + T]: 0.3 }], [knY - 0.05, x, 0.005, 0.106, 0.112, { ['thigh' + T]: 0.3, ['shin' + T]: 0.7 }],
        [knY - 0.18, x, 0, 0.1, 0.106, { ['shin' + T]: 1 }], [knY - 0.33, x, 0, 0.085, 0.09, { ['shin' + T]: 1 }],
      ], { seg: 14, sub: 2, tile: 0.16 });
      // knee cop
      b.ellipsoid('boss_metal', [x, knY + 0.01, 0.075], [0.085, 0.095, 0.062], { ['thigh' + T]: 0.5, ['shin' + T]: 0.5 }, { seg: 12, rings: 6 });
      // greaves down to the ankle, with a raised band below the knee
      b.tube('boss_metal', [
        [knY - 0.14, x, 0, 0.122, 0.128, { ['shin' + T]: 1 }], [knY - 0.27, x, 0, 0.114, 0.12, { ['shin' + T]: 1 }], [anY + 0.17, x, 0, 0.094, 0.1, { ['shin' + T]: 1 }],
      ], { seg: 14, sub: 2, capEnd: true });
      b.tube('boss_metal', [[knY - 0.2, x, 0, 0.127, 0.133, { ['shin' + T]: 1 }], [knY - 0.235, x, 0, 0.127, 0.133, { ['shin' + T]: 1 }]], { seg: 14, flat: true });
      // dark leather boots: a shaft with a folded cuff, a foot with a distinct toe box, a thick dark sole
      b.tube('boss_boot', [
        [anY + 0.2, x, 0, 0.098, 0.104, { ['shin' + T]: 1 }], [anY + 0.14, x, 0, 0.091, 0.097, { ['shin' + T]: 1 }],
        [anY + 0.06, x, 0, 0.086, 0.096, { ['shin' + T]: 0.5, ['foot' + T]: 0.5 }], [0.04, x, 0, 0.084, 0.1, { ['foot' + T]: 1 }],
      ], { seg: 14, sub: 2, capEnd: true, tile: 0.12 });
      b.tube('boss_boot', [[anY + 0.225, x, 0, 0.108, 0.114, { ['shin' + T]: 1 }], [anY + 0.175, x, 0, 0.102, 0.108, { ['shin' + T]: 1 }]], { seg: 14, tile: 0.12 });
      b.zloft('boss_boot', [
        [-0.13, x, 0.062, 0.056, 0.058, { ['foot' + T]: 1 }], [-0.04, x, 0.072, 0.078, 0.072, { ['foot' + T]: 1 }], [0.08, x, 0.066, 0.08, 0.064, { ['foot' + T]: 1 }],
        [0.2, x, 0.052, 0.076, 0.05, { ['foot' + T]: 1 }], [0.29, x, 0.044, 0.056, 0.04, { ['foot' + T]: 1 }], [0.335, x, 0.038, 0.022, 0.02, { ['foot' + T]: 1 }],
      ], { seg: 12, sub: 2, capStart: true, capEnd: true, tile: 0.12 });
      b.box('boss_sole', [x, 0.013, 0.1], [0.165, 0.028, 0.47], { ['foot' + T]: 1 });
      // sleeves: quilted cloth with compression folds at the elbow
      b.tube('boss_cloth', [
        [shY + 0.065, sx * (shX - 0.04), 0, 0.115, 0.12, { chest: 0.5, ['upperArm' + T]: 0.5 }], [shY, ax, 0, 0.125, 0.13, { ['upperArm' + T]: 1 }], [shY - 0.185, ax, 0, 0.112, 0.117, { ['upperArm' + T]: 1 }],
        [elY + 0.03, ax, 0, 0.097, 0.102, { ['upperArm' + T]: 0.7, ['foreArm' + T]: 0.3 }], [elY - 0.03, ax, 0, 0.095, 0.1, { ['upperArm' + T]: 0.3, ['foreArm' + T]: 0.7 }],
      ], { seg: 14, sub: 2, tile: 0.16, capStart: true, mod: (p, a) => {
        const w = smooth(elY + 0.12, elY + 0.02, p[1]) * (1 - smooth(elY - 0.02, elY - 0.1, p[1]));
        const d = 0.008 * w * Math.sin(p[1] * 90 + sx + Math.sin(a * 3) * 1.2);
        p[0] += Math.cos(a) * d; p[2] += Math.sin(a) * d;
      } });
      // elbow cop
      b.ellipsoid('boss_metal', [ax, elY, -0.055], [0.092, 0.1, 0.075], { ['upperArm' + T]: 0.4, ['foreArm' + T]: 0.6 }, { seg: 12, rings: 6 });
      // vambrace: flared elbow cuff, two raised bands, flared wrist cuff
      b.tube('boss_metal', [
        [elY - 0.02, ax, 0, 0.13, 0.136, { ['foreArm' + T]: 1 }], [elY - 0.075, ax, 0, 0.122, 0.128, { ['foreArm' + T]: 1 }], [elY - 0.15, ax, 0, 0.1, 0.105, { ['foreArm' + T]: 1 }],
        [elY - 0.25, ax, 0, 0.092, 0.097, { ['foreArm' + T]: 1 }], [wrY + 0.075, ax, 0, 0.086, 0.091, { ['foreArm' + T]: 1 }],
        [wrY + 0.035, ax, 0, 0.095, 0.1, { ['foreArm' + T]: 0.7, ['hand' + T]: 0.3 }], [wrY, ax, 0, 0.09, 0.095, { ['hand' + T]: 1 }],
      ], { seg: 14, sub: 2, capStart: true, capEnd: true, tile: 0.28 });
      for (const yy of [elY - 0.125, elY - 0.215]) {
        b.tube('boss_metal', [[yy + 0.016, ax, 0, 0.109, 0.114, { ['foreArm' + T]: 1 }], [yy, ax, 0, 0.114, 0.119, { ['foreArm' + T]: 1 }], [yy - 0.016, ax, 0, 0.107, 0.112, { ['foreArm' + T]: 1 }]],
          { seg: 14, flat: true, col: worn(0.45, 1.45, yy * 13 + sx) });
        for (const da of [-1.2, -0.4, 0.4, 1.2]) {
          const a = Math.PI / 2 + da;
          b.ellipsoid('boss_metal', [ax + Math.cos(a) * 0.116, yy, Math.sin(a) * 0.121], [0.015, 0.015, 0.015], { ['foreArm' + T]: 1 }, { seg: 5, rings: 3 });
        }
      }
      // gauntlet: a fist closed around the shaft, with a plate over the back of the hand
      b.fist('boss_leather', ax, wrY - 0.09, { ['hand' + T]: 1 }, { sx, r: 0.04, fr: 0.017, n: 4, z0: -0.062, dz: 0.031, wrist: 0.055, tile: 0.12 });
      b.ellipsoid('boss_metal', [ax + sx * 0.036, wrY - 0.05, 0.0], [0.034, 0.06, 0.08], { ['hand' + T]: 1 }, { seg: 10, rings: 5 });
      // spaulder: a domed cap and three overlapping lames with real thickness and hard bevels
      b.ellipsoid('boss_metal', [sx * (shX + 0.03), shY + 0.088, 0], [0.166, 0.062, 0.172], { chest: 0.5, ['upperArm' + T]: 0.5 }, { seg: 14, rings: 6 });
      lame('boss_metal', ax, sx, shY + 0.035, 0.17, 0.118, 0.024, 1.75, -0.28, { chest: 0.4, ['upperArm' + T]: 0.6 });
      lame('boss_metal', ax, sx, shY - 0.055, 0.158, 0.108, 0.024, 1.7, -0.22, { chest: 0.2, ['upperArm' + T]: 0.8 });
      lame('boss_metal', ax, sx, shY - 0.14, 0.146, 0.098, 0.022, 1.6, -0.16, { ['upperArm' + T]: 1 });
    }
    // neck, hood, iron mask, glowing eye slits, brow
    b.tube('boss_cloth', [[NY - 0.06, 0, 0, 0.125, 0.12, { chest: 0.5, neck: 0.5 }], [NY + 0.04, 0, 0, 0.11, 0.11, { neck: 1 }], [HD + 0.02, 0, -0.01, 0.115, 0.122, { neck: 0.4, head: 0.6 }]], { seg: 14, sub: 2 });
    b.ellipsoid('boss_cloth', [0, HD + 0.1, -0.03], [0.14, 0.17, 0.155], { head: 1 }, { seg: 16, rings: 8 });
    // iron mask: one sculpted plate - a jutting brow, sunken eye sockets with glowing slits, a nose ridge,
    // flat cheek planes, a barred mouth grille and a heavy chin
    const wrapA = (a) => { let d = a - Math.PI / 2; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI; return d; };
    const bell = (c, w, x) => Math.exp(-Math.pow((x - c) / w, 2));
    b.tube('boss_metal', [
      [HD - 0.055, 0, 0.05, 0.04, 0.045, { head: 1 }], [HD - 0.01, 0, 0.03, 0.085, 0.092, { head: 1 }], [HD + 0.045, 0, 0.018, 0.108, 0.12, { head: 1 }],
      [HD + 0.095, 0, 0.012, 0.117, 0.131, { head: 1 }], [HD + 0.14, 0, 0.01, 0.119, 0.133, { head: 1 }], [HD + 0.185, 0, 0.008, 0.116, 0.128, { head: 1 }],
      [HD + 0.225, 0, 0.004, 0.094, 0.104, { head: 1 }], [HD + 0.25, 0, 0, 0.04, 0.045, { head: 1 }],
    ], { seg: 24, sub: 3, capStart: true, capEnd: true, tile: 0.2, mod: (p, a) => {
      const d = wrapA(a), ad = Math.abs(d), y = p[1] - HD;
      let k = 0;
      k += 0.028 * bell(0.168, 0.016, y) * (1 - smooth(0.95, 1.35, ad));                                    // brow overhang
      k -= 0.022 * bell(0.134, 0.016, y) * bell(0.42, 0.17, ad);                                          // eye sockets
      k += 0.036 * bell(0, 0.085, d) * smooth(0.17, 0.105, y) * (1 - smooth(0.088, 0.066, y));            // nose ridge
      k += 0.015 * bell(0.088, 0.03, y) * bell(0.62, 0.24, ad);                                           // cheek planes
      k -= 0.013 * bell(0.052, 0.014, y) * (1 - smooth(0.32, 0.52, ad));                                  // mouth recess
      k += 0.017 * bell(-0.015, 0.022, y) * (1 - smooth(0.3, 0.62, ad));                                  // chin
      k -= 0.009 * smooth(0.9, 1.6, ad) * bell(0.02, 0.06, y);                                            // jaw line
      p[0] += Math.cos(a) * k; p[2] += Math.sin(a) * k;
    } });
    for (const sx of [1, -1]) b.box('boss_eye', [sx * 0.049, HD + 0.134, 0.113], [0.055, 0.013, 0.02], { head: 1 });
    b.box('boss_leather', [0, HD + 0.052, 0.125], [0.078, 0.036, 0.02], { head: 1 });                       // dark slot behind the grille
    for (let i = -2; i <= 2; i++) b.box('boss_metal', [i * 0.016, HD + 0.052, 0.137], [0.007, 0.042, 0.01], { head: 1 });
    for (const sx of [1, -1]) b.ellipsoid('boss_metal', [sx * 0.09, HD + 0.092, 0.1], [0.013, 0.013, 0.013], { head: 1 }, { seg: 6, rings: 4 });
    // helmet band the mask tucks under
    b.tube('boss_metal', [[HD + 0.222, 0, -0.006, 0.126, 0.138, { head: 1 }], [HD + 0.19, 0, -0.006, 0.131, 0.145, { head: 1 }]], { seg: 18, tile: 0.2 });
    // neck guard: a curved plate skirt hanging from the back of the helmet, two more lames under it, and a gorget
    // ring that the mask's chin tucks into - a proper layered guard rather than one flat sheet
    b.tube('boss_metal', [
      [HD + 0.13, 0, -0.012, 0.128, 0.138, { head: 1 }], [HD + 0.0, 0, -0.022, 0.152, 0.162, { head: 1 }], [HD - 0.085, 0, -0.032, 0.168, 0.178, { head: 0.7, neck: 0.3 }],
    ], { seg: 16, sub: 2, a0: Math.PI / 2 + 1.05, a1: Math.PI / 2 + Math.PI * 2 - 1.05, tile: 0.2, col: worn(0.55, 1.18, 1.1) });
    for (const [y0, r0, y1, r1, y2, r2, sd] of [[HD + 0.02, 0.158, HD - 0.06, 0.180, HD - 0.13, 0.198, 1.3], [HD - 0.045, 0.176, HD - 0.115, 0.198, HD - 0.175, 0.212, 2.9]]) {
      b.tube('boss_metal', [
        [y0, 0, -0.02, r0, r0 + 0.012, { head: 0.7, neck: 0.3 }], [y1, 0, -0.026, r1, r1 + 0.012, { head: 0.5, neck: 0.5 }], [y2, 0, -0.03, r2, r2 + 0.012, { chest: 0.5, neck: 0.5 }],
      ], { seg: 16, sub: 2, a0: Math.PI / 2 + 0.95, a1: Math.PI / 2 + Math.PI * 2 - 0.95, tile: 0.2, col: worn(0.5, 1.18, sd) });
    }
    b.tube('boss_metal', [
      [HD - 0.05, 0, 0.006, 0.148, 0.158, { head: 0.5, neck: 0.5 }], [HD - 0.095, 0, 0.008, 0.178, 0.19, { neck: 0.6, chest: 0.4 }], [HD - 0.14, 0, 0.01, 0.2, 0.212, { chest: 1 }],
    ], { seg: 18, sub: 2, tile: 0.2, col: worn(0.5, 1.18, 4.4) });
    // crest: a low domed boss, not a spike
    b.ellipsoid('boss_metal', [0, HD + 0.243, -0.02], [0.062, 0.036, 0.1], { head: 1 }, { seg: 12, rings: 5 });
    // prayer beads
    for (let i = 0; i < 20; i++) {
      const a = (i / 20) * Math.PI * 2, c = Math.cos(a);
      b.ellipsoid('boss_bead', [Math.sin(a) * 0.3, CY + 0.12 - 0.15 * (0.5 + 0.5 * c), 0.02 + c * 0.265], [0.03, 0.03, 0.03], { chest: 1 }, { seg: 6, rings: 4 });
    }
    // glaive in the right hand (shaft along the hand's +Z, edge towards -Y)
    const hx = R[B.handR].x, hy = wrY - 0.09;
    b.zloft('boss_leather', [[-1.25, hx, hy, 0.022, 0.022, { handR: 1 }], [1.45, hx, hy, 0.024, 0.024, { handR: 1 }]], { seg: 8, capStart: true });
    b.ellipsoid('boss_metal', [hx, hy, -1.27], [0.04, 0.04, 0.05], { handR: 1 }, { seg: 8, rings: 4 });
    b.zloft('boss_metal', [[1.36, hx, hy, 0.036, 0.036, { handR: 1 }], [1.44, hx, hy, 0.045, 0.045, { handR: 1 }], [1.47, hx, hy, 0.03, 0.03, { handR: 1 }]], { seg: 8, capStart: true, capEnd: true });
    // a red rope binding the shaft under the blade (alternating turns, so the coil reads at a distance)
    {
      const rs = [];
      for (let i = 0; i <= 10; i++) { const r = 0.027 + 0.006 * (i % 2); rs.push([1.14 + i * 0.02, hx, hy, r, r, { handR: 1 }]); }
      b.zloft('boss_cloth', rs, { seg: 8, capStart: true, capEnd: true, tile: 0.1 });
    }
    b.zloft('boss_metal', [[1.44, hx, hy, 0.008, 0.05, { handR: 1 }], [1.6, hx, hy + 0.02, 0.008, 0.088, { handR: 1 }], [1.85, hx, hy + 0.03, 0.007, 0.092, { handR: 1 }],
      [2.05, hx, hy + 0.01, 0.005, 0.06, { handR: 1 }], [2.15, hx, hy - 0.02, 0.001, 0.004, { handR: 1 }]], { seg: 4, flat: true, capEnd: true, tile: 0.5 });
    for (const n of ['boss_metal', 'boss_leather', 'boss_cloth', 'boss_bead']) this.mat(n);
    // the boss is usually seen against the lit hall, so his front is in shadow: less mirror-like iron and a
    // slightly lifted albedo keep the plates, the lamellae and the skirt folds readable there
    const iron = this.mat('boss_metal'); iron.color.setRGB(0.78, 0.78, 0.84); iron.metalness = 0.45; iron.envMapIntensity = 2.0;
    // the plates carry baked wear (bright rubbed upper edges, shadowed lower ones) in their vertex colours
    iron.vertexColors = true; iron.needsUpdate = true;
    const cloth = this.mat('boss_cloth'); cloth.color.setRGB(0.24, 0.052, 0.04); cloth.envMapIntensity = 0.7;
    // dark leather for the boots (same texture set, darker tint) and a near-black sole
    // bright braided cord: the lacing that ties the lamellae and the rope round the belt (same cloth texture set, a
    // much lighter, redder tint so it survives the backlit framing of the boss still)
    const lace = this.matlib.char('boss_cloth'); lace.color.setRGB(0.62, 0.115, 0.075); lace.envMapIntensity = 0.9; this.mats.boss_lace = lace;
    const boot = this.matlib.char('boss_leather'); boot.color.setRGB(0.085, 0.066, 0.056); boot.roughness = 0.78; this.mats.boss_boot = boot;
    const sole = this.matlib.char('boss_leather'); sole.color.setRGB(0.03, 0.03, 0.034); sole.roughness = 0.9; this.mats.boss_sole = sole;
    this.patchCloth(cloth, { fold: 0.4, foldFreq: 9, weave: 0.04, weaveFreq: 40, roughVar: 0.18 });
    this.mat('boss_eye', { emissive: [1.0, 0.2, 0.05], emissiveIntensity: 9.0, rim: 0 });
    this.finish(b);
    // tattered kasaya cloak hanging from the shoulders (verlet sheet, collides with the body)
    const pins = [], C = 13, A0 = Math.PI / 2 + 1.42, A1 = Math.PI / 2 + Math.PI * 2 - 1.42;
    for (let i = 0; i < C; i++) { const a = A0 + (A1 - A0) * i / (C - 1); pins.push([Math.cos(a) * 0.352, H + 0.6, Math.sin(a) * 0.252 + 0.004]); }
    const S = (bone, at, r) => ({ bone, at, r });
    const cloakMat = this.matlib.char('boss_cloth', { side: THREE.DoubleSide });
    this.mats.boss_cloak = cloakMat;
    const cloak = this.cloak('boss_cloak', {
      bone: 'chest', pins, rows: 13, seg: 0.1, flare: 1.3, ragged: 5, tatter: 1, minRows: 6, split: 7, splitRow: 3,
      windK: 0.4, grav: 1.25, damp: 0.982, drag: 0.8, maxAngle: 0.42, flutter: 0.55, seed: 5.3, tile: 0.2,
      fold: 0.03, foldFreq: 1.6, mat: 'boss_cloak',
      spheres: [
        S('chest', [0, 0.14, 0], 0.3), S('chest', [0, 0, 0], 0.29), S('spine', [0, 0.03, 0], 0.25), S('hips', [0, 0, 0], 0.27), S('hips', [0, -0.2, 0], 0.33),
        S('thighL', [0, -0.2, 0], 0.2), S('thighL', [0, -0.45, 0], 0.19), S('thighR', [0, -0.2, 0], 0.2), S('thighR', [0, -0.45, 0], 0.19),
        S('shinL', [0, -0.15, 0], 0.13), S('shinR', [0, -0.15, 0], 0.13),
        S('upperArmL', [0, -0.1, 0], 0.15), S('upperArmR', [0, -0.1, 0], 0.15),
      ],
    });
    this.patchCloth(cloakMat, { fold: 0.4, foldFreq: 5.33, weave: 0.04, weaveFreq: 40, roughVar: 0.2, wet: 1, dark: 0.6, sheen: 0.2, wetK: 0.45, wetRough: 0.4, hemV: cloak.hemV });
    // tassel under the blade, torn belt strips
    this.ribbon('boss_cloth', { bone: 'handR', local: [0, -0.09, 1.36], n: 8, seg: 0.075, width: 0.075, taper: 0.5, back: [0, -1, 0], windK: 0.9, seed: 0.7, bodyR: 0.1 });
    this.ribbon('boss_cloth', { bone: 'hips', local: [0.2, -0.08, 0.24], n: 9, seg: 0.1, width: 0.2, taper: 0.45, back: [0, 0, 1], windK: 0.7, seed: 3.3, bodyR: 0.3 });
    this.ribbon('boss_cloth', { bone: 'hips', local: [-0.2, -0.08, 0.24], n: 8, seg: 0.095, width: 0.18, taper: 0.5, back: [0, 0, 1], windK: 0.7, seed: 6.1, bodyR: 0.3 });
    this.ribbon('boss_cloth', { bone: 'hips', local: [0, -0.08, -0.25], n: 10, seg: 0.11, width: 0.3, taper: 0.4, back: [0, 0, -1], windK: 0.8, seed: 8.4, bodyR: 0.3 });
  }
}
