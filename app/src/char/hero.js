// The player character 「孤锋」: procedural skinned mesh, three swappable weapons, key-pose clips, locomotion.
import * as THREE from 'three';
import { Character, Locomotion } from './character.js';
import { SkinBuilder } from './builder.js';
import { makeClip } from './rig.js';

// ---------------------------------------------------------------- pose specs (character space: +X left, +Y up, +Z forward)
export const IDLE = {
  hips: [2, -16, 0], spine: [3, -4, 0], chest: [2, -4, 0], neck: [0, 6, 0], head: [-3, 14, 0], hipsPos: [0, -0.035, 0],
  armR: [-0.28, -0.9, 0.12], foreR: [-0.1, -0.62, 0.72], handR: { blade: [0.42, -0.38, 0.82] },
  armL: [0.3, -0.92, 0.02], foreL: [0.16, -0.8, 0.55], handL: [0, 0, 0],
  thighL: [0.13, -0.98, 0.16], shinL: [0.05, -0.97, -0.2], footL: [0, 8, 0],
  thighR: [-0.15, -0.98, -0.1], shinR: [-0.07, -0.96, -0.26], footR: [0, -22, 0],
};
const P = (o, b) => Object.assign({}, IDLE, b || null, o);
const K = (t, p, e) => ({ t, p, e });
const LUNGE = { thighL: [0.12, -0.86, 0.5], shinL: [0.05, -0.93, -0.1], footL: [0, 4, 0], thighR: [-0.14, -0.92, -0.36], shinR: [-0.06, -0.9, -0.44], footR: [0, -34, 0] };
const L1_END = P({
  hips: [8, 26, 0], spine: [6, 10, 0], chest: [5, 18, 0], head: [-4, -30, 0], hipsPos: [0, -0.1, 0.14],
  armR: [0.5, -0.22, 0.78], foreR: [0.78, -0.1, 0.5], handR: { blade: [0.92, 0.1, -0.25] },
  armL: [0.6, -0.7, -0.35], foreL: [0.55, -0.6, -0.2],
}, LUNGE);
const L2_END = P({
  hips: [6, -30, 0], spine: [4, -8, 0], chest: [4, -16, 0], head: [-3, 36, 0], hipsPos: [0, -0.09, 0.12],
  armR: [-0.88, -0.08, 0.4], foreR: [-0.92, 0.12, 0.05], handR: { blade: [-0.8, 0.22, -0.55] },
  armL: [0.45, -0.7, 0.5], foreL: [0.2, -0.4, 0.9],
}, LUNGE);
const L3_END = P({
  hips: [22, 14, 0], spine: [14, 4, 0], chest: [14, 8, 0], head: [-26, -10, 0], hipsPos: [0, -0.2, 0.16],
  armR: [0.12, -0.62, 0.76], foreR: [0.2, -0.72, 0.62], handR: { blade: [0.25, -0.8, 0.52] },
  armL: [0.55, -0.75, -0.3], foreL: [0.5, -0.65, -0.3],
}, LUNGE);
const CHARGE = P({
  hips: [10, -32, 0], spine: [8, -10, 0], chest: [6, -16, 0], neck: [0, 12, 0], head: [-6, 44, 0], hipsPos: [0, -0.16, -0.06],
  armR: [-0.45, -0.6, -0.65], foreR: [-0.5, -0.1, -0.86], handR: { blade: [-0.3, 0.12, -0.95] },
  armL: [0.4, -0.55, 0.7], foreL: [0.15, -0.2, 0.96],
  thighL: [0.16, -0.8, 0.56], shinL: [0.08, -0.93, -0.25], footL: [0, 6, 0],
  thighR: [-0.2, -0.84, -0.5], shinR: [-0.1, -0.8, -0.6], footR: [0, -40, 0],
});
const HEAVY_END = P({
  hips: [12, 34, 0], spine: [8, 12, 0], chest: [6, 22, 0], head: [-6, -50, 0], hipsPos: [0, -0.2, 0.3],
  armR: [0.86, 0.05, 0.45], foreR: [0.92, 0.18, -0.1], handR: { blade: [0.62, 0.25, -0.74] },
  armL: [0.62, -0.72, -0.35], foreL: [0.6, -0.6, -0.45],
  thighL: [0.14, -0.78, 0.62], shinL: [0.06, -0.95, -0.05], footL: [0, 4, 0], thighR: [-0.16, -0.86, -0.5], shinR: [-0.06, -0.82, -0.58], footR: [0, -36, 0],
});
const DASH = P({
  hips: [30, 0, 0], spine: [14, 0, 0], chest: [10, 0, 0], neck: [-10, 0, 0], head: [-22, 0, 0], hipsPos: [0, -0.3, 0.05],
  armR: [-0.4, -0.6, -0.7], foreR: [-0.3, -0.3, -0.9], handR: { blade: [-0.2, 0.1, -0.97] },
  armL: [0.4, -0.7, 0.5], foreL: [0.2, -0.2, 0.95],
  thighL: [0.2, -0.6, 0.75], shinL: [0.1, -0.75, -0.65], footL: [0, 0, 0], thighR: [-0.2, -0.7, -0.5], shinR: [-0.1, -0.6, -0.8], footR: [30, 0, 0],
});
export const GUARD = P({
  hips: [4, -18, 0], spine: [4, -4, 0], chest: [3, -6, 0], head: [-2, 22, 0], hipsPos: [0, -0.07, 0],
  armR: [-0.35, -0.4, 0.85], foreR: [0.3, 0.3, 0.9], handR: { blade: [0.85, 0.5, 0.12] },
  armL: [0.3, -0.35, 0.88], foreL: [-0.15, 0.4, 0.9], handL: [0, 0, 0],
  thighL: [0.14, -0.95, 0.25], shinL: [0.05, -0.96, -0.2], footL: [0, 6, 0], thighR: [-0.16, -0.96, -0.14], shinR: [-0.07, -0.93, -0.35], footR: [0, -30, 0],
});
const PARRY = P({
  hips: [4, -30, 0], spine: [3, -8, 0], chest: [2, -16, 0], head: [-2, 40, 0], hipsPos: [0, -0.06, 0.04],
  armR: [-0.55, 0.15, 0.8], foreR: [-0.25, 0.65, 0.72], handR: { blade: [-0.6, 0.78, 0.18] },
  armL: [0.45, -0.5, 0.7], foreL: [0.2, -0.1, 0.97],
}, GUARD);
const RECOIL = P({ hips: [-8, 14, 0], spine: [-8, 6, 0], chest: [-10, 10, 0], head: [-14, -10, 0], hipsPos: [0, -0.06, -0.1],
  armR: [-0.6, -0.6, 0.3], foreR: [-0.5, -0.5, 0.6], handR: { blade: [-0.3, -0.5, 0.8] }, armL: [0.6, -0.7, 0.2], foreL: [0.5, -0.5, 0.6] });
const KNEEL = P({
  hips: [10, 0, 0], spine: [14, 0, 0], chest: [16, 0, 0], neck: [10, 0, 0], head: [26, 0, 0], hipsPos: [0, -0.47, 0.0],
  armR: [-0.3, -0.9, 0.2], foreR: [-0.2, -0.95, 0.2], handR: { blade: [0.15, -0.95, 0.25] }, armL: [0.3, -0.9, 0.2], foreL: [0.25, -0.95, 0.15],
  thighL: [0.14, -0.82, 0.55], shinL: [0.05, -0.35, -0.93], footL: [70, 0, 0], thighR: [-0.14, -0.82, 0.55], shinR: [-0.05, -0.35, -0.93], footR: [70, 0, 0],
});
const DOWN = P({
  hips: [78, 0, 0], spine: [8, 0, 0], chest: [6, 0, 0], neck: [-10, 0, 0], head: [-20, 24, 0], hipsPos: [0, -0.8, 0.35],
  armR: [-0.5, -0.2, 0.84], foreR: [-0.3, -0.1, 0.95], handR: { blade: [-0.4, -0.02, 0.92] }, armL: [0.5, -0.2, 0.84], foreL: [0.3, -0.1, 0.95],
  thighL: [0.2, -0.95, -0.25], shinL: [0.1, -0.1, -0.99], footL: [80, 0, 0], thighR: [-0.2, -0.95, -0.25], shinR: [-0.1, -0.1, -0.99], footR: [80, 0, 0],
});
// drinking from the gourd: the left hand comes up to the mouth, the head tips back
const DRINK = P({
  hips: [2, -10, 0], spine: [-2, -2, 0], chest: [-5, 0, 0], neck: [-6, 0, 0], head: [-10, 6, 0], hipsPos: [0, -0.03, 0],
  armL: [0.25, -0.45, 0.85], foreL: [-0.5, 0.8, -0.33], handL: [0, 0, 0],
  armR: [-0.3, -0.9, 0.1], foreR: [-0.12, -0.7, 0.7], handR: { blade: [0.3, -0.55, 0.78] },
});
const GOURD_UP = P({ hips: [-2, -10, 0], spine: [-4, -2, 0], chest: [-10, 0, 0], neck: [-12, 0, 0], head: [-26, 4, 0] }, DRINK);
// changing weapons: the hand drops to the hip and draws
const SHEATH = P({ hips: [2, -6, 0], chest: [3, -12, 0], head: [-6, 10, 0], hipsPos: [0, -0.05, 0],
  armR: [-0.2, -0.85, -0.5], foreR: [-0.1, -0.6, -0.75], handR: { blade: [-0.3, -0.3, -0.9] } });
const DRAW = P({ hips: [3, 4, 0], chest: [3, 8, 0], head: [-3, 0, 0], hipsPos: [0, -0.05, 0.03],
  armR: [-0.3, -0.6, 0.7], foreR: [0.0, -0.1, 1.0], handR: { blade: [0.3, 0.3, 0.9] } });

// ---------------------------------------------------------------- pose transforms for the other two weapons
const MIRROR = { armR: 'armL', foreR: 'foreL', handR: 'handL', thighR: 'thighL', shinR: 'shinL', footR: 'footL',
  armL: 'armR', foreL: 'foreR', handL: 'handR', thighL: 'thighR', shinL: 'shinR', footL: 'footR' };
const EUL = ['hips', 'spine', 'chest', 'neck', 'head'];
const mv = (v) => [-v[0], v[1], v[2]];
const mirrorPose = (p) => {
  const o = {};
  for (const k in p) {
    const v = p[k], k2 = MIRROR[k] || k;
    if (k === 'hipsPos') o[k] = [-v[0], v[1], v[2]];
    else if (EUL.includes(k)) o[k] = [v[0], -v[1], -v[2]];
    else if (k === 'handL' || k === 'handR') o[k2] = v && v.blade ? { blade: mv(v.blade) } : (Array.isArray(v) ? [v[0], -v[1], -v[2]] : v);
    else if (k === 'footL' || k === 'footR') o[k2] = [v[0], -v[1], -v[2]];
    else o[k2] = mv(v);
  }
  return o;
};
/** Give the left arm the mirror image of the right arm (both blades cut together). */
const bothArms = (p) => Object.assign({}, p, { armL: mv(p.armR), foreL: mv(p.foreR), handL: p.handR && p.handR.blade ? { blade: mv(p.handR.blade) } : p.handL });
/** A pose where the left hand holds a blade too. */
const bladeL = (p, d) => (p.handL && p.handL.blade ? p : Object.assign({}, p, { handL: { blade: d || [0.35, -0.3, 0.88] } }));
/** Heavier, wider, lower: the great blade's version of the sword poses. */
const style = (p, o) => {
  const q = Object.assign({}, p), ky = o.yaw === undefined ? 1 : o.yaw;
  for (const k of ['hips', 'spine', 'chest']) q[k] = [p[k][0] + (o.lean || 0), p[k][1] * ky, p[k][2]];
  if (p.head) q.head = [p.head[0], p.head[1] * ky * 0.8, p.head[2]];
  if (p.hipsPos) q.hipsPos = [p.hipsPos[0], p.hipsPos[1] - (o.crouch || 0), p.hipsPos[2]];
  return q;
};
const GREAT = { yaw: 1.25, lean: 3, crouch: 0.025 };
const great = (p) => style(p, GREAT);
const mapClip = (c, fn) => [c[0], c[1].map((k) => K(k.t, fn(k.p), k.e)), c[2]];
const TWIN_IDLE = P({ armL: [0.32, -0.9, 0.1], foreL: [0.2, -0.7, 0.68], handL: { blade: [0.3, -0.5, 0.8] } });
/** Twin-blade pose: `act` is the hand that cuts ('R' | 'L'); the other hand keeps a guard blade. */
const twin = (p, act) => (p === IDLE ? TWIN_IDLE : act === 'L' ? mirrorPose(bladeL(p)) : bladeL(p));
const TWIN_GUARD = { armL: [0.35, -0.4, 0.85], foreL: [-0.2, 0.35, 0.9], handL: { blade: [-0.8, 0.55, 0.25] } };
const tw = (p) => Object.assign({}, p, TWIN_GUARD);

// ---------------------------------------------------------------- 双刀 poses (authored: low, forward, both arms working)
const TWIN_CHARGE = P({
  hips: [12, -30, 0], spine: [8, -8, 0], chest: [6, -12, 0], head: [-6, 40, 0], hipsPos: [0, -0.18, -0.06],
  armR: [-0.45, -0.5, 0.7], foreR: [0.1, 0.3, 0.95], handR: { blade: [0.6, 0.7, 0.3] },
  armL: [0.45, -0.5, 0.7], foreL: [-0.1, 0.3, 0.95], handL: { blade: [-0.6, 0.7, 0.3] },
  thighL: [0.16, -0.8, 0.56], shinL: [0.08, -0.93, -0.25], footL: [0, 6, 0], thighR: [-0.2, -0.84, -0.5], shinR: [-0.1, -0.8, -0.6], footR: [0, -40, 0],
});
const T1_END = P({
  hips: [16, 30, 0], spine: [9, 10, 0], chest: [7, 20, 0], head: [-8, -36, 0], hipsPos: [0, -0.17, 0.16],
  armR: [0.55, -0.3, 0.78], foreR: [0.85, -0.15, 0.5], handR: { blade: [0.93, -0.1, -0.35] },
  armL: [0.6, -0.72, -0.3], foreL: [0.55, -0.6, -0.3], handL: { blade: [0.7, 0.3, 0.65] },
}, LUNGE);
const T2_UP = P({
  hips: [18, 40, 0], spine: [10, 12, 0], chest: [8, 18, 0], head: [-8, -40, 0], hipsPos: [0, -0.2, 0.08],
  armL: [0.8, -0.55, -0.25], foreL: [0.75, -0.6, -0.3], handL: { blade: [0.8, -0.5, -0.33] },
  armR: [-0.3, -0.7, 0.5], foreR: [-0.1, -0.3, 0.95], handR: { blade: [0.3, 0.4, 0.86] },
}, LUNGE);
const T2_END = P({
  hips: [2, -34, 0], spine: [0, -10, 0], chest: [-4, -18, 0], head: [0, 40, 0], hipsPos: [0, -0.03, 0.14],
  armL: [0.05, 0.8, 0.6], foreL: [-0.4, 0.85, 0.2], handL: { blade: [-0.45, 0.8, -0.4] },
  armR: [-0.75, -0.5, -0.2], foreR: [-0.7, -0.5, 0.3], handR: { blade: [-0.6, -0.2, 0.77] },
}, LUNGE);
const T3_UP = P({
  hips: [-4, 0, 0], spine: [-6, 0, 0], chest: [-10, 0, 0], head: [6, 0, 0], hipsPos: [0, 0.0, -0.04],
  armR: [-0.9, 0.1, -0.3], foreR: [-0.85, 0.2, -0.45], handR: { blade: [-0.85, 0.2, -0.48] },
  armL: [0.9, 0.1, -0.3], foreL: [0.85, 0.2, -0.45], handL: { blade: [0.85, 0.2, -0.48] },
  thighL: [0.2, -0.95, 0.2], shinL: [0.08, -0.95, -0.25], thighR: [-0.2, -0.95, -0.1], shinR: [-0.1, -0.93, -0.35],
});
const T3_END = P({
  hips: [16, 0, 0], spine: [10, 0, 0], chest: [10, 0, 0], head: [-14, 0, 0], hipsPos: [0, -0.16, 0.2],
  armR: [0.3, -0.25, 0.92], foreR: [0.65, -0.1, 0.75], handR: { blade: [0.85, -0.15, 0.5] },
  armL: [-0.3, -0.25, 0.92], foreL: [-0.65, -0.1, 0.75], handL: { blade: [-0.85, -0.15, 0.5] },
}, LUNGE);
const T4_OUT = P({
  hips: [4, 0, 0], spine: [0, 0, 0], chest: [0, 0, 0], head: [-2, 0, 0], hipsPos: [0, -0.06, 0],
  armR: [-0.95, 0.05, 0.2], foreR: [-0.95, 0.0, 0.25], handR: { blade: [-0.98, 0.0, 0.15] },
  armL: [0.95, 0.05, 0.2], foreL: [0.95, 0.0, 0.25], handL: { blade: [0.98, 0.0, 0.15] },
  thighL: [0.15, -0.9, 0.35], shinL: [0.06, -0.95, -0.2], thighR: [-0.15, -0.95, -0.2], shinR: [-0.06, -0.6, -0.8], footR: [40, 0, 0],
});
const TH_R = P({
  hips: [14, 30, 0], spine: [10, 10, 0], chest: [8, 18, 0], head: [-8, -34, 0], hipsPos: [0, -0.2, 0.26],
  armR: [0.5, -0.15, 0.85], foreR: [0.85, -0.05, 0.5], handR: { blade: [0.92, 0.1, -0.35] },
  armL: [0.5, -0.7, 0.4], foreL: [0.2, -0.4, 0.9], handL: { blade: [-0.4, 0.6, 0.7] },
}, HEAVY_END);
const X_UP = P({
  hips: [4, 0, 0], spine: [0, 0, 0], chest: [-6, 0, 0], head: [4, 0, 0], hipsPos: [0, -0.08, 0.1],
  armR: [-0.9, 0.2, -0.2], foreR: [-0.9, 0.25, -0.35], handR: { blade: [-0.9, 0.25, -0.35] },
  armL: [0.9, 0.2, -0.2], foreL: [0.9, 0.25, -0.35], handL: { blade: [0.9, 0.25, -0.35] },
}, HEAVY_END);
const X_END = P({
  hips: [16, 0, 0], spine: [10, 0, 0], chest: [10, 0, 0], head: [-12, 0, 0], hipsPos: [0, -0.24, 0.3],
  armR: [0.3, -0.3, 0.9], foreR: [0.7, -0.1, 0.7], handR: { blade: [0.85, -0.1, 0.5] },
  armL: [-0.3, -0.3, 0.9], foreL: [-0.7, -0.1, 0.7], handL: { blade: [-0.85, -0.1, 0.5] },
}, HEAVY_END);

// ---------------------------------------------------------------- 重刃 poses (two-handed: only the right arm is
// authored, the left hand is solved onto the long handle).  Every swing is driven from the hips.
const G_STANCE = { thighL: [0.16, -0.96, 0.2], shinL: [0.06, -0.97, -0.18], footL: [0, 8, 0], thighR: [-0.18, -0.97, -0.1], shinR: [-0.08, -0.95, -0.3], footR: [0, -24, 0] };
const G_DEEP = { thighL: [0.14, -0.78, 0.6], shinL: [0.06, -0.94, -0.06], footL: [0, 4, 0], thighR: [-0.18, -0.86, -0.46], shinR: [-0.08, -0.8, -0.6], footR: [0, -38, 0] };
const G1_UP = P({
  hips: [-10, -6, 0], spine: [-10, 0, 0], chest: [-12, 0, 0], head: [8, 6, 0], hipsPos: [0, 0.03, -0.06],
  armR: [-0.15, 0.95, 0.05], foreR: [-0.05, 0.55, -0.83], handR: { blade: [0.0, 0.45, -0.89] },
}, G_STANCE);
const G1_MID = P({
  hips: [8, 0, 0], spine: [8, 0, 0], chest: [8, 0, 0], head: [-6, 0, 0], hipsPos: [0, -0.08, 0.12],
  armR: [-0.1, 0.6, 0.79], foreR: [-0.02, 0.75, 0.66], handR: { blade: [0.0, 0.9, 0.44] },
}, G_DEEP);
const G1_END = P({
  hips: [30, 4, 0], spine: [16, 2, 0], chest: [14, 2, 0], head: [-28, -4, 0], hipsPos: [0, -0.26, 0.22],
  armR: [-0.12, -0.42, 0.9], foreR: [-0.02, -0.5, 0.86], handR: { blade: [0.0, -0.62, 0.78] },
}, G_DEEP);
const G2_UP = P({
  hips: [6, -46, 0], spine: [6, -14, 0], chest: [6, -22, 0], head: [-2, 60, 0], hipsPos: [0, -0.14, -0.04],
  armR: [-0.8, -0.25, -0.5], foreR: [-0.55, 0.1, -0.8], handR: { blade: [-0.7, 0.2, -0.68] },
}, G_DEEP);
const G2_MID = P({
  hips: [10, 0, 0], spine: [8, 2, 0], chest: [8, 6, 0], head: [-4, -6, 0], hipsPos: [0, -0.18, 0.14],
  armR: [-0.3, -0.3, 0.9], foreR: [-0.1, -0.2, 0.97], handR: { blade: [-0.3, -0.12, 0.95] },
}, G_DEEP);
const G2_END = P({
  hips: [10, 44, 0], spine: [8, 14, 0], chest: [8, 24, 0], head: [-4, -56, 0], hipsPos: [0, -0.2, 0.18],
  armR: [0.6, -0.25, 0.75], foreR: [0.85, -0.1, 0.45], handR: { blade: [0.9, -0.05, -0.42] },
}, G_DEEP);
const G3_CROUCH = P({
  hips: [26, -20, 0], spine: [12, -6, 0], chest: [8, -10, 0], head: [-20, 24, 0], hipsPos: [0, -0.3, -0.02],
  armR: [-0.5, -0.6, -0.6], foreR: [-0.3, -0.4, -0.85], handR: { blade: [-0.2, 0.3, -0.93] },
  thighL: [0.2, -0.6, 0.75], shinL: [0.1, -0.75, -0.65], footL: [0, 0, 0], thighR: [-0.2, -0.6, 0.75], shinR: [-0.1, -0.75, -0.65], footR: [0, 0, 0],
});
const G3_AIR = P({
  hips: [-14, 0, 0], spine: [-10, 0, 0], chest: [-12, 0, 0], head: [10, 0, 0], hipsPos: [0, 0.1, 0.02],
  armR: [-0.15, 0.95, 0.0], foreR: [-0.05, 0.6, -0.8], handR: { blade: [0.0, 0.5, -0.86] },
  thighL: [0.15, -0.7, 0.7], shinL: [0.08, -0.8, -0.6], footL: [30, 0, 0], thighR: [-0.15, -0.95, -0.2], shinR: [-0.08, -0.6, -0.8], footR: [40, 0, 0],
});
const G_CHARGE = P({
  hips: [12, -40, 0], spine: [8, -12, 0], chest: [6, -18, 0], head: [-6, 52, 0], hipsPos: [0, -0.2, -0.06],
  armR: [-0.6, -0.45, -0.65], foreR: [-0.6, 0.0, -0.8], handR: { blade: [-0.5, 0.25, -0.83] },
}, G_DEEP);
const GH_UP = P({
  hips: [8, 40, 0], spine: [6, 12, 0], chest: [6, 18, 0], head: [-4, -50, 0], hipsPos: [0, -0.18, -0.04],
  armR: [0.5, 0.6, 0.3], foreR: [0.55, 0.55, -0.6], handR: { blade: [0.5, 0.3, -0.8] },
}, G_DEEP);
const GH_END = P({
  hips: [24, -36, 0], spine: [14, -12, 0], chest: [12, -20, 0], head: [-20, 44, 0], hipsPos: [0, -0.3, 0.26],
  armR: [-0.6, -0.55, 0.55], foreR: [-0.7, -0.5, 0.3], handR: { blade: [-0.6, -0.7, 0.1] },
}, G_DEEP);

// ---------------------------------------------------------------- shared wuxia body moves: air, landing, evasive steps
const AIR_UP = P({
  hips: [-6, 0, 0], spine: [-8, 0, 0], chest: [-10, 0, 0], head: [8, 0, 0], hipsPos: [0, 0.04, 0],
  armR: [-0.2, 0.9, 0.2], foreR: [-0.05, 0.8, -0.6], handR: { blade: [0.0, 0.6, -0.8] },
  armL: [0.4, -0.5, 0.6], foreL: [0.1, -0.2, 0.95],
  thighL: [0.15, -0.7, 0.7], shinL: [0.08, -0.8, -0.6], footL: [30, 0, 0], thighR: [-0.15, -0.95, -0.2], shinR: [-0.08, -0.6, -0.8], footR: [40, 0, 0],
});
const AIR_END = P({
  hips: [22, 10, 0], spine: [12, 4, 0], chest: [10, 8, 0], head: [-18, -10, 0], hipsPos: [0, -0.02, 0.1],
  armR: [0.15, -0.55, 0.82], foreR: [0.25, -0.65, 0.7], handR: { blade: [0.3, -0.75, 0.58] },
  armL: [0.55, -0.7, -0.4], foreL: [0.5, -0.6, -0.4],
  thighL: [0.15, -0.8, 0.6], shinL: [0.06, -0.75, -0.65], footL: [30, 0, 0], thighR: [-0.15, -0.95, -0.3], shinR: [-0.08, -0.5, -0.86], footR: [45, 0, 0],
});
const AIR_DIVE = P({
  hips: [50, 0, 0], spine: [20, 0, 0], chest: [16, 0, 0], head: [-30, 0, 0], hipsPos: [0, 0.0, 0.06],
  armR: [-0.1, -0.85, 0.5], foreR: [0.0, -0.9, 0.4], handR: { blade: [0.0, -0.98, 0.2] },
  armL: [0.12, -0.82, 0.55], foreL: [0.02, -0.88, 0.45],
  thighL: [0.12, -0.35, -0.93], shinL: [0.06, -0.2, -0.98], footL: [55, 0, 0], thighR: [-0.12, -0.6, -0.8], shinR: [-0.06, -0.3, -0.95], footR: [55, 0, 0],
});
const LAND = P({
  hips: [34, 0, 0], spine: [16, 0, 0], chest: [10, 0, 0], head: [-26, 0, 0], hipsPos: [0, -0.34, 0.04],
  armR: [-0.3, -0.75, 0.55], foreR: [0.0, -0.5, 0.85], handR: { blade: [0.3, -0.4, 0.85] },
  armL: [0.5, -0.75, 0.4], foreL: [0.3, -0.5, 0.8],
  thighL: [0.2, -0.6, 0.75], shinL: [0.1, -0.75, -0.65], footL: [0, 0, 0], thighR: [-0.2, -0.6, 0.75], shinR: [-0.1, -0.75, -0.65], footR: [0, 0, 0],
});
const BACKSTEP = P({
  hips: [-8, 0, 0], spine: [-6, 0, 0], chest: [-6, 0, 0], head: [6, 0, 0], hipsPos: [0, -0.16, -0.06],
  armR: [-0.5, -0.7, -0.4], foreR: [-0.2, -0.5, 0.8], handR: { blade: [0.3, 0.2, 0.93] },
  armL: [0.5, -0.8, 0.3], foreL: [0.3, -0.6, 0.7],
  thighL: [0.14, -0.9, 0.4], shinL: [0.06, -0.9, -0.4], thighR: [-0.16, -0.85, -0.5], shinR: [-0.08, -0.6, -0.8], footR: [30, 0, 0],
});
const SIDESTEP = P({
  hips: [14, 0, -16], spine: [8, 0, -8], chest: [6, 0, -6], head: [-10, 0, 10], hipsPos: [0, -0.26, 0],
  armR: [-0.6, -0.5, -0.5], foreR: [-0.3, -0.4, 0.85], handR: { blade: [-0.3, 0.1, 0.95] },
  armL: [0.7, -0.6, 0.2], foreL: [0.6, -0.5, 0.4],
  thighL: [0.5, -0.8, 0.3], shinL: [0.2, -0.9, -0.4], footL: [0, 30, 0], thighR: [-0.5, -0.75, 0.2], shinR: [-0.3, -0.9, -0.3], footR: [0, -30, 0],
});
// 一线天: the blade is sheathed at the hip while the body sinks, then the cut passes through the target in one line
const ULT_JIAN_READY = P({
  hips: [24, -44, 0], spine: [14, -12, 0], chest: [10, -16, 0], neck: [0, 20, 0], head: [10, 56, 0], hipsPos: [0, -0.3, -0.08],
  armR: [0.35, -0.75, 0.4], foreR: [0.7, -0.45, 0.35], handR: { blade: [-0.55, -0.2, -0.81] },
  armL: [0.45, -0.8, 0.2], foreL: [0.4, -0.7, 0.4],
  thighL: [0.16, -0.74, 0.64], shinL: [0.08, -0.9, -0.3], footL: [0, 6, 0], thighR: [-0.22, -0.82, -0.52], shinR: [-0.1, -0.72, -0.68], footR: [0, -44, 0],
});
const ULT_JIAN_CUT = P({
  hips: [18, 40, 0], spine: [10, 12, 0], chest: [8, 22, 0], head: [-10, -44, 0], hipsPos: [0, -0.22, 0.24],
  armR: [0.75, 0.05, 0.65], foreR: [0.93, 0.12, 0.35], handR: { blade: [0.95, 0.08, -0.3] },
  armL: [0.7, -0.65, -0.3], foreL: [0.65, -0.55, -0.4],
}, G_DEEP);
const ULT_JIAN_FINISH = P({
  hips: [6, -24, 0], spine: [4, -8, 0], chest: [2, -12, 0], head: [-6, 34, 0], hipsPos: [0, -0.08, 0.06],
  armR: [-0.7, -0.6, 0.2], foreR: [-0.75, -0.55, 0.1], handR: { blade: [-0.6, -0.75, 0.28] },
  armL: [0.35, -0.9, 0.1], foreL: [0.2, -0.8, 0.5],
}, G_STANCE);
const ULT_TWIN_READY = P({
  hips: [20, 0, 0], spine: [12, 0, 0], chest: [10, 0, 0], head: [-14, 0, 0], hipsPos: [0, -0.26, -0.02],
  armR: [-0.8, -0.2, -0.5], foreR: [-0.75, -0.1, -0.65], handR: { blade: [-0.8, 0.1, -0.6] },
  armL: [0.8, -0.2, -0.5], foreL: [0.75, -0.1, -0.65], handL: { blade: [0.8, 0.1, -0.6] },
}, G_DEEP);
const ULT_GREAT_HANG = P({
  hips: [-18, 0, 0], spine: [-12, 0, 0], chest: [-14, 0, 0], head: [14, 0, 0], hipsPos: [0, 0.08, 0],
  armR: [-0.12, 0.97, -0.1], foreR: [-0.05, 0.65, -0.76], handR: { blade: [0.0, 0.55, -0.84] },
  thighL: [0.15, -0.5, 0.85], shinL: [0.08, -0.55, -0.83], footL: [35, 0, 0], thighR: [-0.15, -0.7, 0.7], shinR: [-0.08, -0.4, -0.9], footR: [45, 0, 0],
});
// held by the collar in the boss's left hand: limp, feet off the ground
const HELD = P({
  hips: [10, 0, 0], spine: [14, 0, 0], chest: [12, 0, 0], neck: [14, 0, 0], head: [24, 0, 0], hipsPos: [0, 0, 0],
  armR: [-0.3, -0.9, -0.2], foreR: [-0.25, -0.9, 0.1], handR: { blade: [0.2, -0.9, 0.3] },
  armL: [0.3, -0.9, -0.2], foreL: [0.25, -0.9, 0.1],
  thighL: [0.1, -0.95, 0.25], shinL: [0.05, -0.85, -0.5], footL: [40, 0, 0], thighR: [-0.1, -0.97, 0.1], shinR: [-0.05, -0.8, -0.6], footR: [45, 0, 0],
});

export const HERO_CLIPS = {
  idle: [3.0, [K(0, IDLE), K(1.5, P({ chest: [3.5, -4, 0], hipsPos: [0, -0.045, 0] })), K(3.0, IDLE)], { loop: true }],
  light1: [0.55, [
    K(0, IDLE),
    K(0.11, P({ hips: [4, -34, 0], spine: [4, -10, 0], chest: [4, -16, 0], head: [-2, 40, 0], hipsPos: [0, -0.06, -0.04],
      armR: [-0.8, -0.2, -0.45], foreR: [-0.5, 0.3, -0.8], handR: { blade: [-0.55, 0.35, -0.75] }, armL: [0.45, -0.6, 0.55], foreL: [0.2, -0.3, 0.9] }), 'out'),
    K(0.20, P({ hips: [8, 0, 0], spine: [6, 4, 0], chest: [6, 8, 0], head: [-4, -6, 0], hipsPos: [0, -0.09, 0.1],
      armR: [-0.35, -0.12, 0.92], foreR: [-0.12, -0.08, 0.99], handR: { blade: [-0.25, 0.02, 0.97] }, armL: [0.5, -0.75, -0.1], foreL: [0.4, -0.6, 0.3] }, LUNGE), 'in'),
    K(0.29, L1_END, 'lin'), K(0.38, L1_END, 'out'), K(0.55, IDLE),
  ]],
  light2: [0.5, [
    K(0, L1_END),
    K(0.10, P({ hips: [6, 34, 0], spine: [5, 10, 0], chest: [4, 18, 0], head: [-3, -34, 0], hipsPos: [0, -0.08, 0.06],
      armR: [0.55, 0.05, 0.75], foreR: [0.8, 0.3, 0.25], handR: { blade: [0.75, 0.4, -0.5] }, armL: [0.5, -0.8, -0.1], foreL: [0.4, -0.7, 0.2] }, LUNGE), 'out'),
    K(0.19, P({ hips: [8, 4, 0], spine: [6, 0, 0], chest: [6, 0, 0], head: [-4, 0, 0], hipsPos: [0, -0.1, 0.12],
      armR: [-0.05, -0.08, 1.0], foreR: [-0.22, 0.0, 0.97], handR: { blade: [-0.12, 0.05, 0.99] }, armL: [0.55, -0.75, -0.2], foreL: [0.45, -0.65, 0.0] }, LUNGE), 'in'),
    K(0.28, L2_END, 'lin'), K(0.36, L2_END, 'out'), K(0.5, IDLE),
  ]],
  light3: [0.68, [
    K(0, IDLE),
    K(0.15, P({ hips: [-6, -18, 0], spine: [-6, -4, 0], chest: [-8, -8, 0], head: [4, 22, 0], hipsPos: [0, 0.02, -0.05],
      armR: [-0.3, 0.92, -0.05], foreR: [-0.15, 0.7, -0.7], handR: { blade: [-0.1, 0.3, -0.95] }, armL: [0.4, -0.3, 0.8], foreL: [0.15, 0.1, 0.98],
      thighL: [0.12, -0.95, 0.25], shinL: [0.05, -0.95, -0.25], thighR: [-0.15, -0.97, -0.15], shinR: [-0.07, -0.92, -0.38] }), 'out'),
    K(0.25, P({ hips: [12, 6, 0], spine: [10, 2, 0], chest: [12, 4, 0], head: [-12, -6, 0], hipsPos: [0, -0.1, 0.12],
      armR: [-0.2, 0.15, 0.95], foreR: [-0.08, -0.05, 1.0], handR: { blade: [-0.02, -0.2, 0.98] }, armL: [0.5, -0.8, -0.1], foreL: [0.45, -0.7, 0.1] }, LUNGE), 'in'),
    K(0.33, L3_END, 'lin'), K(0.46, L3_END, 'out'), K(0.68, IDLE),
  ]],
  charge: [1.0, [K(0, CHARGE), K(0.5, P({ hipsPos: [0, -0.18, -0.07], chest: [8, -18, 0] }, CHARGE)), K(1.0, CHARGE)], { loop: true }],
  // ---- 长剑派生技 (heavy pressed inside the light chain)
  // 突刺: the blade is drawn back to the hip and driven straight out — long, narrow, fast
  jianThrust: [0.52, [
    K(0, L1_END),
    K(0.10, P({ hips: [6, -30, 0], spine: [4, -10, 0], chest: [4, -18, 0], head: [-2, 40, 0], hipsPos: [0, -0.12, -0.08],
      armR: [-0.5, -0.55, -0.65], foreR: [-0.2, -0.1, 0.95], handR: { blade: [0.05, 0.05, 1.0] }, armL: [0.45, -0.5, 0.75], foreL: [0.15, -0.1, 0.98] }, LUNGE), 'out'),
    K(0.19, P({ hips: [10, 22, 0], spine: [6, 8, 0], chest: [5, 14, 0], head: [-4, -24, 0], hipsPos: [0, -0.16, 0.3],
      armR: [-0.12, -0.1, 1.0], foreR: [0.0, 0.0, 1.0], handR: { blade: [0.0, 0.02, 1.0] }, armL: [0.55, -0.7, -0.4], foreL: [0.5, -0.6, -0.3] }, LUNGE), 'in'),
    K(0.29, P({ hips: [10, 22, 0], spine: [6, 8, 0], chest: [5, 14, 0], head: [-4, -24, 0], hipsPos: [0, -0.16, 0.3],
      armR: [-0.12, -0.1, 1.0], foreR: [0.0, 0.0, 1.0], handR: { blade: [0.0, 0.02, 1.0] }, armL: [0.55, -0.7, -0.4], foreL: [0.5, -0.6, -0.3] }, LUNGE), 'lin'),
    K(0.38, P({ hips: [8, 16, 0], spine: [5, 6, 0], chest: [4, 10, 0], head: [-4, -18, 0], hipsPos: [0, -0.13, 0.22],
      armR: [-0.1, -0.3, 0.95], foreR: [0.05, -0.2, 0.98], handR: { blade: [0.05, -0.15, 0.98] }, armL: [0.55, -0.72, -0.35], foreL: [0.5, -0.6, -0.3] }, LUNGE), 'out'),
    K(0.52, IDLE),
  ]],
  // 回身斩: the body coils to the left and unwinds across both sides — wide, sweeping
  jianSpin: [0.62, [
    K(0, L2_END),
    K(0.12, P({ hips: [6, 40, 0], spine: [5, 12, 0], chest: [4, 20, 0], head: [-3, -30, 0], hipsPos: [0, -0.1, 0.0],
      armR: [0.7, 0.1, 0.7], foreR: [0.9, 0.2, 0.3], handR: { blade: [0.9, 0.15, -0.35] }, armL: [0.5, -0.7, -0.2], foreL: [0.4, -0.6, 0.1] }, LUNGE), 'out'),
    K(0.24, P({ hips: [10, -34, 0], spine: [6, -12, 0], chest: [5, -20, 0], head: [-4, 40, 0], hipsPos: [0, -0.12, 0.14],
      armR: [-0.9, -0.05, 0.4], foreR: [-0.95, 0.1, 0.1], handR: { blade: [-0.85, 0.2, -0.45] }, armL: [0.45, -0.7, 0.5], foreL: [0.2, -0.4, 0.9] }, LUNGE), 'in'),
    K(0.34, P({ hips: [10, -34, 0], spine: [6, -12, 0], chest: [5, -20, 0], head: [-4, 40, 0], hipsPos: [0, -0.12, 0.14],
      armR: [-0.9, -0.05, 0.4], foreR: [-0.95, 0.1, 0.1], handR: { blade: [-0.85, 0.2, -0.45] }, armL: [0.45, -0.7, 0.5], foreL: [0.2, -0.4, 0.9] }, LUNGE), 'lin'),
    K(0.46, P({ hips: [7, -24, 0], spine: [5, -8, 0], chest: [4, -14, 0], head: [-3, 30, 0], hipsPos: [0, -0.1, 0.1],
      armR: [-0.8, -0.4, 0.3], foreR: [-0.85, -0.2, 0.1], handR: { blade: [-0.7, -0.1, -0.5] }, armL: [0.45, -0.72, 0.4], foreL: [0.2, -0.5, 0.8] }, LUNGE), 'out'),
    K(0.62, IDLE),
  ]],
  heavy: [0.85, [
    K(0, CHARGE),
    K(0.09, P({ hips: [14, 10, 0], spine: [10, 6, 0], chest: [8, 14, 0], head: [-8, -24, 0], hipsPos: [0, -0.2, 0.26],
      armR: [0.25, -0.1, 0.96], foreR: [0.45, -0.02, 0.89], handR: { blade: [0.7, 0.1, 0.7] }, armL: [0.6, -0.75, -0.3], foreL: [0.6, -0.6, -0.4] }, HEAVY_END), 'in'),
    K(0.2, HEAVY_END, 'lin'), K(0.46, HEAVY_END, 'out'), K(0.85, IDLE),
  ]],
  dodge: [0.5, [K(0, IDLE), K(0.08, DASH, 'out'), K(0.32, P({ hipsPos: [0, -0.26, 0.08] }, DASH), 'lin'), K(0.5, IDLE)]],
  guard: [1.0, [K(0, GUARD), K(0.5, P({ hipsPos: [0, -0.08, 0] }, GUARD)), K(1.0, GUARD)], { loop: true }],
  parry: [0.34, [K(0, GUARD), K(0.06, PARRY, 'snap'), K(0.2, PARRY, 'lin'), K(0.34, GUARD)]],
  guardHit: [0.3, [K(0, GUARD), K(0.06, P({ hips: [-2, -18, 0], chest: [-6, -6, 0], hipsPos: [0, -0.11, -0.09],
    armR: [-0.35, -0.5, 0.75], foreR: [0.38, 0.2, 0.9], handR: { blade: [0.9, 0.35, -0.1] } }, GUARD), 'snap'), K(0.3, GUARD)]],
  hit: [0.42, [K(0, IDLE), K(0.07, RECOIL, 'snap'), K(0.2, P({ hipsPos: [0, -0.09, -0.14] }, RECOIL), 'lin'), K(0.42, IDLE)]],
  stagger: [1.1, [
    K(0, GUARD),
    K(0.1, P({ hips: [-14, 0, 0], spine: [-8, 0, 0], chest: [-10, 0, 0], head: [-10, 0, 0], hipsPos: [0, -0.14, -0.2],
      armR: [-0.8, -0.3, -0.2], foreR: [-0.7, -0.5, 0.1], handR: { blade: [-0.7, -0.6, 0.3] }, armL: [0.8, -0.3, -0.2], foreL: [0.7, -0.5, 0.1] }), 'snap'),
    K(0.6, P({ hips: [20, 0, 0], spine: [12, 0, 0], chest: [12, 0, 0], head: [-10, 0, 0], hipsPos: [0, -0.2, -0.1],
      armR: [-0.3, -0.75, 0.5], foreR: [-0.1, -0.8, 0.5], handR: { blade: [0.1, -0.9, 0.3] }, armL: [0.3, -0.8, 0.3], foreL: [0.2, -0.9, 0.3] }), 'io'),
    K(1.1, IDLE),
  ]],
  death: [2.2, [K(0, IDLE), K(0.3, RECOIL, 'snap'), K(0.9, KNEEL, 'io'), K(1.6, P({ head: [40, 0, 0], hipsPos: [0, -0.49, 0.02] }, KNEEL), 'io'), K(2.2, DOWN, 'in')]],
  execute: [1.6, [
    K(0, IDLE),
    K(0.25, P({ hips: [8, -36, 0], spine: [6, -8, 0], chest: [4, -14, 0], head: [-4, 46, 0], hipsPos: [0, -0.1, -0.08],
      armR: [-0.5, -0.45, -0.7], foreR: [-0.15, -0.15, 0.97], handR: { blade: [0.0, 0.05, 1.0] }, armL: [0.4, -0.5, 0.75], foreL: [0.1, -0.1, 0.99] }), 'out'),
    K(0.42, P({ hips: [14, 20, 0], spine: [8, 6, 0], chest: [6, 10, 0], head: [-8, -30, 0], hipsPos: [0, -0.14, 0.3],
      armR: [-0.1, -0.1, 1.0], foreR: [0.0, 0.0, 1.0], handR: { blade: [0.0, 0.05, 1.0] }, armL: [0.6, -0.7, -0.4], foreL: [0.6, -0.6, -0.5] }, HEAVY_END), 'in'),
    K(0.8, P({ hipsPos: [0, -0.15, 0.32] }, HEAVY_END), 'lin'),
    K(0.98, P({ hips: [8, -36, 0], spine: [4, -10, 0], chest: [2, -18, 0], head: [-4, 50, 0], hipsPos: [0, -0.1, 0.2],
      armR: [-0.85, 0.0, 0.5], foreR: [-0.9, 0.1, 0.2], handR: { blade: [-0.9, 0.2, -0.3] }, armL: [0.5, -0.7, 0.4], foreL: [0.3, -0.5, 0.8] }, HEAVY_END), 'snap'),
    K(1.2, P({ hipsPos: [0, -0.08, 0.16] }, IDLE), 'io'),
    K(1.6, IDLE),
  ]],
  // ---- shared
  heal: [1.15, [K(0, IDLE), K(0.25, DRINK, 'io'), K(0.5, DRINK), K(0.6, GOURD_UP, 'io'), K(0.85, GOURD_UP), K(1.15, IDLE)]],
  switch: [0.34, [K(0, IDLE), K(0.14, SHEATH, 'out'), K(0.24, DRAW, 'in'), K(0.34, IDLE)]],
  shadowdash: [0.46, [K(0, CHARGE), K(0.1, DASH, 'out'), K(0.22, L1_END, 'in'), K(0.34, L1_END, 'lin'), K(0.46, IDLE)]],
  // ---- 双刀: right cut, left rising cut, scissor cross, spinning double cut; the charged finisher is a cross slash
  twin1: [0.5, [
    K(0, TWIN_IDLE),
    K(0.10, P({ hips: [14, -38, 0], spine: [8, -12, 0], chest: [6, -18, 0], head: [-6, 44, 0], hipsPos: [0, -0.14, -0.03],
      armR: [-0.85, -0.05, -0.5], foreR: [-0.6, 0.1, -0.78], handR: { blade: [-0.8, 0.15, -0.58] },
      armL: [0.5, -0.7, 0.3], foreL: [0.45, -0.55, 0.5], handL: { blade: [0.5, 0.2, 0.84] } }), 'out'),
    K(0.19, P({ hips: [18, 0, 0], spine: [10, 2, 0], chest: [8, 6, 0], head: [-10, -4, 0], hipsPos: [0, -0.18, 0.12],
      armR: [-0.4, -0.18, 0.9], foreR: [-0.15, -0.1, 0.98], handR: { blade: [-0.3, -0.05, 0.95] },
      armL: [0.55, -0.75, -0.2], foreL: [0.5, -0.6, -0.2], handL: { blade: [0.6, 0.3, 0.74] } }, LUNGE), 'in'),
    K(0.28, T1_END, 'lin'), K(0.36, T1_END, 'out'), K(0.5, TWIN_IDLE),
  ]],
  twin2: [0.5, [
    K(0, T1_END),
    K(0.10, T2_UP, 'out'),
    K(0.19, P({ hips: [10, 0, 0], spine: [6, 0, 0], chest: [4, -4, 0], head: [-4, 0, 0], hipsPos: [0, -0.1, 0.14],
      armL: [0.35, -0.15, 0.92], foreL: [0.1, -0.05, 0.99], handL: { blade: [0.2, 0.1, 0.97] },
      armR: [-0.5, -0.75, -0.2], foreR: [-0.4, -0.6, 0.2], handR: { blade: [-0.5, 0.3, 0.8] } }, LUNGE), 'in'),
    K(0.28, T2_END, 'lin'), K(0.36, T2_END, 'out'), K(0.5, TWIN_IDLE),
  ]],
  twin3: [0.5, [
    K(0, T2_END),
    K(0.11, T3_UP, 'out'), K(0.15, T3_UP, 'lin'),
    K(0.23, T3_END, 'in'), K(0.36, T3_END, 'out'), K(0.5, TWIN_IDLE),
  ]],
  // 旋身双斩: the body turns a full circle (player.js drives the spin) with both blades held out level
  twin4: [0.68, [
    K(0, T3_END),
    K(0.12, P({ hips: [10, 44, 0], spine: [6, 12, 0], chest: [4, 20, 0], head: [-4, -30, 0], hipsPos: [0, -0.16, 0.0],
      armR: [-0.85, 0.0, 0.4], foreR: [-0.9, 0.05, 0.3], handR: { blade: [-0.9, 0.05, 0.4] },
      armL: [0.85, 0.0, 0.4], foreL: [0.9, 0.05, 0.3], handL: { blade: [0.9, 0.05, 0.4] } }, LUNGE), 'out'),
    K(0.20, T4_OUT, 'in'), K(0.46, T4_OUT, 'lin'),
    K(0.54, P({ hips: [14, -30, 0], spine: [8, -10, 0], chest: [6, -16, 0], head: [-8, 36, 0], hipsPos: [0, -0.16, 0.1],
      armR: [-0.9, -0.1, 0.35], foreR: [-0.92, 0.05, 0.2], handR: { blade: [-0.85, 0.1, -0.5] },
      armL: [0.7, -0.4, 0.5], foreL: [0.5, -0.2, 0.8], handL: { blade: [0.4, 0.5, 0.75] } }, LUNGE), 'in'),
    K(0.68, TWIN_IDLE),
  ]],
  twinCharge: [0.8, [K(0, TWIN_CHARGE), K(0.4, P({ hipsPos: [0, -0.2, -0.07], chest: [8, -14, 0] }, TWIN_CHARGE)), K(0.8, TWIN_CHARGE)], { loop: true }],
  twinHeavy: [0.8, [
    K(0, TWIN_CHARGE), K(0.07, TH_R, 'in'), K(0.15, TH_R, 'lin'),
    K(0.21, X_UP, 'out'), K(0.30, X_END, 'in'), K(0.52, X_END, 'out'), K(0.8, TWIN_IDLE),
  ]],
  twin_guard: null, twin_parry: null, twin_guardHit: null, twin_switch: null,
  // ---- 重刃: overhead chop, hip-driven sweep, jump-step slam; the charged finisher is a full-body diagonal cleave
  great1: [0.6, [
    K(0, IDLE), K(0.16, G1_UP, 'out'), K(0.22, G1_UP, 'lin'), K(0.30, G1_MID, 'in'), K(0.38, G1_END, 'lin'),
    K(0.48, G1_END, 'out'), K(0.6, IDLE),
  ]],
  great2: [0.56, [
    K(0, G1_END), K(0.14, G2_UP, 'out'), K(0.24, G2_MID, 'in'), K(0.32, G2_END, 'lin'), K(0.42, G2_END, 'out'), K(0.56, IDLE),
  ]],
  great3: [0.78, [
    K(0, G2_END), K(0.14, G3_CROUCH, 'out'), K(0.26, G3_AIR, 'out'), K(0.34, G1_MID, 'in'), K(0.42, G1_END, 'lin'),
    K(0.58, G1_END, 'out'), K(0.78, IDLE),
  ]],
  greatCharge: [1.0, [K(0, G_CHARGE), K(0.5, P({ hipsPos: [0, -0.22, -0.07], chest: [8, -20, 0] }, G_CHARGE)), K(1.0, G_CHARGE)], { loop: true }],
  greatHeavy: [0.9, [
    K(0, G_CHARGE), K(0.12, GH_UP, 'out'), K(0.20, GH_UP, 'lin'), K(0.30, GH_END, 'in'), K(0.62, GH_END, 'lin'), K(0.9, IDLE),
  ]],
  // ---- 空中 / 落地 / 闪避身法
  airRise: [0.42, [K(0, IDLE), K(0.12, P({ hips: [18, 0, 0], spine: [10, 0, 0], hipsPos: [0, -0.2, 0] }, IDLE), 'out'), K(0.26, AIR_UP, 'out'), K(0.42, AIR_UP)]],
  airSlash: [0.4, [K(0, AIR_UP), K(0.1, AIR_UP, 'lin'), K(0.2, AIR_END, 'in'), K(0.3, AIR_END, 'lin'), K(0.4, AIR_UP)]],
  airPlunge: [0.5, [K(0, AIR_UP), K(0.12, AIR_DIVE, 'in'), K(0.5, AIR_DIVE)]],
  land: [0.36, [K(0, LAND), K(0.14, LAND, 'lin'), K(0.36, IDLE)]],
  held: [1.0, [K(0, HELD), K(0.5, P({ hips: [16, 0, 0], hipsPos: [0, -0.04, 0] }, HELD)), K(1.0, HELD)], { loop: true }],
  dodgeBack: [0.5, [K(0, IDLE), K(0.08, BACKSTEP, 'out'), K(0.32, P({ hipsPos: [0, -0.2, -0.08] }, BACKSTEP), 'lin'), K(0.5, IDLE)]],
  dodgeSide: [0.5, [K(0, IDLE), K(0.08, SIDESTEP, 'out'), K(0.32, P({ hipsPos: [0, -0.3, 0] }, SIDESTEP), 'lin'), K(0.5, IDLE)]],
  // ---- 绝技
  ultJian: [1.5, [
    K(0, IDLE), K(0.3, ULT_JIAN_READY, 'io'), K(0.62, P({ hipsPos: [0, -0.34, -0.1] }, ULT_JIAN_READY), 'lin'),
    K(0.72, ULT_JIAN_CUT, 'snap'), K(1.0, ULT_JIAN_CUT, 'lin'), K(1.2, ULT_JIAN_FINISH, 'io'), K(1.5, IDLE),
  ]],
  ultTwin: [1.7, [
    K(0, TWIN_IDLE), K(0.28, ULT_TWIN_READY, 'io'), K(0.5, P({ hipsPos: [0, -0.3, -0.03] }, ULT_TWIN_READY), 'lin'),
    K(0.62, T4_OUT, 'in'), K(1.1, T4_OUT, 'lin'), K(1.2, X_UP, 'out'), K(1.3, X_END, 'snap'), K(1.5, X_END, 'lin'), K(1.7, TWIN_IDLE),
  ]],
  ultGreat: [1.9, [
    K(0, IDLE), K(0.3, G3_CROUCH, 'io'), K(0.5, ULT_GREAT_HANG, 'out'), K(0.95, P({ hipsPos: [0, 0.12, -0.03] }, ULT_GREAT_HANG), 'lin'),
    K(1.1, AIR_DIVE, 'in'), K(1.24, G1_END, 'snap'), K(1.6, G1_END, 'lin'), K(1.9, IDLE),
  ]],
};
// the twin blades need their own guard / parry / switch poses (both hands hold steel); everything else is authored above
{
  const C = HERO_CLIPS;
  C.twin_guard = mapClip(C.guard, tw);
  C.twin_parry = mapClip(C.parry, (p) => (p.armL[0] > 0.4 ? Object.assign({}, p, { armL: [0.55, 0.1, 0.8], foreL: [0.2, 0.65, 0.72], handL: { blade: [0.6, 0.78, 0.18] } }) : tw(p)));
  C.twin_guardHit = mapClip(C.guardHit, tw);
  C.twin_switch = mapClip(C.switch, (p) => (p === IDLE ? TWIN_IDLE : mirrorPose(bladeL(p))));
}

export class Hero extends Character {
  constructor(matlib, scene) {
    super(matlib, scene, { name: 'hero', scale: 1, widen: 1 });
    this.buildMesh();
    this.buildWeapons();
    this.clips = {};
    for (const k in HERO_CLIPS) { const c = HERO_CLIPS[k]; this.clips[k] = makeClip(this.rig, k, c[0], c[1], c[2]); }
    this.loco = new Locomotion(this.rig, {
      base: IDLE, stride: 0.42, runStride: 0.82, knee: 0.7, runKnee: 1.45, width: 0.1, armL: 0.5, armR: 0.14, elbow: 30, runElbow: 80,
      move: { armR: [-0.3, -0.86, -0.3], foreR: [-0.28, -0.72, -0.35], armL: [0.26, -0.9, 0.0], foreL: [0.2, -0.85, 0.35], head: [-6, 6, 0] },
      moveHandR: { blade: [-0.12, -0.28, -0.95] },
    });
    this.vx = 0; this.vz = 0; this.maxSpeed = 5.2;
    this.anim.base = (pose, dt) => this.loco.update(dt, pose, this.vx, this.vz, this.maxSpeed);
    this.anim.play(this.clips.idle, { fade: 0 });
    this.bladeBase = new THREE.Vector3(0, -0.07, 0.1); this.bladeTip = new THREE.Vector3(0, -0.07, 1.06);
    this.bladeBaseL = new THREE.Vector3(0, -0.07, 0.06); this.bladeTipL = new THREE.Vector3(0, -0.044, 0.72);
    this.twin = false; this.weapon = 'jian';
    this.setWeapon('jian'); this.setGourd(false); this.setShadowGlow(0);
  }

  /** Clip by name; with the twin blades out, guard / parry / switch use their two-blade versions. */
  clip(name) { return (this.twin && this.clips['twin_' + name]) || this.clips[name]; }
  setWeapon(id) {
    this.weapon = id; this.twin = id === 'twin';
    for (const k in this.weaponMeshes) for (const m of this.weaponMeshes[k]) m.visible = k === id;
    const base = id === 'twin' ? [0, -0.07, 0.06] : id === 'great' ? [0, -0.07, 0.16] : [0, -0.07, 0.10];
    const tip = id === 'twin' ? [0, -0.044, 0.72] : id === 'great' ? [0, -0.05, 1.5] : [0, -0.07, 1.06];
    this.bladeBase.fromArray(base); this.bladeTip.fromArray(tip); this.bladeBaseL.fromArray(base); this.bladeTipL.fromArray(tip);
    this.loco.o.base = this.twin ? TWIN_IDLE : IDLE;
    this.ikHandLocal.set(0, -0.07, id === 'great' ? -0.19 : 0.45);      // where the left hand grips (two-handed)
  }
  setGourd(v) { for (const m of this.gourdMeshes) m.visible = v; for (const m of this.hipGourdMeshes) m.visible = !v; }
  /** 0..1: the weapon steel glows while the shadow armament burns. */
  setShadowGlow(v) { this.wsteel.emissiveIntensity = v * 2.6; }

  buildMesh() {
    const b = new SkinBuilder(this.rig), PI = Math.PI;
    const smooth = (a, b2, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b2 - a))); return t * t * (3 - 2 * t); };
    const skirtW = (a) => {
      const c = Math.cos(a), l = smooth(-0.15, 0.3, c), r = smooth(-0.15, 0.3, -c), k = 0.8;
      return { hips: 1 - k * (l + r), thighL: k * l, thighR: k * r };
    };
    /** Radial ripples growing down the loft (cloth folds). plane 'xz' for tubes, 'xy' for z-lofts. */
    const ripple = (amp, n, seed, plane = 'xz', t0 = 0.1, t1 = 1) => (p, a, r, R) => {
      const t = r / (R - 1), d = amp * smooth(t0, t1, t) * Math.sin(a * n + seed + 1.6 * Math.sin(t * 7 + seed * 2));
      p[0] += Math.cos(a) * d; if (plane === 'xz') p[2] += Math.sin(a) * d; else p[1] += Math.sin(a) * d;
    };
    /** Horizontal compression wrinkles between y0 and y1 (elbows, knees, waist). */
    const wrinkle = (amp, freq, y0, y1, seed, plane = 'xz') => (p, a) => {
      const w = smooth(y0, (y0 + y1) / 2, p[1]) * (1 - smooth((y0 + y1) / 2, y1, p[1]));
      const d = amp * w * Math.sin(p[1] * freq + seed + Math.sin(a * 3 + seed) * 1.2);
      p[0] += Math.cos(a) * d; if (plane === 'xz') p[2] += Math.sin(a) * d; else p[1] += Math.sin(a) * d;
    };
    const mix = (...fns) => (p, a, r, R) => { for (const f of fns) f(p, a, r, R); };

    // ---- torso: inner robe, sleeveless outer vest open at the chest, crossed collar
    const VEST = [
      [1.00, 0, 0, 0.170, 0.128, { hips: 1 }], [1.06, 0, 0, 0.154, 0.114, { hips: 0.6, spine: 0.4 }], [1.14, 0, 0.002, 0.162, 0.120, { spine: 1 }],
      [1.24, 0, 0.006, 0.184, 0.132, { spine: 0.5, chest: 0.5 }], [1.34, 0, 0.010, 0.202, 0.140, { chest: 1 }], [1.42, 0, 0.006, 0.196, 0.130, { chest: 1 }],
      [1.475, 0, 0, 0.128, 0.102, { chest: 1 }],
    ];
    b.tube('hero_cloth', [
      [0.86, 0, 0, 0.150, 0.112, { hips: 1 }], [0.96, 0, 0, 0.158, 0.118, { hips: 1 }], [1.05, 0, 0, 0.140, 0.104, { hips: 0.6, spine: 0.4 }],
      [1.14, 0, 0.002, 0.150, 0.110, { spine: 1 }], [1.24, 0, 0.006, 0.172, 0.122, { spine: 0.5, chest: 0.5 }], [1.34, 0, 0.010, 0.190, 0.130, { chest: 1 }],
      [1.42, 0, 0.006, 0.186, 0.120, { chest: 1 }], [1.47, 0, 0, 0.120, 0.092, { chest: 1 }], [1.50, 0, 0, 0.072, 0.070, { chest: 0.5, neck: 0.5 }],
    ], { seg: 18, sub: 2, capStart: true, capEnd: true, tile: 0.16, mod: wrinkle(0.003, 95, 1.0, 1.2, 1.1) });
    b.tube('hero_robe', VEST, { seg: 20, sub: 2, tile: 0.16, a0: PI / 2 + 0.30, a1: PI / 2 + PI * 2 - 0.30, mod: wrinkle(0.003, 80, 1.02, 1.3, 2.3) });
    /** A point on the vest's surface at (x, y): front (dir = 1) or back (dir = -1), pushed out by `off`. */
    const onVest = (x, y, dir, off) => {
      let rx = VEST[0][3], rz = VEST[0][4], cz = VEST[0][2];
      for (let i = 0; i < VEST.length - 1; i++) {
        const a = VEST[i], c = VEST[i + 1];
        if (y <= a[0] && y >= c[0]) { const t = (a[0] - y) / (a[0] - c[0]); rx = a[3] + (c[3] - a[3]) * t; rz = a[4] + (c[4] - a[4]) * t; cz = a[2] + (c[2] - a[2]) * t; break; }
      }
      const k = Math.min(0.98, Math.abs(x) / rx);
      return [x, y, cz + dir * (rz * Math.sqrt(1 - k * k) + off)];
    };
    /** A strap following points on the torso: pts = [[x, y], ...] on the front (dir = 1) or the back (-1). */
    const strap = (mat, pts, dir, halfW, thick, off, w) => b.loft(mat, pts.map(([x, y], i) => {
      const c = onVest(x, y, dir, off), n = [x / 0.2, 0, dir * 0.9], nl = Math.hypot(n[0], n[2]);
      const q = pts[Math.min(pts.length - 1, i + 1)], p0 = pts[Math.max(0, i - 1)];
      const a = onVest(q[0], q[1], dir, off), a0 = onVest(p0[0], p0[1], dir, off);
      let d = [a[0] - a0[0], a[1] - a0[1], a[2] - a0[2]]; const dl = Math.hypot(d[0], d[1], d[2]); d = d.map((v) => v / dl);
      const nx = n[0] / nl, nz = n[2] / nl;
      let u = [d[1] * nz, d[2] * nx - d[0] * nz, -d[1] * nx]; const ul = Math.hypot(u[0], u[1], u[2]); u = u.map((v) => v / ul * halfW);
      return { c, u, v: [nx * thick, 0, nz * thick], w };
    }), { seg: 6, tile: 0.1, capStart: true, capEnd: true });
    strap('hero_cloth', [[0.086, 1.485], [0.03, 1.36], [-0.035, 1.25], [-0.07, 1.17]], 1, 0.027, 0.006, 0.002, { chest: 0.7, spine: 0.3 });     // crossed collar
    strap('hero_cloth', [[-0.086, 1.485], [-0.04, 1.40], [0.02, 1.32]], 1, 0.027, 0.006, 0.006, { chest: 1 });
    // the pale under-robe showing inside the V: a narrower band tucked under each dark collar edge
    strap('hero_wrap', [[0.060, 1.487], [0.030, 1.42], [0.006, 1.35], [-0.012, 1.30]], 1, 0.017, 0.004, 0.001, { chest: 0.7, spine: 0.3 });
    strap('hero_wrap', [[-0.060, 1.487], [-0.030, 1.43], [-0.008, 1.375]], 1, 0.017, 0.004, 0.001, { chest: 1 });
    // baldric from the right shoulder to the left hip, front and back, with a buckle
    strap('hero_leather', [[-0.115, 1.455], [-0.04, 1.36], [0.05, 1.25], [0.125, 1.14], [0.158, 1.07]], 1, 0.021, 0.007, 0.008, { chest: 0.7, spine: 0.3 });
    strap('hero_leather', [[-0.115, 1.455], [-0.04, 1.36], [0.05, 1.25], [0.125, 1.14], [0.158, 1.07]], -1, 0.021, 0.007, 0.008, { chest: 0.7, spine: 0.3 });
    b.box('hero_steel', onVest(0.005, 1.305, 1, 0.012), [0.046, 0.05, 0.012], { chest: 0.8, spine: 0.2 });

    // ---- sash, belt, knot
    b.tube('hero_sash', [
      [0.995, 0, 0, 0.176, 0.134, { hips: 0.7, spine: 0.3 }], [1.04, 0, 0, 0.180, 0.138, { hips: 0.6, spine: 0.4 }], [1.095, 0, 0.001, 0.168, 0.126, { hips: 0.5, spine: 0.5 }],
    ], { seg: 20, sub: 2, tile: 0.16, mod: ripple(0.004, 5, 1.7, 'xz', 0, 1) });
    b.tube('hero_leather', [[1.028, 0, 0, 0.186, 0.144, { hips: 0.6, spine: 0.4 }], [1.058, 0, 0, 0.186, 0.144, { hips: 0.6, spine: 0.4 }]], { seg: 20, tile: 0.1 });
    // the red cord wound over the belt (the ring undulates so it reads as a twisted rope, not a second strap)
    b.tube('hero_sash', [[1.034, 0, 0, 0.1915, 0.1495, { hips: 0.6, spine: 0.4 }], [1.052, 0, 0, 0.1915, 0.1495, { hips: 0.6, spine: 0.4 }]],
      { seg: 20, tile: 0.1, mod: (p, a) => { p[1] += 0.005 * Math.sin(a * 5); } });
    b.box('hero_steel', [0, 1.043, 0.146], [0.06, 0.04, 0.012], { hips: 0.6, spine: 0.4 });
    b.ellipsoid('hero_sash', [0.105, 1.045, 0.128], [0.042, 0.036, 0.03], { hips: 0.6, spine: 0.4 }, { seg: 8, rings: 5, tile: 0.14 });
    b.box('hero_leather', [0.165, 0.955, 0.07], [0.05, 0.085, 0.085], { hips: 0.8, thighL: 0.2 });          // pouch on the left hip
    // ---- scabbard on the left hip: an empty lacquered sheath (the blade is drawn) with a steel throat and chape,
    // two red cord bindings and a hanger strap.  It runs back and down from the belt, flat side outward.
    {
      const SW = { hips: 1 }, S0 = [0.205, 1.035, 0.03], S1 = [0.255, 0.615, -0.47];
      const d = [S1[0] - S0[0], S1[1] - S0[1], S1[2] - S0[2]], dl = Math.hypot(d[0], d[1], d[2]), ax = d.map((v) => v / dl);
      const ul = Math.hypot(ax[0], ax[2]), u = [-ax[2] / ul, 0, ax[0] / ul];                              // thickness: across the body
      const v = [u[1] * ax[2] - u[2] * ax[1], u[2] * ax[0] - u[0] * ax[2], u[0] * ax[1] - u[1] * ax[0]];   // width: the blade's flat
      const at = (t, tu, tv) => ({ c: [S0[0] + d[0] * t, S0[1] + d[1] * t, S0[2] + d[2] * t], u: u.map((q) => q * tu), v: v.map((q) => q * tv), w: SW });
      b.loft('hero_leather', [at(0.03, 0.012, 0.026), at(0.3, 0.0115, 0.025), at(0.7, 0.010, 0.022), at(0.955, 0.008, 0.017)], { seg: 8, tile: 0.12, capStart: true });
      b.loft('hero_steel', [at(0.0, 0.0135, 0.028), at(0.035, 0.0135, 0.028)], { seg: 8, tile: 0.3, capStart: true, capEnd: true });
      b.loft('hero_steel', [at(0.95, 0.0095, 0.019), at(0.99, 0.008, 0.015), at(1.0, 0.004, 0.008)], { seg: 8, tile: 0.3, capEnd: true });
      b.loft('hero_sash', [at(0.10, 0.014, 0.0285), at(0.135, 0.014, 0.0285)], { seg: 8, tile: 0.1, capStart: true, capEnd: true });
      b.loft('hero_sash', [at(0.20, 0.0135, 0.0275), at(0.225, 0.0135, 0.0275)], { seg: 8, tile: 0.1, capStart: true, capEnd: true });
      b.box('hero_leather', [0.194, 1.045, 0.03], [0.03, 0.05, 0.034], SW, { tile: 0.1 });                // hanger strap
    }

    // ---- robe skirt (split by weights between the legs), red tabard in front, dark panels
    const SK = [[0.99, 0.162, 0.120], [0.86, 0.200, 0.150], [0.70, 0.225, 0.175], [0.54, 0.240, 0.190], [0.44, 0.248, 0.198]];
    b.tube('hero_cloth', SK.map(([y, rx, rz]) => [y, 0, 0, rx, rz, y > 0.95 ? { hips: 1 } : skirtW]), { seg: 22, sub: 2, tile: 0.16, jag: 0.03, seed: 4, mod: ripple(0.011, 9, 0.6, 'xz', 0.2) });
    const panel = (mat, y0, y1, a0, a1, off, seed, jag = 0.028) => {
      const ys = [y0, ...SK.map((r) => r[0]).filter((y) => y < y0 - 0.03 && y > y1 + 0.03), y1];
      b.tube(mat, ys.map((y, i) => {
        let k = 0;
        for (let j = 0; j < SK.length - 1; j++) if (y <= SK[j][0] && y >= SK[j + 1][0]) k = (SK[j][0] - y) / (SK[j][0] - SK[j + 1][0]);
        const o = off * (0.4 + 0.6 * i / (ys.length - 1));
        let rx = SK[SK.length - 1][1], rz = SK[SK.length - 1][2];
        for (let j = 0; j < SK.length - 1; j++) if (y <= SK[j][0] && y >= SK[j + 1][0]) { const t = (SK[j][0] - y) / (SK[j][0] - SK[j + 1][0]); rx = SK[j][1] + (SK[j + 1][1] - SK[j][1]) * t; rz = SK[j][2] + (SK[j + 1][2] - SK[j][2]) * t; }
        return [y, 0, 0, rx + o, rz + o, y > 0.95 ? { hips: 1 } : skirtW];
      }), { seg: Math.max(6, Math.round((a1 - a0) * 9)), sub: 2, tile: 0.16, a0, a1, jag, seed, mod: ripple(0.006, 7, seed, 'xz', 0.3) });
    };
    panel('hero_sash', 1.0, 0.64, PI / 2 - 0.14, PI / 2 + 0.14, 0.022, 2);
    panel('hero_robe', 1.0, 0.58, -0.60, 0.60, 0.016, 5);
    panel('hero_robe', 1.0, 0.58, PI - 0.60, PI + 0.60, 0.016, 9);

    for (const sx of [1, -1]) {
      const x = sx * 0.09, T = sx > 0 ? 'L' : 'R', ax = sx * 0.19, th = 'thigh' + T, sh = 'shin' + T, ft = 'foot' + T, ua = 'upperArm' + T, fa = 'foreArm' + T, hd = 'hand' + T;
      // trousers
      b.tube('hero_cloth', [
        [0.92, x, 0, 0.098, 0.104, { hips: 0.6, [th]: 0.4 }], [0.80, x, 0, 0.096, 0.100, { [th]: 1 }], [0.64, x, 0, 0.083, 0.089, { [th]: 1 }],
        [0.53, x, 0.006, 0.075, 0.079, { [th]: 0.7, [sh]: 0.3 }], [0.47, x, 0.006, 0.073, 0.075, { [th]: 0.4, [sh]: 0.6 }],
        [0.40, x, -0.004, 0.071, 0.077, { [sh]: 1 }], [0.30, x, -0.004, 0.062, 0.066, { [sh]: 1 }],
      ], { seg: 12, sub: 2, tile: 0.16, mod: wrinkle(0.004, 85, 0.42, 0.60, 3.3 + sx) });
      // shin wraps: spiral bands
      b.tube('hero_wrap', [
        [0.455, x, 0, 0.075, 0.079, { [sh]: 1 }], [0.36, x, -0.004, 0.069, 0.075, { [sh]: 1 }], [0.24, x, -0.002, 0.059, 0.063, { [sh]: 1 }], [0.15, x, 0, 0.055, 0.059, { [sh]: 1 }],
      ], { seg: 12, sub: 2, tile: 0.12, mod: (p, a) => { const f = ((p[1] * 24 + a / (PI * 2)) % 1 + 1) % 1, d = f < 0.82 ? 0.0045 : -0.001; p[0] += Math.cos(a) * d; p[2] += Math.sin(a) * d; } });
      // boots
      b.tube('hero_leather', [
        [0.21, x, 0, 0.062, 0.066, { [sh]: 1 }], [0.16, x, 0, 0.061, 0.067, { [sh]: 0.7, [ft]: 0.3 }], [0.09, x, 0, 0.057, 0.065, { [sh]: 0.4, [ft]: 0.6 }], [0.035, x, 0, 0.055, 0.065, { [ft]: 1 }],
      ], { seg: 12, capEnd: true });
      b.zloft('hero_leather', [
        [-0.095, x, 0.050, 0.046, 0.046, { [ft]: 1 }], [-0.03, x, 0.055, 0.056, 0.054, { [ft]: 1 }], [0.06, x, 0.050, 0.058, 0.048, { [ft]: 1 }],
        [0.15, x, 0.040, 0.054, 0.038, { [ft]: 1 }], [0.215, x, 0.034, 0.040, 0.030, { [ft]: 1 }],
      ], { seg: 12, sub: 2, capStart: true, capEnd: true });
      b.box('hero_dark', [x, 0.011, 0.06], [0.112, 0.022, 0.30], { [ft]: 1 });
      // sleeves with folds at the elbow
      b.tube('hero_cloth', [
        [1.455, sx * 0.165, 0, 0.074, 0.078, { chest: 0.5, [ua]: 0.5 }], [1.40, ax, 0, 0.082, 0.084, { [ua]: 1 }], [1.28, ax, 0, 0.076, 0.078, { [ua]: 1 }],
        [1.17, ax, 0, 0.070, 0.072, { [ua]: 0.75, [fa]: 0.25 }], [1.12, ax, 0, 0.070, 0.072, { [ua]: 0.4, [fa]: 0.6 }],
        [1.05, ax, 0, 0.076, 0.080, { [fa]: 1 }], [0.975, ax, 0, 0.086, 0.092, { [fa]: 1 }],
      ], { seg: 12, sub: 2, tile: 0.16, capStart: true, mod: wrinkle(0.004, 90, 1.03, 1.24, 5.1 + sx) });
      // bracers with three straps
      b.tube('hero_leather', [
        [0.995, ax, 0, 0.053, 0.055, { [fa]: 1 }], [0.94, ax, 0, 0.049, 0.051, { [fa]: 1 }],
        [0.885, ax, 0, 0.044, 0.046, { [fa]: 0.6, [hd]: 0.4 }], [0.86, ax, 0, 0.043, 0.047, { [hd]: 1 }],
      ], { seg: 10, sub: 2 });
      for (const y of [0.972, 0.932, 0.895]) {
        const k = 1 + (0.995 - y) * 0.32;
        b.tube('hero_wrap', [[y + 0.007, ax, 0, 0.056 * k, 0.058 * k, { [fa]: 1 }], [y - 0.007, ax, 0, 0.055 * k, 0.057 * k, { [fa]: 1 }]], { seg: 10 });
      }
      // gloved fist closed around the hilt: the weapon's grip runs along the hand's +Z through y = 0.80
      b.fist('hero_leather', ax, 0.80, { [hd]: 1 }, { sx, r: 0.027, fr: 0.0118, n: 4, z0: -0.047, dz: 0.0235, wrist: 0.034, tile: 0.1 });
      b.tube('hero_leather', [[0.875, ax, 0, 0.036, 0.040, { [hd]: 1 }], [0.845, ax, 0, 0.034, 0.041, { [hd]: 1 }]], { seg: 10, tile: 0.1 });   // glove cuff
    }
    // layered leather shoulder guard strapped over the mantle on the left shoulder: two flat overlapping plates
    for (const [x, y, rx, ry, rz] of [[0.236, 1.448, 0.088, 0.030, 0.104], [0.258, 1.404, 0.080, 0.026, 0.096]]) {
      b.ellipsoid('hero_leather', [x, y, -0.004], [rx, ry, rz], { chest: 0.35, upperArmL: 0.65 }, { seg: 12, rings: 5 });
    }

    // ---- head: a wrapped face that sits in the hat's shadow. One sculpted loft: jaw and chin, cheekbones,
    // nose, a brow ridge that overhangs deep eye sockets.  The albedo is lifted well above the near-black cloth so
    // the relief still reads at gameplay distance, while the dark band across the eyes keeps it from going flat.
    const HW = { head: 1 };
    // the skin look, not the near-black cloth: the dark weave map crushed the albedo and the face vanished under the hat
    const faceMat = this.matlib.char('hero_skin');
    faceMat.color.setRGB(0.42, 0.31, 0.25); faceMat.roughness = 0.62; faceMat.envMapIntensity = 0.5;
    faceMat.vertexColors = true;
    this.mats.hero_face = faceMat;
    const wrapA = (a) => { let d = a - PI / 2; while (d > PI) d -= 2 * PI; while (d < -PI) d += 2 * PI; return d; };
    const bell = (c, w, x) => Math.exp(-Math.pow((x - c) / w, 2));
    b.tube('hero_face', [[1.47, 0, 0, 0.050, 0.052, { chest: 0.5, neck: 0.5 }], [1.53, 0, 0.004, 0.044, 0.047, { neck: 1 }], [1.60, 0, 0.008, 0.046, 0.052, { neck: 0.4, head: 0.6 }]], { seg: 10, tile: 0.1, col: () => [0.8, 0.76, 0.74] });
    b.tube('hero_face', [
      [1.542, 0, 0.038, 0.020, 0.024, HW], [1.566, 0, 0.026, 0.050, 0.060, HW], [1.600, 0, 0.016, 0.062, 0.078, HW], [1.636, 0, 0.011, 0.071, 0.089, HW],
      [1.672, 0, 0.010, 0.077, 0.095, HW], [1.704, 0, 0.010, 0.079, 0.097, HW], [1.740, 0, 0.008, 0.077, 0.094, HW], [1.775, 0, 0.004, 0.062, 0.078, HW], [1.800, 0, 0, 0.028, 0.036, HW],
    ], { seg: 80, sub: 8, capStart: true, capEnd: true, tile: 0.1, col: (p, a) => {
      // painted features: under the flat night lighting the sculpted relief alone reads as a blank mask.
      // Every bell below is at least two vertices wide (angular step 0.078 rad, row step 0.004 m), otherwise
      // the feature falls between samples and never reaches the screen.
      const d = wrapA(a), ad = Math.abs(d), y = p[1];
      let k = 1;
      k *= 1 - 0.78 * bell(1.684, 0.020, y) * bell(0.34, 0.24, ad);                    // eye sockets
      k *= 1 - 0.55 * bell(1.686, 0.011, y) * bell(0.33, 0.11, ad);                    // the eyes themselves
      k *= 1 - 0.55 * bell(1.714, 0.013, y) * (1 - smooth(0.50, 0.80, ad)) * smooth(0.06, 0.16, ad);   // brows
      k *= 1 - 0.55 * bell(1.604, 0.013, y) * (1 - smooth(0.18, 0.36, ad));            // mouth
      k *= 1 - 0.35 * bell(1.626, 0.013, y) * bell(0, 0.16, ad);                       // under the nose
      k *= 1 - 0.22 * bell(0.27, 0.11, ad) * bell(1.655, 0.040, y);                    // the sides of the nose
      k *= 1 - 0.26 * smooth(0.85, 1.5, ad) * bell(1.62, 0.05, y);                     // hollow under the cheekbones
      k *= 1 - 0.34 * smooth(1.50, 1.545, y);                                          // under the chin
      return [k, k * 0.95, k * 0.92];
    }, mod: (p, a) => {
      const d = wrapA(a), ad = Math.abs(d), y = p[1];
      let k = 0;
      k += 0.034 * bell(0, 0.19, d) * smooth(1.716, 1.662, y) * (1 - smooth(1.634, 1.610, y));      // nose bridge down to the tip
      k += 0.016 * bell(0, 0.22, d) * bell(1.630, 0.012, y);                                        // nose tip
      k += 0.025 * bell(1.708, 0.012, y) * (1 - smooth(0.55, 1.05, ad));                             // brow ridge
      k -= 0.019 * bell(1.682, 0.016, y) * bell(0.37, 0.17, ad);                                     // eye sockets
      k += 0.018 * bell(1.648, 0.020, y) * bell(0.70, 0.20, ad);                                     // cheekbones
      k -= 0.011 * bell(1.604, 0.007, y) * (1 - smooth(0.20, 0.36, ad));                             // mouth line
      k += 0.015 * bell(1.566, 0.016, y) * (1 - smooth(0.25, 0.55, ad));                             // chin
      k -= 0.010 * smooth(0.85, 1.5, ad) * bell(1.60, 0.05, y);                                      // hollow under the cheekbone
      p[0] += Math.cos(a) * k; p[2] += Math.sin(a) * k;
    } });
    // the wrap's band across the eyes is gone: the sockets are painted on the face itself (see `col` above) and
    // the eyes are real geometry, so they stay crisp when the painted bells are only a couple of vertices wide
    for (const sx of [1, -1]) {
      b.ellipsoid('hero_dark', [sx * 0.020, 1.686, 0.0845], [0.0135, 0.0058, 0.0062], HW, { seg: 10, rings: 6 });
      // a brow: a thin dark blade that follows the ridge and sweeps down at the temple
      b.tube('hero_hair', [[1.7165, sx * 0.006, 0.118, 0.0042, 0.0042, HW], [1.7185, sx * 0.026, 0.111, 0.0044, 0.0044, HW], [1.7145, sx * 0.047, 0.096, 0.0036, 0.0036, HW], [1.7085, sx * 0.062, 0.079, 0.0020, 0.0020, HW]], { seg: 6, sub: 2, capStart: true, capEnd: true, tile: 0.08 });
    }
    // ---- hair: back and sides under the hat, sideburns, ponytail with a red tie
    b.tube('hero_hair', [
      [1.585, 0, -0.022, 0.062, 0.070, HW], [1.62, 0, -0.012, 0.082, 0.094, HW], [1.68, 0, -0.002, 0.088, 0.103, HW], [1.745, 0, 0.004, 0.086, 0.102, HW], [1.79, 0, 0.004, 0.060, 0.072, HW],
    ], { seg: 16, sub: 2, tile: 0.08, a0: PI / 2 + 0.95, a1: PI / 2 + PI * 2 - 0.95, capEnd: true });
    for (const sx of [1, -1]) {
      b.tube('hero_hair', [[1.735, sx * 0.079, 0.050, 0.012, 0.020, HW], [1.66, sx * 0.081, 0.055, 0.011, 0.017, HW], [1.585, sx * 0.076, 0.060, 0.004, 0.006, HW]], { seg: 6, sub: 2, tile: 0.08 });
    }
    b.tube('hero_hair', [
      [1.750, 0, -0.082, 0.030, 0.026, HW], [1.700, 0, -0.128, 0.037, 0.031, HW], [1.600, 0, -0.170, 0.037, 0.030, { head: 0.8, neck: 0.2 }],
      [1.500, 0, -0.204, 0.033, 0.027, { head: 0.5, chest: 0.5 }], [1.400, 0, -0.226, 0.027, 0.022, { head: 0.2, chest: 0.8 }], [1.300, 0, -0.238, 0.020, 0.017, { chest: 1 }],
      [1.210, 0, -0.244, 0.011, 0.010, { chest: 1 }],
    ], { seg: 8, sub: 2, capEnd: true, tile: 0.08 });
    // a second, thinner lock that escapes the tie and falls beside the tail
    b.tube('hero_hair', [
      [1.735, 0.020, -0.090, 0.016, 0.014, HW], [1.660, 0.027, -0.142, 0.019, 0.016, HW], [1.560, 0.029, -0.184, 0.016, 0.014, { head: 0.6, chest: 0.4 }],
      [1.450, 0.024, -0.214, 0.009, 0.008, { chest: 1 }],
    ], { seg: 6, sub: 2, capEnd: true, tile: 0.08 });
    b.tube('hero_sash', [[1.742, 0, -0.094, 0.033, 0.029, HW], [1.722, 0, -0.112, 0.035, 0.030, HW]], { seg: 8, tile: 0.1 });
    // ---- bamboo hat (douli): a shallow, slightly concave cone tilted forward, dark underside, chin cords.
    // The weave is stretched along the slope so it reads as radial ribs converging on the apex (26 repeats), and
    // the geometry carries what the texture cannot: two concentric binding bands and a rolled rim that wraps the
    // edge of the brim.
    // TILT is negative: the front rim lifts, so the face reads from the front and from a low camera, while the
    // back rim drops over the nape and the hat still shades the head from the moon.
    const TILT = -0.09, HATY = -0.012, hat = (r, y, d = 0) => ({ c: [0, y + HATY, -0.006], u: [r + d, 0, 0], v: [0, -Math.sin(TILT) * (r + d), Math.cos(TILT) * (r + d)], w: HW });
    b.loft('hero_hat', [hat(0.012, 1.850), hat(0.07, 1.824), hat(0.136, 1.797), hat(0.152, 1.792, 0.006), hat(0.168, 1.786), hat(0.23, 1.766),
      hat(0.284, 1.743), hat(0.300, 1.731, 0.007), hat(0.313, 1.722, 0.005), hat(0.313, 1.711), hat(0.297, 1.704)], { seg: 28, uRep: 26, tileV: 0.55, capStart: true });
    b.loft('hero_dark', [hat(0.012, 1.838), hat(0.07, 1.812), hat(0.15, 1.783), hat(0.23, 1.754), hat(0.288, 1.731)], { seg: 28, sub: 2, tile: 0.2 });
    b.ellipsoid('hero_hat', [0, 1.857 + HATY, -0.006], [0.02, 0.014, 0.02], HW, { seg: 8, rings: 4 });
    for (const sx of [1, -1]) {
      const cord = (x, y, z) => ({ c: [sx * x, y, z], u: [0.0035, 0, 0], v: [0, 0, 0.0035], w: HW });
      b.loft('hero_dark', [cord(0.088, 1.800, 0.018), cord(0.086, 1.70, 0.04), cord(0.068, 1.615, 0.056), cord(0.02, 1.566, 0.07)], { seg: 5, sub: 2 });
    }
    // ---- red scarf: a thin wound collar, not a bib
    b.tube('hero_sash', [
      [1.462, 0, -0.002, 0.122, 0.104, { chest: 1 }], [1.497, 0, 0, 0.108, 0.098, { chest: 1 }], [1.535, 0, 0.004, 0.086, 0.086, { chest: 0.6, neck: 0.4 }],
      [1.568, 0, 0.008, 0.066, 0.072, { neck: 0.6, head: 0.4 }], [1.586, 0, 0.008, 0.062, 0.068, { neck: 0.6, head: 0.4 }],
    ], { seg: 16, sub: 2, tile: 0.14, mod: ripple(0.005, 4, 2.2, 'xz', 0, 1) });
    // ---- mantle over the shoulders: it stops at the deltoid so the shoulder line reads, and the cloak hangs from under it
    const capeW = (k) => (a) => {
      const c = Math.cos(a), l = smooth(0.1, 0.7, c), r = smooth(0.1, 0.7, -c);
      return { chest: 1 - k * (l + r), upperArmL: k * l, upperArmR: k * r };
    };
    b.tube('hero_robe', [
      [1.538, 0, -0.004, 0.112, 0.102, capeW(0.2)], [1.488, 0, -0.004, 0.198, 0.152, capeW(0.3)], [1.432, 0, -0.006, 0.252, 0.186, capeW(0.4)],
      [1.376, 0, -0.008, 0.270, 0.200, capeW(0.45)],
    ], { seg: 30, sub: 3, tile: 0.2, a0: PI / 2 + 0.5, a1: PI / 2 + PI * 2 - 0.5, jag: 0.05, seed: 3, mod: ripple(0.016, 13, 3.1, 'xz', 0.3) });

    for (const n of ['hero_cloth', 'hero_leather', 'hero_sash', 'hero_skin', 'hero_robe', 'hero_hair', 'hero_dark', 'hero_hat', 'hero_wrap', 'hero_steel']) this.mat(n);
    // ---- materials: the near-black robe is lifted just enough to catch the moon; fold ridges, a weave and
    // roughness variation break up the flat cloth; the cloak's own instance gets a wet, darker hem.
    const robe = this.mat('hero_robe'); robe.color.setRGB(0.085, 0.090, 0.115);
    this.patchCloth(this.mat('hero_cloth'), { fold: 0.34, foldFreq: 11, weave: 0.04, weaveFreq: 40, roughVar: 0.16 });
    this.patchCloth(robe, { fold: 0.46, foldFreq: 8, weave: 0.04, weaveFreq: 40, roughVar: 0.20 });
    this.patchCloth(this.mat('hero_sash'), { fold: 0.30, foldFreq: 9, weave: 0.04, weaveFreq: 40, roughVar: 0.16 });
    this.patchCloth(this.mat('hero_wrap'), { fold: 0.22, foldFreq: 12, weave: 0.03, weaveFreq: 40, roughVar: 0.18 });
    // woven bamboo: one dead-straight ridge per texture repeat around the brim (26 of them, converging on the
    // apex) plus a fine concentric weave along the slope
    this.patchCloth(this.mat('hero_hat'), { fold: 0.42, foldFreq: 6.2832, wob: 0, weave: 0.04, weaveFreq: 138, roughVar: 0.2 });
    const cloakMat = this.matlib.char('hero_robe', { side: THREE.DoubleSide });
    cloakMat.color.setRGB(0.046, 0.050, 0.066);
    cloakMat.envMapIntensity = 0.28;
    this.mats.hero_cloak = cloakMat;
    this.finish(b);

    // ---- simulated cloak: a narrow, heavy strip down the back.  It hangs from the shoulder blades only (the arms stay
    // clear in front of it), is about shoulder width and only slightly wider at the hem, ends around the knee, is split
    // down the back and torn along the hem.  maxAngle / drag / windK keep it hanging: it may trail, it never lifts off.
    const pins = [], C = 15, A0 = PI / 2 + 1.74, A1 = PI / 2 + PI * 2 - 1.74;
    for (let i = 0; i < C; i++) { const a = A0 + (A1 - A0) * i / (C - 1); pins.push([Math.cos(a) * 0.252, 1.395, Math.sin(a) * 0.186 - 0.008]); }
    const S = (bone, at, r) => ({ bone, at, r });
    const cloak = this.cloak('hero_cloak', {
      bone: 'chest', pins, rows: 13, seg: 0.074, flare: 1.13, ragged: 4, tatter: 1, minRows: 7, split: 8, splitRow: 3,
      windK: 0.45, grav: 1.25, damp: 0.982, drag: 0.8, maxAngle: 0.46, flutter: 0.55, seed: 2.7,
      fold: 0.026, foldFreq: 1.6, mat: 'hero_cloak',
      spheres: [
        S('chest', [0, 0.12, 0], 0.205), S('chest', [-0.02, 0, 0], 0.19), S('spine', [0, 0.04, 0], 0.172), S('hips', [0, 0, 0], 0.19), S('hips', [0, -0.13, 0], 0.205),
        S('thighL', [0, -0.14, 0], 0.125), S('thighL', [0, -0.32, 0], 0.11), S('thighR', [0, -0.14, 0], 0.125), S('thighR', [0, -0.32, 0], 0.11),
        S('shinL', [0, -0.1, 0], 0.09), S('shinL', [0, -0.28, 0], 0.08), S('shinR', [0, -0.1, 0], 0.09), S('shinR', [0, -0.28, 0], 0.08),
        S('upperArmL', [0, -0.1, 0], 0.09), S('upperArmR', [0, -0.1, 0], 0.09), S('foreArmL', [0, -0.1, 0], 0.078), S('foreArmR', [0, -0.1, 0], 0.078),
      ],
    });
    // dark wet cloth: a soaked hem, but only a faint cold rim - a flat sheet at a grazing angle must not turn into sky
    this.patchCloth(cloakMat, { fold: 0.42, foldFreq: 4.27, weave: 0.04, weaveFreq: 40, roughVar: 0.22, wet: 1, dark: 0.58, sheen: 0.22, wetK: 0.5, wetRough: 0.4, hemV: cloak.hemV });
    // scarf tails down the back (short and narrow) and the sash ends
    this.ribbon('hero_sash', { bone: 'chest', local: [0.024, 0.215, -0.112], n: 6, seg: 0.056, width: 0.032, taper: 0.35, back: [0, 0.2, -1], windK: 0.7, seed: 1.3 });
    this.ribbon('hero_sash', { bone: 'chest', local: [-0.024, 0.215, -0.112], n: 5, seg: 0.054, width: 0.029, taper: 0.4, back: [0, 0.2, -1], windK: 0.6, seed: 4.1 });
    this.ribbon('hero_sash', { bone: 'hips', local: [0.11, 0.05, 0.145], n: 5, seg: 0.052, width: 0.03, taper: 0.35, back: [0, 0, 1], windK: 0.6, seed: 2.2, bodyR: 0.19 });
    this.ribbon('hero_sash', { bone: 'hips', local: [0.135, 0.05, 0.135], n: 4, seg: 0.05, width: 0.027, taper: 0.35, back: [0.3, 0, 1], windK: 0.6, seed: 5.7, bodyR: 0.19 });
  }

  /** Three weapons on the same rig, each with its own skinned meshes (only the drawn one is visible). */
  buildWeapons() {
    this.wsteel = this.matlib.char('hero_steel', { emissive: [0.5, 0.14, 1.0], emissiveIntensity: 0 });
    const matFor = (n) => (n === 'hero_steel' ? this.wsteel : this.mat(n));
    const hx = -0.19, hy = 0.80, R = { handR: 1 }, L = { handL: 1 };
    const build = (fn) => { const b = new SkinBuilder(this.rig); fn(b); const ms = b.build(matFor); for (const m of ms) this.group.add(m); return ms; };
    const jian = (b) => {
      b.zloft('hero_leather', [[-0.13, hx, hy, 0.014, 0.014, R], [-0.10, hx, hy, 0.019, 0.019, R], [0.02, hx, hy, 0.016, 0.016, R], [0.07, hx, hy, 0.017, 0.017, R]], { seg: 8, capStart: true, capEnd: true });
      b.ellipsoid('hero_steel', [hx, hy, -0.145], [0.022, 0.022, 0.022], R, { seg: 8, rings: 4 });
      b.box('hero_steel', [hx, hy, 0.082], [0.022, 0.11, 0.022], R);
      b.zloft('hero_steel', [[0.095, hx, hy, 0.0045, 0.021, R], [0.50, hx, hy, 0.0040, 0.019, R], [0.90, hx, hy, 0.0032, 0.016, R],
        [1.02, hx, hy, 0.0020, 0.010, R], [1.06, hx, hy, 0.0004, 0.001, R]], { seg: 4, flat: true, capEnd: true, tile: 0.5 });
    };
    const dao = (b, x, w) => {                             // one curved short blade; the edge rises towards the tip
      b.zloft('hero_leather', [[-0.10, x, hy, 0.013, 0.013, w], [-0.07, x, hy, 0.017, 0.017, w], [0.02, x, hy, 0.015, 0.015, w], [0.045, x, hy, 0.016, 0.016, w]], { seg: 8, capStart: true, capEnd: true });
      b.ellipsoid('hero_steel', [x, hy, -0.115], [0.019, 0.019, 0.019], w, { seg: 8, rings: 4 });
      b.box('hero_steel', [x, hy, 0.056], [0.020, 0.085, 0.014], w);
      b.zloft('hero_steel', [[0.066, x, hy, 0.0045, 0.020, w], [0.30, x, hy + 0.002, 0.0042, 0.021, w], [0.52, x, hy + 0.008, 0.0038, 0.022, w],
        [0.64, x, hy + 0.016, 0.0030, 0.017, w], [0.72, x, hy + 0.026, 0.0004, 0.001, w]], { seg: 4, flat: true, capEnd: true, tile: 0.5 });
    };
    const great = (b) => {                                 // long two-handed handle, broad heavy blade
      b.zloft('hero_leather', [[-0.30, hx, hy, 0.016, 0.016, R], [-0.27, hx, hy, 0.020, 0.020, R], [0.06, hx, hy, 0.018, 0.018, R], [0.11, hx, hy, 0.021, 0.021, R]], { seg: 8, capStart: true, capEnd: true });
      b.box('hero_steel', [hx, hy, -0.335], [0.014, 0.062, 0.062], R);
      b.box('hero_steel', [hx, hy, 0.126], [0.030, 0.135, 0.030], R);
      b.zloft('hero_steel', [[0.142, hx, hy, 0.0060, 0.034, R], [0.50, hx, hy, 0.0055, 0.037, R], [1.00, hx, hy + 0.004, 0.0050, 0.035, R],
        [1.30, hx, hy + 0.010, 0.0040, 0.029, R], [1.44, hx, hy + 0.016, 0.0030, 0.018, R], [1.50, hx, hy + 0.020, 0.0005, 0.001, R]], { seg: 4, flat: true, capEnd: true, tile: 0.5 });
    };
    this.weaponMeshes = { jian: build(jian), twin: build((b) => { dao(b, hx, R); dao(b, 0.19, L); }), great: build(great) };
    // the gourd on the right hip, hidden while the one in the hand is raised
    this.hipGourdMeshes = build((b) => {
      const x = -0.186, GW = { hips: 0.75, thighR: 0.25 };
      b.ellipsoid('hero_gourd', [x, 0.895, 0.035], [0.044, 0.050, 0.044], GW, { seg: 10, rings: 6 });
      b.ellipsoid('hero_gourd', [x, 0.962, 0.035], [0.028, 0.030, 0.028], GW, { seg: 8, rings: 5 });
      b.tube('hero_gourd', [[0.985, x, 0.035, 0.009, 0.009, GW], [1.012, x, 0.035, 0.011, 0.011, GW]], { seg: 6, capEnd: true });
      b.tube('hero_sash', [[0.934, x, 0.035, 0.031, 0.031, GW], [0.942, x, 0.035, 0.031, 0.031, GW]], { seg: 8, tile: 0.1 });
    });
    // the gourd in the left hand while drinking: its neck points along the forearm, towards the mouth
    this.gourdMeshes = build((b) => {
      const x = 0.19, w = L;
      b.ellipsoid('hero_gourd', [x, 0.772, 0.0], [0.040, 0.044, 0.040], w, { seg: 10, rings: 6 });
      b.ellipsoid('hero_gourd', [x, 0.716, 0.0], [0.026, 0.027, 0.026], w, { seg: 8, rings: 5 });
      b.tube('hero_gourd', [[0.694, x, 0, 0.009, 0.009, w], [0.668, x, 0, 0.011, 0.011, w]], { seg: 6, capEnd: true });
      b.tube('hero_sash', [[0.742, x, 0, 0.029, 0.029, w], [0.750, x, 0, 0.029, 0.029, w]], { seg: 8, tile: 0.1 });
    });
  }
}
