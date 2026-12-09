// Audio probe (headless): exercises every public one-shot of GameAudio, checks the log, and renders a synthetic
// session through renderOffline().   node tools/audio_probe.mjs [--port 8796]
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';

const here = path.dirname(fileURLToPath(import.meta.url));
const argv = process.argv.slice(2);
const opt = (k, d) => { const i = argv.indexOf('--' + k); return i >= 0 ? argv[i + 1] : d; };
const port = Number(opt('port', 8796));

const chrome = [
  process.env.CHROME_PATH,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
].find((p) => p && fs.existsSync(p));
if (!chrome) { console.error('No Chrome/Edge found; set CHROME_PATH'); process.exit(2); }

const srv = spawn(process.execPath, [path.join(here, 'serve.mjs'), String(port)], { stdio: ['ignore', 'pipe', 'inherit'] });
await new Promise((res, rej) => {
  srv.stdout.on('data', (d) => { if (String(d).includes('http://')) res(); });
  srv.on('exit', (c) => rej(new Error('server exited ' + c)));
  setTimeout(() => rej(new Error('server start timeout')), 8000);
});

const browser = await puppeteer.launch({
  executablePath: chrome, headless: 'new',
  args: ['--mute-audio', '--autoplay-policy=no-user-gesture-required'],
  defaultViewport: { width: 320, height: 200, deviceScaleFactor: 1 },
  protocolTimeout: 10 * 60 * 1000,
});

let failed = false;
const fail = (msg) => { failed = true; console.log('FAIL  ' + msg); };
const pass = (msg) => console.log('PASS  ' + msg);

try {
  const page = await browser.newPage();
  const pageErrors = [];
  page.on('pageerror', (e) => pageErrors.push('[pageerror] ' + (e.stack || e.message)));
  page.on('console', (m) => { if (m.type() === 'error' && !/favicon|404/.test(m.text())) pageErrors.push('[console] ' + m.text()); });
  page.on('response', (r) => { if (r.status() >= 400 && !r.url().endsWith('/favicon.ico')) pageErrors.push(`[http ${r.status()}] ${r.url()}`); });
  // a blank same-origin page, so the module can be imported without loading the whole game
  await page.setRequestInterception(true);
  page.on('request', (r) => {
    if (r.url().endsWith('/__blank.html')) r.respond({ status: 200, contentType: 'text/html; charset=utf-8', body: '<!doctype html><html><head><meta charset="utf-8"></head><body></body></html>' });
    else r.continue();
  });
  await page.goto(`http://127.0.0.1:${port}/__blank.html`, { waitUntil: 'load' });

  // ---------------------------------------------------------------- 1. every public one-shot, once
  const sweep = await page.evaluate(async () => {
    const { GameAudio } = await import('/src/core/audio.js');
    const level = { lights: [{ pos: { x: 0, y: 1, z: 0 }, kind: 'brazier' }] };
    const out = { threw: [], ok: [], logCount: 0, logMethods: [], live: null, missing: [] };

    // (a) an injected OfflineAudioContext: the same path renderOffline uses
    const off = new OfflineAudioContext(2, 44100, 44100);
    const a = new GameAudio(level, { ctx: off });
    a.start();
    a.log = [];
    const calls = [
      ['swing', 'jian'], ['swing', 'twin'], ['swing', 'great'], ['swing', 'boss'], ['swing', true], ['swing', false],
      ['charge'], ['chargeReady'], ['dodge'], ['execute'], ['step', 1], ['tick'], ['hit', 1], ['hit', 0], ['hurt'],
      ['block', 1], ['block', 0], ['parry'], ['perfect'], ['sheath'], ['gourd'], ['heal'], ['shadow', true], ['shadow', false],
      ['stagger'], ['warn'], ['windup', 'heavy'], ['windup', 'light'], ['leap'], ['slam'], ['stab'], ['rip'], ['crackle', 0.8],
      ['bell'], ['drum', true], ['drum', false], ['rim'], ['roar', 1], ['roar', 0], ['defeat'], ['victory'],
      ['ultCharge', 'jian'], ['ultCharge', 'twin'], ['ultCharge', 'great'], ['ultReady'], ['ultBurst', 'jian'], ['ultBurst', 'twin'], ['ultBurst', 'great'],
      ['grabStart'], ['grabHit'], ['grabThrow'], ['airLeap'], ['airDive'], ['wave'], ['phase2'], ['finisher'],
      ['debris', 0.8], ['groundCrack'], ['fireWhoosh'], ['distort'], ['slowIn'], ['slowOut'], ['blockBreak'], ['land', 0.9], ['ember'],
      ['setMusic', 1], ['setMusic', 2], ['setMusic', 3], ['setMusic', 0], ['setPaused', true], ['setPaused', false], ['duck', 0.6, 1.2], ['accent', 1],
      ['swing', 'jian', 0.12], ['debris', 0.5, 0.2], ['finisher', 0.3], ['airDive', 0.1, 0.8], ['ember', 0.05],
    ];
    for (const [m, ...args] of calls) {
      if (typeof a[m] !== 'function') { out.missing.push(m); continue; }
      try { a[m](...args); a.update(1 / 60, [0, 1, 0]); out.ok.push(m); }
      catch (e) { out.threw.push(`${m}(${args.join(',')}): ${e && e.message || e}`); }
    }
    // every call must have produced exactly one log entry
    out.logCount = a.log.length; out.logMethods = [...new Set(a.log.map((e) => e.m))];
    out.sampleLog = a.log.slice(0, 3);
    out.heatAfter = a.heat;

    // (b) the live path: a real AudioContext, no user gesture needed in this headless build
    try {
      const live = new GameAudio(level);
      live.start();
      live.setMusic(1); live.swing('jian'); live.hit(1); live.update(1 / 60, { x: 0, y: 1, z: 0 });
      out.live = { ready: live.ready, state: live.ctx && live.ctx.state, rate: live.ctx && live.ctx.sampleRate };
    } catch (e) { out.live = { error: String(e && e.message || e) }; }
    return out;
  });

  console.log('--- one-shot sweep');
  console.log(`  called ${sweep.ok.length} public methods; log entries ${sweep.logCount}`);
  if (sweep.missing.length) fail('missing methods: ' + sweep.missing.join(', '));
  else pass('every public method exists');
  if (sweep.threw.length) fail('methods that threw:\n      ' + sweep.threw.join('\n      '));
  else pass('no public method throws');
  if (sweep.logCount === sweep.ok.length) pass(`log recorded one entry per call (${sweep.logCount})`);
  else fail(`log has ${sweep.logCount} entries for ${sweep.ok.length} calls`);
  console.log('  sample log entries: ' + JSON.stringify(sweep.sampleLog));
  console.log('  live AudioContext: ' + JSON.stringify(sweep.live));
  if (!sweep.live || sweep.live.error || !sweep.live.ready) fail('live start() path did not come up');

  // ---------------------------------------------------------------- 2. offline render of a synthetic 12 s session
  const render = await page.evaluate(async (seconds) => {
    const { GameAudio } = await import('/src/core/audio.js');
    const level = { lights: [{ pos: { x: 0, y: 1, z: 0 }, kind: 'brazier' }] };
    const events = [];
    const add = (t, m, ...a) => events.push({ t, m, a });
    add(0, 'setMusic', 0); add(2, 'setMusic', 1); add(7, 'setMusic', 2);
    const COMBAT = [
      ['swing', 'jian'], ['hit', 0], ['swing', 'twin'], ['block', 1], ['swing', 'great'], ['parry'],
      ['swing', 'boss'], ['ultCharge', 'jian'], ['ultReady'], ['ultBurst', 'jian'],
      ['grabStart'], ['grabHit'], ['grabThrow'], ['airLeap'], ['airDive'], ['wave'],
      ['ultCharge', 'twin'], ['ultBurst', 'twin'], ['perfect'], ['dodge'], ['hurt'], ['stagger'],
      ['ultCharge', 'great'], ['ultBurst', 'great'], ['warn'], ['windup', 'heavy'], ['leap'], ['slam'],
      ['stab'], ['rip'], ['sheath'], ['gourd'], ['heal'], ['shadow', true], ['charge'], ['chargeReady'],
      ['execute'], ['step', 1], ['tick'], ['bell'], ['drum', true], ['rim'], ['roar', 1], ['crackle', 0.7],
      ['phase2'], ['finisher'], ['debris', 0.8], ['groundCrack'], ['fireWhoosh'], ['distort'],
      ['slowIn'], ['slowOut'], ['blockBreak'], ['land', 0.9], ['ember'], ['duck', 0.6, 1.2], ['accent', 1],
      // the optional trailing `when` (and airDive's fall time)
      ['swing', 'jian', 0.12], ['debris', 0.6, 0.15], ['ember', 0.05], ['airDive', 0.1, 0.7], ['finisher', 0.1], ['land', 0.5, 0.2],
    ];
    for (let i = 0, t = 0.3; t < seconds - 0.2; i++, t += 0.3) { const [m, ...a] = COMBAT[i % COMBAT.length]; add(+t.toFixed(3), m, ...a); }
    const frames = [];
    for (let i = 0; i * (1 / 60) <= seconds; i++) frames.push({ t: i / 60, dt: 1 / 60, focus: [Math.sin(i / 40) * 3, 1, Math.cos(i / 40) * 3] });

    const t0 = performance.now();
    const a = new GameAudio(level);
    const r = await a.renderOffline({ events, frames }, seconds);
    const ms = performance.now() - t0;

    // stats straight from the returned WAV bytes
    const dv = new DataView(r.wav.buffer, r.wav.byteOffset, r.wav.byteLength);
    const nc = dv.getUint16(22, true), sr = dv.getUint32(24, true), dataBytes = dv.getUint32(40, true);
    const n = dataBytes / (nc * 2), perSec = [], secN = Math.floor(n / sr);
    let peak = 0, sum = 0, nan = 0, diff = 0;
    for (let s = 0; s < secN; s++) {
      let ss = 0;
      for (let i = s * sr; i < (s + 1) * sr; i++) {
        const L = dv.getInt16(44 + i * nc * 2, true) / 32768, R = dv.getInt16(44 + i * nc * 2 + 2, true) / 32768;
        if (!Number.isFinite(L) || !Number.isFinite(R)) nan++;
        ss += (L * L + R * R) / 2;
        peak = Math.max(peak, Math.abs(L), Math.abs(R));
        diff += Math.abs(L - R);
      }
      sum += ss;
      perSec.push(+Math.sqrt(ss / sr).toFixed(4));
    }
    return {
      ms: Math.round(ms), bytes: r.wav.byteLength, channels: nc, sampleRate: sr, frames: n,
      headerBytes: r.wav.byteLength - dataBytes, dataBytes,
      reportedPeak: r.peak, reportedRms: r.rms, hot: r.hot, errors: r.errors,
      wavPeak: +peak.toFixed(4), wavRms: +Math.sqrt(sum / (secN * sr)).toFixed(4), nan, perSec,
      lrDiff: +(diff / (secN * sr)).toFixed(5), eventCount: events.length, frameCount: frames.length,
      isUint8: r.wav instanceof Uint8Array, riff: String.fromCharCode(r.wav[0], r.wav[1], r.wav[2], r.wav[3]),
    };
  }, 12);

  console.log('--- offline render (12 s, music 0 -> 1 at 2 s -> 2 at 7 s, combat events every 0.3 s)');
  console.log(`  rendered in ${render.ms} ms from ${render.eventCount} events / ${render.frameCount} frames`);
  console.log(`  WAV: ${render.bytes} bytes, ${render.channels} ch, ${render.sampleRate} Hz, ${render.frames} frames (${(render.frames / render.sampleRate).toFixed(3)} s), "${render.riff}"`);
  console.log(`  peak ${render.wavPeak}  rms ${render.wavRms}  (api reported peak ${render.reportedPeak.toFixed(4)} / rms ${render.reportedRms.toFixed(4)})`);
  console.log(`  samples above 0.9: ${(render.hot * 100).toFixed(3)} %   NaN: ${render.nan}   mean |L-R|: ${render.lrDiff}`);
  console.log('  per-second RMS: ' + render.perSec.map((v, i) => `${i}s=${v}`).join('  '));
  if (render.errors.length) fail('render errors:\n      ' + render.errors.slice(0, 8).join('\n      '));
  else pass('no errors during the offline render');
  if (render.isUint8 && render.riff === 'RIFF') pass('returns a Uint8Array WAV'); else fail('not a Uint8Array RIFF');
  const expectBytes = 44 + 12 * 44100 * 2 * 2;
  if (render.bytes === expectBytes) pass(`WAV byte length is exactly ${expectBytes}`); else fail(`WAV byte length ${render.bytes}, expected ${expectBytes}`);
  if (render.wavRms > 0.02) pass(`not silent (rms ${render.wavRms} > 0.02)`); else fail(`too quiet (rms ${render.wavRms})`);
  if (render.wavPeak <= 0.98 && render.reportedPeak <= 0.98) pass(`no clipping (peak ${render.wavPeak} <= 0.98)`); else fail(`clipping (peak ${render.wavPeak})`);
  if (render.nan === 0) pass('no NaN samples'); else fail(`${render.nan} NaN samples`);

  // ---------------------------------------------------------------- 3. the music scheduler on its own
  const mus = await page.evaluate(async () => {
    const { GameAudio } = await import('/src/core/audio.js');
    const level = { lights: [] };
    const events = [];
    const add = (t, m, ...a) => events.push({ t, m, a });
    add(0, 'setMusic', 0); add(1.5, 'setMusic', 1); add(4.0, 'setMusic', 2);
    add(6.0, 'duck', 0.7, 1.5); add(6.2, 'accent', 1); add(7.5, 'setMusic', 3); add(8.6, 'setMusic', 2);
    const frames = [];
    for (let i = 0; i * (1 / 60) <= 10; i++) frames.push({ t: i / 60, dt: 1 / 60, focus: [0, 1, 0] });
    const r = await new GameAudio(level).renderOffline({ events, frames }, 10);
    const dv = new DataView(r.wav.buffer, r.wav.byteOffset, r.wav.byteLength);
    const sr = 44100, perSec = [];
    for (let s = 0; s < 10; s++) {
      let ss = 0;
      for (let i = s * sr; i < (s + 1) * sr; i++) { const L = dv.getInt16(44 + i * 4, true) / 32768, R = dv.getInt16(46 + i * 4, true) / 32768; ss += (L * L + R * R) / 2; }
      perSec.push(+Math.sqrt(ss / sr).toFixed(4));
    }
    return { perSec, peak: r.peak, rms: r.rms, errors: r.errors };
  });
  console.log('--- music only (0 -> 1 at 1.5 s -> 2 at 4 s -> duck+accent at 6 s -> 3 at 7.5 s -> 2 at 8.6 s)');
  console.log('  per-second RMS: ' + mus.perSec.map((v, i) => `${i}s=${v}`).join('  '));
  console.log(`  peak ${mus.peak.toFixed(4)}  rms ${mus.rms.toFixed(4)}`);
  if (mus.errors.length) fail('music render errors: ' + mus.errors.slice(0, 5).join(' | '));
  else pass('music render clean');
  if (mus.peak <= 0.98) pass(`music peak ${mus.peak.toFixed(4)} <= 0.98`); else fail(`music peak ${mus.peak.toFixed(4)}`);
  if (mus.perSec[0] > 0.002 && mus.perSec[2] > mus.perSec[0] * 0.8) pass('level 0 audible and level 1 present');
  else fail(`music levels look wrong: ${mus.perSec.join(', ')}`);

  // ---------------------------------------------------------------- 4. an empty log must still render (beds only)
  const quiet = await page.evaluate(async () => {
    const { GameAudio } = await import('/src/core/audio.js');
    const r = await new GameAudio({ lights: [] }).renderOffline({ events: [], frames: [{ t: 0, dt: 1 / 60, focus: [0, 0, 0] }] }, 2);
    return { rms: r.rms, peak: r.peak, errors: r.errors, bytes: r.wav.byteLength };
  });
  console.log('--- beds only (2 s): ' + `rms ${quiet.rms.toFixed(4)} peak ${quiet.peak.toFixed(4)} bytes ${quiet.bytes}`);
  if (quiet.errors.length) fail('beds-only render errors: ' + quiet.errors.join(' | '));
  else if (quiet.rms > 0.002) pass('beds alone are audible');
  else fail(`beds alone are silent (rms ${quiet.rms})`);

  // ---------------------------------------------------------------- 5. worst case: every biggest sound at once
  const worst = await page.evaluate(async () => {
    const { GameAudio } = await import('/src/core/audio.js');
    const events = [];
    const add = (t, m, ...a) => events.push({ t, m, a });
    add(0, 'setMusic', 2);
    add(0.5, 'finisher'); add(0.5, 'phase2'); add(0.5, 'ultBurst', 'great'); add(0.5, 'airDive'); add(0.5, 'grabThrow');
    add(0.5, 'slam'); add(0.5, 'blockBreak'); add(0.5, 'roar', 1); add(0.5, 'groundCrack'); add(0.5, 'debris', 1);
    add(1.2, 'finisher', 0.3); add(1.2, 'ultBurst', 'great'); add(1.2, 'ultBurst', 'twin'); add(1.2, 'ultBurst', 'jian');
    add(2.0, 'accent', 1); add(2.0, 'bell'); add(2.0, 'drum', true);
    const frames = [];
    for (let i = 0; i * (1 / 60) <= 4; i++) frames.push({ t: i / 60, dt: 1 / 60, focus: [0, 1, 0] });
    const r = await new GameAudio({ lights: [{ pos: { x: 0, y: 1, z: 0 }, kind: 'brazier' }] }).renderOffline({ events, frames }, 4);
    return { peak: r.peak, rms: r.rms, hot: r.hot, errors: r.errors };
  });
  console.log(`--- worst case (finisher + phase2 + all three ultBursts stacked): peak ${worst.peak.toFixed(4)} rms ${worst.rms.toFixed(4)} above 0.9: ${(worst.hot * 100).toFixed(2)} %`);
  if (worst.errors.length) fail('worst-case render errors: ' + worst.errors.slice(0, 4).join(' | '));
  if (worst.peak <= 0.98) pass(`worst case stays under the ceiling (peak ${worst.peak.toFixed(4)} <= 0.98)`);
  else fail(`worst case clips (peak ${worst.peak.toFixed(4)})`);

  // ---------------------------------------------------------------- 6. the finisher's beat of silence, and the bed duck
  const misc = await page.evaluate(async () => {
    const { GameAudio } = await import('/src/core/audio.js');
    const frames = [];
    for (let i = 0; i * (1 / 60) <= 3; i++) frames.push({ t: i / 60, dt: 1 / 60, focus: [0, 1, 0] });
    const r = await new GameAudio({ lights: [] }).renderOffline({ events: [{ t: 0, m: 'setMusic', a: [2] }, { t: 1.0, m: 'finisher', a: [0] }], frames }, 3);
    const dv = new DataView(r.wav.buffer, r.wav.byteOffset, r.wav.byteLength);
    const win = (a, b) => { let ss = 0; for (let i = Math.floor(a * 44100); i < Math.floor(b * 44100); i++) { const L = dv.getInt16(44 + i * 4, true) / 32768; ss += L * L; } return +Math.sqrt(ss / ((b - a) * 44100)).toFixed(4); };
    // the bed duck: heat 1 must pull the bed bus down, and it must come back
    const c = new OfflineAudioContext(2, 44100, 44100), a = new GameAudio({ lights: [] }, { ctx: c });
    a.start(); a.update(1 / 60, [0, 0, 0]);
    const rest = a._bedDuck;
    a._bump(1); a.update(1 / 60, [0, 0, 0]);
    const hot = a._bedDuck;
    for (let i = 0; i < 240; i++) a.update(1 / 60, [0, 0, 0]);
    const cooled = a._bedDuck;
    // a log passed as a bare array, plus an unknown method, must not throw
    const arr = await new GameAudio({ lights: [] }).renderOffline([{ t: 0, m: 'swing', a: ['jian'] }, { t: 0.1, m: 'noSuchMethod', a: [] }], 1);
    return { before: win(0.6, 0.95), dip: win(1.05, 1.12), after: win(1.3, 1.6), rest, hot, cooled, arrRms: arr.rms, arrErrors: arr.errors, arrBytes: arr.wav.byteLength };
  });
  console.log(`--- finisher silence: before ${misc.before}  during ${misc.dip}  after ${misc.after}`);
  if (misc.dip < misc.before * 0.25) pass('the finisher really does silence the mix before the impact');
  else fail(`no silence before the finisher impact (${misc.before} -> ${misc.dip})`);
  console.log(`--- bed duck target: rest ${misc.rest}  hot ${misc.hot}  cooled ${misc.cooled}`);
  if (misc.hot < misc.rest * 0.75 && misc.cooled > misc.rest * 0.95) pass('the beds duck under loud moments and recover');
  else fail(`bed duck wrong: ${misc.rest} / ${misc.hot} / ${misc.cooled}`);
  if (misc.arrBytes === 44 + 44100 * 4 && !misc.arrErrors.length) pass('a bare event array renders, unknown methods are skipped');
  else fail(`array log: ${misc.arrBytes} bytes, errors ${misc.arrErrors.join(' | ')}`);

  for (const l of pageErrors.slice(0, 20)) console.log('      ' + l);
  if (pageErrors.length) fail(`${pageErrors.length} page errors`);
} catch (e) {
  failed = true;
  console.error('probe failed: ' + (e.stack || e.message));
} finally {
  await browser.close();
  srv.kill();
}
console.log(failed ? 'AUDIO PROBE: FAILED' : 'AUDIO PROBE: OK');
process.exit(failed ? 1 : 0);
