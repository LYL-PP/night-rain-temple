// Combat effects: weapon trails, spark streaks, impact flares, ground shock rings and dust / spray puffs.
import * as THREE from 'three';

const ADD = { blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, fog: false };
const _v = new THREE.Vector3(), _d = new THREE.Vector3(), _p = new THREE.Vector3(), _up = new THREE.Vector3(0, 1, 0);

function quadGeo(instanced) {
  const g = instanced ? new THREE.InstancedBufferGeometry() : new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0]), 3));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  return g;
}
function dyn(g, name, n, size) {
  const a = new THREE.InstancedBufferAttribute(new Float32Array(n * size), size);
  a.setUsage(THREE.DynamicDrawUsage);
  g.setAttribute(name, a);
  return a;
}

// ------------------------------------------------------------------ weapon trail
const TRAIL_VS = /* glsl */`
attribute vec2 aUv;
varying vec2 vUv;
void main() { vUv = aUv; gl_Position = projectionMatrix * viewMatrix * vec4( position, 1.0 ); }`;
const TRAIL_FS = /* glsl */`
uniform vec3 uColor; uniform float uIntensity;
varying vec2 vUv;
void main() {
	float age = vUv.x, v = vUv.y;
	float fade = pow( 1.0 - age, 1.7 );
	// the blade leaves a thin bright arc along its edge and only a whisper of a sheet behind it
	float edge = 0.035 * pow( v, 4.0 ) + 0.9 * pow( v, 18.0 ) + 0.55 * smoothstep( 0.955, 1.0, v );
	float lead = smoothstep( 0.3, 0.0, age );
	gl_FragColor = vec4( uColor * fade * edge * ( 0.3 + 0.7 * lead ) * uIntensity, 1.0 );
}`;
// the shadow armament's second trail: an ink-dark sheet that hides what is behind the blade
const TRAIL_FS_DARK = /* glsl */`
uniform vec3 uColor; uniform float uIntensity;
varying vec2 vUv;
void main() {
	float age = vUv.x, v = vUv.y;
	float fade = pow( 1.0 - age, 1.3 );
	float edge = smoothstep( 0.0, 0.55, v );
	gl_FragColor = vec4( uColor * ( 0.6 + 0.4 * v ), fade * edge * min( 1.0, uIntensity ) );
}`;

export class Trail {
  constructor(scene, opt = {}) {
    this.n = opt.n || 14; this.sub = opt.sub || 4; this.life = opt.life || 0.2;
    this.samples = []; this.time = 0;
    const max = this.max = (this.n - 1) * this.sub + 1;
    const g = new THREE.BufferGeometry();
    this.aPos = new THREE.BufferAttribute(new Float32Array(max * 6), 3); this.aPos.setUsage(THREE.DynamicDrawUsage);
    this.aUv = new THREE.BufferAttribute(new Float32Array(max * 4), 2); this.aUv.setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('position', this.aPos); g.setAttribute('aUv', this.aUv);
    const idx = [];
    for (let i = 0; i < max - 1; i++) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    g.setIndex(idx); g.setDrawRange(0, 0);
    this.mat = new THREE.ShaderMaterial({
      uniforms: { uColor: { value: new THREE.Color().fromArray(opt.color || [0.55, 0.7, 1.0]) }, uIntensity: { value: opt.intensity || 1.6 } },
      vertexShader: TRAIL_VS, fragmentShader: opt.dark ? TRAIL_FS_DARK : TRAIL_FS, side: THREE.DoubleSide,
      ...(opt.dark ? { transparent: true, depthWrite: false, fog: false } : ADD),
    });
    this.mesh = new THREE.Mesh(g, this.mat);
    this.mesh.frustumCulled = false; this.mesh.renderOrder = opt.dark ? 13 : 14;
    scene.add(this.mesh);
  }
  /** Feed the blade edge every frame (world space). `on` = the blade is swinging. */
  update(dt, base, tip, on) {
    this.time += dt;
    const S = this.samples;
    while (S.length && this.time - S[0].time > this.life) S.shift();
    if (on) {
      const last = S[S.length - 1];
      if (!last || last.t.distanceToSquared(tip) > 0.0004 || last.b.distanceToSquared(base) > 0.0004) {
        S.push({ b: base.clone(), t: tip.clone(), time: this.time });
        if (S.length > this.n) S.shift();
      }
    }
    const n = S.length;
    if (n < 2) { this.mesh.geometry.setDrawRange(0, 0); return; }
    const P = this.aPos.array, U = this.aUv.array, sub = this.sub;
    const cr = (a, b, c, d, u) => 0.5 * (2 * b + (c - a) * u + (2 * a - 5 * b + 4 * c - d) * u * u + (3 * b - a - 3 * c + d) * u * u * u);
    let k = 0;
    const put = (b0, b1, b2, b3, t0, t1, t2, t3, u, age) => {
      const o = k * 6, q = k * 4;
      P[o] = cr(b0.x, b1.x, b2.x, b3.x, u); P[o + 1] = cr(b0.y, b1.y, b2.y, b3.y, u); P[o + 2] = cr(b0.z, b1.z, b2.z, b3.z, u);
      P[o + 3] = cr(t0.x, t1.x, t2.x, t3.x, u); P[o + 4] = cr(t0.y, t1.y, t2.y, t3.y, u); P[o + 5] = cr(t0.z, t1.z, t2.z, t3.z, u);
      U[q] = age; U[q + 1] = 0; U[q + 2] = age; U[q + 3] = 1;
      k++;
    };
    for (let i = 0; i < n - 1; i++) {
      const s0 = S[Math.max(0, i - 1)], s1 = S[i], s2 = S[i + 1], s3 = S[Math.min(n - 1, i + 2)];
      for (let j = 0; j < sub; j++) {
        const u = j / sub, tm = s1.time + (s2.time - s1.time) * u;
        put(s0.b, s1.b, s2.b, s3.b, s0.t, s1.t, s2.t, s3.t, u, Math.min(1, (this.time - tm) / this.life));
      }
    }
    const L = S[n - 1];
    put(S[n - 2].b, S[n - 2].b, L.b, L.b, S[n - 2].t, S[n - 2].t, L.t, L.t, 1, Math.min(1, (this.time - L.time) / this.life));
    this.aPos.needsUpdate = true; this.aUv.needsUpdate = true;
    this.mesh.geometry.setDrawRange(0, (k - 1) * 6);
  }
}

// ------------------------------------------------------------------ sparks
const SPARK_VS = /* glsl */`
attribute vec3 aPos; attribute vec3 aVel; attribute vec4 aCol; attribute vec2 aLife;
varying vec2 vUv; varying vec3 vCol; varying float vA;
void main() {
	vec4 mv = viewMatrix * vec4( aPos, 1.0 );
	vec3 vv = ( viewMatrix * vec4( aVel, 0.0 ) ).xyz;
	float sp = length( vv.xy );
	vec2 dir = sp > 1e-4 ? vv.xy / sp : vec2( 0.0, 1.0 );
	float len = aCol.a + sp * aLife.y;
	mv.xy += dir * position.y * len + vec2( - dir.y, dir.x ) * position.x * aCol.a;
	gl_Position = projectionMatrix * mv;
	vUv = position.xy + 0.5;
	vA = ( 1.0 - aLife.x ) * ( 1.0 - aLife.x ) * smoothstep( 0.0, 0.03, aLife.x );
	vCol = aCol.rgb;
}`;
const SPARK_FS = /* glsl */`
varying vec2 vUv; varying vec3 vCol; varying float vA;
void main() {
	float x = abs( vUv.x - 0.5 ) * 2.0, y = abs( vUv.y - 0.5 ) * 2.0;
	gl_FragColor = vec4( vCol * ( 1.0 - x * x ) * ( 1.0 - y * y * y * y ) * vA, 1.0 );
}`;

class Sparks {
  constructor(scene, n = 480) {
    this.n = n; this.count = 0;
    this.pos = new Float32Array(n * 3); this.vel = new Float32Array(n * 3); this.col = new Float32Array(n * 4); this.life = new Float32Array(n * 2);
    this.maxLife = new Float32Array(n); this.grav = new Float32Array(n); this.drag = new Float32Array(n);
    const g = quadGeo(true);
    this.aPos = dyn(g, 'aPos', n, 3); this.aVel = dyn(g, 'aVel', n, 3); this.aCol = dyn(g, 'aCol', n, 4); this.aLife = dyn(g, 'aLife', n, 2);
    g.instanceCount = 0;
    this.mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({ vertexShader: SPARK_VS, fragmentShader: SPARK_FS, ...ADD }));
    this.mesh.frustumCulled = false; this.mesh.renderOrder = 15;
    scene.add(this.mesh);
  }
  /** Spray `n` streaks from p, mostly along dir (a unit vector). */
  burst(p, dir, n, o = {}) {
    const speed = o.speed ?? 6, spread = o.spread ?? 0.7, color = o.color || [1.0, 0.6, 0.24], size = o.size ?? 0.022, life = o.life ?? 0.55;
    for (let i = 0; i < n && this.count < this.n; i++) {
      const k = this.count++;
      _d.set(dir.x + (Math.random() * 2 - 1) * spread, dir.y + (Math.random() * 2 - 1) * spread + 0.25 * spread, dir.z + (Math.random() * 2 - 1) * spread).normalize();
      const s = speed * (0.3 + 0.7 * Math.random());
      this.pos[k * 3] = p.x; this.pos[k * 3 + 1] = p.y; this.pos[k * 3 + 2] = p.z;
      this.vel[k * 3] = _d.x * s; this.vel[k * 3 + 1] = _d.y * s; this.vel[k * 3 + 2] = _d.z * s;
      const b = 0.6 + 0.8 * Math.random();
      this.col[k * 4] = color[0] * b; this.col[k * 4 + 1] = color[1] * b; this.col[k * 4 + 2] = color[2] * b; this.col[k * 4 + 3] = size * (0.6 + 0.8 * Math.random());
      this.life[k * 2] = 0; this.life[k * 2 + 1] = o.stretch ?? 0.03;
      this.maxLife[k] = life * (0.5 + 0.9 * Math.random());
      this.grav[k] = o.gravity ?? 9; this.drag[k] = o.drag ?? 1.2;
    }
  }
  update(dt, groundAt) {
    const { pos, vel, col, life, maxLife, grav, drag } = this;
    for (let k = 0; k < this.count; k++) {
      const age = life[k * 2] + dt / maxLife[k];
      if (age >= 1) {                       // swap-remove
        const l = --this.count;
        if (k !== l) {
          for (let c = 0; c < 3; c++) { pos[k * 3 + c] = pos[l * 3 + c]; vel[k * 3 + c] = vel[l * 3 + c]; }
          for (let c = 0; c < 4; c++) col[k * 4 + c] = col[l * 4 + c];
          life[k * 2] = life[l * 2]; life[k * 2 + 1] = life[l * 2 + 1]; maxLife[k] = maxLife[l]; grav[k] = grav[l]; drag[k] = drag[l];
        }
        k--; continue;
      }
      life[k * 2] = age;
      const dr = Math.max(0, 1 - drag[k] * dt);
      vel[k * 3] *= dr; vel[k * 3 + 2] *= dr; vel[k * 3 + 1] = vel[k * 3 + 1] * dr - grav[k] * dt;
      pos[k * 3] += vel[k * 3] * dt; pos[k * 3 + 1] += vel[k * 3 + 1] * dt; pos[k * 3 + 2] += vel[k * 3 + 2] * dt;
      const gy = groundAt(pos[k * 3], pos[k * 3 + 2]) + 0.015;
      if (pos[k * 3 + 1] < gy) { pos[k * 3 + 1] = gy; vel[k * 3 + 1] = -vel[k * 3 + 1] * 0.35; vel[k * 3] *= 0.55; vel[k * 3 + 2] *= 0.55; }
    }
    this.aPos.array.set(pos); this.aVel.array.set(vel); this.aCol.array.set(col); this.aLife.array.set(life);
    this.aPos.needsUpdate = this.aVel.needsUpdate = this.aCol.needsUpdate = this.aLife.needsUpdate = true;
    this.mesh.geometry.instanceCount = this.count;
  }
}

// ------------------------------------------------------------------ impact flares
const FLARE_VS = /* glsl */`
attribute vec3 aPos; attribute vec4 aP; attribute vec3 aCol;      // aP: size, age, rotation, intensity
varying vec2 vUv; varying vec3 vCol; varying float vA;
void main() {
	vec4 mv = viewMatrix * vec4( aPos, 1.0 );
	float c = cos( aP.z ), s = sin( aP.z );
	mv.xy += vec2( position.x * c - position.y * s, position.x * s + position.y * c ) * aP.x;
	gl_Position = projectionMatrix * mv;
	vUv = position.xy * 2.0;
	vA = aP.w * pow( 1.0 - aP.y, 2.0 );
	vCol = aCol;
}`;
const FLARE_FS = /* glsl */`
varying vec2 vUv; varying vec3 vCol; varying float vA;
void main() {
	vec2 p = vUv;
	float r = length( p );
	float core = exp( - r * r * 42.0 );
	float halo = exp( - r * 5.5 ) * 0.2;
	float s1 = exp( - abs( p.y ) * 70.0 ) * exp( - abs( p.x ) * 2.2 );
	float s2 = exp( - abs( p.x ) * 70.0 ) * exp( - abs( p.y ) * 2.8 ) * 0.55;
	float a = ( core * 1.5 + halo + s1 + s2 ) * smoothstep( 1.0, 0.7, r );
	gl_FragColor = vec4( vCol * a * vA, 1.0 );
}`;

class Flares {
  constructor(scene, n = 8) {
    this.n = n; this.items = [];
    const g = quadGeo(true);
    this.aPos = dyn(g, 'aPos', n, 3); this.aP = dyn(g, 'aP', n, 4); this.aCol = dyn(g, 'aCol', n, 3);
    g.instanceCount = 0;
    this.mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({ vertexShader: FLARE_VS, fragmentShader: FLARE_FS, ...ADD }));
    this.mesh.frustumCulled = false; this.mesh.renderOrder = 16;
    scene.add(this.mesh);
  }
  add(p, size, color, life = 0.16, intensity = 5) {
    if (this.items.length >= this.n) this.items.shift();
    this.items.push({ p: p.clone(), size, color, life, age: 0, rot: Math.random() * 3.14, intensity });
  }
  update(dt) {
    const I = this.items;
    for (let i = I.length - 1; i >= 0; i--) { I[i].age += dt / I[i].life; if (I[i].age >= 1) I.splice(i, 1); }
    for (let i = 0; i < I.length; i++) {
      const f = I[i], g = 0.55 + 0.45 * f.age;
      this.aPos.setXYZ(i, f.p.x, f.p.y, f.p.z);
      this.aP.setXYZW(i, f.size * g * 2.0, f.age, f.rot, f.intensity);
      this.aCol.setXYZ(i, f.color[0], f.color[1], f.color[2]);
    }
    this.aPos.needsUpdate = this.aP.needsUpdate = this.aCol.needsUpdate = true;
    this.mesh.geometry.instanceCount = I.length;
  }
}

// ------------------------------------------------------------------ ground shock rings
const RING_FS = /* glsl */`
uniform vec3 uColor; uniform float uT;
varying vec2 vUv;
void main() {
	float r = length( vUv * 2.0 - 1.0 );
	float w = mix( 0.05, 0.018, uT );
	float ring = smoothstep( w, 0.0, abs( r - ( 0.12 + 0.86 * uT ) ) );
	float inner = smoothstep( 0.9, 0.0, r ) * 0.04 * ( 1.0 - uT );
	float a = ( ring + inner ) * pow( 1.0 - uT, 1.6 );
	gl_FragColor = vec4( uColor * a, 1.0 );
}`;
const RING_VS = /* glsl */`
varying vec2 vUv;
void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 ); }`;

class Rings {
  constructor(scene, n = 4) {
    this.items = [];
    const geo = new THREE.PlaneGeometry(2, 2); geo.rotateX(-Math.PI / 2);
    for (let i = 0; i < n; i++) {
      const m = new THREE.Mesh(geo, new THREE.ShaderMaterial({
        uniforms: { uColor: { value: new THREE.Color(0.5, 0.6, 0.8) }, uT: { value: 1 } }, vertexShader: RING_VS, fragmentShader: RING_FS, ...ADD, side: THREE.DoubleSide,
      }));
      m.visible = false; m.frustumCulled = false; m.renderOrder = 6;
      scene.add(m);
      this.items.push({ mesh: m, age: 1, life: 1 });
    }
  }
  add(x, y, z, radius, life = 0.6, color = [0.5, 0.6, 0.8], intensity = 1) {
    let it = this.items[0];
    for (const r of this.items) if (r.age >= 1) { it = r; break; }
    it.age = 0; it.life = life;
    it.mesh.position.set(x, y + 0.04, z); it.mesh.scale.set(radius, 1, radius); it.mesh.visible = true;
    it.mesh.material.uniforms.uColor.value.setRGB(color[0] * intensity, color[1] * intensity, color[2] * intensity);
  }
  update(dt) {
    for (const r of this.items) {
      if (r.age >= 1) { r.mesh.visible = false; continue; }
      r.age = Math.min(1, r.age + dt / r.life);
      r.mesh.material.uniforms.uT.value = 1 - Math.pow(1 - r.age, 2);
    }
  }
}

// ------------------------------------------------------------------ dust / spray puffs
const PUFF_VS = /* glsl */`
attribute vec3 aPos; attribute vec4 aP; attribute vec4 aCol;     // aP: size, rotation, alpha, seed
varying vec2 vUv; varying vec4 vCol; varying float vSeed;
void main() {
	vec4 mv = viewMatrix * vec4( aPos, 1.0 );
	float c = cos( aP.y ), s = sin( aP.y );
	mv.xy += vec2( position.x * c - position.y * s, position.x * s + position.y * c ) * aP.x;
	gl_Position = projectionMatrix * mv;
	vUv = position.xy + 0.5; vCol = aCol; vSeed = aP.w;
}`;
const PUFF_FS = /* glsl */`
uniform sampler2D uMap; uniform sampler2D uNoise;
varying vec2 vUv; varying vec4 vCol; varying float vSeed;
void main() {
	float a = texture2D( uMap, vUv ).a * vCol.a;
	if ( a < 0.003 ) discard;
	float n = texture2D( uNoise, vUv * 0.5 + vSeed ).r;
	gl_FragColor = vec4( vCol.rgb * ( 0.55 + 0.9 * n ), a );
}`;

class Puffs {
  constructor(scene, tex, n = 72) {
    this.n = n; this.items = [];
    const g = quadGeo(true);
    this.aPos = dyn(g, 'aPos', n, 3); this.aP = dyn(g, 'aP', n, 4); this.aCol = dyn(g, 'aCol', n, 4);
    g.instanceCount = 0;
    this.mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({
      uniforms: { uMap: { value: tex.special.smoke }, uNoise: { value: tex.special.noise } },
      vertexShader: PUFF_VS, fragmentShader: PUFF_FS, transparent: true, depthWrite: false, fog: false,
    }));
    this.mesh.frustumCulled = false; this.mesh.renderOrder = 10;
    scene.add(this.mesh);
  }
  add(p, v, o = {}) {
    if (this.items.length >= this.n) this.items.shift();
    this.items.push({
      p: p.clone(), v: v.clone(), age: 0, life: o.life ?? 0.9, s0: o.size ?? 0.25, s1: o.grow ?? 1.1, alpha: o.alpha ?? 0.22,
      col: o.color || [0.05, 0.055, 0.065], rot: Math.random() * 6.28, spin: (Math.random() - 0.5) * 1.5, seed: Math.random(),
    });
  }
  update(dt) {
    const I = this.items;
    for (let i = I.length - 1; i >= 0; i--) { I[i].age += dt / I[i].life; if (I[i].age >= 1) I.splice(i, 1); }
    for (let i = 0; i < I.length; i++) {
      const f = I[i], e = 1 - Math.pow(1 - f.age, 2.2);
      f.v.multiplyScalar(Math.max(0, 1 - 2.6 * dt));
      f.p.addScaledVector(f.v, dt); f.rot += f.spin * dt;
      this.aPos.setXYZ(i, f.p.x, f.p.y, f.p.z);
      this.aP.setXYZW(i, f.s0 + (f.s1 - f.s0) * e, f.rot, f.alpha * Math.min(1, f.age * 6) * (1 - f.age) * (1 - f.age), f.seed);
      this.aCol.setXYZW(i, f.col[0], f.col[1], f.col[2], 1);
    }
    this.aPos.needsUpdate = this.aP.needsUpdate = this.aCol.needsUpdate = true;
    this.mesh.geometry.instanceCount = I.length;
  }
}

// ------------------------------------------------------------------ ground blood
// Splats that stay on the wet stone for the whole duel: each one is a flat quad on the ground whose outline is
// cut out of noise, so no two look alike. They spread for a moment after landing, as the rain thins them.
const BLOOD_VS = /* glsl */`
attribute vec3 aPos; attribute vec4 aP;                     // aP: size, rotation, alpha, seed
varying vec2 vUv; varying float vA; varying float vSeed;
void main() {
	float c = cos( aP.y ), s = sin( aP.y );
	vec2 q = vec2( position.x * c - position.y * s, position.x * s + position.y * c ) * aP.x;
	gl_Position = projectionMatrix * viewMatrix * vec4( aPos + vec3( q.x, 0.0, q.y ), 1.0 );
	vUv = position.xy * 2.0; vA = aP.z; vSeed = aP.w;
}`;
const BLOOD_FS = /* glsl */`
uniform sampler2D uNoise;
varying vec2 vUv; varying float vA; varying float vSeed;
void main() {
	vec2 p = vUv;
	float r = length( p );
	float n1 = texture2D( uNoise, vUv * 0.62 + vec2( vSeed, vSeed * 1.7 ) ).r;
	float n2 = texture2D( uNoise, vUv * 1.9 + vec2( vSeed * 2.3, vSeed ) ).r;
	// irregular puddle: a radial falloff pushed around by two octaves of noise
	float f = ( 1.0 - r ) * 1.35 + ( n1 - 0.5 ) * 1.25 + ( n2 - 0.5 ) * 0.55;
	float shape = smoothstep( 0.28, 0.36, f );
	if ( shape < 0.01 ) discard;
	// a dark clot at the rim, thinner and a little redder towards the middle; a cold glint where the film is still wet
	float rim = smoothstep( 0.28, 0.34, f ) * ( 1.0 - smoothstep( 0.34, 0.5, f ) );
	vec3 col = mix( vec3( 0.013, 0.0012, 0.0012 ), vec3( 0.030, 0.0026, 0.0022 ), smoothstep( 0.4, 0.95, f ) );
	col = mix( col, vec3( 0.005, 0.0005, 0.0005 ), rim * 0.8 );
	col += vec3( 0.008, 0.010, 0.016 ) * smoothstep( 0.6, 0.95, n2 ) * smoothstep( 0.5, 0.9, f );
	gl_FragColor = vec4( col, shape * vA );
}`;

class Blood {
  constructor(scene, tex, level, n = 72) {
    this.level = level; this.n = n; this.items = []; this.next = 0;
    const g = quadGeo(true);
    this.aPos = dyn(g, 'aPos', n, 3); this.aP = dyn(g, 'aP', n, 4);
    g.instanceCount = 0;
    this.mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({
      uniforms: { uNoise: { value: tex.special.noise } }, vertexShader: BLOOD_VS, fragmentShader: BLOOD_FS,
      // the quad is laid flat by swapping y for z in the vertex shader, which turns it face-down: draw both sides
      transparent: true, depthWrite: false, fog: false, side: THREE.DoubleSide,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    }));
    this.mesh.frustumCulled = false; this.mesh.renderOrder = 3;
    scene.add(this.mesh);
  }
  /** One splat on the ground at (x, z); it reaches `size` over about half a second. */
  add(x, z, size = 0.5, alpha = 0.92) {
    const it = { x, z, y: this.level.heightAt(x, z) + 0.012, size, alpha, rot: Math.random() * 6.28, seed: Math.random(), age: 0 };
    if (this.items.length < this.n) this.items.push(it);
    else { this.items[this.next] = it; this.next = (this.next + 1) % this.n; }   // ring buffer: the oldest splat is recycled
  }
  clear() { this.items.length = 0; this.next = 0; this.mesh.geometry.instanceCount = 0; }
  update(dt) {
    const I = this.items;
    for (let i = 0; i < I.length; i++) {
      const f = I[i];
      f.age += dt;
      const e = 1 - Math.pow(1 - Math.min(1, f.age / 0.55), 3);          // ease-out: the pool spreads, then stops
      this.aPos.setXYZ(i, f.x, f.y, f.z);
      this.aP.setXYZW(i, f.size * (0.45 + 0.55 * e), f.rot, f.alpha * Math.min(1, f.age * 9), f.seed);
    }
    if (I.length) { this.aPos.needsUpdate = this.aP.needsUpdate = true; }
    this.mesh.geometry.instanceCount = I.length;
  }
}

// ------------------------------------------------------------------ ground cracks
// A heavy blade (or a body) coming down on the stone leaves a star of cracks that smoulders for a moment and
// then stays as a dark scar until it fades. Same flat-quad trick as the blood, cut out of noise.
const CRACK_VS = /* glsl */`
attribute vec3 aPos; attribute vec4 aP;                     // aP: size, rotation, age 0..1, seed
varying vec2 vUv; varying float vAge; varying float vSeed;
void main() {
	float c = cos( aP.y ), s = sin( aP.y );
	vec2 q = vec2( position.x * c - position.y * s, position.x * s + position.y * c ) * aP.x;
	gl_Position = projectionMatrix * viewMatrix * vec4( aPos + vec3( q.x, 0.0, q.y ), 1.0 );
	vUv = position.xy * 2.0; vAge = aP.z; vSeed = aP.w;
}`;
const CRACK_FS = /* glsl */`
uniform sampler2D uNoise;
varying vec2 vUv; varying float vAge; varying float vSeed;
void main() {
	vec2 p = vUv;
	float r = length( p ), ang = atan( p.y, p.x );
	float spokes = 9.0;
	float a2 = ang / 6.2831853 * spokes + vSeed * 13.0;
	float wob = texture2D( uNoise, vec2( a2 * 0.21 + vSeed, r * 0.55 + vSeed ) ).r - 0.5;
	float cell = a2 + wob * 0.45;
	float edge = abs( fract( cell ) - 0.5 ) * 2.0;                 // 0 in the middle of a slab, 1 on the crack
	float crack = smoothstep( 0.9, 0.985, edge );
	float reach = 0.3 + 0.7 * texture2D( uNoise, vec2( floor( cell ) * 0.37 + vSeed, vSeed * 1.3 ) ).r;
	crack *= smoothstep( reach, reach - 0.22, r );
	float ring = smoothstep( 0.035, 0.0, abs( r - 0.3 - wob * 0.1 ) ) * step( 0.55, texture2D( uNoise, vec2( ang * 0.19 + vSeed, 0.31 ) ).r ) * 0.7;
	float m = max( crack, ring ) * smoothstep( 1.0, 0.82, r ) * smoothstep( 0.02, 0.1, r );
	if ( m < 0.01 ) discard;
	float hot = ( 1.0 - vAge ) * ( 1.0 - vAge ) * ( 1.0 - vAge );   // the ember in the cracks dies in the first third of the life
	vec3 col = mix( vec3( 0.0035, 0.0035, 0.004 ), vec3( 1.6, 0.5, 0.1 ), hot * 0.9 );
	gl_FragColor = vec4( col, m * ( 1.0 - smoothstep( 0.7, 1.0, vAge ) ) );
}`;

class Cracks {
  constructor(scene, tex, level, n = 14) {
    this.level = level; this.n = n; this.items = []; this.next = 0;
    const g = quadGeo(true);
    this.aPos = dyn(g, 'aPos', n, 3); this.aP = dyn(g, 'aP', n, 4);
    g.instanceCount = 0;
    this.mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({
      uniforms: { uNoise: { value: tex.special.noise } }, vertexShader: CRACK_VS, fragmentShader: CRACK_FS,
      transparent: true, depthWrite: false, fog: false, side: THREE.DoubleSide,
      polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3,
    }));
    this.mesh.frustumCulled = false; this.mesh.renderOrder = 4;
    scene.add(this.mesh);
  }
  add(x, z, size = 1.2, life = 9) {
    const it = { x, z, y: this.level.heightAt(x, z) + 0.014, size, life, age: 0, rot: Math.random() * 6.28, seed: Math.random() };
    if (this.items.length < this.n) this.items.push(it);
    else { this.items[this.next] = it; this.next = (this.next + 1) % this.n; }
  }
  clear() { this.items.length = 0; this.next = 0; this.mesh.geometry.instanceCount = 0; }
  update(dt) {
    const I = this.items;
    let k = 0;
    for (let i = 0; i < I.length; i++) {
      const f = I[i];
      f.age += dt / f.life;
      if (f.age >= 1) continue;
      this.aPos.setXYZ(k, f.x, f.y, f.z);
      this.aP.setXYZW(k, f.size * (0.7 + 0.3 * Math.min(1, f.age * 30)), f.rot, f.age, f.seed);
      k++;
    }
    if (k) { this.aPos.needsUpdate = this.aP.needsUpdate = true; }
    this.mesh.geometry.instanceCount = k;
  }
}

// ------------------------------------------------------------------ 气刃 (travelling blade of force)
// A standing crescent of light that crosses the courtyard. The boss owns the list (it carries the hit test); this
// only draws it: `draw(items)` is called every frame with { x, y, z, yaw, radius, age (0..1), color, intensity }.
const WAVE_VS = /* glsl */`
attribute vec3 aPos; attribute vec4 aP;                     // aP: yaw, radius, age 0..1, intensity
attribute vec3 aC;
varying vec2 vUv; varying float vAge; varying float vI; varying vec3 vC;
void main() {
	float s = sin( aP.x ), c = cos( aP.x );
	vec3 dirv = vec3( s, 0.0, c ), perp = vec3( c, 0.0, -s );
	vec2 q = position.xy * 2.0;                                   // -1..1 across, -1..1 up
	float bow = 1.0 - q.x * q.x;
	vec3 wp = aPos + perp * ( q.x * aP.y ) + vec3( 0.0, ( q.y * 0.5 + 0.5 ) * aP.y * 1.5, 0.0 ) + dirv * ( bow * aP.y * 0.5 );
	gl_Position = projectionMatrix * viewMatrix * vec4( wp, 1.0 );
	vUv = q; vAge = aP.z; vI = aP.w; vC = aC;
}`;
const WAVE_FS = /* glsl */`
varying vec2 vUv; varying float vAge; varying float vI; varying vec3 vC;
void main() {
	vec2 p = vUv;
	float bow = 1.0 - p.x * p.x;
	float y0 = p.y + 0.62 - bow * 0.55;                           // the crescent leans forward in the middle
	float glow = smoothstep( 0.62, 0.0, abs( y0 ) ) * 0.35;
	float core = smoothstep( 0.13, 0.0, abs( y0 ) );
	float m = ( glow + core ) * smoothstep( 1.0, 0.7, abs( p.x ) ) * smoothstep( 1.0, 0.85, abs( p.y ) );
	m *= ( 1.0 - vAge * vAge ) * smoothstep( 0.0, 0.08, vAge );
	vec3 col = mix( vC, vec3( 1.0, 0.95, 0.86 ), core * 0.85 ) * vI;
	gl_FragColor = vec4( col * m, m );
}`;

class Waves {
  constructor(scene, n = 6) {
    this.n = n;
    const g = quadGeo(true);
    this.aPos = dyn(g, 'aPos', n, 3); this.aP = dyn(g, 'aP', n, 4); this.aC = dyn(g, 'aC', n, 3);
    g.instanceCount = 0;
    this.mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({ vertexShader: WAVE_VS, fragmentShader: WAVE_FS, ...ADD, side: THREE.DoubleSide }));
    this.mesh.frustumCulled = false; this.mesh.renderOrder = 7;
    scene.add(this.mesh);
  }
  draw(items) {
    let k = 0;
    for (let i = 0; i < items.length && k < this.n; i++) {
      const w = items[i];
      this.aPos.setXYZ(k, w.x, w.y, w.z);
      this.aP.setXYZW(k, w.yaw, w.radius, w.age, w.intensity);
      this.aC.setXYZ(k, w.color[0], w.color[1], w.color[2]);
      k++;
    }
    if (k) { this.aPos.needsUpdate = this.aP.needsUpdate = this.aC.needsUpdate = true; }
    this.mesh.geometry.instanceCount = k;
  }
}

// ------------------------------------------------------------------ 完美格挡 star-burst
const STAR_VS = /* glsl */`
attribute vec3 aPos; attribute vec4 aP; attribute vec3 aCol;      // aP: size, age, seed, intensity
varying vec2 vUv; varying vec3 vCol; varying float vA; varying float vSeed;
void main() {
	vec4 mv = viewMatrix * vec4( aPos, 1.0 );
	mv.xy += position.xy * aP.x;
	gl_Position = projectionMatrix * mv;
	vUv = position.xy * 2.0;
	vA = aP.w * pow( 1.0 - aP.y, 1.5 );
	vCol = aCol; vSeed = aP.z;
}`;
const STAR_FS = /* glsl */`
varying vec2 vUv; varying vec3 vCol; varying float vA; varying float vSeed;
float h1( float x ) { return fract( sin( x * 127.1 + vSeed * 311.7 ) * 43758.5453 ); }
void main() {
	vec2 p = vUv; float r = length( p );
	float v = exp( - r * r * 55.0 ) * 1.6 + exp( - r * 5.0 ) * 0.22;
	// nine long streaks of uneven length, radiating from the point where the blades met
	for ( int i = 0; i < 9; i++ ) {
		float fi = float( i );
		float th = vSeed * 6.2832 + fi * 0.6981 + ( h1( fi ) - 0.5 ) * 0.5;
		vec2 d = vec2( cos( th ), sin( th ) );
		float along = dot( p, d ), across = abs( p.x * d.y - p.y * d.x );
		float len = 0.4 + 0.6 * h1( fi + 9.0 );
		v += exp( - across * 85.0 ) * smoothstep( len, len * 0.15, along ) * step( 0.0, along );
	}
	gl_FragColor = vec4( vCol * v * vA * smoothstep( 1.0, 0.8, r ), 1.0 );
}`;

class Stars {
  constructor(scene, n = 6) {
    this.n = n; this.items = [];
    const g = quadGeo(true);
    this.aPos = dyn(g, 'aPos', n, 3); this.aP = dyn(g, 'aP', n, 4); this.aCol = dyn(g, 'aCol', n, 3);
    g.instanceCount = 0;
    this.mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({ vertexShader: STAR_VS, fragmentShader: STAR_FS, ...ADD }));
    this.mesh.frustumCulled = false; this.mesh.renderOrder = 17;
    scene.add(this.mesh);
  }
  add(p, size, color, life = 0.34, intensity = 3) {
    if (this.items.length >= this.n) this.items.shift();
    this.items.push({ p: p.clone(), size, color, life, age: 0, intensity, seed: Math.random() });
  }
  update(dt) {
    const I = this.items;
    for (let i = I.length - 1; i >= 0; i--) { I[i].age += dt / I[i].life; if (I[i].age >= 1) I.splice(i, 1); }
    for (let i = 0; i < I.length; i++) {
      const f = I[i];
      this.aPos.setXYZ(i, f.p.x, f.p.y, f.p.z);
      this.aP.setXYZW(i, f.size * (0.7 + 0.5 * f.age), f.age, f.seed, f.intensity);
      this.aCol.setXYZ(i, f.color[0], f.color[1], f.color[2]);
    }
    this.aPos.needsUpdate = this.aP.needsUpdate = this.aCol.needsUpdate = true;
    this.mesh.geometry.instanceCount = I.length;
  }
}

// ------------------------------------------------------------------ 刀光: crescents of light in the plane of a swing
const ARC_VS = /* glsl */`
attribute vec2 aUv;                                              // x: 0..1 along the arc, y: -1..1 across it
attribute vec3 aCenter; attribute vec3 aF; attribute vec3 aS;    // centre, and the two in-plane directions
attribute vec4 aP;                                               // radius, span (rad), width, reveal 0..1
attribute vec3 aCol; attribute vec2 aT;                          // age 0..1, intensity
varying vec2 vUv; varying vec3 vCol; varying float vRev; varying float vAge; varying float vI; varying float vDist;
void main() {
	float u = aUv.x, v = aUv.y;
	float a = ( u - 0.5 ) * aP.y;
	float w = aP.z * pow( max( sin( 3.14159 * u ), 0.0 ), 0.6 );  // thin at both ends, full in the middle
	float r = aP.x - w * 0.5 * ( 1.0 - v );
	vec3 p = aCenter + ( aF * cos( a ) + aS * sin( a ) ) * r;
	gl_Position = projectionMatrix * viewMatrix * vec4( p, 1.0 );
	vUv = aUv; vCol = aCol; vRev = aP.w; vAge = aT.x; vI = aT.y; vDist = length( cameraPosition - p );
}`;
const ARC_FS = /* glsl */`
varying vec2 vUv; varying vec3 vCol; varying float vRev; varying float vAge; varying float vI; varying float vDist;
void main() {
	float u = vUv.x, v = abs( vUv.y );
	float core = pow( max( 1.0 - v, 0.0 ), 4.0 );
	float body = smoothstep( 1.0, 0.2, v );
	float drawn = smoothstep( vRev + 0.02, vRev - 0.10, u );        // the arc is drawn along its length
	float lead = 0.4 + 0.6 * smoothstep( vRev - 0.7, vRev, u );      // and is brightest at its head
	float fade = pow( 1.0 - vAge, 1.2 );
	float near = smoothstep( 1.4, 3.6, vDist );                      // a strip right in front of the lens must not white out the frame
	vec3 c = mix( vCol, vec3( 1.0 ), core * 0.65 );                   // the heart of the crescent burns white
	gl_FragColor = vec4( c * ( core * 4.2 + body * 0.3 ) * drawn * lead * fade * near * vI, 1.0 );
}`;

class Arcs {
  constructor(scene, n = 10) {
    this.n = n; this.items = [];
    const S = 40, g = new THREE.InstancedBufferGeometry();
    const uv = new Float32Array((S + 1) * 4), idx = [];
    for (let i = 0; i <= S; i++) { uv[i * 4] = i / S; uv[i * 4 + 1] = -1; uv[i * 4 + 2] = i / S; uv[i * 4 + 3] = 1; }
    for (let i = 0; i < S; i++) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    g.setAttribute('aUv', new THREE.BufferAttribute(uv, 2));
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array((S + 1) * 6), 3));   // unused: the shader builds the strip
    g.setIndex(idx);
    this.aCenter = dyn(g, 'aCenter', n, 3); this.aF = dyn(g, 'aF', n, 3); this.aS = dyn(g, 'aS', n, 3);
    this.aP = dyn(g, 'aP', n, 4); this.aCol = dyn(g, 'aCol', n, 3); this.aT = dyn(g, 'aT', n, 2);
    g.instanceCount = 0;
    this.mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({ vertexShader: ARC_VS, fragmentShader: ARC_FS, ...ADD, side: THREE.DoubleSide }));
    this.mesh.frustumCulled = false; this.mesh.renderOrder = 14;
    scene.add(this.mesh);
  }
  /** `f` is where the blade is at the middle of the arc, `s` the direction it travels along the plane. */
  add(c, f, s, R, span, width, color, life = 0.26, intensity = 1) {
    if (this.items.length >= this.n) this.items.shift();
    this.items.push({ c: c.clone(), f: f.clone(), s: s.clone(), R, span, width, color, life, age: 0, intensity });
  }
  update(dt) {
    const I = this.items;
    for (let i = I.length - 1; i >= 0; i--) { I[i].age += dt / I[i].life; if (I[i].age >= 1) I.splice(i, 1); }
    for (let i = 0; i < I.length; i++) {
      const a = I[i];
      this.aCenter.setXYZ(i, a.c.x, a.c.y, a.c.z); this.aF.setXYZ(i, a.f.x, a.f.y, a.f.z); this.aS.setXYZ(i, a.s.x, a.s.y, a.s.z);
      this.aP.setXYZW(i, a.R, a.span, a.width, Math.min(1, a.age / 0.2));
      this.aCol.setXYZ(i, a.color[0], a.color[1], a.color[2]);
      this.aT.setXY(i, a.age, a.intensity);
    }
    this.aCenter.needsUpdate = this.aF.needsUpdate = this.aS.needsUpdate = this.aP.needsUpdate = this.aCol.needsUpdate = this.aT.needsUpdate = true;
    this.mesh.geometry.instanceCount = I.length;
  }
}

// ------------------------------------------------------------------ 火柱: a burning pillar that falls out of the sky onto a marked patch of ground
// One instance draws two quads: the mark on the floor (a rim, and a second ring that closes on it as the
// pillar comes down) and the column of fire itself, which descends during the lead time and then burns on.
const PILLAR_VS = /* glsl */`
attribute vec2 aUv; attribute float aKind;                       // kind 0: the mark on the ground, 1: the column
attribute vec3 aPos; attribute vec4 aP; attribute vec3 aCol; attribute float aSeed;   // aP: radius, t, lead, linger
varying vec2 vUv; varying float vKind; varying vec4 vP; varying vec3 vCol; varying float vSeed; varying float vDist;
void main() {
	float prog = clamp( aP.y / max( aP.z, 0.001 ), 0.0, 1.0 );
	float after = clamp( ( aP.y - aP.z ) / max( aP.w, 0.001 ), 0.0, 1.0 );
	vUv = aUv; vKind = aKind; vP = vec4( aP.x, prog, after, aSeed ); vCol = aCol; vSeed = aSeed;
	vec3 away = cameraPosition - aPos; away.y = 0.0;
	vDist = length( away );
	vec3 p;
	if ( aKind < 0.5 ) {
		p = aPos + vec3( aUv.x * aP.x, 0.05, aUv.y * aP.x );
	} else {
		vec3 toCam = away / max( vDist, 1e-3 );
		vec3 right = vec3( toCam.z, 0.0, -toCam.x );
		float foot = ( 1.0 - prog * prog ) * 14.0;                   // it drops fast at the end
		float tall = mix( 10.0, 3.4, after );                        // and settles into a low fire
		p = aPos + right * aUv.x * aP.x * 0.46 + vec3( 0.0, foot + ( aUv.y * 0.5 + 0.5 ) * tall, 0.0 );
	}
	gl_Position = projectionMatrix * viewMatrix * vec4( p, 1.0 );
}`;
const PILLAR_FS = /* glsl */`
uniform float uTime;
varying vec2 vUv; varying float vKind; varying vec4 vP; varying vec3 vCol; varying float vSeed; varying float vDist;
float h21( vec2 p ) { return fract( sin( dot( p, vec2( 127.1, 311.7 ) ) ) * 43758.5453 ); }
float vn( vec2 p ) { vec2 i = floor( p ), f = fract( p ); f = f * f * ( 3.0 - 2.0 * f );
	return mix( mix( h21( i ), h21( i + vec2( 1.0, 0.0 ) ), f.x ), mix( h21( i + vec2( 0.0, 1.0 ) ), h21( i + vec2( 1.0, 1.0 ) ), f.x ), f.y ); }
void main() {
	float prog = vP.y, after = vP.z;
	// a pillar right in front of the lens must not white out the duel: it thins out as it nears the camera
	float near = 0.25 + 0.75 * smoothstep( 1.6, 5.0, vDist );
	if ( vKind < 0.5 ) {
		float r = length( vUv ) * 2.0;
		float rim = smoothstep( 1.0, 0.93, r ) * smoothstep( 0.8, 0.93, r );
		float closing = smoothstep( 0.07, 0.0, abs( r - prog * 0.95 ) );
		float fill = smoothstep( 1.0, 0.25, r ) * 0.14;
		float a = ( rim * 0.8 + closing * 1.1 + fill ) * ( 1.0 - after ) * ( 0.55 + 0.45 * prog );
		gl_FragColor = vec4( vCol * a * near, 1.0 );
	} else {
		float v = vUv.y * 0.5 + 0.5, across = 1.0 - abs( vUv.x );
		float n = vn( vec2( vUv.x * 2.6 + vSeed * 7.0, v * 5.0 - uTime * 6.0 ) ) * 0.7 + vn( vec2( vUv.x * 6.0 - vSeed, v * 11.0 - uTime * 9.0 ) ) * 0.3;
		float body = pow( across, 1.8 ) * smoothstep( 1.0, 0.15, v ) * smoothstep( 0.22, 0.78, n );
		float core = pow( across, 6.0 ) * smoothstep( 0.7, 0.0, v ) * ( 0.5 + 0.5 * n );
		float fade = prog < 1.0 ? 1.0 : pow( 1.0 - after, 1.3 );
		vec3 c = mix( vCol, vec3( 1.0, 0.8, 0.46 ), core * 0.6 );
		gl_FragColor = vec4( c * ( body * 0.62 + core * 0.95 ) * fade * near, 1.0 );
	}
}`;

class Pillars {
  constructor(scene, n = 14) {
    this.n = n;
    const g = new THREE.InstancedBufferGeometry();
    const uv = new Float32Array(16), kind = new Float32Array(8), pos = new Float32Array(24), idx = [];
    for (let q = 0; q < 2; q++) {
      const o = q * 4, c = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
      for (let i = 0; i < 4; i++) { uv[(o + i) * 2] = c[i][0]; uv[(o + i) * 2 + 1] = c[i][1]; kind[o + i] = q; }
      idx.push(o, o + 1, o + 2, o, o + 2, o + 3);
    }
    g.setAttribute('aUv', new THREE.BufferAttribute(uv, 2)); g.setAttribute('aKind', new THREE.BufferAttribute(kind, 1));
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));     // unused: the shader builds both quads
    g.setIndex(idx); g.instanceCount = 0;
    this.aPos = dyn(g, 'aPos', n, 3); this.aP = dyn(g, 'aP', n, 4); this.aCol = dyn(g, 'aCol', n, 3); this.aSeed = dyn(g, 'aSeed', n, 1);
    this.uTime = { value: 0 };
    this.mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({ uniforms: { uTime: this.uTime }, vertexShader: PILLAR_VS, fragmentShader: PILLAR_FS, ...ADD, side: THREE.DoubleSide }));
    this.mesh.frustumCulled = false; this.mesh.renderOrder = 13;
    scene.add(this.mesh);
  }
  /** `items` are owned by the boss / the game: { x, y, z, radius, t, lead, linger, color, seed } */
  draw(items) {
    const n = Math.min(this.n, items.length);
    for (let i = 0; i < n; i++) {
      const k = items[i];
      this.aPos.setXYZ(i, k.x, k.y, k.z); this.aP.setXYZW(i, k.radius, k.t, k.lead, k.linger);
      this.aCol.setXYZ(i, k.color[0], k.color[1], k.color[2]); this.aSeed.setX(i, k.seed);
    }
    this.aPos.needsUpdate = this.aP.needsUpdate = this.aCol.needsUpdate = this.aSeed.needsUpdate = true;
    this.mesh.geometry.instanceCount = n;
  }
  update(dt) { this.uTime.value += dt; }
}

// ------------------------------------------------------------------ facade
export class Fx {
  constructor(scene, tex, level) {
    this.scene = scene; this.level = level;
    this.sparks = new Sparks(scene, 900);
    this.flares = new Flares(scene, 14);
    this.rings = new Rings(scene, 6);
    this.puffs = new Puffs(scene, tex, 110);
    this.blood = new Blood(scene, tex, level, 56);
    this.cracks = new Cracks(scene, tex, level);
    this.waves = new Waves(scene);
    this.stars = new Stars(scene, 6);
    this.arcs = new Arcs(scene, 10);
    this.pillars = new Pillars(scene, 14);
    this.groundAt = (x, z) => level.heightAt(x, z);
    this.trails = [];
  }
  trail(opt) { return new Trail(this.scene, opt); }
  /** 完美格挡: a star-burst of long streaks at the point where the blades met. */
  star(p, power = 1) { this.stars.add(p, 2.4 * power, [1.0, 0.95, 0.86], 0.34, 2.4 * power); }
  /** 刀光: a crescent of light in the plane of a swing (see Arcs.add for the frame). */
  arc(c, f, s, R, span, width, color, life = 0.26, intensity = 1) { this.arcs.add(c, f, s, R, span, width, color, life, intensity); }
  /**
   * Metal-on-metal: bright orange streaks plus a flare. `power` scales the whole burst; the streaks fan out
   * from the contact point along `dir` and fall under gravity.
   */
  clash(p, dir, power = 1) {
    this.sparks.burst(p, dir, Math.round(46 * power), { speed: 9.5 * (0.7 + 0.5 * power), spread: 0.95, life: 0.7, size: 0.02, color: [1.0, 0.62, 0.26], stretch: 0.05 });
    this.sparks.burst(p, dir, Math.round(16 * power), { speed: 4.0, spread: 1.4, life: 0.9, size: 0.014, color: [1.0, 0.82, 0.5], gravity: 12, stretch: 0.02 });
    this.flares.add(p, 0.34 + 0.2 * power, [1.0, 0.86, 0.62], 0.16, 4.6 * power);
    this.flares.add(p, 0.16 + 0.08 * power, [1.0, 1.0, 1.0], 0.07, 9 * power);      // two-frame white core
  }
  /**
   * 完美格挡: a cold white star, sparks thrown wide and a short shower straight up - it has to be unmistakable
   * next to an ordinary block, which is only a dull puff of orange.
   */
  parry(p, dir, power = 1) {
    this.sparks.burst(p, dir, Math.round(30 * power), { speed: 10.5 * (0.7 + 0.4 * power), spread: 1.5, life: 0.55, size: 0.02, color: [0.82, 0.9, 1.0], stretch: 0.06 });
    this.sparks.burst(p, _up, Math.round(20 * power), { speed: 6.0, spread: 0.5, life: 0.8, size: 0.015, color: [1.0, 0.94, 0.82], gravity: 14, stretch: 0.03 });
    this.sparks.burst(p, dir, Math.round(10 * power), { speed: 2.4, spread: 3.0, life: 0.3, size: 0.03, color: [1.0, 1.0, 1.0], drag: 3 });
    this.flares.add(p, 0.7 * power, [0.62, 0.8, 1.0], 0.22, 5.5 * power);
    this.flares.add(p, 0.2, [1.0, 1.0, 1.0], 0.1, 14 * power);                    // the two-frame core
  }
  /** 普通格挡: the blade holds, nothing rings. */
  block(p, dir, power = 1) {
    this.sparks.burst(p, dir, Math.round(13 * power), { speed: 4.6, spread: 0.7, life: 0.38, size: 0.016, color: [1.0, 0.52, 0.2], gravity: 11, stretch: 0.03 });
    this.flares.add(p, 0.15, [1.0, 0.68, 0.38], 0.08, 2.2 * power);
  }
  /** Blade into armour / flesh. */
  slash(p, dir, power = 1) {
    this.sparks.burst(p, dir, Math.round(12 * power), { speed: 4.5, spread: 0.6, life: 0.4, size: 0.016, color: [1.0, 0.8, 0.6] });
    for (let i = 0; i < 3; i++) {
      _v.set(dir.x + (Math.random() - 0.5) * 1.2, 0.3 + Math.random() * 0.8, dir.z + (Math.random() - 0.5) * 1.2).multiplyScalar(1.8 + Math.random() * 2.6);
      // a short dark mist, not a red cloud: it must not hang over the enemy's head
      this.puffs.add(p, _v, { size: 0.07, grow: 0.26 + 0.2 * power, life: 0.3 + 0.2 * Math.random(), alpha: 0.4, color: [0.06, 0.004, 0.004] });
    }
    // a fine spray of droplets that arc and fall
    this.sparks.burst(p, dir, Math.round(10 * power), { speed: 3.6, spread: 0.5, life: 0.5, size: 0.012, color: [0.42, 0.02, 0.015], gravity: 9, stretch: 0.03 });
    this.flares.add(p, 0.14 + 0.08 * power, [1.0, 0.85, 0.7], 0.09, 1.5 * power);
  }
  /** Armour chips knocked off by a heavy blade: dull, slow and heavy - they read as weight, not as sparkle. */
  chips(p, dir, power = 1) {
    this.sparks.burst(p, dir, Math.round(12 * power), { speed: 3.2 * (0.7 + 0.4 * power), spread: 0.9, life: 0.85, size: 0.02, color: [0.5, 0.46, 0.42], gravity: 16, stretch: 0.012, drag: 0.6 });
  }
  /** Water kicked up from the wet stone. */
  splash(x, z, power = 1, n = 8) {
    const y = this.level.heightAt(x, z);
    for (let i = 0; i < n; i++) {
      const a = Math.random() * 6.28, s = (0.8 + Math.random() * 1.8) * power;
      _v.set(Math.cos(a) * s, 0.7 + Math.random() * 1.4 * power, Math.sin(a) * s);
      this.puffs.add(_p.set(x, y + 0.06, z), _v, { size: 0.06, grow: 0.22 + 0.25 * power, life: 0.35 + 0.25 * Math.random(), alpha: 0.1, color: [0.05, 0.06, 0.075] });
    }
    // _p (not _d): Sparks.burst overwrites _d with a random direction before it reads the position
    this.sparks.burst(_p.set(x, y + 0.05, z), _v.set(0, 1, 0), Math.round(10 * power), { speed: 2.6 * power, spread: 0.9, life: 0.4, size: 0.012, color: [0.25, 0.3, 0.4], gravity: 9, stretch: 0.04 });
  }
  /** Heavy landing: ring + spray. */
  shock(x, z, radius, power = 1) {
    const y = this.level.heightAt(x, z);
    this.rings.add(x, y, z, radius, 0.7, [0.5, 0.6, 0.8], 0.22 * power);
    this.splash(x, z, 1.5 * power, 16);
  }
  /**
   * The three weapons hit differently, and the difference has to be readable without looking at the HUD:
   * 长剑 = a narrow, cold, very fast needle of sparks; 双刀 = two crossing fans, cyan against violet, short and dense;
   * 重刃 = a wide orange blast, stone chips, dust and a crack in the floor.
   */
  weaponHit(kind, p, dir, power = 1) {
    if (kind === 'twin') {
      _v.set(-dir.z, dir.y * 0.4 + 0.25, dir.x);
      this.sparks.burst(p, dir, Math.round(11 * power), { speed: 8.5, spread: 0.4, life: 0.3, size: 0.013, color: [0.45, 0.9, 1.0], stretch: 0.07 });
      this.sparks.burst(p, _v, Math.round(11 * power), { speed: 8.5, spread: 0.4, life: 0.3, size: 0.013, color: [0.8, 0.5, 1.0], stretch: 0.07 });
      this.flares.add(p, 0.14, [0.55, 0.9, 1.0], 0.07, 3.2 * power);
      this.flares.add(p, 0.1, [0.85, 0.6, 1.0], 0.06, 2.6 * power);
    } else if (kind === 'great') {
      this.sparks.burst(p, dir, Math.round(26 * power), { speed: 6.5, spread: 1.15, life: 0.75, size: 0.026, color: [1.0, 0.55, 0.2], stretch: 0.035, gravity: 12 });
      this.sparks.burst(p, _up, Math.round(10 * power), { speed: 4.2, spread: 0.8, life: 0.9, size: 0.02, color: [1.0, 0.8, 0.45], gravity: 14 });
      this.chips(p, dir, 0.9 + 0.5 * power);
      this.flares.add(p, 0.42 + 0.2 * power, [1.0, 0.62, 0.3], 0.16, 4.2 * power);
      for (let i = 0; i < 3; i++) {
        _v.set(dir.x + (Math.random() - 0.5) * 1.6, 0.2 + Math.random() * 0.5, dir.z + (Math.random() - 0.5) * 1.6).multiplyScalar(1.6 + Math.random() * 1.6);
        this.puffs.add(p, _v, { size: 0.16, grow: 0.7, life: 0.6 + 0.3 * Math.random(), alpha: 0.2, color: [0.07, 0.065, 0.06] });
      }
    } else {
      this.sparks.burst(p, dir, Math.round(14 * power), { speed: 10.5, spread: 0.3, life: 0.26, size: 0.013, color: [0.72, 0.88, 1.0], stretch: 0.08 });
      this.sparks.burst(p, dir, Math.round(5 * power), { speed: 3.0, spread: 0.5, life: 0.3, size: 0.02, color: [1.0, 1.0, 1.0], drag: 3 });
      this.flares.add(p, 0.17 + 0.06 * power, [0.7, 0.86, 1.0], 0.08, 3.6 * power);
    }
  }
  /** A star of cracks in the stone under (x, z). */
  groundCrack(x, z, size = 1.2, life = 9) { this.cracks.add(x, z, size, life); }
  /** Stone and dust thrown up from the floor: the debris of a heavy landing. */
  debris(x, z, power = 1) {
    const y = this.level.heightAt(x, z);
    _p.set(x, y + 0.08, z);
    this.sparks.burst(_p, _up, Math.round(22 * power), { speed: 5.5 * power, spread: 1.2, life: 1.1, size: 0.026, color: [0.42, 0.4, 0.38], gravity: 17, stretch: 0.012, drag: 0.5 });
    this.sparks.burst(_p, _up, Math.round(12 * power), { speed: 3.2 * power, spread: 1.5, life: 0.9, size: 0.016, color: [0.2, 0.19, 0.18], gravity: 9, stretch: 0.01, drag: 0.9 });
    this.dustRing(x, z, 0.9 * power, power);
  }
  /** A low ring of dust racing outward along the ground. */
  dustRing(x, z, radius = 1, power = 1) {
    const y = this.level.heightAt(x, z), n = Math.round(9 + 6 * power);
    for (let i = 0; i < n; i++) {
      const a = (i / n) * 6.283 + Math.random() * 0.4, s = (2.2 + Math.random() * 2.4) * radius;
      _v.set(Math.cos(a) * s, 0.25 + Math.random() * 0.5, Math.sin(a) * s);
      this.puffs.add(_p.set(x + Math.cos(a) * 0.2, y + 0.12, z + Math.sin(a) * 0.2), _v, { size: 0.18 * power, grow: 0.85 * power, life: 0.7 + 0.5 * Math.random(), alpha: 0.2, color: [0.06, 0.058, 0.055] });
    }
  }
  /** Fire: a burst of flame sparks that climb, and embers that hang in the air afterwards. */
  fireBurst(p, dir, power = 1) {
    this.sparks.burst(p, dir, Math.round(34 * power), { speed: 7.5 * power, spread: 1.1, life: 0.7, size: 0.03, color: [1.0, 0.42, 0.1], gravity: -3, drag: 1.6, stretch: 0.02 });
    this.sparks.burst(p, _up, Math.round(18 * power), { speed: 3.6, spread: 0.8, life: 1.3, size: 0.018, color: [1.0, 0.74, 0.3], gravity: -1.2, drag: 1.1 });
    this.flares.add(p, 1.0 * power, [1.0, 0.4, 0.1], 0.32, 5.5 * power);
    this.flares.add(p, 0.3 * power, [1.0, 0.9, 0.7], 0.1, 9 * power);
  }
  /** Embers left hanging where an ultimate landed. */
  embers(p, n = 24, power = 1) {
    this.sparks.burst(p, _up, n, { speed: 2.6 * power, spread: 1.6, life: 1.7, size: 0.015, color: [1.0, 0.6, 0.22], gravity: -0.6, drag: 1.4, stretch: 0.015 });
  }
  /** 气刃: draw the boss's travelling blades of force (the boss owns the list and the hit test). */
  waveDraw(items) { this.waves.draw(items); }
  /** 火柱雨: draw the falling pillars of fire (the boss owns the list and the hit test). */
  pillarDraw(items) { this.pillars.draw(items); }
  /** A pillar of fire striking the stone: flame thrown up and outward, embers, a crack and a ring of dust. */
  pillarHit(x, z, radius, power = 1) {
    const y = this.level.heightAt(x, z);
    _p.set(x, y + 0.3, z);
    this.fireBurst(_p, _up, 0.7 * power);
    this.sparks.burst(_p, _up, Math.round(26 * power), { speed: 6.5 * power, spread: 1.5, life: 1.0, size: 0.03, color: [1.0, 0.5, 0.14], gravity: 9, stretch: 0.03 });
    this.rings.add(x, y, z, radius * 1.15, 0.55, [1.0, 0.5, 0.2], 0.3 * power);
    this.groundCrack(x, z, radius * 0.95, 9);
    this.dustRing(x, z, radius * 0.8, 0.8 * power);
    this.embers(_p.set(x, y + 1.2, z), 22, 1.2 * power);
  }
  /** Ink curling off the infused blade. */
  ink(p, n = 1, power = 1) {
    for (let i = 0; i < n; i++) {
      _v.set((Math.random() - 0.5) * 0.5, 0.25 + Math.random() * 0.5, (Math.random() - 0.5) * 0.5).multiplyScalar(power);
      this.puffs.add(p, _v, { size: 0.09 * power, grow: 0.42 * power, life: 0.4 + 0.25 * Math.random(), alpha: 0.5, color: [0.022, 0.01, 0.04] });
    }
  }
  /** A hit landed with the shadow armament: violet sparks, ink and a cold flare. */
  shadowBurst(p, dir, power = 1) {
    this.sparks.burst(p, dir, Math.round(18 * power), { speed: 5.5, spread: 0.8, life: 0.45, size: 0.02, color: [0.62, 0.25, 1.0], gravity: 3 });
    for (let i = 0; i < 3; i++) {
      _v.set(dir.x + (Math.random() - 0.5) * 1.4, 0.2 + Math.random() * 0.9, dir.z + (Math.random() - 0.5) * 1.4).multiplyScalar(1.5 + Math.random() * 2);
      this.puffs.add(p, _v, { size: 0.12, grow: 0.5, life: 0.4 + 0.25 * Math.random(), alpha: 0.4, color: [0.03, 0.012, 0.055] });
    }
    this.flares.add(p, 0.3 + 0.15 * power, [0.55, 0.2, 1.0], 0.18, 2.2 * power);
  }
  /**
   * Blood thrown from a wound at `p` along `dir`: a pool under the wound, a few drops flung ahead onto the
   * stone, and droplets that arc down to it. The pools stay for the rest of the duel.
   */
  bleed(p, dir, power = 1) {
    this.blood.add(p.x, p.z, 0.34 + 0.2 * power, 0.86);
    const n = Math.round(1 + 1.5 * power);
    for (let i = 0; i < n; i++) {
      const a = (Math.random() - 0.5) * 1.5, c = Math.cos(a), s = Math.sin(a), d = 0.5 + Math.random() * 1.8 * power;
      this.blood.add(p.x + (dir.x * c - dir.z * s) * d, p.z + (dir.x * s + dir.z * c) * d, 0.1 + Math.random() * 0.16, 0.8);
    }
    this.sparks.burst(p, dir, Math.round(8 * power), { speed: 3.2, spread: 0.6, life: 0.55, size: 0.013, color: [0.5, 0.02, 0.015], gravity: 10, stretch: 0.03 });
  }
  clearBlood() { this.blood.clear(); this.cracks.clear(); }
  update(dt) {
    this.sparks.update(dt, this.groundAt);
    this.flares.update(dt);
    this.rings.update(dt);
    this.puffs.update(dt);
    this.blood.update(dt);
    this.cracks.update(dt);
    this.stars.update(dt);
    this.arcs.update(dt);
    this.pillars.update(dt);
  }
}
