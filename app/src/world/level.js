// Level: loads the Blender-built scene (GLB + lightmap + metadata) and exposes collision / height queries.
import * as THREE from 'three';

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const b2t = (p, out = new THREE.Vector3()) => out.set(p[0], p[2], -p[1]);
const NO_SHADOW = new Set(['glow', 'interior_glow', 'lattice', 'paper_lantern', 'water']);

export class Level {
  constructor(assets, matlib) {
    this.assets = assets; this.matlib = matlib;
    this.group = new THREE.Group();
    this.lights = []; this.fires = []; this.smoke = []; this.lanterns = []; this.banners = []; this.ribbons = [];
    this.boxes = []; this.circles = [];
    this.cameras = {};
    this.spawn = { player: new THREE.Vector3(0, 0, 8.2), boss: new THREE.Vector3(0, 0, -5.6), triggerZ: 3.0 };
    this.moon = { dir: new THREE.Vector3(-0.45, 0.75, 0.62).normalize(), color: new THREE.Color(0.56, 0.69, 1.0), intensity: 0.55 };
    this.sky = { color: new THREE.Color(0.02, 0.03, 0.052), strength: 1.0 };
    this.fallback = false;
  }

  async load() {
    const [A, gltf, lm] = await Promise.all([
      this.assets.json('assets/level/level.json'), this.assets.glb('assets/level/level.glb'),
      this.assets.texture('assets/level/lightmap.png', true, false),
    ]);
    if (A && gltf) await this.fromBlender(A, gltf, lm); else await this.buildFallback();
    return this;
  }

  async fromBlender(A, gltf, lm) {
    this.data = A;
    if (lm) { lm.channel = 1; lm.generateMipmaps = false; lm.minFilter = THREE.LinearFilter; lm.magFilter = THREE.LinearFilter; lm.needsUpdate = true; }
    this.lightMap = lm;
    gltf.scene.updateMatrixWorld(true);
    const names = new Set();
    gltf.scene.traverse((o) => { if (o.isMesh) names.add(o.material.name); });
    await this.matlib.load(names);
    gltf.scene.traverse((o) => {
      if (!o.isMesh) return;
      const name = o.material.name, g = o.geometry;
      if (g.attributes.uv2) { g.setAttribute('aMask', g.attributes.uv2); g.deleteAttribute('uv2'); }
      const info = A.materials[name];
      const m = this.matlib.make(name, { lightmap: lm && (!info || info.bake !== false) ? lm : null, vertexColors: !!g.attributes.color });
      const mesh = new THREE.Mesh(g, m);
      mesh.name = name;
      mesh.applyMatrix4(o.matrixWorld);
      mesh.castShadow = !NO_SHADOW.has(name);
      mesh.receiveShadow = true;
      mesh.matrixAutoUpdate = false; mesh.updateMatrix();
      this.group.add(mesh);
    });
    this.lights = A.lights.map((l) => ({ pos: b2t(l.pos), color: new THREE.Color(l.color[0], l.color[1], l.color[2]), intensity: l.intensity, range: l.range, kind: l.kind }));
    // The light pouring out of the hall door. It is not in the lightmap bake, so it is a real light (sky.js) that keeps
    // its diffuse on the level geometry: the warm spill on the platform, the steps and the columns.
    this.doorLight = { pos: new THREE.Vector3(0, 2.7, -12.9), color: new THREE.Color(1.0, 0.56, 0.25), intensity: 20, range: 11 };
    this.fires = A.fires.map((p) => b2t(p));
    this.smoke = A.smoke.map((p) => b2t(p));
    this.lanterns = A.lanterns.map((p) => b2t(p));
    this.banners = A.banners.map((p) => b2t(p));
    this.ribbons = A.ribbons.map((p) => b2t(p));
    this.boxes = A.colliders.boxes.map(([x0, y0, x1, y1]) => ({ x0, x1, z0: -y1, z1: -y0 }));
    this.circles = A.colliders.circles.map(([x, y, r]) => ({ x, z: -y, r }));
    // Colliders are 2D footprints, but the camera boom has to know which ones it may fly over. The low props of the
    // courtyard get a top height; everything else is assumed to reach the roof. If the level is ever rebuilt with
    // different props this list simply stops matching and the camera treats them as walls again.
    for (const b of this.boxes) {
      const w = b.x1 - b.x0, d = b.z1 - b.z0, cx = (b.x0 + b.x1) / 2, cz = (b.z0 + b.z1) / 2;
      if (Math.abs(cx) < 1.3 && w < 2.6 && d < 2.6 && cz > -2 && cz < 6) b.top = 1.4;      // the incense burner on the centre line
    }
    for (const c of this.circles) {
      if (c.r > 0.44 && c.r < 0.48) c.top = 2.0;                                             // stone lanterns
      else if (c.r === 0.5) c.top = 1.3;                                                     // braziers
    }
    const h = A.height;
    this.plat = { x0: h.platform.x0, x1: h.platform.x1, z0: -h.platform.y1, z1: -h.platform.y0, y: h.platform.z };
    this.stairs = { x0: h.stairs.x0, x1: h.stairs.x1, z0: -h.stairs.y1, z1: -h.stairs.y0, y: h.stairs.z };
    this.spawn = { player: b2t(A.spawn.player), boss: b2t(A.spawn.boss), triggerZ: -A.spawn.triggerY, playerYaw: A.spawn.playerYaw || 0, bossYaw: A.spawn.bossYaw || 180 };
    this.moon = { dir: b2t(A.moon.to).normalize(), color: new THREE.Color(A.moon.color[0], A.moon.color[1], A.moon.color[2]), intensity: A.moon.intensity };
    this.sky = { color: new THREE.Color(A.sky.color[0], A.sky.color[1], A.sky.color[2]), strength: A.sky.strength };
    for (const [k, c] of Object.entries(A.cameras)) this.cameras[k] = { pos: b2t(c.pos), target: b2t(c.target), fov: c.fov };
  }

  /** Stand-in courtyard used when the Blender build has not been produced yet (keeps the game runnable). */
  async buildFallback() {
    this.fallback = true;
    const names = ['stone_slab', 'stone_block', 'plaster', 'wood_red', 'roof_tile', 'dirt', 'lattice', 'paper_lantern', 'bronze', 'cloth_banner'];
    await this.matlib.load(names);
    const add = (geo, name, x, y, z, cast = true) => {
      const g = geo.index ? geo.toNonIndexed() : geo;
      const uv = g.attributes.uv, n = uv.count, mask = new Float32Array(n * 2);
      const pos = g.attributes.position;
      for (let i = 0; i < n; i++) { const wy = pos.getY(i) + y; mask[i * 2] = 0.8; mask[i * 2 + 1] = wy > 3.2 ? 0.0 : 1.0; }
      g.setAttribute('aMask', new THREE.BufferAttribute(mask, 2));
      const m = new THREE.Mesh(g, this.matlib.make(name, { lightmap: false }));
      m.position.set(x, y, z); m.castShadow = cast; m.receiveShadow = true;
      this.group.add(m);
      return m;
    };
    const box = (w, h, d) => new THREE.BoxGeometry(w, h, d);
    const tile = (w, d) => { const g = new THREE.PlaneGeometry(w, d, Math.round(w / 2), Math.round(d / 2)); g.rotateX(-Math.PI / 2); const uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * w * 0.5, uv.getY(i) * d * 0.5); return g; };
    add(tile(60, 60), 'dirt', 0, -0.02, 0, false);
    add(tile(21, 26), 'stone_slab', 0, 0, 4.5);
    for (const sx of [-1, 1]) {
      add(box(0.9, 4, 26), 'stone_block', sx * 11.2, 2, 4.5);
      add(box(0.5, 0.4, 26), 'roof_tile', sx * 11.2, 4.2, 4.5);
      add(box(0.5, 1.2, 26), 'plaster', sx * 11.2, 3.4, 4.5);
    }
    add(box(22.4, 4, 0.9), 'stone_block', 0, 2, 15.1);
    add(box(22.4, 4, 0.9), 'stone_block', 0, 2, -8.6);
    add(box(21, 0.9, 11), 'stone_block', 0, 0.45, -15);
    add(box(5, 0.9, 2.6), 'stone_block', 0, 0.22, -8.6);
    add(box(17, 4.2, 5.4), 'plaster', 0, 3.0, -16.8);
    add(box(19, 0.5, 7), 'roof_tile', 0, 5.3, -16.8);
    for (const x of [-7.6, -3.4, 3.4, 7.6]) add(new THREE.CylinderGeometry(0.3, 0.32, 4.2, 16), 'wood_red', x, 3.0, -13.9);
    add(box(17, 0.5, 0.5), 'wood_red', 0, 4.9, -13.9);
    for (const [x, z] of [[-3.5, 9], [3.5, 9], [-3.5, -3], [3.5, -3]]) {
      add(box(0.5, 1.3, 0.5), 'stone_block', x, 0.65, z);
      add(new THREE.SphereGeometry(0.2, 12, 8), 'paper_lantern', x, 1.5, z, false);
      this.lights.push({ pos: new THREE.Vector3(x, 1.5, z), color: new THREE.Color(1.0, 0.6, 0.3), intensity: 7, range: 7, kind: 'stone_lantern' });
    }
    for (const sx of [-1, 1]) {
      add(new THREE.CylinderGeometry(0.35, 0.25, 1.0, 12), 'bronze', sx * 4.5, 0.5, -6.5);
      this.fires.push(new THREE.Vector3(sx * 4.5, 1.05, -6.5));
      this.lights.push({ pos: new THREE.Vector3(sx * 4.5, 1.6, -6.5), color: new THREE.Color(1.0, 0.52, 0.22), intensity: 42, range: 12, kind: 'brazier' });
      add(box(0.06, 6.6, 0.06), 'wood_red', sx * 5.7, 3.3, -7);
      add(box(0.9, 4.4, 0.02), 'cloth_banner', sx * 5.7, 4.0, -7.05);
    }
    this.boxes = [
      { x0: -11.6, x1: -10.7, z0: -9, z1: 16 }, { x0: 10.7, x1: 11.6, z0: -9, z1: 16 },
      { x0: -11.6, x1: 11.6, z0: 14.6, z1: 15.6 },
      { x0: -11.6, x1: -2.6, z0: -9.6, z1: -9.1 }, { x0: 2.6, x1: 11.6, z0: -9.6, z1: -9.1 },   // platform edge, open at the stairs
      { x0: -10.6, x1: -2.9, z0: -10.0, z1: -9.6 }, { x0: 2.9, x1: 10.6, z0: -10.0, z1: -9.6 },
      { x0: -10.6, x1: -10.1, z0: -20.8, z1: -9.6 }, { x0: 10.1, x1: 10.6, z0: -20.8, z1: -9.6 },
      { x0: -8.75, x1: 8.75, z0: -14.25, z1: -13.8 },
    ];
    for (const l of this.lights) if (l.kind === 'stone_lantern') this.circles.push({ x: l.pos.x, z: l.pos.z, r: 0.46 });
    this.circles.push({ x: -4.5, z: -6.5, r: 0.5 }, { x: 4.5, z: -6.5, r: 0.5 });
    this.plat = { x0: -10.2, x1: 10.2, z0: -20.8, z1: -9.6, y: 0.9 };
    this.stairs = { x0: -2.5, x1: 2.5, z0: -9.6, z1: -7.3, y: 0.9 };
    this.cameras = {
      gate: { pos: new THREE.Vector3(0, 1.72, 13.4), target: new THREE.Vector3(0, 2.7, -4), fov: 52 },
      hero: { pos: new THREE.Vector3(1.5, 1.5, 10.3), target: new THREE.Vector3(0, 1.15, 12.4), fov: 40 },
      lantern: { pos: new THREE.Vector3(2.6, 1.5, 5.2), target: new THREE.Vector3(-0.4, 1.0, 1.6), fov: 45 },
      hall: { pos: new THREE.Vector3(2.4, 1.5, -0.6), target: new THREE.Vector3(-0.3, 3.2, -13), fov: 50 },
      corner: { pos: new THREE.Vector3(-9.2, 1.75, -7.9), target: new THREE.Vector3(6.5, 1.4, 10.5), fov: 55 },
    };
  }

  /** Ground height at a position (platform top, stair ramp, or courtyard floor). */
  heightAt(x, z) {
    const p = this.plat, s = this.stairs;
    if (p && x > p.x0 && x < p.x1 && z > p.z0 && z < p.z1) return p.y;
    if (s && x > s.x0 && x < s.x1 && z >= s.z0 - 0.05 && z <= s.z1) return p.y * clamp((s.z1 - z) / (s.z1 - s.z0), 0, 1);
    return 0;
  }

  /** Push a circle (x, z, r) out of the static colliders. Returns true when it touched something. */
  resolve(p, r) {
    let hit = false;
    for (let it = 0; it < 2; it++) {
      for (const b of this.boxes) {
        const cx = clamp(p.x, b.x0, b.x1), cz = clamp(p.z, b.z0, b.z1);
        const dx = p.x - cx, dz = p.z - cz, d2 = dx * dx + dz * dz;
        if (d2 >= r * r) continue;
        hit = true;
        if (d2 > 1e-10) { const d = Math.sqrt(d2); p.x = cx + (dx / d) * r; p.z = cz + (dz / d) * r; }
        else {
          const l = p.x - b.x0, rr = b.x1 - p.x, n = p.z - b.z0, f = b.z1 - p.z, m = Math.min(l, rr, n, f);
          if (m === l) p.x = b.x0 - r; else if (m === rr) p.x = b.x1 + r; else if (m === n) p.z = b.z0 - r; else p.z = b.z1 + r;
        }
      }
      for (const c of this.circles) {
        const dx = p.x - c.x, dz = p.z - c.z, d = Math.hypot(dx, dz), min = r + c.r;
        if (d >= min) continue;
        hit = true;
        if (d > 1e-5) { p.x = c.x + (dx / d) * min; p.z = c.z + (dz / d) * min; } else p.x = c.x + min;
      }
    }
    return hit;
  }

  /** Segment test against the colliders (line of sight for the AI). */
  blocked(ax, az, bx, bz) {
    const steps = Math.max(2, Math.ceil(Math.hypot(bx - ax, bz - az) / 0.35));
    for (let i = 1; i < steps; i++) {
      const t = i / steps, x = ax + (bx - ax) * t, z = az + (bz - az) * t;
      for (const b of this.boxes) if (x > b.x0 && x < b.x1 && z > b.z0 && z < b.z1) return true;
      for (const c of this.circles) if (Math.hypot(x - c.x, z - c.z) < c.r) return true;
    }
    return false;
  }
}
