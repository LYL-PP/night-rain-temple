// Procedural audio (Web Audio, no samples): rain / wind / fire beds, a low drone, weapon and impact one-shots,
// a temple bell and a war-drum pulse for the fight. Everything is a no-op until start() runs in a user gesture.

export class GameAudio {
  constructor(level) {
    this.level = level; this.ctx = null; this.ready = false; this.vol = 0.85;
    this.music = 0; this.beatT = 0; this.beat = 0; this.crackT = 0; this.fireNear = 0; this.t = 0;
  }

  /** Create / resume the context (must be called from a key or click handler). */
  start() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    let ctx;
    try { ctx = new AC(); } catch (e) { return; }
    this.ctx = ctx;
    this.master = ctx.createGain(); this.master.gain.value = this.vol;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -16; comp.ratio.value = 5; comp.attack.value = 0.004; comp.release.value = 0.22;
    this.master.connect(comp); comp.connect(ctx.destination);
    // a small feedback-delay "courtyard" reverb send
    this.rev = ctx.createGain(); this.rev.gain.value = 0.2;
    const d1 = ctx.createDelay(0.5), d2 = ctx.createDelay(0.5), fb = ctx.createGain(), lp = ctx.createBiquadFilter();
    d1.delayTime.value = 0.113; d2.delayTime.value = 0.171; fb.gain.value = 0.42; lp.type = 'lowpass'; lp.frequency.value = 2200;
    this.rev.connect(d1); d1.connect(d2); d2.connect(lp); lp.connect(fb); fb.connect(d1); d1.connect(this.master); d2.connect(this.master);
    this.sfx = ctx.createGain(); this.sfx.connect(this.master); this.sfx.connect(this.rev);
    this.noise = this.makeNoise(2.0, false); this.brown = this.makeNoise(3.0, true);
    this.startBeds();
    this.ready = true;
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
    s.connect(f); f.connect(g); g.connect(this.master);
    s.start(c.currentTime, Math.random() * buf.duration);
    return { f, g };
  }
  startBeds() {
    const c = this.ctx;
    this.rain = this.loop(this.noise, 'highpass', 2600, 0.4, 0.05);
    this.rain2 = this.loop(this.noise, 'bandpass', 950, 0.6, 0.04);
    this.wind = this.loop(this.brown, 'bandpass', 380, 0.9, 0.13);
    this.fireBed = this.loop(this.brown, 'lowpass', 420, 0.5, 0);
    const dg = c.createGain(); dg.gain.value = 0.03; dg.connect(this.master);
    for (const f of [55, 82.4, 110.3]) { const o = c.createOscillator(); o.type = 'sine'; o.frequency.value = f; o.connect(dg); o.start(); }
  }

  // ------------------------------------------------------------------ building blocks
  env(g, t, attack, peak, decay) {
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + attack + decay);
  }
  tone(freq, dur, peak, type = 'sine', dest = this.sfx, when = 0, slideTo = 0) {
    if (!this.ready) return;
    const c = this.ctx, t = c.currentTime + when, o = c.createOscillator(), g = c.createGain();
    o.type = type; o.frequency.setValueAtTime(freq, t);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
    this.env(g, t, 0.004, peak, dur);
    o.connect(g); g.connect(dest); o.start(t); o.stop(t + dur + 0.06);
  }
  burst(dur, peak, type, f0, f1 = 0, q = 1, when = 0, dest = this.sfx, buf = this.noise) {
    if (!this.ready) return;
    const c = this.ctx, t = c.currentTime + when, s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain();
    s.buffer = buf; f.type = type; f.Q.value = q; f.frequency.setValueAtTime(f0, t);
    if (f1) f.frequency.exponentialRampToValueAtTime(f1, t + dur);
    this.env(g, t, 0.005, peak, dur);
    s.connect(f); f.connect(g); g.connect(dest);
    s.start(t, Math.random() * Math.max(0.05, buf.duration - dur - 0.1)); s.stop(t + dur + 0.06);
  }
  /** Inharmonic partials: struck metal. */
  metal(partials, dur, peak, when = 0, dest = this.sfx) {
    partials.forEach((f, i) => this.tone(f * (1 + (Math.random() - 0.5) * 0.012), dur * (1 - i * 0.11), peak / (1 + i * 0.6), 'sine', dest, when));
  }

  // ------------------------------------------------------------------ one-shots
  swing(heavy) { this.burst(heavy ? 0.3 : 0.17, heavy ? 0.3 : 0.2, 'bandpass', heavy ? 500 : 900, heavy ? 2200 : 3200, 1.2); }
  charge() { this.burst(0.9, 0.07, 'bandpass', 300, 1400, 2); }
  chargeReady() { this.tone(1560, 0.35, 0.07); this.tone(2340, 0.25, 0.04); }
  dodge() { this.burst(0.22, 0.16, 'lowpass', 1800, 300, 0.7); }
  execute() { this.burst(0.4, 0.2, 'bandpass', 400, 2400, 1.5); }
  step(k) { this.burst(0.07, 0.05 + 0.05 * Math.min(1, k), 'bandpass', 500 + Math.random() * 500, 0, 1.2); this.burst(0.05, 0.03, 'highpass', 3500); }
  tick() { this.tone(880, 0.05, 0.05); }
  hit(heavy) {
    this.tone(heavy ? 150 : 190, 0.16, heavy ? 0.5 : 0.34, 'sine', this.sfx, 0, 45);
    this.burst(0.09, heavy ? 0.4 : 0.26, 'bandpass', 1800, 700, 0.8);
    this.metal([640, 1130, 1870], 0.22, 0.06);
  }
  hurt() { this.tone(110, 0.3, 0.6, 'sine', this.sfx, 0, 38); this.burst(0.16, 0.4, 'lowpass', 1400, 250, 0.7); }
  block(heavy) {
    this.metal([820, 1390, 2230, 3150], heavy ? 0.5 : 0.32, 0.16);
    this.burst(0.07, 0.3, 'highpass', 2500);
    this.tone(140, 0.14, 0.3, 'sine', this.sfx, 0, 60);
  }
  parry() {
    this.metal([1180, 1930, 2760, 4120, 5340], 1.1, 0.2);
    this.burst(0.05, 0.4, 'highpass', 4000);
    this.tone(210, 0.12, 0.3, 'sine', this.sfx, 0, 80);
  }
  perfect() { this.burst(0.5, 0.12, 'bandpass', 3000, 600, 2); this.tone(2093, 0.6, 0.05); this.tone(3136, 0.5, 0.03, 'sine', this.sfx, 0.05); }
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
  stagger() { this.tone(70, 0.6, 0.6, 'sine', this.sfx, 0, 30); this.metal([420, 690, 1010, 1480], 0.7, 0.14); this.burst(0.25, 0.3, 'bandpass', 900, 200, 0.7); }
  warn() { this.tone(466, 0.6, 0.09, 'sawtooth', this.sfx, 0, 494); this.tone(659, 0.6, 0.06, 'sawtooth', this.sfx, 0, 698); }
  windup(kind) {
    const heavy = kind === 'heavy' || kind === 'leap' || kind === 'grab';
    this.burst(heavy ? 0.5 : 0.34, heavy ? 0.2 : 0.12, 'bandpass', 180, heavy ? 520 : 760, 1.4);
  }
  leap() { this.burst(0.5, 0.22, 'bandpass', 300, 1500, 1.0); }
  slam() { this.tone(85, 0.7, 0.9, 'sine', this.sfx, 0, 28); this.burst(0.5, 0.5, 'lowpass', 900, 120, 0.6); this.burst(0.3, 0.15, 'highpass', 3000); }
  stab() { this.tone(130, 0.25, 0.6, 'sine', this.sfx, 0, 40); this.burst(0.18, 0.45, 'bandpass', 1300, 400, 0.8); this.metal([540, 910, 1520], 0.35, 0.1); }
  rip() { this.burst(0.3, 0.4, 'bandpass', 700, 3200, 1.0); this.metal([700, 1210, 2050], 0.5, 0.12); this.tone(100, 0.3, 0.5, 'sine', this.sfx, 0.02, 40); }
  crackle(k) { this.burst(0.012 + Math.random() * 0.02, 0.05 * k * (0.3 + Math.random()), 'highpass', 1800 + Math.random() * 3000); }
  bell() {
    for (const [f, d, p] of [[98, 5.0, 0.22], [196.6, 4.0, 0.1], [262, 3.0, 0.07], [331, 2.2, 0.05], [494, 1.5, 0.03]]) this.tone(f, d, p);
    this.burst(0.05, 0.2, 'bandpass', 900, 0, 1);
  }
  drum(accent) {
    this.tone(accent ? 92 : 80, 0.5, accent ? 0.55 : 0.32, 'sine', this.sfx, 0, 40);
    this.burst(0.12, accent ? 0.3 : 0.16, 'lowpass', 500, 120, 0.7, 0, this.master);
  }
  rim() { this.metal([1750, 2900], 0.06, 0.05, 0, this.master); }
  roar(rage) {
    if (!this.ready) return;
    const c = this.ctx, t = c.currentTime, d = 1.3;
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
    this.burst(d, 0.2, 'bandpass', 500, 300, 0.8);
  }
  defeat() { this.setMusic(0); this.tone(110, 3.0, 0.25, 'sine', this.sfx, 0, 55); this.tone(164.8, 3.0, 0.12, 'sine', this.sfx, 0, 82); }
  victory() { this.setMusic(0); this.bell(); this.drum(true); }

  // ------------------------------------------------------------------ continuous
  setMusic(level) { if (level !== this.music) { this.music = level; this.beatT = 0.2; this.beat = 0; } }
  setPaused(p) { if (this.ready) this.master.gain.setTargetAtTime(p ? this.vol * 0.25 : this.vol, this.ctx.currentTime, 0.08); }

  /** focus = the listener's position in the world (for the fire bed). */
  update(dt, focus) {
    if (!this.ready) return;
    this.t += dt;
    const t = this.t;
    let near = 0;
    if (this.level && this.level.lights) {
      for (const l of this.level.lights) {
        if (l.kind !== 'brazier' && l.kind !== 'candle') continue;
        near = Math.max(near, 1 - l.pos.distanceTo(focus) / 14);
      }
    }
    this.fireNear += (near - this.fireNear) * Math.min(1, dt * 2);
    this.fireBed.g.gain.value = 0.2 * this.fireNear;
    this.crackT -= dt;
    if (this.crackT <= 0) { this.crackT = 0.03 + Math.random() * 0.22; if (this.fireNear > 0.05) this.crackle(this.fireNear); }
    this.wind.f.frequency.value = 380 + 150 * Math.sin(t * 0.23) + 60 * Math.sin(t * 0.71);
    this.wind.g.gain.value = 0.11 + 0.05 * Math.sin(t * 0.31 + 1.0);
    if (this.music > 0) {
      this.beatT -= dt;
      if (this.beatT <= 0) {
        const step = this.beat % 8, p2 = this.music > 1;
        if (step === 0 || step === 4) this.drum(true);
        else if (step === 3 || step === 6 || (p2 && (step === 2 || step === 7))) this.drum(false);
        if (p2 && (step === 2 || step === 7)) this.rim();
        this.beat++; this.beatT += p2 ? 0.25 : 0.31;
      }
    }
  }
}
