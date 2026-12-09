// Verlet ribbons: scarf, sash tails and tattered cloth strips that trail the characters.
import * as THREE from 'three';

const _a = new THREE.Vector3(), _d = new THREE.Vector3(), _t = new THREE.Vector3(), _n = new THREE.Vector3(), _s = new THREE.Vector3();

export class Ribbon {
  /**
   * opt: { bone, local:[x,y,z], n, seg, width, taper, back:[x,y,z] (initial normal, character space), windK, grav, damp, seed, bodyR }
   */
  constructor(scene, material, opt) {
    this.o = Object.assign({ n: 10, seg: 0.08, width: 0.1, taper: 0.5, windK: 1.0, grav: 1.0, damp: 0.965, seed: 0, bodyR: 0.2 }, opt);
    const n = this.n = this.o.n;
    this.p = []; this.prev = [];
    for (let i = 0; i < n; i++) { this.p.push(new THREE.Vector3()); this.prev.push(new THREE.Vector3()); }
    this.local = new THREE.Vector3().fromArray(this.o.local || [0, 0, 0]);
    this.back = new THREE.Vector3().fromArray(this.o.back || [0, 0, -1]);
    this.wind = new THREE.Vector3(1.6, 0, 0.7);
    this.init = false;
    const g = this.geo = new THREE.BufferGeometry();
    this.posA = new Float32Array(n * 2 * 3); this.nrmA = new Float32Array(n * 2 * 3);
    const uv = new Float32Array(n * 2 * 2), idx = [], TILE = 0.16;
    for (let i = 0; i < n; i++) {
      uv[i * 4] = 0; uv[i * 4 + 1] = i * this.o.seg / TILE; uv[i * 4 + 2] = this.o.width / TILE; uv[i * 4 + 3] = i * this.o.seg / TILE;
      // winding must agree with the vertex normals (t x (t x n) = -n with the other order, which flips the
      // normal on the double-sided back face and saturates the rim term)
      if (i < n - 1) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    }
    g.setAttribute('position', new THREE.BufferAttribute(this.posA, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(this.nrmA, 3));
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    g.setIndex(idx);
    this.mesh = new THREE.Mesh(g, material);
    this.mesh.frustumCulled = false; this.mesh.receiveShadow = true;
    scene.add(this.mesh);
  }

  update(dt, time, ch) {
    const n = this.n, p = this.p, q = this.prev, seg = this.o.seg, h = Math.min(dt, 0.033);
    const bone = ch.rig.byName[this.o.bone];
    _a.copy(this.local).applyMatrix4(bone.matrixWorld);
    if (!this.init) {
      this.init = true;
      for (let i = 0; i < n; i++) { p[i].copy(_a); p[i].y -= i * seg; q[i].copy(p[i]); }
    }
    p[0].copy(_a); q[0].copy(_a);
    const w = this.wind, wk = this.o.windK * h * h, gk = 9.0 * this.o.grav * h * h, dm = this.o.damp;
    for (let i = 1; i < n; i++) {
      const pt = p[i], pr = q[i];
      const vx = (pt.x - pr.x) * dm, vy = (pt.y - pr.y) * dm, vz = (pt.z - pr.z) * dm;
      pr.copy(pt);
      const gust = 0.55 + 0.45 * Math.sin(time * 1.7 + i * 0.5 + this.o.seed);
      const fl = Math.sin(time * 6.1 + i * 1.15 + this.o.seed * 3.0);
      pt.x += vx + (w.x * gust + fl * 0.5) * wk;
      pt.y += vy - gk + w.y * gust * wk + Math.abs(fl) * 0.08 * wk;
      pt.z += vz + (w.z * gust + Math.cos(time * 5.3 + i * 0.9 + this.o.seed) * 0.4) * wk;
    }
    const r = this.o.bodyR * ch.scale, top = ch.pos.y + 1.45 * ch.scale;
    for (let it = 0; it < 4; it++) {
      for (let i = 1; i < n; i++) {
        const a0 = p[i - 1], b = p[i];
        _d.subVectors(b, a0);
        const l = _d.length() || 1e-5, k = (l - seg) / l;
        if (i === 1) b.addScaledVector(_d, -k);
        else { a0.addScaledVector(_d, k * 0.5); b.addScaledVector(_d, -k * 0.5); }
        const gy = ch.groundY(b.x, b.z) + 0.025;
        if (b.y < gy) b.y = gy;
        const dx = b.x - ch.pos.x, dz = b.z - ch.pos.z, d2 = dx * dx + dz * dz;
        if (d2 < r * r && b.y < top) { const d = Math.sqrt(d2) || 1e-4; b.x = ch.pos.x + (dx / d) * r; b.z = ch.pos.z + (dz / d) * r; }
      }
    }
    // strip mesh
    _n.copy(this.back).applyAxisAngle(THREE.Object3D.DEFAULT_UP, ch.yaw);
    const P = this.posA, N = this.nrmA;
    for (let i = 0; i < n; i++) {
      const a0 = p[Math.max(0, i - 1)], b0 = p[Math.min(n - 1, i + 1)];
      _t.subVectors(b0, a0).normalize();
      _n.addScaledVector(_t, -_n.dot(_t));
      if (_n.lengthSq() < 1e-6) _n.set(0, 0, 1).addScaledVector(_t, -_t.z);
      _n.normalize();
      _s.crossVectors(_t, _n).normalize();
      const wd = this.o.width * 0.5 * (1 - this.o.taper * (i / (n - 1)));
      const k = i * 6;
      P[k] = p[i].x - _s.x * wd; P[k + 1] = p[i].y - _s.y * wd; P[k + 2] = p[i].z - _s.z * wd;
      P[k + 3] = p[i].x + _s.x * wd; P[k + 4] = p[i].y + _s.y * wd; P[k + 5] = p[i].z + _s.z * wd;
      N[k] = N[k + 3] = _n.x; N[k + 1] = N[k + 4] = _n.y; N[k + 2] = N[k + 5] = _n.z;
    }
    this.geo.attributes.position.needsUpdate = true;
    this.geo.attributes.normal.needsUpdate = true;
  }
}

/**
 * Verlet cloth sheet (cloak / cape): the top row is pinned to a bone, the rest hangs, swings and billows.
 * opt: { bone, pins: [[x,y,z], ...] (character-space rest positions, one per column), rows, seg, flare, ragged,
 *        split (index of the first column of the right-hand panel; -1 = one sheet), splitRow,
 *        spheres: [{ bone, at: [x,y,z] (bone-local), r }], windK, grav, damp, seed, tile }
 */
export class Cloak {
  constructor(scene, material, opt) {
    // drag: normal-direction air drag in 1/s; maxAngle: the cone (half angle from straight down, radians) the sheet
    // may swing in - a heavy wet cloak trails, it never lifts off into a wing; flutter: strength of the wind ripple
    this.o = Object.assign({ rows: 16, seg: 0.075, flare: 1.5, ragged: 3, tatter: 0, split: -1, splitRow: 2, spheres: [], windK: 1.0, grav: 1.0, damp: 0.985, seed: 1, tile: 0.16, drag: 0.8, maxAngle: 0.5, flutter: 1.0, fold: 0, foldFreq: 1.6 }, opt);
    const C = this.C = this.o.pins.length, R = this.R = this.o.rows, N = C * R;
    this.end = []; this.exist = new Uint8Array(N);
    const hsh = (i) => { const x = Math.sin(i * 12.9898 + this.o.seed * 78.233) * 43758.5453; return x - Math.floor(x); };
    for (let c = 0; c < C; c++) {
      // tatter > 0 deepens a few of the tears so the hem reads as torn cloth instead of a smooth arc
      const tt = this.o.tatter ? (0.45 + 1.1 * hsh(c + 31)) * this.o.tatter : 1;
      const e = Math.max(this.o.minRows || 4, R - Math.floor(this.o.ragged * hsh(c + 3) * (c % 2 ? 1 : 0.45) * tt));
      this.end.push(e);
      for (let r = 0; r < e; r++) this.exist[r * C + c] = 1;
    }
    this.p = new Float32Array(N * 3); this.q = new Float32Array(N * 3); this.nrm = new Float32Array(N * 3);
    this.rp = new Float32Array(N * 3);          // render positions = sim positions + the baked fold ridges
    this.fold = this.o.fold; this.foldFreq = this.o.foldFreq;
    this.hemV = (R - 1) * this.o.seg / this.o.tile;    // the v coordinate of the hem, for the wet-edge shader
    this.pinLocal = this.o.pins.map((p) => new THREE.Vector3(p[0], p[1], p[2]));
    this.spheres = this.o.spheres.map((s) => ({ bone: s.bone, at: new THREE.Vector3().fromArray(s.at), r: s.r, c: new THREE.Vector3() }));
    // constraints: [a, b, rest]
    const cons = [], top = [];
    for (let c = 0; c < C - 1; c++) top.push(Math.hypot(this.o.pins[c + 1][0] - this.o.pins[c][0], this.o.pins[c + 1][1] - this.o.pins[c][1], this.o.pins[c + 1][2] - this.o.pins[c][2]));
    const cut = (c, r) => this.o.split >= 0 && c === this.o.split - 1 && r >= this.o.splitRow;
    for (let r = 0; r < R; r++) {
      const k = 1 + (this.o.flare - 1) * (r / (R - 1));
      for (let c = 0; c < C; c++) {
        const i = r * C + c;
        if (!this.exist[i]) continue;
        if (r + 1 < R && this.exist[i + C]) cons.push([i, i + C, this.o.seg]);
        if (r + 2 < R && this.exist[i + 2 * C]) cons.push([i, i + 2 * C, this.o.seg * 2, 0.35]);
        if (c + 1 < C && this.exist[i + 1] && !cut(c, r)) {
          cons.push([i, i + 1, top[c] * k]);
          if (r + 1 < R && this.exist[i + C + 1] && !cut(c, r + 1)) {
            const dg = Math.hypot(top[c] * k, this.o.seg);
            cons.push([i, i + C + 1, dg]); cons.push([i + 1, i + C, dg]);
          }
          if (c + 2 < C && this.exist[i + 2] && !cut(c + 1, r)) cons.push([i, i + 2, (top[c] + top[c + 1]) * k, 0.3]);
        }
      }
    }
    this.cons = cons;
    const g = this.geo = new THREE.BufferGeometry();
    const uv = new Float32Array(N * 2), idx = [];
    for (let r = 0; r < R; r++) for (let c = 0; c < C; c++) {
      uv[(r * C + c) * 2] = c * 0.05 / this.o.tile * 1.2; uv[(r * C + c) * 2 + 1] = r * this.o.seg / this.o.tile;
      if (c + 1 < C && r + 1 < R && this.exist[r * C + c] && this.exist[r * C + c + 1] && this.exist[(r + 1) * C + c] && this.exist[(r + 1) * C + c + 1] && !cut(c, r)) {
        const a = r * C + c, b = a + 1, d = a + C, e = d + 1;
        // winding must agree with the vertex normal (cross(dH, dV)): otherwise the double-sided back face flips it,
        // the view vector ends up behind the surface and the Fresnel term returns the whole sky
        idx.push(a, b, d, b, e, d);
      }
    }
    g.setAttribute('position', new THREE.BufferAttribute(this.rp, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(this.nrm, 3));
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    g.setIndex(idx);
    this.mesh = new THREE.Mesh(g, material);
    this.mesh.frustumCulled = false; this.mesh.receiveShadow = true;
    scene.add(this.mesh);
    this.wind = new THREE.Vector3(1.6, 0, 0.7);
    this.init = false; this.hPrev = 1 / 60;
  }

  reset(ch) {
    const C = this.C, R = this.R, bone = ch.rig.byName[this.o.bone], P = this.p, Q = this.q, RP = this.rp;
    const back = new THREE.Vector3(0, 0, -1).applyAxisAngle(THREE.Object3D.DEFAULT_UP, ch.yaw);
    for (let c = 0; c < C; c++) {
      _a.copy(this.pinLocal[c]).applyMatrix4(bone.matrixWorld);
      for (let r = 0; r < R; r++) {
        const i = (r * C + c) * 3, k = r * this.o.seg, f = 1 + (this.o.flare - 1) * (r / (R - 1)) * 0.25;
        P[i] = _a.x + back.x * k * 0.18 * f; P[i + 1] = _a.y - k; P[i + 2] = _a.z + back.z * k * 0.18 * f;
        Q[i] = P[i]; Q[i + 1] = P[i + 1]; Q[i + 2] = P[i + 2];
        RP[i] = P[i]; RP[i + 1] = P[i + 1]; RP[i + 2] = P[i + 2];
      }
    }
    this.init = true;
  }

  update(dt, time, ch) {
    const C = this.C, R = this.R, P = this.p, Q = this.q, N = this.nrm, o = this.o;
    const bone = ch.rig.byName[o.bone];
    const h = Math.min(Math.max(dt, 1 / 240), 0.02), ratio = h / this.hPrev;
    this.hPrev = h;
    _a.copy(this.pinLocal[0]).applyMatrix4(bone.matrixWorld);
    if (!this.init || _a.distanceToSquared(this.lastPin || _a) > 2.2) this.reset(ch);
    this.lastPin = (this.lastPin || new THREE.Vector3()).copy(_a);
    for (const s of this.spheres) s.c.copy(s.at).applyMatrix4(ch.rig.byName[s.bone].matrixWorld);
    // `damp` is the velocity kept per 1/60 s step and `drag` is a rate in 1/s: both are rescaled to the real step, so a
    // slow frame cannot turn the sheet into a sail (the old code applied `drag` to the per-step displacement, which made
    // it 1/h times too strong - a run at 5 m/s pulled the cloak out horizontally like a tarp)
    const w = this.wind, wk = o.windK * h * h, gk = 9.0 * o.grav * h * h, dm = Math.pow(o.damp, h * 60), dk = Math.min(0.5, o.drag * h);
    for (let c = 0; c < C; c++) {
      _a.copy(this.pinLocal[c]).applyMatrix4(bone.matrixWorld);
      const i0 = c * 3;
      P[i0] = Q[i0] = _a.x; P[i0 + 1] = Q[i0 + 1] = _a.y; P[i0 + 2] = Q[i0 + 2] = _a.z;
    }
    for (let r = 1; r < R; r++) {
      const gust = 0.5 + 0.5 * Math.sin(time * 1.3 + r * 0.35 + o.seed);
      for (let c = 0; c < C; c++) {
        const i = r * C + c;
        if (!this.exist[i]) continue;
        const k = i * 3;
        let vx = (P[k] - Q[k]) * dm * ratio, vy = (P[k + 1] - Q[k + 1]) * dm * ratio, vz = (P[k + 2] - Q[k + 2]) * dm * ratio;
        // air drag along the sheet normal makes the cloth trail and billow instead of swinging like a pendulum
        const nd = vx * N[k] + vy * N[k + 1] + vz * N[k + 2];
        vx -= N[k] * nd * dk; vy -= N[k + 1] * nd * dk; vz -= N[k + 2] * nd * dk;
        const fl = Math.sin(time * 5.3 + r * 0.9 + c * 0.7 + o.seed * 2.0) * (0.25 + 0.5 * r / R) * o.flutter;
        Q[k] = P[k]; Q[k + 1] = P[k + 1]; Q[k + 2] = P[k + 2];
        P[k] += vx + (w.x * gust + N[k] * fl * 1.6) * wk;
        P[k + 1] += vy - gk + w.y * gust * wk;
        P[k + 2] += vz + (w.z * gust + N[k + 2] * fl * 1.6) * wk;
      }
    }
    const sc = ch.scale;
    // tether: every particle stays inside a cone around the straight-down line through its own pin.  The rope
    // constraints alone let the sheet swing out to any angle; this is what keeps it a hanging garment.
    const tanA = Math.tan(o.maxAngle), seg = o.seg;
    for (let it = 0; it < 6; it++) {
      for (let n = 0; n < this.cons.length; n++) {
        const cn = this.cons[n], a = cn[0] * 3, b = cn[1] * 3, st = cn[3] === undefined ? 1 : cn[3];
        const dx = P[b] - P[a], dy = P[b + 1] - P[a + 1], dz = P[b + 2] - P[a + 2];
        const l = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1e-6, kk = (l - cn[2]) / l * st;
        const pa = cn[0] < C, pb = cn[1] < C;
        if (pa && pb) continue;
        const ka = pa ? 0 : pb ? 1 : 0.5, kb = pb ? 0 : pa ? 1 : 0.5;
        P[a] += dx * kk * ka; P[a + 1] += dy * kk * ka; P[a + 2] += dz * kk * ka;
        P[b] -= dx * kk * kb; P[b + 1] -= dy * kk * kb; P[b + 2] -= dz * kk * kb;
      }
      for (let i = C; i < C * R; i++) {
        if (!this.exist[i]) continue;
        const k = i * 3;
        for (let s = 0; s < this.spheres.length; s++) {
          const sp = this.spheres[s], dx = P[k] - sp.c.x, dy = P[k + 1] - sp.c.y, dz = P[k + 2] - sp.c.z, rr = sp.r * sc;
          const d2 = dx * dx + dy * dy + dz * dz;
          if (d2 < rr * rr) { const d = Math.sqrt(d2) || 1e-5, f = rr / d; P[k] = sp.c.x + dx * f; P[k + 1] = sp.c.y + dy * f; P[k + 2] = sp.c.z + dz * f; }
        }
        const gy = ch.groundY(P[k], P[k + 2]) + 0.03;
        if (P[k + 1] < gy) { P[k + 1] = gy; Q[k] += (P[k] - Q[k]) * 0.5; Q[k + 2] += (P[k + 2] - Q[k + 2]) * 0.5; }
        // the cone: horizontal offset <= tan(maxAngle) * drop below the pin (never above it, and never tighter
        // than a small fraction of the rope length, so a prone body does not crush the sheet to a point)
        const k0 = (i % C) * 3, r = (i / C) | 0;
        let drop = P[k0 + 1] - P[k + 1];
        if (drop < 0) { P[k + 1] = P[k0 + 1]; drop = 0; }
        const lim = Math.max(tanA * drop, 0.3 * r * seg) + 0.01;
        const dx = P[k] - P[k0], dz = P[k + 2] - P[k0 + 2], dh = Math.sqrt(dx * dx + dz * dz);
        if (dh > lim) { const f = lim / dh; P[k] = P[k0] + dx * f; P[k + 2] = P[k0 + 2] + dz * f; }
      }
    }
    // render positions: the sim sheet plus vertical fold ridges that grow towards the hem (last frame's normals)
    const RP = this.rp, F = this.fold, FF = this.foldFreq;
    for (let i = 0; i < C * R; i++) {
      const k = i * 3;
      if (!this.exist[i]) { RP[k] = P[k]; RP[k + 1] = P[k + 1]; RP[k + 2] = P[k + 2]; continue; }
      const c = i % C, r = (i / C) | 0;
      const a = F ? F * Math.pow(r / (R - 1), 0.7) * Math.sin(c * FF + o.seed * 3.1 + 0.7 * Math.sin(r * 0.6 + c)) : 0;
      RP[k] = P[k] + N[k] * a; RP[k + 1] = P[k + 1] + N[k + 1] * a; RP[k + 2] = P[k + 2] + N[k + 2] * a;
    }
    // normals from the rendered grid
    for (let r = 0; r < R; r++) {
      for (let c = 0; c < C; c++) {
        const i = r * C + c, k = i * 3;
        if (!this.exist[i]) { N[k] = N[k + 1] = N[k + 2] = 0; continue; }
        const cl = this.exist[i - 1] && c > 0 ? i - 1 : i, cr2 = this.exist[i + 1] && c < C - 1 ? i + 1 : i;
        const ru = this.exist[i - C] && r > 0 ? i - C : i, rd = this.exist[i + C] && r < R - 1 ? i + C : i;
        const ax = RP[cr2 * 3] - RP[cl * 3], ay = RP[cr2 * 3 + 1] - RP[cl * 3 + 1], az = RP[cr2 * 3 + 2] - RP[cl * 3 + 2];
        const bx = RP[rd * 3] - RP[ru * 3], by = RP[rd * 3 + 1] - RP[ru * 3 + 1], bz = RP[rd * 3 + 2] - RP[ru * 3 + 2];
        let nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx;
        const l = Math.sqrt(nx * nx + ny * ny + nz * nz) || 1;
        N[k] = nx / l; N[k + 1] = ny / l; N[k + 2] = nz / l;
      }
    }
    this.geo.attributes.position.needsUpdate = true;
    this.geo.attributes.normal.needsUpdate = true;
  }
}

