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

// ------------------------------------------------------------------ facade
export class Fx {
  constructor(scene, tex, level) {
    this.scene = scene; this.level = level;
    this.sparks = new Sparks(scene);
    this.flares = new Flares(scene);
    this.rings = new Rings(scene);
    this.puffs = new Puffs(scene, tex);
    this.blood = new Blood(scene, tex, level, 56);
    this.groundAt = (x, z) => level.heightAt(x, z);
    this.trails = [];
  }
  trail(opt) { return new Trail(this.scene, opt); }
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
  clearBlood() { this.blood.clear(); }
  update(dt) {
    this.sparks.update(dt, this.groundAt);
    this.flares.update(dt);
    this.rings.update(dt);
    this.puffs.update(dt);
    this.blood.update(dt);
  }
}
