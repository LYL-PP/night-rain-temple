// Tuning tables shared by the player and the boss, plus the geometry helpers used for hit tests.
// Times are clip seconds (see hero.js / boss.js for the key poses they refer to); `speed` scales clip time.

export const PLAYER = {
  hp: 100, radius: 0.36,
  run: 5.2, lockRun: 4.4, guardWalk: 1.9, accel: 26, turn: 14,
  dodge: { clip: 'dodge', dur: 0.5, i0: 0.02, i1: 0.34, move: 0.36, dist: 3.4, perfect: 0.2, slow: 1.2, slowScale: 0.35, posture: 15 },
  guard: { window: 0.2, push: 1.3 },
  hitIFrames: 0.55,
  execute: { clip: 'execute', dur: 1.6, hit: 0.42, rip: 0.98, dmg: 150, range: 3.4 },
  // 换武器: a short flourish; a light attack out of it becomes a switch strike
  switchDur: 0.34, switchAt: 0.15, switchPosture: 1.5,
  // 喝药: a slow, interruptible drink; the charge is only spent when the gulp lands
  heal: { clip: 'heal', dur: 1.15, at: 0.58, amount: 45, charges: 3, walk: 1.7 },
  // 杀气 / 影子武装: the gauge fills from clean play and is burned to infuse the weapon
  sha: { max: 100, min: 25, drain: 9, dmg: 1.35, posture: 1.5, reach: 0.45, speed: 1.1, gainParry: 18, gainDodge: 20, gainExecute: 30, gainCounter: 12 },
  shadowDash: { clip: 'shadowdash', dur: 0.46, hit: 0.08, move: 0.24, dist: 6.5, dmg: 60, posture: 45, range: 2.8, arc: 2.6, stop: 0.12, sha: 0, kb: 4.0, shake: 1.2 },
  // a light attack right after a perfect dodge / parry is a counter
  counter: { window: 1.1, dmg: 1.6, posture: 1.7 },
};

/**
 * The three weapons. `light` is the combo chain, `heavy` the charged finisher, `branch` the moves that come out
 * when the heavy button is pressed *inside* a light chain (at its cancel point) instead of from a standstill.
 * t0..t1: active hit window (clip time), cancel: earliest time the next action may start, lunge: forward travel.
 * `hand`: which blade leaves a trail ('R' | 'L' | 'RL'). `sha`: 杀气 gained on hit.
 * `kb`: how far the blow shoves the target (m/s of knockback), `shake`: how hard the target's body jolts.
 */
export const WEAPONS = {
  jian: {
    id: 'jian', name: '长剑', note: '均衡 · 蓄力突进', trail: [0.5, 0.66, 1.0], speed: 1.0, reach: 0,
    guard: { chip: 0.2, parryPosture: 25, blockPosture: 5 },
    light: [
      { clip: 'light1', dmg: 10, posture: 7, t0: 0.13, t1: 0.27, dur: 0.55, cancel: 0.32, lunge: 0.9, range: 2.5, arc: 1.3, trail: [0.1, 0.32], stop: 0.04, sha: 5, hand: 'R', kb: 1.6, shake: 0.45 },
      { clip: 'light2', dmg: 10, posture: 7, t0: 0.12, t1: 0.26, dur: 0.5, cancel: 0.3, lunge: 0.8, range: 2.5, arc: 1.3, trail: [0.09, 0.3], stop: 0.04, sha: 5, hand: 'R', kb: 1.6, shake: 0.45 },
      { clip: 'light3', dmg: 17, posture: 13, t0: 0.18, t1: 0.36, dur: 0.68, cancel: 0.46, lunge: 1.1, range: 2.7, arc: 0.95, trail: [0.14, 0.4], stop: 0.065, sha: 8, hand: 'R', kb: 2.6, shake: 0.8 },
    ],
    // 派生: 一段突刺（远、窄、快），二段回身斩（宽、扫两侧），三段之后直接出蓄力终结技
    branch: [
      { clip: 'jianThrust', name: '突刺', dmg: 15, posture: 11, t0: 0.16, t1: 0.28, dur: 0.52, cancel: 0.36, lunge: 1.7, range: 3.2, arc: 0.5, trail: [0.12, 0.32], stop: 0.06, sha: 7, hand: 'R', kb: 2.8, shake: 0.7 },
      { clip: 'jianSpin', name: '回身斩', dmg: 18, posture: 14, t0: 0.16, t1: 0.3, dur: 0.62, cancel: 0.42, lunge: 0.7, range: 2.8, arc: 2.6, trail: [0.1, 0.34], stop: 0.07, sha: 8, hand: 'R', kb: 2.2, shake: 0.75 },
      { heavy: 0.6 },
    ],
    charge: { clip: 'charge', time: 1.0 },
    heavy: { clip: 'heavy', dmg: [28, 46], posture: [20, 34], t0: 0.05, t1: 0.24, dur: 0.85, cancel: 0.5, lunge: 2.4, range: 3.0, arc: 1.7, trail: [0.02, 0.3], stop: 0.1, sha: 10, hand: 'R', kb: 5.2, shake: 1.3 },
  },
  twin: {
    id: 'twin', name: '双刀', note: '迅捷 · 四连乱舞', trail: [0.42, 0.92, 0.8], speed: 1.3, reach: -0.2,
    guard: { chip: 0.3, parryPosture: 20, blockPosture: 4 },
    light: [
      { clip: 'twin1', dmg: 6, posture: 4, t0: 0.13, t1: 0.27, dur: 0.55, cancel: 0.3, lunge: 0.75, range: 2.3, arc: 1.3, trail: [0.1, 0.32], stop: 0.03, sha: 3, hand: 'R', kb: 0.9, shake: 0.3 },
      { clip: 'twin2', dmg: 6, posture: 4, t0: 0.13, t1: 0.27, dur: 0.55, cancel: 0.3, lunge: 0.75, range: 2.3, arc: 1.3, trail: [0.1, 0.32], stop: 0.03, sha: 3, hand: 'L', kb: 0.9, shake: 0.3 },
      { clip: 'twin3', dmg: 7, posture: 5, t0: 0.12, t1: 0.26, dur: 0.5, cancel: 0.28, lunge: 0.75, range: 2.3, arc: 1.3, trail: [0.09, 0.3], stop: 0.03, sha: 3, hand: 'R', kb: 0.9, shake: 0.35 },
      { clip: 'twin4', dmg: 13, posture: 10, t0: 0.18, t1: 0.36, dur: 0.68, cancel: 0.46, lunge: 1.0, range: 2.5, arc: 1.5, trail: [0.14, 0.4], stop: 0.06, sha: 6, hand: 'RL', kb: 1.8, shake: 0.6 },
    ],
    // 派生: 任意一段之后按重击，立刻出双刀十字斩（两次判定），不用蓄力
    branch: [{ heavy: 0.5, speed: 1.15 }, { heavy: 0.5, speed: 1.15 }, { heavy: 0.8, speed: 1.1 }, { heavy: 1.0, speed: 1.0 }],
    charge: { clip: 'twinCharge', time: 0.8 },
    // two cuts: right, then left
    heavy: { clip: 'twinHeavy', dmg: [15, 24], posture: [10, 17], hits: [{ t0: 0.05, t1: 0.15 }, { t0: 0.22, t1: 0.34 }], dur: 0.8, cancel: 0.52, lunge: 2.2, range: 2.5, arc: 2.2, trail: [0.02, 0.4], stop: 0.05, sha: 6, hand: 'RL', kb: 2.2, shake: 0.7 },
  },
  great: {
    id: 'great', name: '重刃', note: '沉重 · 破势', trail: [1.0, 0.6, 0.3], speed: 0.76, reach: 0.5,
    guard: { chip: 0.12, parryPosture: 32, blockPosture: 8 },
    light: [
      { clip: 'great1', dmg: 20, posture: 15, t0: 0.13, t1: 0.27, dur: 0.55, cancel: 0.4, lunge: 1.0, range: 2.9, arc: 1.5, trail: [0.1, 0.32], stop: 0.08, sha: 7, hand: 'R', kb: 3.4, shake: 0.9 },
      { clip: 'great2', dmg: 20, posture: 15, t0: 0.12, t1: 0.26, dur: 0.5, cancel: 0.38, lunge: 0.9, range: 2.9, arc: 1.5, trail: [0.09, 0.3], stop: 0.08, sha: 7, hand: 'R', kb: 3.4, shake: 0.9 },
      { clip: 'great3', dmg: 32, posture: 26, t0: 0.18, t1: 0.36, dur: 0.68, cancel: 0.52, lunge: 1.2, range: 3.1, arc: 1.1, trail: [0.14, 0.4], stop: 0.11, sha: 10, hand: 'R', kb: 5.0, shake: 1.3 },
    ],
    // 派生: 越往后蓄得越满的重劈（不经过蓄力姿势的等待，直接落刀）
    branch: [{ heavy: 0.3 }, { heavy: 0.6 }, { heavy: 1.0 }],
    charge: { clip: 'greatCharge', time: 1.3 },
    heavy: { clip: 'greatHeavy', dmg: [44, 78], posture: [34, 60], t0: 0.05, t1: 0.26, dur: 0.85, cancel: 0.62, lunge: 2.2, range: 3.3, arc: 1.9, trail: [0.02, 0.32], stop: 0.14, sha: 12, hand: 'R', kb: 7.5, shake: 1.7 },
  },
};
export const WEAPON_ORDER = ['jian', 'twin', 'great'];

export const BOSS = {
  hp: 800, posture: 150, radius: 0.62,
  // plain hits erode the posture less than parries, counters and shadow-infused blows; the boss cannot be stun-locked.
  // A heavy blow (finisher, branch strike, counter) still forces a flinch once most of the cooldown has run out.
  hitPosture: 0.45, flinchCd: 3.4, heavyFlinch: 1.9,
  walk: 1.5, run: 3.1, turn: 2.6, keep: 3.0, phase2At: 0.5, phase2Speed: 1.14,
  // posture bleeds off quickly once the pressure stops, so it has to be earned in one exchange
  postureDecay: 7, postureDelay: 1.8,
  // after an execution the boss tears free: for a while its posture barely moves and nothing makes it flinch
  armorTime: 6, armorMul: 0.35,
  // the boss keeps the pressure on: the pause between attacks, and the chance that one attack chains into the next
  cool: [0.3, 0.8], coolP2: 0.6, chain: 0.38, chainP2: 0.65,
  // each hit: active window, reach from the boss centre, arc (radians, full width); radial = all around
  attacks: {
    smash: { clip: 'smash', dmg: 22, hits: [{ t0: 0.64, t1: 0.8, range: 3.9, arc: 0.6 }], lunge: 1.3, track: 0.5, ik: 1, heavy: true, sound: 'heavy' },
    sweep: { clip: 'sweep', dmg: 18, hits: [{ t0: 0.5, t1: 0.72, range: 3.7, arc: 1.6 }, { t0: 1.0, t1: 1.2, range: 3.7, arc: 1.6 }], lunge: 1.6, track: 0.42, ik: 1, sound: 'sweep' },
    thrust: { clip: 'thrust', dmg: 20, hits: [{ t0: 0.64, t1: 0.8, range: 4.7, arc: 0.4 }], lunge: 2.6, track: 0.56, ik: 1, sound: 'thrust' },
    grab: { clip: 'grab', dmg: 35, hits: [{ t0: 0.9, t1: 1.06, range: 2.5, arc: 0.9 }], lunge: 1.5, track: 0.78, ik: 0, unblockable: true, sound: 'grab' },
    leap: { clip: 'leap', dmg: 30, hits: [{ t0: 1.0, t1: 1.14, range: 4.3, arc: 6.3, radial: true }], lunge: 0, track: 0.4, ik: 1, heavy: true, air: [0.45, 1.0], height: 2.3, sound: 'leap', land: 1.03 },
    spin: { clip: 'spin', dmg: 25, hits: [{ t0: 0.52, t1: 1.14, range: 3.9, arc: 6.3, radial: true }], lunge: 1.8, track: 0.4, ik: 0, heavy: true, spin: [0.5, 1.15, 1], sound: 'spin' },
  },
};

export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const lerp = (a, b, t) => a + (b - a) * t;
export const sstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
/** Signed shortest difference a - b, wrapped to [-PI, PI]. */
export function angDiff(a, b) { let d = (a - b) % (Math.PI * 2); if (d > Math.PI) d -= Math.PI * 2; else if (d < -Math.PI) d += Math.PI * 2; return d; }
/** Turn `yaw` towards `target` by at most `maxStep` radians. */
export function turnTo(yaw, target, maxStep) { const d = angDiff(target, yaw); return yaw + clamp(d, -maxStep, maxStep); }
export const yawTo = (ax, az, bx, bz) => Math.atan2(bx - ax, bz - az);

/** Is the circle (tx, tz, tr) inside the attack cone of an attacker at (ax, az) facing `yaw`? */
export function inArc(ax, az, yaw, tx, tz, tr, range, arc) {
  const dx = tx - ax, dz = tz - az, d = Math.hypot(dx, dz);
  if (d > range + tr) return false;
  if (arc >= 3.1 || d < 0.001) return true;
  const a = Math.abs(angDiff(Math.atan2(dx, dz), yaw));
  const slack = Math.asin(Math.min(1, tr / Math.max(d, tr)));       // the target's own angular size
  return a <= arc * 0.5 + slack;
}
