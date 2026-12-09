// Procedural skinned-mesh builder: lofts of elliptical rings, weighted to the rig's bones.
import * as THREE from 'three';
import { B } from './rig.js';

/** Cardinal-spline resampling of a ring list (centres and half-axes); weights are blended when they are plain objects. */
function resample(rings, sub) {
  if (sub <= 1 || rings.length < 2) return rings;
  const n = rings.length, T = 0.3, out = [];
  const cr = (a, b, c, d, t) => {
    const o = [];
    for (let k = 0; k < 3; k++) {
      const m1 = T * (c[k] - a[k]), m2 = T * (d[k] - b[k]), t2 = t * t, t3 = t2 * t;
      o.push((2 * t3 - 3 * t2 + 1) * b[k] + (t3 - 2 * t2 + t) * m1 + (-2 * t3 + 3 * t2) * c[k] + (t3 - t2) * m2);
    }
    return o;
  };
  const mixW = (a, b, t) => {
    if (typeof a === 'function' || typeof b === 'function' || !a || !b) return t < 0.5 ? a : b;
    const o = {};
    for (const k in a) o[k] = (o[k] || 0) + a[k] * (1 - t);
    for (const k in b) o[k] = (o[k] || 0) + b[k] * t;
    return o;
  };
  for (let i = 0; i < n - 1; i++) {
    const p0 = rings[Math.max(0, i - 1)], p1 = rings[i], p2 = rings[i + 1], p3 = rings[Math.min(n - 1, i + 2)];
    for (let s = 0; s < sub; s++) {
      const t = s / sub;
      out.push({ c: cr(p0.c, p1.c, p2.c, p3.c, t), u: cr(p0.u, p1.u, p2.u, p3.u, t), v: cr(p0.v, p1.v, p2.v, p3.v, t), w: mixW(p1.w, p2.w, t) });
    }
  }
  out.push(rings[n - 1]);
  return out;
}

export class SkinBuilder {
  constructor(rig) {
    this.rig = rig;
    this.groups = new Map();
    this.seams = [];
  }
  _g(mat) {
    let g = this.groups.get(mat);
    if (!g) { g = { pos: [], uv: [], col: [], si: [], sw: [], idx: [], n: 0, colored: false }; this.groups.set(mat, g); }
    return g;
  }
  _vert(g, p, uv, w, a, c) {
    g.pos.push(p[0], p[1], p[2]); g.uv.push(uv[0], uv[1]);
    if (c) { g.col.push(c[0], c[1], c[2]); g.colored = true; } else g.col.push(1, 1, 1);
    const ws = typeof w === 'function' ? w(a, p) : w || { root: 1 };
    const ent = Object.entries(ws).filter((e) => e[1] > 0.001).sort((x, y) => y[1] - x[1]).slice(0, 4);
    let tot = 0; for (const e of ent) tot += e[1];
    for (let k = 0; k < 4; k++) {
      if (k < ent.length) { const i = B[ent[k][0]]; if (i === undefined) throw new Error('unknown bone ' + ent[k][0]); g.si.push(i); g.sw.push(ent[k][1] / tot); }
      else { g.si.push(0); g.sw.push(0); }
    }
    return g.n++;
  }

  /**
   * Loft through rings. ring: { c: [x,y,z], u: [x,y,z], v: [x,y,z], w } where u / v span the ring's ellipse
   * and w is { bone: weight } or (angle, position) => { bone: weight }.
   * opt.sub > 1 resamples the rings along a cardinal spline (smooth silhouettes); opt.mod(p, angle, ring, rings) edits each
   * vertex in place (folds, wrinkles); opt.col(p, angle, ring, rings) returns a vertex colour (baked occlusion / grime).
   */
  loft(mat, rings, opt = {}) {
    const g = this._g(mat), seg = opt.seg || 12, flat = !!opt.flat, tile = opt.tile || 0.6;
    // a0 / a1: partial arc (an open panel instead of a closed ring); jag: ragged hem on the last ring
    const a0 = opt.a0 || 0, a1 = opt.a1 === undefined ? Math.PI * 2 : opt.a1, open = a1 - a0 < Math.PI * 2 - 1e-4;
    const jag = opt.jag || 0, seed = opt.seed || 1;
    const hsh = (i) => { const x = Math.sin((i % seg) * 12.9898 + seed * 78.233) * 43758.5453; return x - Math.floor(x); };
    const R = resample(rings.map((r) => ({ c: r.c, u: r.u, v: r.v, w: r.w })), opt.sub || 1)
      .map((r) => Object.assign(r, { len: Math.hypot(r.u[0], r.u[1], r.u[2]) + Math.hypot(r.v[0], r.v[1], r.v[2]) }));
    const d = [R[1].c[0] - R[0].c[0], R[1].c[1] - R[0].c[1], R[1].c[2] - R[0].c[2]];
    const uxv = [R[0].u[1] * R[0].v[2] - R[0].u[2] * R[0].v[1], R[0].u[2] * R[0].v[0] - R[0].u[0] * R[0].v[2], R[0].u[0] * R[0].v[1] - R[0].u[1] * R[0].v[0]];
    const flip = (uxv[0] * d[0] + uxv[1] * d[1] + uxv[2] * d[2] > 0) !== !!opt.flip;
    const start = [], P = [], UV = [], C = [];
    let vlen = 0;
    for (let r = 0; r < R.length; r++) {
      const q = R[r], last = r === R.length - 1;
      if (r > 0) vlen += Math.hypot(q.c[0] - R[r - 1].c[0], q.c[1] - R[r - 1].c[1], q.c[2] - R[r - 1].c[2]);
      // opt.uRep pins the number of texture repeats around the ring (radial ribs that converge on the apex),
      // opt.tileV is the repeat length along the loft
      const uRep = opt.uRep || Math.max(1, Math.round((q.len * 1.57) / tile));
      start.push(g.n);
      for (let i = 0; i <= seg; i++) {
        const a = a0 + (i / seg) * (a1 - a0), ca = Math.cos(a), sa = Math.sin(a);
        let k = 1, dy = 0;
        if (jag && last) { const h = hsh(i); k = 1 + jag * 1.6 * (h - 0.5); dy = -jag * (0.3 + 1.7 * hsh(i + 91)); }
        const p = [q.c[0] + (q.u[0] * ca + q.v[0] * sa) * k, q.c[1] + (q.u[1] * ca + q.v[1] * sa) * k + dy, q.c[2] + (q.u[2] * ca + q.v[2] * sa) * k];
        const uv = [(i / seg) * uRep, vlen / (opt.tileV || tile)];
        if (opt.mod) opt.mod(p, a, r, R.length);
        P.push(p); UV.push(uv);
        const c = opt.col ? opt.col(p, a, r, R.length) : null;
        if (c) C.push(c); else C.push(null);
        this._vert(g, p, uv, q.w, a, c);
      }
      if (!flat && !open) this.seams.push([g, start[r], start[r] + seg]);
    }
    const tri = (a, b, c) => { if (flip) g.idx.push(a, c, b); else g.idx.push(a, b, c); };
    for (let r = 0; r < R.length - 1; r++) {
      for (let i = 0; i < seg; i++) {
        const a = start[r] + i, b = a + 1, c = start[r + 1] + i, e = c + 1;
        if (flat) {
          const q0 = this._vert(g, P[(r * (seg + 1)) + i], UV[r * (seg + 1) + i], R[r].w, a0 + (i / seg) * (a1 - a0), C[(r * (seg + 1)) + i]);
          const q1 = this._vert(g, P[(r * (seg + 1)) + i + 1], UV[r * (seg + 1) + i + 1], R[r].w, a0 + ((i + 1) / seg) * (a1 - a0), C[(r * (seg + 1)) + i + 1]);
          const q2 = this._vert(g, P[((r + 1) * (seg + 1)) + i], UV[(r + 1) * (seg + 1) + i], R[r + 1].w, a0 + (i / seg) * (a1 - a0), C[((r + 1) * (seg + 1)) + i]);
          const q3 = this._vert(g, P[((r + 1) * (seg + 1)) + i + 1], UV[(r + 1) * (seg + 1) + i + 1], R[r + 1].w, a0 + ((i + 1) / seg) * (a1 - a0), C[((r + 1) * (seg + 1)) + i + 1]);
          tri(q0, q2, q1); tri(q1, q2, q3);
        } else { tri(a, c, b); tri(b, c, e); }
      }
    }
    const cap = (r, top) => {
      const q = R[r], c = this._vert(g, q.c, [0.5, top ? vlen / tile : 0], q.w, 0, opt.col ? opt.col(q.c, 0, r, R.length) : null);
      for (let i = 0; i < seg; i++) {
        const a = start[r] + i, b = a + 1;
        if (top) tri(c, b, a); else tri(c, a, b);
      }
    };
    if (!open) {
      if (opt.capStart) cap(0, false);
      if (opt.capEnd) cap(R.length - 1, true);
    }
    return this;
  }

  /** Vertical tube. rings: [y, x, z, rx, rz, w] */
  tube(mat, rings, opt = {}) {
    return this.loft(mat, rings.map((r) => ({ c: [r[1], r[0], r[2]], u: [r[3], 0, 0], v: [0, 0, r[4]], w: r[5] })), opt);
  }
  /** Loft along Z. rings: [z, x, y, rx, ry, w] */
  zloft(mat, rings, opt = {}) {
    return this.loft(mat, rings.map((r) => ({ c: [r[1], r[2], r[0]], u: [r[3], 0, 0], v: [0, r[4], 0], w: r[5] })), opt);
  }
  /** Ellipsoid centred at c with radii [rx, ry, rz]. */
  ellipsoid(mat, c, rad, w, opt = {}) {
    const n = opt.rings || 8, rings = [];
    for (let i = 0; i <= n; i++) {
      const t = (i / n) * Math.PI, y = -Math.cos(t), s = Math.max(0.02, Math.sin(t));
      rings.push([c[1] + y * rad[1], c[0], c[2], rad[0] * s, rad[2] * s, w]);
    }
    return this.tube(mat, rings, { seg: opt.seg || 12, tile: opt.tile, capStart: true, capEnd: true });
  }
  box(mat, c, size, w, opt = {}) {
    const h = size[1] / 2;
    return this.loft(mat, [
      { c: [c[0], c[1] - h, c[2]], u: [size[0] / 2, 0, 0], v: [0, 0, size[2] / 2], w },
      { c: [c[0], c[1] + h, c[2]], u: [size[0] / 2, 0, 0], v: [0, 0, size[2] / 2], w },
    ], { seg: 4, flat: true, capStart: true, capEnd: true, tile: opt.tile });
  }

  /**
   * A closed fist wrapped around a grip that runs along the hand's +Z axis through (cx, cy): four curled fingers
   * (one per slot along the grip), the back of the hand and a thumb lying along the grip on the inner side.
   * opt: { sx: +1 left hand / -1 right hand, r: distance from the grip axis to the finger centre line,
   *        fr: finger radius, n: fingers, z0 / dz: where the fingers sit along the grip, wrist: height of the wrist }
   */
  fist(mat, cx, cy, w, opt = {}) {
    const sx = opt.sx || 1, R = opt.r || 0.026, fr = opt.fr || 0.0115, n = opt.n || 4;
    const z0 = opt.z0 === undefined ? -0.045 : opt.z0, dz = opt.dz || 0.022, seg = opt.seg || 5, tile = opt.tile;
    const A0 = -0.45, A1 = 4.25, M = 6;
    for (let f = 0; f < n; f++) {
      const zf = z0 + dz * (f + 0.5), rings = [];
      for (let i = 0; i <= M; i++) {
        const th = A0 + (A1 - A0) * i / M, s = Math.sin(th), c = Math.cos(th);
        const rr = fr * (i === 0 || i === M ? 0.72 : 1) * (f === 0 || f === n - 1 ? 0.9 : 1);
        rings.push({ c: [cx + sx * R * s, cy + R * c, zf], u: [0, 0, dz * 0.47], v: [sx * s * rr, c * rr, 0], w });
      }
      this.loft(mat, rings, { seg, capStart: true, capEnd: true, tile });
    }
    const zm = z0 + dz * n * 0.5;
    // back of the hand: from the wrist down to the knuckles
    this.ellipsoid(mat, [cx - sx * 0.004, cy + R + (opt.wrist || 0.03) * 0.45, zm], [R + fr * 0.5, (opt.wrist || 0.03) + fr * 0.4, dz * n * 0.5 + fr * 0.9], w, { seg: 8, rings: 5, tile });
    // thumb: lies along the grip on the inner side, pointing towards the blade
    this.zloft(mat, [
      [zm - dz * 0.9, cx - sx * (R * 0.7), cy + R * 0.75, fr * 1.05, fr * 1.1, w],
      [zm + dz * 0.7, cx - sx * (R + fr * 0.35), cy + R * 0.5, fr * 0.98, fr * 1.0, w],
      [zm + dz * 1.9, cx - sx * (R + fr * 0.1), cy + R * 0.2, fr * 0.8, fr * 0.85, w],
    ], { seg, capStart: true, capEnd: true, tile });
    return this;
  }

  /** Create the skinned meshes. `matFor(name)` returns the material for a group. */
  build(matFor) {
    const meshes = [];
    const skeleton = new THREE.Skeleton(this.rig.bones);
    for (const [name, g] of this.groups) {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(g.pos, 3));
      geo.setAttribute('uv', new THREE.Float32BufferAttribute(g.uv, 2));
      if (g.colored) geo.setAttribute('color', new THREE.Float32BufferAttribute(g.col, 3));
      geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(g.si, 4));
      geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(g.sw, 4));
      geo.setIndex(g.idx);
      geo.computeVertexNormals();
      const nrm = geo.attributes.normal;
      for (const [grp, a, b] of this.seams) {
        if (grp !== g) continue;
        const x = nrm.getX(a) + nrm.getX(b), y = nrm.getY(a) + nrm.getY(b), z = nrm.getZ(a) + nrm.getZ(b), l = Math.hypot(x, y, z) || 1;
        nrm.setXYZ(a, x / l, y / l, z / l); nrm.setXYZ(b, x / l, y / l, z / l);
      }
      const mesh = new THREE.SkinnedMesh(geo, matFor(name));
      mesh.name = name;
      mesh.frustumCulled = false;
      mesh.castShadow = false; mesh.receiveShadow = true;
      mesh.bind(skeleton, new THREE.Matrix4());
      meshes.push(mesh);
    }
    return meshes;
  }
}
