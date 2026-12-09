// Frame-stepped gameplay capture (no ffmpeg needed).
// Drives the game one video frame at a time (?manual=1), screenshots the whole page (WebGL + HUD) and encodes the
// frames inside the browser with WebCodecs (VP8), then writes a WebM with the small muxer below.
//   node tools/record.mjs [--out 第一轮结果/游玩视频.webm] [--seconds 75] [--fps 30] [--size 1280x720] [--scale 1]
//                         [--title 4] [--seed 3] [--query "state=fight"] [--port 8790]
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const argv = process.argv.slice(2);
const opt = (k, d) => { const i = argv.indexOf('--' + k); return i >= 0 ? argv[i + 1] : d; };

const port = Number(opt('port', 8790));
const [W, H] = opt('size', '1280x720').split('x').map(Number);
const fps = Number(opt('fps', 30));
const seconds = Number(opt('seconds', 75));
const titleSec = Number(opt('title', 4));               // seconds of title screen before pressing start
const scale = opt('scale', '1');
const seed = opt('seed', '');                      // reproducible boss decisions (the same duel as tools/smoke.mjs --seed N)
const query = opt('query', '');
const outFile = path.resolve(root, opt('out', path.join('第一轮结果', '游玩视频.webm')));
const logFile = opt('log', null);                     // --log <file>: keep a copy of the progress / event / audio lines
if (logFile) {
  const lf = path.resolve(root, logFile);
  fs.mkdirSync(path.dirname(lf), { recursive: true });
  const write = (s) => { try { fs.appendFileSync(lf, s + '\n'); } catch (e) { /* logging must never break the capture */ } };
  for (const k of ['log', 'error']) {
    const o = console[k].bind(console);
    console[k] = (...a) => { write(a.map((x) => (typeof x === 'string' ? x : String(x))).join(' ')); o(...a); };
  }
}
const withAudio = !argv.includes('--no-audio');           // render the logged session's audio and mux it into an .mp4
const total = Math.round(fps * seconds);

const chrome = [
  process.env.CHROME_PATH,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
].find((p) => p && fs.existsSync(p));
if (!chrome) { console.error('No Chrome/Edge found; set CHROME_PATH'); process.exit(2); }

// ---------------------------------------------------------------- WebM muxer (VP8 video track)
const idBytes = (v) => { const b = []; let x = v; while (x > 0) { b.unshift(x & 0xff); x = Math.floor(x / 256); } return Buffer.from(b); };
const vint = (n) => {
  for (let len = 1; len <= 8; len++) {
    if (n < 2 ** (7 * len) - 1) { const b = Buffer.alloc(len); b.writeUIntBE(n, 0, len); b[0] |= 0x80 >> (len - 1); return b; }
  }
  throw new Error('size too large');
};
const el = (idNum, payload) => { const p = Buffer.isBuffer(payload) ? payload : Buffer.concat(payload); return Buffer.concat([idBytes(idNum), vint(p.length), p]); };
const uint = (idNum, n) => { const bytes = n < 256 ? 1 : n < 65536 ? 2 : n < 16777216 ? 3 : 4; const b = Buffer.alloc(bytes); b.writeUIntBE(n, 0, bytes); return el(idNum, b); };
const str = (idNum, s) => el(idNum, Buffer.from(s, 'utf8'));
const f64 = (idNum, v) => { const b = Buffer.alloc(8); b.writeDoubleBE(v); return el(idNum, b); };

function mux(frames, width, height, frameRate) {
  const clusters = [];
  let cur = null;
  for (const f of frames) {
    if (!cur || f.key) { cur = { t: Math.round(f.t / 1000), blocks: [] }; clusters.push(cur); }   // every keyframe opens a cluster
    cur.blocks.push(f);
  }
  const body = [], cuePts = [];
  let pos = 0;
  for (const c of clusters) {
    cuePts.push({ t: c.t, pos });
    const parts = [uint(0xE7, c.t)];
    for (const f of c.blocks) {
      const head = Buffer.alloc(4);
      head[0] = 0x81;                                   // track 1
      head.writeInt16BE(Math.round(f.t / 1000) - c.t, 1);
      head[3] = f.key ? 0x80 : 0x00;
      parts.push(el(0xA3, Buffer.concat([head, f.d])));
    }
    const cl = el(0x1F43B675, parts);
    body.push(cl); pos += cl.length;
  }
  const cues = el(0x1C53BB6B, cuePts.map((c) => el(0xBB, [
    uint(0xB3, c.t),
    el(0xB7, [uint(0xF7, 1), el(0xF1, (() => { const b = Buffer.alloc(4); b.writeUInt32BE(c.pos); return b; })())]),
  ])));
  const last = frames[frames.length - 1];
  const durationMs = Math.round(last.t / 1000) + Math.round(1000 / frameRate);
  const info = el(0x1549A966, [uint(0x2AD7B1, 1000000), f64(0x4489, durationMs), str(0x4D80, 'tools/record.mjs'), str(0x5741, 'tools/record.mjs')]);
  const tracks = el(0x1654AE6B, [el(0xAE, [
    uint(0xD7, 1), uint(0x73C5, 1), uint(0x83, 1), uint(0x9C, 0), str(0x86, 'V_VP8'), uint(0x23E383, Math.round(1e9 / frameRate)),
    el(0xE0, [uint(0xB0, width), uint(0xBA, height)]),
  ])]);
  const seg = Buffer.concat([info, tracks, ...body, cues]);
  const header = el(0x1A45DFA3, [uint(0x4286, 1), uint(0x42F7, 1), uint(0x42F2, 4), uint(0x42F3, 8), str(0x4282, 'webm'), uint(0x4287, 4), uint(0x4285, 2)]);
  return Buffer.concat([header, idBytes(0x18538067), vint(seg.length), seg]);
}

// ---------------------------------------------------------------- page-side encoder
const PAGE_SETUP = `(async () => {
  const toB64 = (u8) => { let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000)); return btoa(s); };
  const rec = window.__rec = { out: [], err: null, enc: null };
  const cfg = { codec: 'vp8', width: ${W}, height: ${H}, bitrate: ${Math.round(W * H * fps * 0.14)}, framerate: ${fps} };
  const sup = await VideoEncoder.isConfigSupported(cfg);
  if (!sup.supported) throw new Error('WebCodecs VP8 encoder not supported in this browser');
  rec.enc = new VideoEncoder({
    output: (chunk) => { const d = new Uint8Array(chunk.byteLength); chunk.copyTo(d); rec.out.push({ t: chunk.timestamp, key: chunk.type === 'key', d }); },
    error: (e) => { rec.err = e.message || String(e); },
  });
  rec.enc.configure(cfg);
  window.__recFrame = async (b64, i) => {
    if (rec.err) throw new Error('encoder: ' + rec.err);
    const bin = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    const bmp = await createImageBitmap(new Blob([bin], { type: 'image/jpeg' }));
    const vf = new VideoFrame(bmp, { timestamp: Math.round(i * 1e6 / ${fps}), duration: Math.round(1e6 / ${fps}) });
    rec.enc.encode(vf, { keyFrame: i % ${fps * 2} === 0 });
    vf.close(); bmp.close();
    if (rec.enc.encodeQueueSize > 8) await new Promise((r) => setTimeout(r, 15));
  };
  window.__recPull = async () => {
    if (rec.err) throw new Error('encoder: ' + rec.err);
    const o = rec.out; rec.out = [];
    return o.map((c) => ({ t: c.t, key: c.key, d: toB64(c.d) }));
  };
})()`;

/** Runs in the page: wrap the game's events with counters (what the video shows). */
function installCounters() {
  const g = window.__dbg.game, T = window.__t = { weapon: {}, atk: {}, shadow: 0, dash: 0, heal: 0, counter: 0, parry: 0, perfect: 0, block: 0, break: 0, hit: 0, kill: 0, stagger: 0, execute: 0, playerDead: 0, bossDead: 0, hitsOnBoss: 0, shadowHits: 0 };
  const wrap = (name, fn) => { const o = g[name].bind(g); g[name] = (...a) => { fn(...a); return o(...a); }; };
  wrap('onWeapon', (id) => { T.weapon[id] = (T.weapon[id] || 0) + 1; });
  wrap('onShadow', (on) => { if (on) T.shadow++; });
  wrap('onShadowDash', () => { T.dash++; });
  wrap('onHeal', () => { T.heal++; });
  wrap('onCounter', () => { T.counter++; });
  wrap('onBossHit', (res) => { if (T[res] !== undefined) T[res]++; });
  wrap('onBossStaggered', () => { T.stagger++; });
  wrap('executeHit', () => { T.execute++; });
  wrap('onPlayerDead', () => { T.playerDead++; T.endAt = +g.time.toFixed(2); });
  wrap('onBossDead', () => { T.bossDead++; T.endAt = +g.time.toFixed(2); });
  wrap('beginFight', () => { T.fightAt = +g.time.toFixed(2); });
  wrap('playerHitBoss', (d, po, heavy, stop, sha, counter, dash) => { T.hitsOnBoss++; if (g.player.shadow || dash) T.shadowHits++; });
  // round 6: what the video has to show
  T.ult = {}; T.air = {}; T.plunge = 0; T.grab = 0; T.grabThrow = 0; T.phase2 = 0; T.wave = 0; T.dive = 0; T.distort = 0;
  wrap('onUltStart', (w) => { T.ult[w] = (T.ult[w] || 0) + 1; });
  wrap('onAirStart', (k) => { T.air[k] = (T.air[k] || 0) + 1; });
  wrap('onLand', (plunge) => { if (plunge) T.plunge++; });
  wrap('onGrabStart', () => { T.grab++; });
  wrap('onGrabThrow', () => { T.grabThrow++; });
  wrap('onBossPhase2', () => { T.phase2++; });
  wrap('onBossWave', () => { T.wave++; });
  wrap('onBossDive', () => { T.dive++; });
  wrap('distort', () => { T.distort++; });
  const sa = g.boss.startAttack.bind(g.boss);
  g.boss.startAttack = (name) => { T.atk[name] = (T.atk[name] || 0) + 1; return sa(name); };
}

// ---------------------------------------------------------------- run
fs.mkdirSync(path.dirname(outFile), { recursive: true });
const srv = spawn(process.execPath, [path.join(here, 'serve.mjs'), String(port)], { stdio: ['ignore', 'pipe', 'inherit'] });
await new Promise((res, rej) => {
  srv.stdout.on('data', (d) => { if (String(d).includes('http://')) res(); });
  srv.on('exit', (c) => rej(new Error('server exited ' + c)));
  setTimeout(() => rej(new Error('server start timeout')), 8000);
});

const browser = await puppeteer.launch({
  executablePath: chrome, headless: 'new',
  args: ['--use-gl=angle', '--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--disable-gpu-vsync', '--enable-webgl',
    '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--autoplay-policy=no-user-gesture-required',
    `--window-size=${W},${H}`, '--hide-scrollbars', '--mute-audio'],
  defaultViewport: { width: W, height: H, deviceScaleFactor: 1 },
  protocolTimeout: 30 * 60 * 1000,
});

let failed = false;
const frames = [];
let audio = null, wavFile = null;
try {
  const page = await browser.newPage();
  const logs = [];
  page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') logs.push(`[${m.type()}] ${m.text()}`); });
  page.on('pageerror', (e) => logs.push('[pageerror] ' + (e.stack || e.message)));
  const url = `http://127.0.0.1:${port}/?manual=1&bot=1&scale=${scale}${seed ? '&seed=' + seed : ''}${query ? '&' + query : ''}`;
  await page.goto(url, { waitUntil: 'load', timeout: 300000 });
  await page.waitForFunction('window.__shotReady === true || window.__fatal', { timeout: 300000, polling: 250 });
  const fatal = await page.evaluate('window.__fatal || null');
  if (fatal) throw new Error('page fatal: ' + fatal);
  await page.evaluate(PAGE_SETUP);
  await page.evaluate(installCounters);
  // audio: every one-shot / mix call the game makes from here on is logged with the capture clock, and every
  // video frame is logged with its dt and the listener position, so the session can be rendered offline at the end
  await page.evaluate(() => { const g = window.__dbg.game; g.audio.log = []; window.__aframes = []; });

  const pressAt = Math.round(titleSec * fps), sub = Math.max(1, Math.round(60 / fps));      // simulation ticks per video frame
  const t0 = Date.now();
  let stopAt = total, captured = 0;
  for (let i = 0; i < total; i++) {
    captured = i + 1;
    if (i === pressAt) await page.evaluate(() => window.__dbg.press('Enter'));
    await page.evaluate((n, t) => {
      const g = window.__dbg.game;
      window.__dbg.frame(n, 1 / 60);
      window.__aframes.push({ t, dt: n / 60, focus: [g.focus.x, g.focus.y, g.focus.z] });
    }, sub, (i + 1) / fps);
    if (i === pressAt + 1) await page.evaluate(() => window.__dbg.release('Enter'));
    const buf = await page.screenshot({ type: 'jpeg', quality: 90 });
    await page.evaluate((b64, k) => window.__recFrame(b64, k), Buffer.from(buf).toString('base64'), i);
    if (i % 60 === 59 || i === total - 1) {
      const pulled = await page.evaluate(() => window.__recPull());
      for (const c of pulled) frames.push({ t: c.t, key: c.key, d: Buffer.from(c.d, 'base64') });
      const info = await page.evaluate('window.__dbg.info()');
      console.log(`frame ${i + 1}/${total}  ${((Date.now() - t0) / 1000).toFixed(0)}s  ${info.state} t=${info.time}  ${info.p} | ${info.b}`);
      if ((info.state === 'victory' || info.state === 'dead') && stopAt === total) stopAt = Math.min(total, i + 1 + fps * 7);
    }
    if (i + 1 >= stopAt) break;
  }
  const pulled = await page.evaluate(() => window.__recPull());
  for (const c of pulled) frames.push({ t: c.t, key: c.key, d: Buffer.from(c.d, 'base64') });
  const T = await page.evaluate('window.__t');
  console.log('events: ' + JSON.stringify(T));

  // ---------------------------------------------------------------- audio: replay the logged session offline
  if (withAudio) {
    const t1 = Date.now();
    const A = await page.evaluate(async (seconds) => {
      const g = window.__dbg.game, log = g.audio.log, frames = window.__aframes;
      const r = await g.audio.renderOffline({ events: log, frames }, seconds);
      let s = '';
      for (let i = 0; i < r.wav.length; i += 0x8000) s += String.fromCharCode.apply(null, r.wav.subarray(i, i + 0x8000));
      const names = {};
      for (const e of log) names[e.m] = (names[e.m] || 0) + 1;
      return { b64: btoa(s), peak: r.peak, rms: r.rms, hot: r.hot, errors: r.errors, seconds: r.seconds, sampleRate: r.sampleRate, calls: log.length, frames: frames.length, names };
    }, captured / fps);
    audio = A;
    wavFile = outFile.replace(/\.webm$/i, '') + '.wav';
    fs.writeFileSync(wavFile, Buffer.from(A.b64, 'base64'));
    console.log(`audio: ${A.calls} logged calls over ${A.frames} frames -> ${A.seconds.toFixed(2)} s @ ${A.sampleRate} Hz, peak ${A.peak.toFixed(3)} rms ${A.rms.toFixed(3)} hot ${(A.hot * 100).toFixed(2)}%  (${((Date.now() - t1) / 1000).toFixed(1)} s)`);
    console.log('audio events: ' + Object.entries(A.names).map(([k, v]) => `${k}×${v}`).join(' '));
    if (A.errors.length) { failed = true; console.log('audio render errors:\n      ' + A.errors.slice(0, 8).join('\n      ')); }
    if (!(A.rms > 0.01)) { failed = true; console.log('audio is (nearly) silent'); }
  }
  for (const l of logs.slice(0, 30)) console.log('     ' + l);
} catch (e) {
  failed = true;
  console.error('record failed: ' + (e.stack || e.message));
} finally {
  await browser.close();
  srv.kill();
}

if (!frames.length) { console.error('no frames captured'); process.exit(1); }
fs.writeFileSync(outFile, mux(frames, W, H, fps));
console.log(`wrote ${outFile}  (${frames.length} frames, ${(frames.length / fps).toFixed(1)} s, ${(fs.statSync(outFile).size / 1048576).toFixed(1)} MB)` + (failed ? '  WITH ERRORS' : ''));

// ---------------------------------------------------------------- mux: H.264 + AAC in an .mp4 (plays anywhere)
if (audio && wavFile && fs.existsSync(wavFile)) {
  const mp4 = outFile.replace(/\.webm$/i, '') + '.mp4';
  const r = spawnSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-i', outFile, '-i', wavFile,
    '-c:v', 'libx264', '-preset', 'medium', '-crf', '20', '-pix_fmt', 'yuv420p', '-r', String(fps),
    '-c:a', 'aac', '-b:a', '192k', '-shortest', '-movflags', '+faststart', mp4], { encoding: 'utf8' });
  if (r.status === 0 && fs.existsSync(mp4)) console.log(`wrote ${mp4}  (${(fs.statSync(mp4).size / 1048576).toFixed(1)} MB, video + audio)`);
  else { failed = true; console.error('ffmpeg mux failed: ' + (r.stderr || r.error && r.error.message || 'status ' + r.status)); }
}
process.exit(failed ? 1 : 0);
