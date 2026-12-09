// Dynamic music for 夜雨荒寺 — an original pentatonic score played by a look-ahead scheduler (never a looped
// buffer), so every level change is heard within a fraction of a beat.
//   level 0  title / roaming   : low drone, sparse guqin-like plucks, a distant temple bell
//   level 1  boss phase 1      : war drums + low ostinato + a short motif, ~100 bpm
//   level 2  boss phase 2      : ~126 bpm, heavier drums, a dissonant urgent layer, more low end
//   level 3  finisher          : the music cuts out and one huge accent lands (the game returns to 2 itself)
// 羽调式 on A (A C D E G) — the same root the ambience drones already sit on.
// All pitches are semitones above A1 (55 Hz): 12 = A2, 24 = A3, 36 = A4.

const STEP0 = 0.55;                       // roaming grid (s)
const S1 = 60 / 100 / 4;                  // a sixteenth at 100 bpm
const S2 = 60 / 126 / 4;                  // a sixteenth at 126 bpm
const note = (semi) => 55 * Math.pow(2, semi / 12);

// ---- level 0: sparse figures over 8 steps (step, semitone, velocity)
const FIG0 = [
  [[0, 24, 0.18], [3, 31, 0.13], [6, 29, 0.12]],
  [[1, 27, 0.14], [4, 24, 0.16], [6, 22, 0.12]],
  [[0, 36, 0.12], [2, 34, 0.12], [5, 31, 0.14]],
  [[0, 24, 0.17], [2, 27, 0.12], [4, 31, 0.13], [7, 29, 0.11]],
  [[2, 22, 0.14], [4, 24, 0.16]],
  [[0, 29, 0.15], [3, 27, 0.12], [6, 24, 0.15]],
];

// ---- level 1 / 2 drums (sixteenths)
const DRUM1_BIG = [1, 0, 0, 0, 0, 0, 0.6, 0, 1, 0, 0, 0.5, 0, 0, 0.7, 0];
const DRUM1_SMALL = [0, 0, 0.8, 0, 0.8, 0, 0, 0.6, 0, 0, 0.8, 0, 0.8, 0, 0.6, 0.8];
const DRUM2_BIG = [1, 0, 0, 0.7, 0, 0, 0.8, 0, 1, 0, 0.7, 0, 0, 0.8, 0, 0.6];
const DRUM2_SMALL = [0, 0.8, 0.6, 0, 0.8, 0, 0, 0.6, 0, 0.8, 0, 0.6, 0.8, 0, 0.7, 0.9];
// ---- low ostinatos
const OST1 = [0, 0, 0, 3, 0, 0, 5, 3];                                     // eighths: A A A C A A D C
const OST2 = [0, 0, 12, 0, 0, 3, 0, 0, 0, 0, 12, 0, 5, 3, 0, 12];          // sixteenths, with octave jumps
// ---- the motif: four bars, { step: [semitone, velocity] }
const MOTIF1 = [
  { 0: [24, 0.2], 4: [31, 0.17], 8: [29, 0.17], 12: [27, 0.16] },            // A3 E4 D4 C4
  { 0: [24, 0.2], 4: [22, 0.16], 8: [24, 0.18], 14: [27, 0.14] },            // A3 G3 A3 C4
  { 0: [31, 0.2], 4: [34, 0.17], 8: [36, 0.18], 12: [34, 0.15] },            // E4 G4 A4 G4
  { 0: [31, 0.18], 4: [29, 0.16], 8: [27, 0.17], 12: [24, 0.19], 14: [22, 0.14] },
];
const MOTIF2 = [
  { 0: [36, 0.2], 2: [34, 0.13], 4: [43, 0.17], 8: [41, 0.17], 12: [39, 0.16] },
  { 0: [36, 0.2], 4: [34, 0.16], 6: [36, 0.13], 8: [43, 0.18], 14: [39, 0.14] },
  { 0: [43, 0.2], 4: [46, 0.17], 8: [48, 0.18], 10: [46, 0.12], 12: [43, 0.15] },
  { 0: [41, 0.18], 4: [39, 0.16], 8: [36, 0.17], 12: [34, 0.18], 14: [36, 0.14] },
];

function hold(param, t) {
  if (param.cancelAndHoldAtTime) param.cancelAndHoldAtTime(t);
  else { const v = param.value; param.cancelScheduledValues(t); param.setValueAtTime(v, t); }
}

export class Music {
  constructor(audio) {
    this.a = audio; this.level = 0; this.stepI = 0; this.nextT = 0; this.look = 0.3; this.fig = null; this.built = false;
  }

  /** Build the buses; called from GameAudio.start(). */
  build() {
    const c = this.a.ctx;
    this.bus = c.createGain(); this.bus.gain.value = 0.9;        // the score
    this.hit = c.createGain(); this.hit.gain.value = 0.9;        // accents (bypass the level gate)
    this.gate = c.createGain(); this.gate.gain.value = 1;        // closed for a moment on every level change
    this.duckG = c.createGain(); this.duckG.gain.value = 1;      // duck()
    this.send = c.createGain(); this.send.gain.value = 0.2;
    this.bus.connect(this.gate); this.gate.connect(this.duckG); this.hit.connect(this.duckG);
    this.duckG.connect(this.a.master); this.duckG.connect(this.send); this.send.connect(this.a.rev);
    // the drone: A1 + A2 + E3 with a slow swell
    this.droneG = c.createGain(); this.droneG.gain.value = 0.16;
    const wob = c.createGain(); wob.gain.value = 1;
    const l = c.createOscillator(), lg = c.createGain(); l.frequency.value = 0.07; lg.gain.value = 0.22;
    l.connect(lg); lg.connect(wob.gain); l.start();
    for (const [f, g] of [[55, 0.5], [110.3, 0.28], [164.8, 0.1]]) {
      const o = c.createOscillator(), gg = c.createGain(); o.type = 'sine'; o.frequency.value = f; gg.gain.value = g;
      o.connect(gg); gg.connect(wob); o.start();
    }
    wob.connect(this.droneG); this.droneG.connect(this.bus);
    this.nextT = c.currentTime + 0.1;
    this.built = true;
  }

  // ------------------------------------------------------------------ instruments (absolute times)
  _pluck(t, f, vel = 0.2, dur = 1.6, bright = 1, dest = this.bus) {
    const c = this.a.ctx, o = c.createOscillator(), o2 = c.createOscillator(), lp = c.createBiquadFilter(), g = c.createGain(), g2 = c.createGain();
    o.type = 'triangle'; o2.type = 'sine';
    o.frequency.setValueAtTime(f * 1.02, t); o.frequency.exponentialRampToValueAtTime(f, t + 0.06);   // the guqin slide into the note
    o2.frequency.setValueAtTime(f * 2.005, t); g2.gain.value = 0.35;
    lp.type = 'lowpass'; lp.Q.value = 2;
    lp.frequency.setValueAtTime(Math.min(9000, f * 9 * bright), t); lp.frequency.exponentialRampToValueAtTime(Math.max(300, f * 1.6), t + dur * 0.6);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vel, t + 0.004);
    g.gain.exponentialRampToValueAtTime(vel * 0.3, t + 0.12); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(lp); o2.connect(g2); g2.connect(lp); lp.connect(g); g.connect(dest);
    o.start(t); o2.start(t); o.stop(t + dur + 0.05); o2.stop(t + dur + 0.05);
    this.a._n(t, 0.02, vel * 0.6, 'bandpass', Math.min(8000, f * 3), 0, 3, 0.002, dest, this.a.noise);   // the nail on the string
  }
  _drum(t, vel = 0.5, pitch = 1, dur = 0.5, dest = this.bus) {
    const c = this.a.ctx, o = c.createOscillator(), g = c.createGain();
    o.type = 'sine'; o.frequency.setValueAtTime(115 * pitch, t); o.frequency.exponentialRampToValueAtTime(42 * pitch, t + 0.16);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vel, t + 0.005); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(dest); o.start(t); o.stop(t + dur + 0.05);
    this.a._n(t, 0.09, vel * 0.55, 'lowpass', 600 * pitch, 120, 0.7, 0.003, dest, this.a.brown);
    this.a._n(t, 0.03, vel * 0.3, 'bandpass', 1800, 0, 1.5, 0.002, dest, this.a.noise);       // the stick
  }
  _rim(t, vel = 0.14, dest = this.bus) { this.a._metal(t, [1750, 2900, 4300], 0.07, vel, dest); }
  _sub(t, vel = 0.3, dest = this.bus) {
    const c = this.a.ctx, o = c.createOscillator(), g = c.createGain();
    o.type = 'sine'; o.frequency.setValueAtTime(58, t); o.frequency.exponentialRampToValueAtTime(38, t + 0.3);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vel, t + 0.008); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.4);
    o.connect(g); g.connect(dest); o.start(t); o.stop(t + 0.45);
  }
  _bass(t, f, dur = 0.26, vel = 0.26, dest = this.bus) {
    const c = this.a.ctx, o = c.createOscillator(), o2 = c.createOscillator(), lp = c.createBiquadFilter(), g = c.createGain();
    o.type = 'sawtooth'; o2.type = 'sine'; o.frequency.setValueAtTime(f, t); o2.frequency.setValueAtTime(f, t);
    lp.type = 'lowpass'; lp.Q.value = 3; lp.frequency.setValueAtTime(f * 6, t); lp.frequency.exponentialRampToValueAtTime(f * 2, t + dur);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vel, t + 0.008); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(lp); o2.connect(lp); lp.connect(g); g.connect(dest);
    o.start(t); o2.start(t); o.stop(t + dur + 0.05); o2.stop(t + dur + 0.05);
  }
  /** The urgent, dissonant layer: a minor-second + tritone cluster swelling in. */
  _stab(t, vel = 0.1, dur = 0.6, dest = this.bus) {
    const c = this.a.ctx, g = c.createGain(), bp = c.createBiquadFilter();
    bp.type = 'bandpass'; bp.Q.value = 1.2; bp.frequency.setValueAtTime(700, t); bp.frequency.exponentialRampToValueAtTime(2600, t + dur * 0.5);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vel, t + dur * 0.45); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    for (const f of [440, 466.2, 622.3]) { const o = c.createOscillator(); o.type = 'sawtooth'; o.frequency.setValueAtTime(f, t); o.connect(bp); o.start(t); o.stop(t + dur + 0.05); }
    bp.connect(g); g.connect(dest);
  }
  /** A low tritone swell (E♭ against the A root) under a whole bar. */
  _cluster(t, vel = 0.1, dur = 2.4, dest = this.bus) {
    const c = this.a.ctx, g = c.createGain(), lp = c.createBiquadFilter();
    lp.type = 'lowpass'; lp.frequency.setValueAtTime(300, t); lp.frequency.linearRampToValueAtTime(900, t + dur * 0.5); lp.frequency.linearRampToValueAtTime(260, t + dur);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vel, t + dur * 0.5); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    for (const f of [77.8, 78.4, 110]) { const o = c.createOscillator(); o.type = 'sawtooth'; o.frequency.setValueAtTime(f, t); o.connect(lp); o.start(t); o.stop(t + dur + 0.05); }
    lp.connect(g); g.connect(dest);
  }
  _bell(t, vel = 0.1, dest = this.bus) {
    for (const [f, d, p] of [[98, 5.0, 1], [196.6, 4.0, 0.45], [262, 3.0, 0.3], [331, 2.2, 0.2], [494, 1.5, 0.12]]) this.a._o(t, f, d, vel * p, 'sine', 0, 0.004, dest);
    this.a._n(t, 0.05, vel * 0.8, 'bandpass', 900, 0, 1, 0.004, dest, this.a.noise);
  }

  // ------------------------------------------------------------------ the score
  stepDur() { return this.level === 2 ? S2 : this.level === 1 ? S1 : STEP0; }

  _step0(i, t) {
    const s = i % 8, bar = Math.floor(i / 8);
    if (s === 0) {
      this.fig = null;
      const r = Math.random();
      if (bar % 4 === 3) this._bell(t + 0.05, 0.07);                              // a distant temple bell every ~17 s
      if (r < 0.6) this.fig = FIG0[(bar * 5 + Math.floor(Math.random() * FIG0.length)) % FIG0.length];
      else if (r < 0.8) this._pluck(t, note(12), 0.16, 2.4, 0.7);                 // a lone low A
    }
    if (this.fig) for (const [st, semi, v] of this.fig) if (st === s) this._pluck(t, note(semi), v, 2.2, 0.8);
  }
  _step1(i, t) {
    const s = i % 16, bar = Math.floor(i / 16);
    if (DRUM1_BIG[s]) this._drum(t, 0.5 * DRUM1_BIG[s], 1, 0.5);
    if (DRUM1_SMALL[s]) this._drum(t, 0.22 * DRUM1_SMALL[s], 1.5, 0.25);
    if (s === 4 || s === 12) this._rim(t, 0.14);
    if (s % 2 === 0) this._bass(t, note(OST1[(s / 2) % 8]), 0.26, 0.26);
    const m = MOTIF1[bar % 4][s]; if (m) this._pluck(t, note(m[0]), m[1], 0.9, 1.3);
    if (s === 0 && bar % 8 === 0) this._bell(t, 0.09);
  }
  _step2(i, t) {
    const s = i % 16, bar = Math.floor(i / 16), c4 = bar % 4;
    if (DRUM2_BIG[s]) this._drum(t, 0.62 * DRUM2_BIG[s], 0.9, 0.6);
    if (DRUM2_SMALL[s]) this._drum(t, 0.24 * DRUM2_SMALL[s], 1.5, 0.22);
    if (s % 4 === 2) this._rim(t, 0.16);
    if (s === 0 || s === 8) this._sub(t, 0.32);
    this._bass(t, note(OST2[s]), 0.13, 0.26);
    if (s === 0 && c4 === 1) this._stab(t, 0.11, 0.9);
    if (s === 8 && c4 === 3) this._stab(t, 0.09, 0.5);
    if (s === 0 && c4 === 2) this._cluster(t, 0.1, 2.4);
    const m = MOTIF2[c4][s]; if (m) this._pluck(t, note(m[0]), m[1], 0.8, 1.5);
    if (s === 0 && bar % 4 === 0) this._bell(t, 0.11);
  }
  /** Level 3: the score is gone; one enormous accent lands. */
  _finale(t) {
    const d = this.hit;
    this._drum(t, 1.0, 0.7, 1.4, d);
    this._sub(t, 0.5, d);
    this._bell(t, 0.22, d);
    this._pluck(t, note(24), 0.25, 3.0, 1.5, d);
    this._pluck(t + 0.02, note(31), 0.2, 3.0, 1.5, d);
    this._pluck(t + 0.04, note(36), 0.18, 3.0, 1.5, d);
    this.a._n(t, 2.2, 0.25, 'bandpass', 2400, 700, 0.6, 0.005, d, this.a.noise);
  }

  // ------------------------------------------------------------------ control
  setLevel(level) {
    if (!this.built || level === this.level) return;
    const now = this.a.ctx.currentTime, g = this.gate.gain;
    hold(g, now);
    g.setTargetAtTime(0, now, 0.025);          // cut whatever was already scheduled
    g.setTargetAtTime(1, now + 0.1, 0.03);    // and let the new level in
    this.level = level; this.stepI = 0; this.fig = null; this.nextT = now + 0.13;
    this.droneG.gain.setTargetAtTime(level === 0 ? 0.16 : level === 3 ? 0 : level === 2 ? 0.12 : 0.09, now, 0.4);
    if (level === 3) this._finale(now + 0.13);
  }
  duck(amount = 0.5, dur = 1.5) {
    if (!this.built) return;
    const now = this.a.ctx.currentTime, g = this.duckG.gain;
    const a = Math.min(0.95, Math.max(0, amount)), d = Math.max(0.1, dur);
    hold(g, now);
    g.setTargetAtTime(1 - a, now, 0.04);
    g.setTargetAtTime(1, now + d * 0.4, d * 0.2);
  }
  /** A one-off musical hit on top of the current level. */
  accent(k = 1) {
    if (!this.built) return;
    const t = this.a.ctx.currentTime + 0.02, v = Math.min(1, Math.max(0.2, k)), d = this.hit;
    this._drum(t, 0.45 + 0.35 * v, 0.85, 0.7, d);
    this._rim(t, 0.12 + 0.1 * v, d);
    this._pluck(t, note(24), 0.12 + 0.08 * v, 1.4, 1.2, d);
    this._pluck(t + 0.03, note(31), 0.09 + 0.06 * v, 1.2, 1.2, d);
    if (v > 0.6) this._bell(t, 0.07 + 0.06 * v, d);
  }

  /** Look-ahead scheduler: called once per game tick. */
  tick() {
    if (!this.built || this.level === 3) return;
    const now = this.a.ctx.currentTime;
    if (this.nextT < now - 0.05) this.nextT = now + 0.03;        // stalled (tab hidden, long frame): resync, never burst
    let guard = 0;
    while (this.nextT < now + this.look && guard++ < 24) {
      if (this.level === 0) this._step0(this.stepI, this.nextT);
      else if (this.level === 1) this._step1(this.stepI, this.nextT);
      else if (this.level === 2) this._step2(this.stepI, this.nextT);
      this.stepI++; this.nextT += this.stepDur();
    }
  }
}
