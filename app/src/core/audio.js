// Procedural audio (Web Audio, no samples): rain / wind / fire beds, weapon and impact one-shots, a look-ahead
// music scheduler (music.js) and an offline renderer that replays a logged session into a WAV.
// Every one-shot is scheduled at ctx.currentTime + when, so the same synthesis code serves live play and
// renderOffline() — there is no separate "offline" path for the sounds themselves.
import { Music } from './music.js';

// Every public one-shot plus the mix controls: each call is pushed to this.log when a log array is set.
const LOGGED = [
  'swing', 'charge', 'chargeReady', 'dodge', 'execute', 'step', 'tick', 'hit', 'hurt', 'block', 'parry', 'perfect', 'sheath',
  'gourd', 'heal', 'shadow', 'stagger', 'warn', 'windup', 'leap', 'slam', 'stab', 'rip', 'crackle', 'bell', 'drum', 'rim',
  'roar', 'defeat', 'victory',
  'ultCharge', 'ultReady', 'ultBurst', 'grabStart', 'grabHit', 'grabThrow', 'airLeap', 'airDive', 'wave', 'phase2', 'finisher',
  'debris', 'groundCrack', 'fireWhoosh', 'distort', 'slowIn', 'slowOut', 'blockBreak', 'land', 'ember', 'pillarWarn', 'pillarLand',
  'setMusic', 'setPaused', 'duck', 'accent',
];

/**
 * Soft clipper: linear (slope LIN) up to |x| = 1, then tanh into a hard ceiling of 0.97.
 * LIN = 0.73 cancels the limiter compressor's make-up gain, so quiet material (rain, drones) keeps the level
 * it had before the limiter was added and only the biggest moments are shaped. The curve spans ±4 (fed
 * through a 0.25 gain).
 */
const CLIP_LIN = 0.73, CLIP_CEIL = 0.97;
function softClipCurve() {
  const n = 8193, c = new Float32Array(n), K = 1, C = CLIP_CEIL - CLIP_LIN * K;
  for (let i = 0; i < n; i++) {
    const x = ((i / (n - 1)) * 2 - 1) * 4, a = Math.abs(x);
    const y = a <= K ? CLIP_LIN * a : CLIP_LIN * K + C * Math.tanh((a - K) * CLIP_LIN / C);
    c[i] = x < 0 ? -y : y;
  }
  return c;
}

/** 16-bit PCM WAV from channel data. Returns the bytes plus the peak / RMS of what was written. */
function encodeWav(chs, sr, fade = 0.02) {
  const n = chs[0].length, nc = chs.length, bytes = n * nc * 2;
  const out = new Uint8Array(44 + bytes), dv = new DataView(out.buffer);
  const str = (o, s) => { for (let i = 0; i < s.length; i++) out[o + i] = s.charCodeAt(i); };
  str(0, 'RIFF'); dv.setUint32(4, 36 + bytes, true); str(8, 'WAVE'); str(12, 'fmt ');
  dv.setUint32(16, 16, true); dv.setUint16(20, 1, true); dv.setUint16(22, nc, true); dv.setUint32(24, sr, true);
  dv.setUint32(28, sr * nc * 2, true); dv.setUint16(32, nc * 2, true); dv.setUint16(34, 16, true);
  str(36, 'data'); dv.setUint32(40, bytes, true);
  const fn = Math.min(n, Math.floor(fade * sr));
  let o = 44, peak = 0, sum = 0, hot = 0;
  for (let i = 0; i < n; i++) {
    const k = i >= n - fn ? (n - i) / fn : 1;
    for (let ch = 0; ch < nc; ch++) {
      const v = chs[ch][i] * k, a = Math.abs(v);
      if (a > peak) peak = a;
      if (a > 0.9) hot++;
      sum += v * v;
      dv.setInt16(o, Math.round(Math.max(-1, Math.min(1, v)) * 32767), true); o += 2;
    }
  }
  return { wav: out, peak, rms: Math.sqrt(sum / (n * nc)), hot: hot / (n * nc) };
}

export class GameAudio {
  /** opts.ctx: an existing BaseAudioContext (e.g. an OfflineAudioContext) to build into. */
  constructor(level, opts = {}) {
    this.level = level; this.ctx = opts.ctx || null; this.ready = false; this.vol = 0.85;
    this.offline = false; this._built = false;
    this.music = 0; this.beatT = 0; this.beat = 0; this.crackT = 0; this.fireNear = 0; this.t = 0;
    this.clock = 0;              // the game sets this to its own time (s) every tick
    this.log = null;             // when an array: every public one-shot / mix call pushes { t, m, a }
    this.heat = 0;               // how loud the moment is; the beds duck under it
    this._bedDuck = 1;
    this.mus = new Music(this);
    for (const m of LOGGED) {
      const f = this[m];
      if (typeof f !== 'function') continue;
      this[m] = (...a) => { if (this.log) this.log.push({ t: this.clock, m, a }); return f.apply(this, a); };
    }
  }

  /** Create / resume the context (must be called from a key or click handler, unless a ctx was injected). */
  start() {
    if (this._built) { if (this.ctx && !this.offline && this.ctx.state === 'suspended') this.ctx.resume(); return; }
    let ctx = this.ctx;
    if (!ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      try { ctx = new AC(); } catch (e) { return; }
      this.ctx = ctx;
    }
    this.offline = typeof OfflineAudioContext !== 'undefined' && ctx instanceof OfflineAudioContext;
    this.build();
    this._built = true; this.ready = true;
  }

  build() {
    const ctx = this.ctx;
    this.master = ctx.createGain(); this.master.gain.value = this.vol;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -16; comp.ratio.value = 5; comp.attack.value = 0.004; comp.release.value = 0.22;
    // limiter: a fast compressor into a soft clipper with a hard ceiling of 0.97 — the biggest moments cannot clip
    const lim = ctx.createDynamicsCompressor();
    lim.threshold.value = -7; lim.knee.value = 6; lim.ratio.value = 14; lim.attack.value = 0.002; lim.release.value = 0.12;
    this.sil = ctx.createGain(); this.sil.gain.value = 1;                 // the finisher's beat of silence
    const pre = ctx.createGain(); pre.gain.value = 0.25;
    const shaper = ctx.createWaveShaper(); shaper.curve = softClipCurve(); shaper.oversample = 'none';
    this.master.connect(comp); comp.connect(this.sil); this.sil.connect(lim); lim.connect(pre); pre.connect(shaper); shaper.connect(ctx.destination);
    // a small feedback-delay "courtyard" reverb send
    this.rev = ctx.createGain(); this.rev.gain.value = 0.2;
    const d1 = ctx.createDelay(0.5), d2 = ctx.createDelay(0.5), fb = ctx.createGain(), lp = ctx.createBiquadFilter();
    d1.delayTime.value = 0.113; d2.delayTime.value = 0.171; fb.gain.value = 0.42; lp.type = 'lowpass'; lp.frequency.value = 2200;
    this.rev.connect(d1); d1.connect(d2); d2.connect(lp); lp.connect(fb); fb.connect(d1); d1.connect(this.master); d2.connect(this.master);
    this.sfx = ctx.createGain(); this.sfx.connect(this.master); this.sfx.connect(this.rev);
    this.bedBus = ctx.createGain(); this.bedBus.gain.value = 1; this.bedBus.connect(this.master);
    this.noise = this.makeNoise(2.0, false); this.brown = this.makeNoise(3.0, true);
    this.startBeds();
    this.mus.build();
  }

  makeNoise(seconds, brown) {
    const c = this.ctx, n = Math.floor(c.sampleRate * seconds), buf = c.createBuffer(1, n, c.sampleRate), d = buf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < n; i++) {
      const w = Math.random() * 2 - 1;
      if (brown) { last = (last + 0.02 * w) / 1.02; d[i] = last * 3.5; } else d[i] = w;
    }
    return buf;
  }
  loop(buf, type, freq, q, gain) {
    const c = this.ctx, s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain();
    s.buffer = buf; s.loop = true; f.type = type; f.frequency.value = freq; f.Q.value = q; g.gain.value = gain;
    s.connect(f); f.connect(g); g.connect(this.bedBus);
    s.start(c.currentTime, Math.random() * buf.duration);
    return { f, g };
  }
  startBeds() {
    const c = this.ctx;
    this.rain = this.loop(this.noise, 'highpass', 2600, 0.4, 0.05);
    this.rain2 = this.loop(this.noise, 'bandpass', 950, 0.6, 0.04);
    this.wind = this.loop(this.brown, 'bandpass', 380, 0.9, 0.13);
    this.fireBed = this.loop(this.brown, 'lowpass', 420, 0.5, 0);
    const dg = c.createGain(); dg.gain.value = 0.03; dg.connect(this.bedBus);
    for (const f of [55, 82.4, 110.3]) { const o = c.createOscillator(); o.type = 'sine'; o.frequency.value = f; o.connect(dg); o.start(); }
  }

  // ------------------------------------------------------------------ building blocks
  env(g, t, attack, peak, decay) {
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + attack + decay);
  }
  /** Oscillator voice at an absolute time. */
  _o(t, freq, dur, peak, type = 'sine', slideTo = 0, attack = 0.004, dest = this.sfx) {
    const c = this.ctx, o = c.createOscillator(), g = c.createGain();
    o.type = type; o.frequency.setValueAtTime(freq, t);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + attack + dur);
    this.env(g, t, attack, peak, dur);
    o.connect(g); g.connect(dest); o.start(t); o.stop(t + attack + dur + 0.06);
  }
  /** Filtered-noise voice at an absolute time. */
  _n(t, dur, peak, type, f0, f1 = 0, q = 1, attack = 0.005, dest = this.sfx, buf = this.noise) {
    const c = this.ctx, s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain();
    s.buffer = buf; f.type = type; f.Q.value = q; f.frequency.setValueAtTime(f0, t);
    if (f1) f.frequency.exponentialRampToValueAtTime(f1, t + attack + dur);
    this.env(g, t, attack, peak, dur);
    s.connect(f); f.connect(g); g.connect(dest);
    if (attack + dur + 0.2 > buf.duration) s.loop = true;
    s.start(t, Math.random() * Math.max(0.05, buf.duration - dur - 0.1)); s.stop(t + attack + dur + 0.06);
  }
  /** Inharmonic partials: struck metal. */
  _metal(t, partials, dur, peak, dest = this.sfx) {
    partials.forEach((f, i) => this._o(t, f * (1 + (Math.random() - 0.5) * 0.012), Math.max(0.03, dur * (1 - i * 0.11)), peak / (1 + i * 0.6), 'sine', 0, 0.004, dest));
  }
  /** Two sawtooths through a moving band-pass with a rasp LFO: a throat. */
  _growl(t, dur, peak, f0, f1, ff0, ff1, q = 1.6, att = 0.12, lfo = 27, dest = this.sfx) {
    const c = this.ctx, o = c.createOscillator(), o2 = c.createOscillator(), f = c.createBiquadFilter(), g = c.createGain(), l = c.createOscillator(), lg = c.createGain();
    o.type = 'sawtooth'; o2.type = 'sawtooth';
    o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f1, t + dur);
    o2.frequency.setValueAtTime(f0 * 1.5, t); o2.frequency.exponentialRampToValueAtTime(f1 * 1.5, t + dur);
    f.type = 'bandpass'; f.Q.value = q; f.frequency.setValueAtTime(ff0, t); f.frequency.linearRampToValueAtTime(ff1, t + dur);
    l.frequency.value = lfo; lg.gain.value = peak * 0.35; l.connect(lg); lg.connect(g.gain);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(peak, t + att); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(f); o2.connect(f); f.connect(g); g.connect(dest);
    for (const n of [o, o2, l]) { n.start(t); n.stop(t + dur + 0.05); }
  }
  /** The small per-call toolkit every one-shot below is written with. */
  _kit(when = 0, dest = this.sfx) {
    const t = this.ctx.currentTime + Math.max(0, when || 0);
    return {
      t,
      O: (dl, f, dur, peak, type = 'sine', slide = 0, att = 0.004) => this._o(t + dl, f, dur, peak, type, slide, att, dest),
      N: (dl, dur, peak, type, f0, f1 = 0, q = 1, att = 0.005, buf = this.noise) => this._n(t + dl, dur, peak, type, f0, f1, q, att, dest, buf),
      M: (dl, parts, dur, peak) => this._metal(t + dl, parts, dur, peak, dest),
    };
  }
  /** Mark the moment as loud, so the beds duck under it. */
  _bump(k) { this.heat = Math.min(1, this.heat + k); }

  tone(freq, dur, peak, type = 'sine', dest = this.sfx, when = 0, slideTo = 0) {
    if (!this.ready) return;
    this._o(this.ctx.currentTime + when, freq, dur, peak, type, slideTo, 0.004, dest);
  }
  burst(dur, peak, type, f0, f1 = 0, q = 1, when = 0, dest = this.sfx, buf = this.noise) {
    if (!this.ready) return;
    this._n(this.ctx.currentTime + when, dur, peak, type, f0, f1, q, 0.005, dest, buf);
  }
  metal(partials, dur, peak, when = 0, dest = this.sfx) {
    if (!this.ready) return;
    this._metal(this.ctx.currentTime + when, partials, dur, peak, dest);
  }

  // ------------------------------------------------------------------ one-shots: movement
  /** kind: 'jian' | 'twin' | 'great' | 'boss' (a boolean still works: true = great, false = jian). */
  swing(kind, when = 0) {
    if (!this.ready) return;
    const k = typeof kind === 'string' ? kind : (kind ? 'great' : 'jian');
    const { O, N, M } = this._kit(when);
    if (k === 'twin') {                       // two very short overlapping cuts, brighter
      N(0, 0.055, 0.22, 'bandpass', 2400, 6800, 2.6);
      N(0.038, 0.06, 0.24, 'bandpass', 3000, 8200, 2.6);
      N(0, 0.05, 0.1, 'highpass', 6000, 0, 0.7);
      O(0.02, 5200, 0.05, 0.03, 'triangle', 7600);
    } else if (k === 'great') {               // low heavy whoosh with sub-body and a longer tail
      N(0, 0.42, 0.36, 'bandpass', 240, 1150, 1.1);
      N(0, 0.5, 0.3, 'lowpass', 320, 110, 0.6, 0.02, this.brown);
      O(0, 68, 0.42, 0.3, 'sine', 36);
      N(0.12, 0.55, 0.1, 'bandpass', 520, 190, 0.8, 0.05);
    } else if (k === 'boss') {                // deep glaive whoosh with a metallic ring
      N(0, 0.5, 0.3, 'bandpass', 170, 900, 1.3);
      N(0, 0.4, 0.22, 'lowpass', 260, 90, 0.7, 0.03, this.brown);
      O(0, 96, 0.45, 0.26, 'sine', 44);
      M(0.07, [523, 891, 1463, 2110], 0.7, 0.06);
    } else {                                  // jian: thin, high, fast airy "shh" with a rising pitch
      N(0, 0.15, 0.22, 'bandpass', 1500, 5400, 2.2);
      N(0, 0.09, 0.1, 'highpass', 5200, 0, 0.7);
      O(0, 2600, 0.12, 0.035, 'sine', 4800);
    }
  }
  charge() { this.burst(0.9, 0.07, 'bandpass', 300, 1400, 2); }
  chargeReady() { this.tone(1560, 0.35, 0.07); this.tone(2340, 0.25, 0.04); }
  dodge() { this.burst(0.22, 0.16, 'lowpass', 1800, 300, 0.7); }
  execute() { this.burst(0.4, 0.2, 'bandpass', 400, 2400, 1.5); }
  step(k) { this.burst(0.07, 0.05 + 0.05 * Math.min(1, k), 'bandpass', 500 + Math.random() * 500, 0, 1.2); this.burst(0.05, 0.03, 'highpass', 3500); }
  tick() { this.tone(880, 0.05, 0.05); }
  /** The player landing from an aerial move, k = impact strength 0..1. */
  land(k, when = 0) {
    if (!this.ready) return;
    const kk = Math.min(1, Math.max(0, k || 0)), { O, N } = this._kit(when);
    O(0, 95 - 25 * kk, 0.22, 0.3 + 0.4 * kk, 'sine', 40);
    N(0, 0.14, 0.2 + 0.3 * kk, 'lowpass', 700 + 500 * kk, 160, 0.7, 0.004);
    N(0, 0.08, 0.12 + 0.1 * kk, 'bandpass', 1400, 600, 1.0, 0.003);      // the wet stone
    N(0.02, 0.2, 0.08 * kk, 'highpass', 3500, 0, 0.7, 0.01);
    if (kk > 0.5) this._debris(0.3, when + 0.05);
    this._bump(0.25 + 0.3 * kk);
  }

  // ------------------------------------------------------------------ one-shots: contact
  hit(heavy) {
    this.tone(heavy ? 150 : 190, 0.16, heavy ? 0.5 : 0.34, 'sine', this.sfx, 0, 45);
    this.burst(0.09, heavy ? 0.4 : 0.26, 'bandpass', 1800, 700, 0.8);
    this.metal([640, 1130, 1870], 0.22, 0.06);
    this._bump(heavy ? 0.45 : 0.3);
  }
  hurt() { this.tone(110, 0.3, 0.6, 'sine', this.sfx, 0, 38); this.burst(0.16, 0.4, 'lowpass', 1400, 250, 0.7); this._bump(0.4); }
  block(heavy) {
    this.metal([820, 1390, 2230, 3150], heavy ? 0.5 : 0.32, 0.16);
    this.burst(0.07, 0.3, 'highpass', 2500);
    this.tone(140, 0.14, 0.3, 'sine', this.sfx, 0, 60);
    this._bump(0.35);
  }
  parry() {
    this.metal([1180, 1930, 2760, 4120, 5340], 1.1, 0.2);
    this.burst(0.05, 0.4, 'highpass', 4000);
    this.tone(210, 0.12, 0.3, 'sine', this.sfx, 0, 80);
    this._bump(0.45);
  }
  perfect() { this.burst(0.5, 0.12, 'bandpass', 3000, 600, 2); this.tone(2093, 0.6, 0.05); this.tone(3136, 0.5, 0.03, 'sine', this.sfx, 0.05); }
  /** The player's guard being broken. */
  blockBreak(when = 0) {
    if (!this.ready) return;
    const { O, N, M } = this._kit(when);
    M(0, [660, 1108, 1730, 2610], 0.6, 0.2);
    N(0, 0.14, 0.5, 'highpass', 2600, 0, 0.7, 0.002);
    O(0, 160, 0.5, 0.6, 'sine', 40);
    N(0, 0.35, 0.35, 'bandpass', 900, 200, 0.8, 0.004);
    for (let i = 0; i < 4; i++) N(0.05 + i * 0.04, 0.03, 0.16, 'bandpass', 3000 + i * 600, 0, 5, 0.002);   // splinters
    this._bump(0.7);
  }
  /** Blade slid home / drawn. */
  sheath() { this.burst(0.12, 0.12, 'bandpass', 2600, 5200, 3); this.metal([2100, 3300], 0.14, 0.05, 0.05); }
  /** Two swallows from the gourd. */
  gourd() { this.tone(240, 0.09, 0.12, 'sine', this.sfx, 0, 150); this.tone(220, 0.09, 0.1, 'sine', this.sfx, 0.13, 140); }
  heal() { this.tone(523, 0.5, 0.07); this.tone(784, 0.6, 0.05, 'sine', this.sfx, 0.08); this.tone(1047, 0.7, 0.03, 'sine', this.sfx, 0.16); }
  /** The shadow armament igniting / guttering out. */
  shadow(on) {
    if (on) { this.tone(110, 0.9, 0.3, 'sawtooth', this.sfx, 0, 220); this.burst(0.7, 0.16, 'bandpass', 300, 2400, 1.5); this.tone(880, 0.5, 0.04, 'sine', this.sfx, 0.1); }
    else this.burst(0.4, 0.1, 'bandpass', 1800, 300, 1.2);
  }
  stagger() { this.tone(70, 0.6, 0.6, 'sine', this.sfx, 0, 30); this.metal([420, 690, 1010, 1480], 0.7, 0.14); this.burst(0.25, 0.3, 'bandpass', 900, 200, 0.7); this._bump(0.6); }
  warn() { this.tone(466, 0.6, 0.09, 'sawtooth', this.sfx, 0, 494); this.tone(659, 0.6, 0.06, 'sawtooth', this.sfx, 0, 698); }
  windup(kind) {
    const heavy = kind === 'heavy' || kind === 'leap' || kind === 'grab' || kind === 'cast';
    this.burst(heavy ? 0.5 : 0.34, heavy ? 0.2 : 0.12, 'bandpass', 180, heavy ? 520 : 760, 1.4);
  }
  leap() { this.burst(0.5, 0.22, 'bandpass', 300, 1500, 1.0); }
  slam() { this.tone(85, 0.7, 0.9, 'sine', this.sfx, 0, 28); this.burst(0.5, 0.5, 'lowpass', 900, 120, 0.6); this.burst(0.3, 0.15, 'highpass', 3000); this._bump(0.7); }
  stab() { this.tone(130, 0.25, 0.6, 'sine', this.sfx, 0, 40); this.burst(0.18, 0.45, 'bandpass', 1300, 400, 0.8); this.metal([540, 910, 1520], 0.35, 0.1); this._bump(0.5); }
  rip() { this.burst(0.3, 0.4, 'bandpass', 700, 3200, 1.0); this.metal([700, 1210, 2050], 0.5, 0.12); this.tone(100, 0.3, 0.5, 'sine', this.sfx, 0.02, 40); this._bump(0.5); }
  _crackle(k, when = 0) {
    if (!this.ready) return;
    this._n(this.ctx.currentTime + when, 0.012 + Math.random() * 0.02, 0.05 * k * (0.3 + Math.random()), 'highpass', 1800 + Math.random() * 3000, 0, 1, 0.005, this.sfx, this.noise);
  }
  crackle(k) { this._crackle(k, 0); }
  /** A soft ember pop. */
  ember(when = 0) {
    if (!this.ready) return;
    const { O, N } = this._kit(when);
    N(0, 0.03, 0.07, 'bandpass', 1800 + Math.random() * 2000, 0, 3, 0.002);
    O(0, 700 + Math.random() * 900, 0.06, 0.02, 'sine', 300);
  }
  _bellAt(t, mul = 1) {
    for (const [f, d, p] of [[98, 5.0, 0.22], [196.6, 4.0, 0.1], [262, 3.0, 0.07], [331, 2.2, 0.05], [494, 1.5, 0.03]]) this._o(t, f, d, p * mul, 'sine', 0, 0.004, this.sfx);
    this._n(t, 0.05, 0.2 * mul, 'bandpass', 900, 0, 1, 0.005, this.sfx, this.noise);
  }
  bell() { if (this.ready) this._bellAt(this.ctx.currentTime, 1); }
  _drumAt(t, accent) {
    this._o(t, accent ? 92 : 80, 0.5, accent ? 0.55 : 0.32, 'sine', 40, 0.004, this.sfx);
    this._n(t, 0.12, accent ? 0.3 : 0.16, 'lowpass', 500, 120, 0.7, 0.005, this.master, this.noise);
  }
  drum(accent) { if (this.ready) this._drumAt(this.ctx.currentTime, accent); }
  rim() { if (this.ready) this._metal(this.ctx.currentTime, [1750, 2900], 0.06, 0.05, this.master); }
  _roar(rage, when = 0) {
    if (!this.ready) return;
    const c = this.ctx, t = c.currentTime + when, d = 1.3;
    const o = c.createOscillator(), o2 = c.createOscillator(), f = c.createBiquadFilter(), g = c.createGain(), lfo = c.createOscillator(), lg = c.createGain();
    o.type = 'sawtooth'; o2.type = 'sawtooth';
    o.frequency.setValueAtTime(rage ? 95 : 82, t); o.frequency.exponentialRampToValueAtTime(rage ? 70 : 58, t + d);
    o2.frequency.setValueAtTime(rage ? 143 : 123, t); o2.frequency.exponentialRampToValueAtTime(rage ? 104 : 88, t + d);
    f.type = 'bandpass'; f.Q.value = 1.6;
    f.frequency.setValueAtTime(420, t); f.frequency.linearRampToValueAtTime(760, t + 0.3); f.frequency.linearRampToValueAtTime(380, t + d);
    lfo.frequency.value = 27; lg.gain.value = 0.18; lfo.connect(lg); lg.connect(g.gain);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.5, t + 0.12); g.gain.exponentialRampToValueAtTime(0.0001, t + d);
    o.connect(f); o2.connect(f); f.connect(g); g.connect(this.sfx);
    for (const n of [o, o2, lfo]) { n.start(t); n.stop(t + d + 0.05); }
    this._n(t, d, 0.2, 'bandpass', 500, 300, 0.8, 0.005, this.sfx, this.noise);
    this._bump(0.5);
  }
  roar(rage, when = 0) { this._roar(rage, when); }

  // ------------------------------------------------------------------ one-shots: the ultimate (绝技)
  /** A rising energy gather (0.5 s). */
  ultCharge(kind, when = 0) {
    if (!this.ready) return;
    const k = kind === 'twin' || kind === 'great' ? kind : 'jian';
    const { O, N, M } = this._kit(when);
    const hi = k === 'jian' ? 1.6 : k === 'twin' ? 1.25 : 0.8;
    N(0, 0.55, 0.2, 'bandpass', 180 * hi, 3200 * hi, 2.2, 0.42);
    N(0, 0.5, 0.1, 'highpass', 2500, 9000, 0.7, 0.4);
    O(0, 70 * hi, 0.55, 0.2, 'sawtooth', 280 * hi, 0.4);
    O(0, 105 * hi, 0.55, 0.12, 'triangle', 420 * hi, 0.42);
    for (let i = 0; i < 7; i++) O(0.05 + i * (0.065 - i * 0.004), 900 * hi * (1 + i * 0.16), 0.06, 0.035, 'sine');   // accelerating shimmer
    M(0.46, [1318 * hi, 1976 * hi, 2637 * hi], 0.35, 0.05);
    this._bump(0.3);
  }
  ultReady(when = 0) {
    if (!this.ready) return;
    const { O, N, M } = this._kit(when);
    O(0, 1760, 0.2, 0.09); O(0.02, 2637, 0.16, 0.06);
    M(0, [3520, 5274], 0.12, 0.03);
    N(0, 0.04, 0.08, 'highpass', 5000);
  }
  ultBurst(kind, when = 0) {
    if (!this.ready) return;
    const k = kind === 'twin' || kind === 'great' ? kind : 'jian';
    const { O, N, M } = this._kit(when);
    if (k === 'twin') {                                    // a rapid flurry of 8 short cuts ending in a cross
      for (let i = 0; i < 8; i++) {
        const d = i * 0.055;
        N(d, 0.045, 0.24, 'bandpass', i % 2 ? 3600 : 2500, i % 2 ? 9000 : 7000, 2.8, 0.003);
        N(d, 0.035, 0.12, 'highpass', 6000, 0, 0.7);
        O(d, 380 + (i % 2) * 60, 0.07, 0.16, 'sine', 90);
      }
      const d = 0.5;
      N(d, 0.3, 0.4, 'bandpass', 900, 7200, 2.2, 0.004);
      N(d + 0.02, 0.3, 0.36, 'bandpass', 7000, 1100, 2.2, 0.004);
      N(d, 0.2, 0.25, 'highpass', 4500, 0, 0.7);
      M(d, [1174, 1760, 2637, 3520], 0.8, 0.1);
      O(d, 130, 0.4, 0.5, 'sine', 42);
    } else if (k === 'great') {                            // a huge low impact with rubble
      O(0, 62, 1.1, 0.95, 'sine', 24, 0.005);
      O(0, 124, 0.6, 0.4, 'triangle', 40);
      N(0, 0.8, 0.6, 'lowpass', 1400, 90, 0.6, 0.004);
      N(0, 0.35, 0.3, 'highpass', 2400, 0, 0.7);
      N(0, 0.5, 0.3, 'bandpass', 300, 1600, 1.2, 0.02);
      M(0.02, [311, 523, 880], 0.9, 0.12);
      this._groundCrack(when + 0.04);
      this._debris(1, when + 0.12);
    } else {                                               // jian: one razor-thin slice, then a delayed multi-slash
      N(0, 0.07, 0.5, 'highpass', 5200, 0, 0.8, 0.002);
      N(0, 0.16, 0.34, 'bandpass', 2600, 9000, 3.5, 0.003);
      O(0, 3200, 0.14, 0.09, 'sine', 7200);
      M(0, [2093, 3136, 4186], 0.5, 0.08);
      O(0, 150, 0.2, 0.3, 'sine', 60);
      for (let i = 0; i < 6; i++) {
        const d = 0.3 + i * 0.062;
        N(d, 0.05, 0.26, 'bandpass', 2400 + i * 420, 7600 + i * 300, 3.2, 0.003);
        N(d, 0.04, 0.14, 'highpass', 6500, 0, 0.7);
        M(d, [1568 + i * 196, 2349 + i * 294], 0.16, 0.035);
      }
      O(0.68, 120, 0.35, 0.4, 'sine', 45);
      N(0.68, 0.3, 0.2, 'bandpass', 1200, 300, 0.8);
    }
    this._bump(0.85);
  }

  // ------------------------------------------------------------------ one-shots: the boss
  /** Two-handed grab: the telegraph. */
  grabStart(when = 0) {
    if (!this.ready) return;
    const { O, N } = this._kit(when);
    N(0, 0.7, 0.24, 'bandpass', 140, 620, 1.4, 0.3);
    this._growl(this.ctx.currentTime + Math.max(0, when || 0), 0.75, 0.4, 58, 92, 260, 620, 1.6, 0.25, 23);
    O(0, 233, 0.5, 0.06, 'sawtooth', 247, 0.2);          // a tense minor second on top
  }
  /** Two-handed grab: bone and body on connect. */
  grabHit(when = 0) {
    if (!this.ready) return;
    const { O, N, M } = this._kit(when);
    O(0, 105, 0.4, 0.75, 'sine', 34);
    N(0, 0.22, 0.5, 'lowpass', 900, 150, 0.7, 0.004);
    N(0, 0.12, 0.3, 'bandpass', 1500, 500, 1.2, 0.003);
    for (let i = 0; i < 3; i++) N(0.015 + i * 0.03, 0.03, 0.22, 'bandpass', 2200 + i * 500, 0, 4, 0.002);   // the bones
    M(0.01, [412, 687], 0.25, 0.07);
    this._bump(0.7);
  }
  /** Two-handed grab: whip-throw and body slam. */
  grabThrow(when = 0) {
    if (!this.ready) return;
    const { O, N } = this._kit(when);
    N(0, 0.3, 0.34, 'bandpass', 500, 4200, 1.6, 0.02);          // the whip
    O(0, 180, 0.25, 0.16, 'sine', 620, 0.02);
    N(0.26, 0.5, 0.55, 'lowpass', 700, 110, 0.6, 0.004);        // the body
    O(0.26, 78, 0.7, 0.85, 'sine', 28);
    N(0.27, 0.2, 0.25, 'bandpass', 1300, 400, 1.0, 0.003);
    this._debris(0.5, when + 0.36);
    this._bump(0.8);
  }
  /** Aerial attack: the ground-shaking launch. */
  airLeap(when = 0) {
    if (!this.ready) return;
    const { O, N } = this._kit(when);
    O(0, 48, 0.9, 0.8, 'sine', 26);
    N(0, 0.6, 0.45, 'lowpass', 600, 120, 0.6, 0.006, this.brown);
    N(0, 0.7, 0.26, 'bandpass', 300, 2400, 1.2, 0.06);
    O(0.02, 70, 0.6, 0.2, 'sawtooth', 190, 0.1);
    this._debris(0.6, when + 0.08);
    this._bump(0.6);
  }
  /** Aerial attack: a falling whistle that ends in the impact. dur = the fall time (default 0.55 s). */
  airDive(when = 0, dur = 0.55) {
    if (!this.ready) return;
    const d = Math.max(0.15, dur || 0.55), { O, N, M } = this._kit(when);
    O(0, 2400, d, 0.1, 'sine', 420, 0.05);
    O(0, 3200, d, 0.06, 'triangle', 520, 0.06);
    N(0, d, 0.22, 'bandpass', 5000, 900, 3.0, 0.08);
    N(0, d, 0.12, 'highpass', 7000, 3000, 0.7, 0.1);
    O(d, 60, 1.0, 0.95, 'sine', 22);
    N(d, 0.7, 0.6, 'lowpass', 1500, 100, 0.6, 0.004);
    N(d, 0.3, 0.3, 'highpass', 2600, 0, 0.7);
    M(d + 0.02, [370, 622, 1046], 0.8, 0.1);
    this._groundCrack(when + d + 0.03);
    this._debris(0.9, when + d + 0.1);
    this._bump(1);
  }
  /** A ranged energy crescent (气刃) being launched. */
  wave(when = 0) {
    if (!this.ready) return;
    const { O, N, M } = this._kit(when);
    N(0, 0.45, 0.34, 'bandpass', 500, 3600, 2.0, 0.03);
    N(0, 0.4, 0.16, 'highpass', 3000, 7000, 0.7, 0.04);
    O(0, 220, 0.5, 0.2, 'sawtooth', 880, 0.04);
    O(0, 660, 0.45, 0.08, 'sine', 1760, 0.05);
    M(0.03, [1244, 1865, 2489], 0.6, 0.06);
    O(0, 90, 0.3, 0.3, 'sine', 50);
    this._bump(0.4);
  }
  /** The phase transition stinger: sub drop, big bell, roar — and the music moves to level 2. */
  phase2(when = 0) {
    if (!this.ready) return;
    const w = Math.max(0, when || 0), t = this.ctx.currentTime + w, { O, N } = this._kit(w);
    O(0, 160, 1.6, 0.9, 'sine', 24, 0.01);
    N(0, 0.9, 0.35, 'lowpass', 900, 80, 0.6, 0.01, this.brown);
    this._bellAt(t + 0.12, 1.6);
    this._roar(true, w + 0.4);
    this._growl(t + 0.4, 1.7, 0.35, 48, 40, 300, 700, 1.2, 0.3, 19);
    N(0.4, 1.2, 0.16, 'bandpass', 300, 1200, 1.0, 0.2);
    this._setMusic(2);
    this._bump(1);
  }
  /** The final cinematic blow: a short silence (0.14 s), then the largest layered impact in the game. */
  finisher(when = 0) {
    if (!this.ready) return;
    const w = Math.max(0, when || 0), c = this.ctx, now = c.currentTime, ti = now + w + 0.14, { O, N, M } = this._kit(w + 0.14);
    const g = this.sil.gain;
    g.cancelScheduledValues(now); g.setValueAtTime(1, now);
    g.linearRampToValueAtTime(0.02, now + 0.035);
    g.setValueAtTime(0.02, ti - 0.012);
    g.linearRampToValueAtTime(1, ti - 0.002);
    O(0, 55, 2.2, 1.0, 'sine', 20, 0.005);                        // sub
    O(0, 110, 1.2, 0.5, 'triangle', 34);
    N(0, 1.1, 0.7, 'lowpass', 2200, 80, 0.5, 0.004);              // body
    N(0, 0.5, 0.45, 'highpass', 3000, 0, 0.7);                    // the air it splits
    N(0, 0.25, 0.4, 'bandpass', 1800, 500, 0.9);                  // flesh
    M(0, [311, 466, 784, 1244, 1865, 2794], 2.6, 0.22);           // metal
    N(0, 2.4, 0.2, 'bandpass', 700, 250, 0.5, 0.01, this.brown);  // tail
    this._debris(1, w + 0.3);
    this._bump(1);
  }

  // ------------------------------------------------------------------ one-shots: the world
  /** Stone chips / rubble landing, k = intensity 0..1. */
  _debris(k, when = 0) {
    if (!this.ready) return;
    const kk = Math.min(1, Math.max(0, k || 0)), { N } = this._kit(when);
    const n = 3 + Math.floor(kk * 7);
    for (let i = 0; i < n; i++) {
      const d = Math.random() * (0.25 + 0.5 * kk), f = 700 + Math.random() * 2600;
      N(d, 0.03 + Math.random() * 0.05, (0.1 + 0.2 * kk) * (0.4 + Math.random() * 0.6), 'bandpass', f, 0, 3 + Math.random() * 4, 0.002);
    }
    N(0, 0.35, 0.18 * kk, 'lowpass', 500, 140, 0.7, 0.01, this.brown);
  }
  debris(k, when = 0) { this._debris(k, when); }
  /** A stone slab cracking. */
  _groundCrack(when = 0) {
    if (!this.ready) return;
    const { O, N } = this._kit(when);
    N(0, 0.05, 0.4, 'bandpass', 2600, 0, 3, 0.002);
    N(0.03, 0.08, 0.34, 'bandpass', 1200, 400, 2, 0.002);
    O(0, 180, 0.2, 0.4, 'sine', 60);
    for (let i = 0; i < 4; i++) N(0.06 + i * 0.045 + Math.random() * 0.02, 0.03, 0.2 - i * 0.03, 'highpass', 2200 + Math.random() * 2000, 0, 2, 0.002);
    N(0, 0.4, 0.2, 'lowpass', 400, 120, 0.7, 0.01, this.brown);
  }
  groundCrack(when = 0) { this._groundCrack(when); this._bump(0.4); }
  /** The fires flaring up. */
  fireWhoosh(when = 0) {
    if (!this.ready) return;
    const { O, N } = this._kit(when);
    N(0, 0.9, 0.3, 'bandpass', 300, 1400, 0.9, 0.25, this.brown);
    N(0, 0.8, 0.14, 'bandpass', 900, 3200, 1.2, 0.3);
    O(0, 90, 0.7, 0.2, 'sine', 140, 0.2);
    N(0.1, 0.5, 0.1, 'highpass', 3500, 0, 0.7, 0.2);
    for (let i = 0; i < 5; i++) this._crackle(0.6 + Math.random() * 0.4, when + 0.1 + i * 0.12);
    this._bump(0.3);
  }
  /** 火柱: a whistle falling out of the sky for the length of the warning. */
  pillarWarn(lead = 0.85, when = 0) {
    if (!this.ready) return;
    const { O, N } = this._kit(when);
    O(0, 1500, lead, 0.05, 'sine', 420, lead * 0.6);
    N(0, lead, 0.07, 'bandpass', 2600, 700, 3, lead * 0.7);
  }
  /** 火柱落地: a column of fire striking the stone - a low thump, a rush of flame and crackle. */
  pillarLand(when = 0) {
    if (!this.ready) return;
    const { O, N } = this._kit(when);
    N(0, 0.7, 0.34, 'lowpass', 1800, 200, 0.7, 0.01, this.brown);
    N(0, 0.5, 0.16, 'bandpass', 900, 3200, 1.1, 0.05);
    O(0, 110, 0.5, 0.5, 'sine', 40, 0.005);
    for (let i = 0; i < 3; i++) this._crackle(0.5, when + 0.05 + i * 0.09);
    this._bump(0.25);
  }
  /** A "space warping" swell (reverse-like, short). */
  distort(when = 0) {
    if (!this.ready) return;
    const { O, N, M } = this._kit(when);
    N(0, 0.05, 0.3, 'bandpass', 600, 0, 2, 0.002);
    N(0.05, 0.6, 0.3, 'bandpass', 400, 5000, 3, 0.55);
    O(0.05, 90, 0.6, 0.22, 'sawtooth', 700, 0.55);
    O(0.05, 440, 0.6, 0.1, 'sine', 1760, 0.55);
    M(0.62, [830, 1245, 1661], 0.4, 0.05);
  }
  /** Time slowing: a pitch-dropping bass glide. */
  slowIn(when = 0) {
    if (!this.ready) return;
    const { O, N } = this._kit(when);
    O(0, 240, 0.9, 0.5, 'sine', 38, 0.02);
    O(0, 360, 0.8, 0.16, 'triangle', 57, 0.03);
    N(0, 0.9, 0.2, 'lowpass', 3000, 200, 1.5, 0.02);
    O(0.05, 1200, 0.5, 0.05, 'sine', 300, 0.05);
  }
  slowOut(when = 0) {
    if (!this.ready) return;
    const { O, N } = this._kit(when);
    O(0, 45, 0.5, 0.4, 'sine', 210, 0.03);
    N(0, 0.4, 0.16, 'bandpass', 300, 2400, 1.4, 0.05);
    O(0, 400, 0.35, 0.05, 'sine', 1400, 0.05);
  }

  defeat() { this._setMusic(0); this.tone(110, 3.0, 0.25, 'sine', this.sfx, 0, 55); this.tone(164.8, 3.0, 0.12, 'sine', this.sfx, 0, 82); }
  victory() { this._setMusic(0); if (this.ready) { this._bellAt(this.ctx.currentTime, 1); this._drumAt(this.ctx.currentTime, true); } }

  // ------------------------------------------------------------------ continuous
  setMusic(level) { this._setMusic(level); }
  _setMusic(level) { this.music = level; if (this.ready) this.mus.setLevel(level); }
  setPaused(p) { if (this.ready) this.master.gain.setTargetAtTime(p ? this.vol * 0.25 : this.vol, this.ctx.currentTime, 0.08); }
  /** Temporarily lower the music (boss ultimate) by amount 0..1, recovering over dur seconds. */
  duck(amount, dur) { if (this.ready) this.mus.duck(amount, dur); }
  /** A one-off musical hit on top of the current level. */
  accent(k) { if (this.ready) this.mus.accent(k); }

  /** focus = the listener's position in the world (a Vector3 or [x, y, z]); drives the fire bed. */
  update(dt, focus) {
    if (!this.ready) return;
    this.t += dt;
    const t = this.t, c = this.ctx, now = c.currentTime;
    let fx = 0, fy = 0, fz = 0;
    if (focus) { fx = focus.x !== undefined ? focus.x : (focus[0] || 0); fy = focus.y !== undefined ? focus.y : (focus[1] || 0); fz = focus.z !== undefined ? focus.z : (focus[2] || 0); }
    let near = 0;
    if (this.level && this.level.lights) {
      for (const l of this.level.lights) {
        if (l.kind !== 'brazier' && l.kind !== 'candle') continue;
        const p = l.pos;
        near = Math.max(near, 1 - Math.hypot((p.x || 0) - fx, (p.y || 0) - fy, (p.z || 0) - fz) / 14);
      }
    }
    this.fireNear += (near - this.fireNear) * Math.min(1, dt * 2);
    this.fireBed.g.gain.value = 0.2 * this.fireNear;
    this.crackT -= dt;
    if (this.crackT <= 0) { this.crackT = 0.03 + Math.random() * 0.22; if (this.fireNear > 0.05) this._crackle(this.fireNear, 0); }
    this.wind.f.frequency.value = 380 + 150 * Math.sin(t * 0.23) + 60 * Math.sin(t * 0.71);
    this.wind.g.gain.value = 0.11 + 0.05 * Math.sin(t * 0.31 + 1.0);
    // the beds duck slightly under the loudest combat moments instead of being buried
    this.heat *= Math.exp(-dt * 1.5);
    const duck = (this.music >= 2 ? 0.9 : 1) * (1 - 0.35 * this.heat);
    if (Math.abs(duck - this._bedDuck) > 0.004) { this._bedDuck = duck; this.bedBus.gain.setTargetAtTime(duck, now, 0.06); }
    this.mus.tick();
  }

  // ------------------------------------------------------------------ offline rendering
  /** Replay one logged event on this instance. */
  _replay(e) {
    const f = this[e.m];
    if (typeof f !== 'function') return;
    f.apply(this, e.a || []);
  }

  /**
   * Render a logged session to a 16-bit PCM WAV.
   * log = { events: [{ t, m, a }], frames: [{ t, dt, focus: [x, y, z] }] }  (t in seconds from the start of the capture)
   * -> { wav: Uint8Array, peak, rms, sampleRate, seconds, hot, errors }
   */
  async renderOffline(log, seconds, opts = {}) {
    const sr = opts.sampleRate || 44100, len = Math.max(1, Math.ceil(seconds * sr));
    const OAC = window.OfflineAudioContext || window.webkitOfflineAudioContext;
    if (!OAC) throw new Error('OfflineAudioContext is not available');
    const src = Array.isArray(log) ? { events: log, frames: [] } : (log || {});
    const events = (src.events || []).slice().sort((x, y) => x.t - y.t);
    const frames = (src.frames || []).slice().sort((x, y) => x.t - y.t);
    const ctx = new OAC(2, len, sr);
    const audio = new GameAudio(opts.level || this.level, { ctx });
    audio.start();
    if (src.music !== undefined) audio._setMusic(src.music);
    // one suspend per distinct render quantum (two suspends on the same 128-sample frame would reject)
    const q = new Map();
    const put = (p) => {
      const frame = Math.max(0, Math.round(p.t * sr / 128));
      if (frame * 128 >= len) return;
      const prev = q.get(frame);
      if (prev) { prev.dt += p.dt || 0; prev.t = Math.max(prev.t, p.t); if (p.focus) prev.focus = p.focus; }
      else q.set(frame, { t: p.t, dt: p.dt || 0, focus: p.focus });
    };
    for (const f of frames) put(f);
    const last = frames.length ? frames[frames.length - 1] : { t: 0, focus: opts.focus || [0, 0, 0] };
    for (const e of events) if (e.t > last.t + 1e-6) put({ t: e.t, dt: 0, focus: last.focus });   // events after the last frame
    const errors = [];
    let ei = 0;
    for (const [frame, p] of [...q.entries()].sort((x, y) => x[0] - y[0])) {
      ctx.suspend(frame * 128 / sr).then(() => {
        try {
          audio.clock = p.t;
          while (ei < events.length && events[ei].t <= p.t + 1e-9) { const e = events[ei++]; audio._replay(e); }
          audio.update(p.dt, p.focus);
        } catch (err) { errors.push(`${p.t.toFixed(3)}s: ${err && err.stack || err}`); }
        ctx.resume();
      }, (err) => errors.push(`suspend ${p.t.toFixed(3)}s: ${err}`));
    }
    const buf = await ctx.startRendering();
    const chs = [];
    for (let ch = 0; ch < buf.numberOfChannels; ch++) chs.push(buf.getChannelData(ch));
    const r = encodeWav(chs, sr, opts.fade === undefined ? 0.02 : opts.fade);
    return { wav: r.wav, peak: r.peak, rms: r.rms, hot: r.hot, sampleRate: sr, seconds: len / sr, errors };
  }
}
