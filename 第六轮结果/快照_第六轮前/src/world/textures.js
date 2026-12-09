// Texture library: loads the CC0 photo textures when present and otherwise generates tiling PBR sets in code.
import * as THREE from 'three';

const TAU = Math.PI * 2;

function hash2(ix, iy, seed) {
  let h = Math.imul(ix, 374761393) ^ Math.imul(iy, 668265263) ^ Math.imul(seed, 1442695041);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
function vnoise(x, y, px, py, seed) {
  const x0 = Math.floor(x), y0 = Math.floor(y);
  const fx = x - x0, fy = y - y0;
  const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
  const xa = ((x0 % px) + px) % px, xb = (xa + 1) % px;
  const ya = ((y0 % py) + py) % py, yb = (ya + 1) % py;
  const a = hash2(xa, ya, seed), b = hash2(xb, ya, seed), c = hash2(xa, yb, seed), d = hash2(xb, yb, seed);
  return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
}
/** Tiling fractal noise in [0,1]; fx / fy are integer base frequencies. */
export function fbm(u, v, fx, fy, oct, seed) {
  let s = 0, amp = 0.5, tot = 0;
  for (let o = 0; o < oct; o++) {
    s += amp * vnoise(u * fx, v * fy, fx, fy, seed + o * 31);
    tot += amp; amp *= 0.5; fx *= 2; fy *= 2;
  }
  return s / tot;
}

const KINDS = {
  stone(o, u, v, s) {
    const a = fbm(u, v, 4, 4, 5, s), b = fbm(u, v, 16, 16, 4, s + 1), c = fbm(u, v, 64, 64, 3, s + 2);
    const crack = Math.pow(1 - Math.abs(2 * fbm(u, v, 6, 6, 4, s + 3) - 1), 14);
    const base = 0.36 + 0.24 * (a - 0.5) + 0.16 * (b - 0.5) + 0.12 * (c - 0.5);
    const d = 1 - 0.65 * crack, warm = (fbm(u, v, 3, 3, 3, s + 5) - 0.5) * 0.08;
    o.r = (base + warm) * d; o.g = base * d; o.b = (base - warm) * d * 1.02;
    o.h = a * 0.45 + b * 0.35 + c * 0.2 - crack * 0.9; o.rough = 0.8 + 0.16 * (c - 0.5) + 0.1 * crack; o.metal = 0; o.ao = 1 - 0.5 * crack;
  },
  plaster(o, u, v, s) {
    const a = fbm(u, v, 3, 3, 5, s), b = fbm(u, v, 24, 24, 3, s + 1);
    const crack = Math.pow(1 - Math.abs(2 * fbm(u, v, 5, 5, 4, s + 3) - 1), 18);
    const stain = Math.max(0, fbm(u, v, 2, 2, 4, s + 7) - 0.5) * 2;
    const base = (0.56 + 0.2 * (a - 0.5) + 0.08 * (b - 0.5) - 0.16 * stain) * (1 - 0.6 * crack);
    o.r = base; o.g = base * 0.97; o.b = base * 0.9;
    o.h = a * 0.3 + b * 0.2 - crack * 0.8; o.rough = 0.9; o.metal = 0; o.ao = 1 - 0.4 * crack;
  },
  brick(o, u, v, s) {
    const rows = 8, cols = 4;
    const ry = v * rows, row = Math.floor(ry), fy = ry - row;
    const rx = u * cols + (row % 2) * 0.5, ci = Math.floor(rx), fx = rx - ci;
    const mortar = fx < 0.04 || fx > 0.96 || fy < 0.08 || fy > 0.92;
    const id = hash2(((ci % cols) + cols) % cols, row, s), n = fbm(u, v, 32, 32, 3, s + 1);
    if (mortar) { o.r = 0.33; o.g = 0.31; o.b = 0.28; o.h = 0.25 + 0.1 * n; o.ao = 0.7; }
    else { const k = 0.75 + 0.5 * id + 0.2 * (n - 0.5); o.r = 0.34 * k; o.g = 0.17 * k; o.b = 0.13 * k; o.h = 0.8 + 0.2 * n + 0.1 * id; o.ao = 1; }
    o.rough = 0.86; o.metal = 0;
  },
  wood(o, u, v, s) {
    const planks = 4, pu = u * planks, pi = Math.floor(pu), pf = pu - pi;
    const g1 = fbm(u, v, 64, 4, 4, s + pi * 7), g2 = fbm(u, v, 8, 2, 3, s + 3);
    const ring = 0.5 + 0.5 * Math.sin((u * planks * 6 + g2 * 3) * TAU);
    let k = (0.55 + 0.5 * g1 + 0.12 * ring) * (0.85 + 0.3 * hash2(pi, 0, s));
    const seam = pf < 0.03 || pf > 0.97;
    if (seam) k *= 0.35;
    o.r = 0.36 * k; o.g = 0.25 * k; o.b = 0.16 * k;
    o.h = (seam ? 0 : 0.6) + 0.3 * g1 + 0.1 * ring; o.rough = 0.72 + 0.2 * (g1 - 0.5); o.metal = 0; o.ao = seam ? 0.5 : 1;
  },
  tile(o, u, v, s) {
    const N = 6, tf = u * N - Math.floor(u * N);
    const ridge = Math.pow(Math.abs(Math.sin(tf * Math.PI)), 0.6);
    const ty = v * 6, lap = 1 - (ty - Math.floor(ty));
    const n = fbm(u, v, 32, 32, 3, s), moss = Math.max(0, fbm(u, v, 5, 5, 4, s + 2) - 0.55) * 2.2;
    const base = 0.2 + 0.08 * (n - 0.5) + 0.05 * lap;
    o.r = base * (1 - moss * 0.5); o.g = base * 1.02 + moss * 0.06; o.b = base * 1.06 * (1 - moss * 0.6);
    o.h = ridge * 0.7 + lap * 0.3 + 0.05 * n; o.rough = 0.62 + 0.2 * moss + 0.1 * (n - 0.5); o.metal = 0; o.ao = 0.55 + 0.45 * ridge;
  },
  metal(o, u, v, s) {
    const a = fbm(u, v, 6, 6, 5, s), n = fbm(u, v, 48, 48, 3, s + 1);
    const rust = Math.min(1, Math.max(0, (a - 0.52) * 5)), base = 0.3 + 0.12 * (n - 0.5);
    o.r = base * (1 - rust) + 0.36 * rust; o.g = base * (1 - rust) + 0.19 * rust; o.b = base * 1.03 * (1 - rust) + 0.09 * rust;
    o.h = 0.5 + 0.3 * rust * n + 0.1 * n; o.rough = 0.38 + 0.5 * rust + 0.1 * (n - 0.5); o.metal = 1 - rust * 0.85; o.ao = 1;
  },
  cloth(o, u, v, s) {
    const wx = Math.sin(u * TAU * 80), wy = Math.sin(v * TAU * 80);
    const weave = 0.5 + 0.25 * (wx * wy + 0.5 * (wx + wy)), n = fbm(u, v, 6, 6, 4, s);
    const k = 0.62 + 0.25 * (weave - 0.5) + 0.25 * (n - 0.5);
    o.r = o.g = o.b = 0.5 * k; o.h = weave; o.rough = 0.93; o.metal = 0; o.ao = 1;
  },
  dirt(o, u, v, s) {
    const a = fbm(u, v, 4, 4, 6, s), b = fbm(u, v, 32, 32, 3, s + 1);
    const peb = Math.pow(Math.max(0, fbm(u, v, 48, 48, 2, s + 2) - 0.62) * 2.6, 1.5);
    const k = 0.7 + 0.6 * (a - 0.5) + 0.3 * (b - 0.5);
    o.r = 0.25 * k + 0.1 * peb; o.g = 0.2 * k + 0.1 * peb; o.b = 0.15 * k + 0.1 * peb;
    o.h = a * 0.5 + b * 0.3 + peb * 0.6; o.rough = 0.95 - 0.1 * peb; o.metal = 0; o.ao = 1;
  },
  bark(o, u, v, s) {
    const rid = 1 - Math.abs(2 * fbm(u, v, 12, 3, 4, s) - 1), n = fbm(u, v, 48, 12, 3, s + 1);
    const k = 0.35 + 0.65 * Math.pow(rid, 2) + 0.2 * (n - 0.5);
    o.r = 0.26 * k; o.g = 0.21 * k; o.b = 0.17 * k; o.h = rid * 0.8 + 0.2 * n; o.rough = 0.95; o.metal = 0; o.ao = 0.5 + 0.5 * rid;
  },
  paper(o, u, v, s) {
    const n = fbm(u, v, 40, 40, 3, s), a = fbm(u, v, 5, 5, 3, s + 1), k = 0.85 + 0.2 * (n - 0.5) + 0.15 * (a - 0.5);
    o.r = 0.86 * k; o.g = 0.8 * k; o.b = 0.66 * k; o.h = n; o.rough = 0.86; o.metal = 0; o.ao = 1;
  },
  ceramic(o, u, v, s) {
    const a = fbm(u, v, 5, 5, 4, s), cr = Math.pow(1 - Math.abs(2 * fbm(u, v, 10, 10, 3, s + 1) - 1), 16), k = 0.8 + 0.4 * (a - 0.5);
    o.r = 0.15 * k; o.g = 0.22 * k; o.b = 0.2 * k; o.h = 0.5 - cr * 0.5; o.rough = 0.22 + 0.4 * cr + 0.1 * (a - 0.5); o.metal = 0; o.ao = 1;
  },
  ash(o, u, v, s) {
    const n = fbm(u, v, 64, 64, 3, s), a = fbm(u, v, 6, 6, 3, s + 1), k = 0.75 + 0.4 * (n - 0.5) + 0.2 * (a - 0.5);
    o.r = 0.5 * k; o.g = 0.49 * k; o.b = 0.47 * k; o.h = n; o.rough = 1; o.metal = 0; o.ao = 1;
  },
  charcoal(o, u, v, s) {
    const rid = 1 - Math.abs(2 * fbm(u, v, 8, 8, 4, s) - 1), n = fbm(u, v, 64, 64, 2, s + 1), k = 0.5 + 0.8 * Math.pow(rid, 3) + 0.3 * (n - 0.5);
    o.r = o.g = o.b = 0.09 * k; o.h = rid; o.rough = 0.9; o.metal = 0; o.ao = 0.6 + 0.4 * rid;
  },
  moss(o, u, v, s) {
    const a = fbm(u, v, 6, 6, 5, s), n = fbm(u, v, 48, 48, 3, s + 1), k = 0.7 + 0.6 * (a - 0.5) + 0.4 * (n - 0.5);
    o.r = 0.2 * k; o.g = 0.3 * k; o.b = 0.1 * k; o.h = a * 0.6 + n * 0.4; o.rough = 0.95; o.metal = 0; o.ao = 1;
  },
  leather(o, u, v, s) {
    const rid = 1 - Math.abs(2 * fbm(u, v, 24, 24, 3, s) - 1), a = fbm(u, v, 5, 5, 4, s + 1), k = 0.7 + 0.4 * (a - 0.5) + 0.3 * (1 - rid);
    o.r = 0.3 * k; o.g = 0.2 * k; o.b = 0.14 * k; o.h = 1 - rid; o.rough = 0.5 + 0.25 * (a - 0.5); o.metal = 0; o.ao = 1;
  },
  // thatch: bundles of straw running along v, overlapping in ragged courses
  straw(o, u, v, s) {
    const N = 22, cu = u * N + (fbm(u, v, 3, 6, 2, s + 4) - 0.5) * 1.2, ci = Math.floor(cu), fu = cu - ci;
    const id = hash2(((ci % N) + N) % N, 0, s);
    const prof = Math.pow(Math.sin(Math.PI * Math.min(1, Math.max(0, fu))), 0.55);
    const fib = fbm(u, v, 96, 6, 3, s + ci * 3), blot = fbm(u, v, 4, 4, 4, s + 9);
    const course = v * 3 + id * 0.7, lap = 1 - (course - Math.floor(course));          // each course darkens into the one below
    const k = (0.42 + 0.5 * id) * (0.55 + 0.45 * prof) * (0.7 + 0.5 * fib) * (0.55 + 0.45 * lap) * (0.75 + 0.5 * blot);
    o.r = 0.5 * k; o.g = 0.4 * k; o.b = 0.23 * k;
    o.h = prof * 0.75 + fib * 0.25 - (1 - lap) * 0.35; o.rough = 0.82 + 0.14 * fib; o.metal = 0; o.ao = 0.35 + 0.65 * prof;
  },
  // woven bamboo strips, over and under
  wicker(o, u, v, s) {
    const N = 9, ci = Math.floor(u * N), cj = Math.floor(v * N), fu = u * N - ci, fv = v * N - cj;
    const over = ((ci + cj) & 1) === 0, n = fbm(u, v, 48, 48, 3, s + 1);
    const pa = Math.sin(Math.PI * fu), pb = Math.sin(Math.PI * fv);
    const h = over ? Math.pow(pb, 0.6) * (0.6 + 0.4 * pa) : Math.pow(pa, 0.6) * (0.6 + 0.4 * pb) * 0.8;
    const id = over ? hash2(ci, 0, s) : hash2(0, cj, s + 5);
    const k = (0.5 + 0.45 * id) * (0.45 + 0.55 * h) * (0.85 + 0.3 * n);
    o.r = 0.4 * k; o.g = 0.3 * k; o.b = 0.17 * k;
    o.h = h; o.rough = 0.6 + 0.25 * n; o.metal = 0; o.ao = 0.4 + 0.6 * h;
  },
};

const clamp255 = (x) => (x < 0 ? 0 : x > 1 ? 255 : (x * 255 + 0.5) | 0);

function finish(t, srgb, repeat, aniso) {
  t.flipY = false;
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.wrapS = t.wrapT = repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  t.anisotropy = aniso;
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  return t;
}

function normalFromHeights(h, n, strength, aniso, repeat = true) {
  const out = new Uint8Array(n * n * 4);
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const hl = h[j * n + ((i - 1 + n) % n)], hr = h[j * n + ((i + 1) % n)];
      const hu = h[((j - 1 + n) % n) * n + i], hd = h[((j + 1) % n) * n + i];
      let nx = (hl - hr) * strength, ny = (hd - hu) * strength, nz = 1;
      const l = 1 / Math.hypot(nx, ny, nz);
      const k = (j * n + i) * 4;
      out[k] = clamp255(nx * l * 0.5 + 0.5); out[k + 1] = clamp255(ny * l * 0.5 + 0.5); out[k + 2] = clamp255(nz * l * 0.5 + 0.5); out[k + 3] = 255;
    }
  }
  return finish(new THREE.DataTexture(out, n, n, THREE.RGBAFormat), false, repeat, aniso);
}

/** Generate one tiling PBR set (albedo / normal / AO-roughness-metalness) of the given kind. */
export function generateSet(kind, n, seed, aniso) {
  const col = new Uint8Array(n * n * 4), arm = new Uint8Array(n * n * 4), h = new Float32Array(n * n);
  const o = { r: 0, g: 0, b: 0, h: 0, rough: 1, metal: 0, ao: 1 }, fn = KINDS[kind] || KINDS.stone;
  let hmin = 1e9, hmax = -1e9;
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      fn(o, i / n, j / n, seed);
      const k = j * n + i;
      col[k * 4] = clamp255(o.r); col[k * 4 + 1] = clamp255(o.g); col[k * 4 + 2] = clamp255(o.b); col[k * 4 + 3] = 255;
      arm[k * 4] = clamp255(o.ao); arm[k * 4 + 1] = clamp255(o.rough); arm[k * 4 + 2] = clamp255(o.metal); arm[k * 4 + 3] = 255;
      h[k] = o.h; if (o.h < hmin) hmin = o.h; if (o.h > hmax) hmax = o.h;
    }
  }
  const s = 1 / Math.max(1e-5, hmax - hmin);
  for (let k = 0; k < h.length; k++) h[k] = (h[k] - hmin) * s;
  return {
    map: finish(new THREE.DataTexture(col, n, n, THREE.RGBAFormat), true, true, aniso),
    normalMap: normalFromHeights(h, n, 3.0, aniso),
    armMap: finish(new THREE.DataTexture(arm, n, n, THREE.RGBAFormat), false, true, aniso),
    generated: true,
  };
}

function canvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return c;
}
function canvasTexture(c, srgb, aniso, repeat = false) {
  const t = new THREE.CanvasTexture(c);
  return finish(t, srgb, repeat, aniso);
}
/** Tangent-space normal map from the luminance of a canvas (white = raised). */
function normalFromCanvas(src, strength, aniso, repeat = false) {
  const w = src.width, h = src.height;
  const d = src.getContext('2d').getImageData(0, 0, w, h).data;
  const hh = new Float32Array(w * h);
  for (let k = 0; k < w * h; k++) hh[k] = d[k * 4] / 255;
  const out = canvas(w, h), g = out.getContext('2d'), img = g.createImageData(w, h), o = img.data;
  for (let j = 0; j < h; j++) {
    for (let i = 0; i < w; i++) {
      const hl = hh[j * w + Math.max(0, i - 1)], hr = hh[j * w + Math.min(w - 1, i + 1)];
      const hu = hh[Math.max(0, j - 1) * w + i], hd = hh[Math.min(h - 1, j + 1) * w + i];
      let nx = (hl - hr) * strength, ny = (hd - hu) * strength;
      const l = 1 / Math.hypot(nx, ny, 1), k = (j * w + i) * 4;
      o[k] = clamp255(nx * l * 0.5 + 0.5); o[k + 1] = clamp255(ny * l * 0.5 + 0.5); o[k + 2] = clamp255(l * 0.5 + 0.5); o[k + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);
  return canvasTexture(out, false, aniso, repeat);
}
function speckle(g, w, h, n, seed, colors, maxR) {
  for (let i = 0; i < n; i++) {
    const x = hash2(i, 1, seed) * w, y = hash2(i, 2, seed) * h, r = 0.4 + hash2(i, 3, seed) * maxR;
    g.fillStyle = colors[(hash2(i, 4, seed) * colors.length) | 0];
    g.globalAlpha = 0.15 + hash2(i, 5, seed) * 0.5;
    g.beginPath(); g.ellipse(x, y, r, r * (0.5 + hash2(i, 6, seed)), hash2(i, 7, seed) * 3.14, 0, TAU); g.fill();
  }
  g.globalAlpha = 1;
}
const FONT_BRUSH = '"Ma Shan Zheng", "KaiTi", "STKaiti", "Kaiti SC", serif';
const FONT_SERIF = '"ZCOOL XiaoWei", "Noto Serif SC", "Songti SC", "SimSun", serif';

export class TextureLib {
  constructor(renderer, assets) {
    this.aniso = Math.min(8, renderer.r.capabilities.getMaxAnisotropy());
    this.assets = assets;
    this.sets = {};
    this.special = {};
    this.genSize = 512;
  }

  /** Load (or generate) the PBR set for a material name. */
  async set(name, kind, seed, genOnly = false) {
    const base = `assets/textures/${name}`;
    const [map, nrm, arm] = genOnly ? [null, null, null] : await Promise.all([
      this.assets.texture(`${base}_col.jpg`, true), this.assets.texture(`${base}_nrm.jpg`, false), this.assets.texture(`${base}_arm.jpg`, false),
    ]);
    if (map) {
      this.sets[name] = { map, normalMap: nrm, armMap: arm, generated: false };
    } else {
      this.sets[name] = generateSet(kind, this.genSize, seed, this.aniso);
    }
    return this.sets[name];
  }
  get(name) { return this.sets[name] || null; }

  async initFonts() {
    if (!document.fonts || !document.fonts.load) return;
    const wait = (f) => Promise.race([document.fonts.load(f, '伏魔殿'), new Promise((r) => setTimeout(r, 2500))]).catch(() => {});
    await Promise.all([wait('300px "Ma Shan Zheng"'), wait('44px "ZCOOL XiaoWei"')]);
  }

  buildSpecials() {
    const A = this.aniso, S = this.special;

    // --- door / window lattice: wooden bars over glowing paper
    {
      const n = 256, hgt = canvas(n, n), g = hgt.getContext('2d');
      g.fillStyle = '#000'; g.fillRect(0, 0, n, n);
      g.strokeStyle = '#fff'; g.lineCap = 'square';
      g.lineWidth = 14; g.strokeRect(0, 0, n, n);
      const cell = n / 4;
      for (let cy = 0; cy < 4; cy++) {
        for (let cx = 0; cx < 4; cx++) {
          const x = cx * cell + cell / 2, y = cy * cell + cell / 2;
          g.lineWidth = 5; g.strokeRect(cx * cell + 2.5, cy * cell + 2.5, cell - 5, cell - 5);
          g.beginPath(); g.moveTo(x, y - 17); g.lineTo(x + 17, y); g.lineTo(x, y + 17); g.lineTo(x - 17, y); g.closePath(); g.stroke();
          g.beginPath(); g.moveTo(x, y - 17); g.lineTo(x, y - cell / 2); g.moveTo(x, y + 17); g.lineTo(x, y + cell / 2);
          g.moveTo(x - 17, y); g.lineTo(x - cell / 2, y); g.moveTo(x + 17, y); g.lineTo(x + cell / 2, y); g.stroke();
        }
      }
      const d = g.getImageData(0, 0, n, n).data;
      const col = canvas(n, n), gc = col.getContext('2d'), emi = canvas(n, n), ge = emi.getContext('2d');
      const ic = gc.createImageData(n, n), ie = ge.createImageData(n, n);
      for (let j = 0; j < n; j++) {
        for (let i = 0; i < n; i++) {
          const k = (j * n + i) * 4, bar = d[k] / 255, paper = 1 - bar;
          const nz = 0.75 + 0.5 * (fbm(i / n, j / n, 24, 24, 3, 91) - 0.5), glow = (0.55 + 0.45 * fbm(i / n, j / n, 3, 3, 3, 92)) * paper;
          ic[k] = clamp255((0.2 * bar + 0.78 * paper) * nz); ic[k + 1] = clamp255((0.12 * bar + 0.6 * paper) * nz); ic[k + 2] = clamp255((0.07 * bar + 0.38 * paper) * nz); ic[k + 3] = 255;
          ie[k] = clamp255(glow); ie[k + 1] = clamp255(glow * 0.82); ie[k + 2] = clamp255(glow * 0.55); ie[k + 3] = 255;
        }
      }
      gc.putImageData(ic, 0, 0); ge.putImageData(ie, 0, 0);
      S.lattice = { map: canvasTexture(col, true, A, true), emissiveMap: canvasTexture(emi, true, A, true), normalMap: normalFromCanvas(hgt, 5, A, true) };
    }

    // --- name plaque: gold calligraphy on dark lacquer
    {
      const w = 1024, h = 384;
      const col = canvas(w, h), g = col.getContext('2d');
      const grd = g.createLinearGradient(0, 0, 0, h);
      grd.addColorStop(0, '#0d1016'); grd.addColorStop(1, '#07080b');
      g.fillStyle = grd; g.fillRect(0, 0, w, h);
      speckle(g, w, h, 260, 11, ['#151a22', '#050608', '#1b1610'], 26);
      g.strokeStyle = '#7c5d28'; g.lineWidth = 7; g.strokeRect(26, 26, w - 52, h - 52);
      g.strokeStyle = '#3d2e14'; g.lineWidth = 2; g.strokeRect(40, 40, w - 80, h - 80);
      g.textAlign = 'center'; g.textBaseline = 'middle';
      g.font = `290px ${FONT_BRUSH}`;
      const gold = g.createLinearGradient(0, 60, 0, h - 60);
      gold.addColorStop(0, '#e9c877'); gold.addColorStop(0.55, '#b98d3c'); gold.addColorStop(1, '#7a5a22');
      g.shadowColor = 'rgba(0,0,0,0.9)'; g.shadowBlur = 14; g.shadowOffsetY = 5;
      g.fillStyle = gold;
      const chars = ['伏', '魔', '殿'], step = 300;
      chars.forEach((ch, i) => g.fillText(ch, w / 2 + (i - 1) * step, h / 2 + 8));
      g.shadowColor = 'transparent';
      speckle(g, w, h, 380, 12, ['#0a0c10', '#06070a'], 7);     // wear
      const hgt = canvas(w, h), gh = hgt.getContext('2d');
      gh.fillStyle = '#404040'; gh.fillRect(0, 0, w, h);
      gh.fillStyle = '#fff'; gh.textAlign = 'center'; gh.textBaseline = 'middle'; gh.font = `290px ${FONT_BRUSH}`;
      gh.filter = 'blur(2px)';
      chars.forEach((ch, i) => gh.fillText(ch, w / 2 + (i - 1) * step, h / 2 + 8));
      gh.filter = 'none';
      S.plaque = { map: canvasTexture(col, true, A), normalMap: normalFromCanvas(hgt, 6, A) };
    }

    // --- stele face: engraved inscription
    {
      const w = 512, h = 1024;
      const col = canvas(w, h), g = col.getContext('2d');
      g.fillStyle = '#5d5c58'; g.fillRect(0, 0, w, h);
      speckle(g, w, h, 900, 21, ['#6b6a65', '#4c4b47', '#55584f', '#3f3e3b'], 30);
      const hgt = canvas(w, h), gh = hgt.getContext('2d');
      gh.fillStyle = '#b0b0b0'; gh.fillRect(0, 0, w, h);
      const lines = ['岁在甲子夜雨倾盆', '魔自殿出镇寺封门', '守寺人铸铁面以镇', '凡持刃入者皆无生', '后世勿启勿视勿言'];
      g.textAlign = 'center'; g.textBaseline = 'middle'; gh.textAlign = 'center'; gh.textBaseline = 'middle';
      g.font = gh.font = `62px ${FONT_SERIF}`;
      const x0 = w - 74, dx = 88, y0 = 110, dy = 96;
      lines.forEach((ln, c) => {
        for (let i = 0; i < ln.length; i++) {
          const x = x0 - c * dx, y = y0 + i * dy;
          g.fillStyle = 'rgba(18,17,15,0.82)'; g.fillText(ln[i], x, y);
          gh.fillStyle = '#101010'; gh.fillText(ln[i], x, y);
        }
      });
      speckle(g, w, h, 500, 22, ['#6b6a65', '#4c4b47', '#55584f'], 22);
      S.stele = { map: canvasTexture(col, true, A), normalMap: normalFromCanvas(hgt, 4, A) };
    }

    // --- paper lantern glow (v = along the lantern, u = around it)
    {
      const n = 256, c = canvas(n, n), g = c.getContext('2d'), img = g.createImageData(n, n);
      for (let j = 0; j < n; j++) {
        for (let i = 0; i < n; i++) {
          const u = i / n, v = j / n, k = (j * n + i) * 4;
          const core = Math.exp(-Math.pow((v - 0.56) / 0.3, 2)), rib = 0.72 + 0.28 * Math.pow(0.5 + 0.5 * Math.cos(u * TAU * 12), 0.5);
          const nz = 0.85 + 0.3 * (fbm(u, v, 6, 6, 3, 31) - 0.5), val = (0.16 + 0.84 * core) * rib * nz;
          img.data[k] = clamp255(val); img.data[k + 1] = clamp255(val * 0.62); img.data[k + 2] = clamp255(val * 0.3); img.data[k + 3] = 255;
        }
      }
      g.putImageData(img, 0, 0);
      S.lantern = { emissiveMap: canvasTexture(c, true, A, true) };
    }

    // --- warm interior glow behind the doors
    {
      const n = 128, c = canvas(n, n), g = c.getContext('2d');
      const grd = g.createRadialGradient(n / 2, n * 0.72, 4, n / 2, n * 0.62, n * 0.75);
      grd.addColorStop(0, '#ffd9a0'); grd.addColorStop(0.45, '#c8742c'); grd.addColorStop(1, '#2a0f04');
      g.fillStyle = grd; g.fillRect(0, 0, n, n);
      S.glow = { emissiveMap: canvasTexture(c, true, A) };
    }

    // --- shared tiling noise (R: low fbm, G: high fbm, B: ridged, A: white)
    {
      const n = 256, d = new Uint8Array(n * n * 4);
      for (let j = 0; j < n; j++) {
        for (let i = 0; i < n; i++) {
          const u = i / n, v = j / n, k = (j * n + i) * 4;
          d[k] = clamp255(fbm(u, v, 4, 4, 5, 1)); d[k + 1] = clamp255(fbm(u, v, 16, 16, 4, 2));
          d[k + 2] = clamp255(1 - Math.abs(2 * fbm(u, v, 8, 8, 4, 3) - 1)); d[k + 3] = clamp255(hash2(i, j, 4));
        }
      }
      const t = finish(new THREE.DataTexture(d, n, n, THREE.RGBAFormat), false, true, 1);
      S.noise = t;
    }

    // --- sprites
    {
      const n = 128, c = canvas(n, n), g = c.getContext('2d'), img = g.createImageData(n, n);
      for (let j = 0; j < n; j++) {
        for (let i = 0; i < n; i++) {
          const u = i / n, v = j / n, dx = u - 0.5, dy = v - 0.5, r = Math.hypot(dx, dy) * 2;
          const a = Math.max(0, 1 - r), nz = fbm(u, v, 5, 5, 4, 51);
          const soft = a * a * (3 - 2 * a), puff = Math.max(0, soft * (0.35 + 1.1 * nz) - 0.06);
          const k = (j * n + i) * 4;
          img.data[k] = img.data[k + 1] = img.data[k + 2] = 255; img.data[k + 3] = clamp255(puff);
        }
      }
      g.putImageData(img, 0, 0);
      S.smoke = canvasTexture(c, false, 1);
      S.smoke.wrapS = S.smoke.wrapT = THREE.ClampToEdgeWrapping;
    }
    {
      const n = 64, c = canvas(n, n), g = c.getContext('2d');
      const grd = g.createRadialGradient(n / 2, n / 2, 0, n / 2, n / 2, n / 2);
      grd.addColorStop(0, 'rgba(255,255,255,1)'); grd.addColorStop(0.25, 'rgba(255,255,255,0.55)'); grd.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = grd; g.fillRect(0, 0, n, n);
      S.dot = canvasTexture(c, false, 1);
      S.dot.wrapS = S.dot.wrapT = THREE.ClampToEdgeWrapping;
    }
    return S;
  }
}
