// Weather and atmosphere: rain streaks lit by the nearest fires, ground mist sheets, rain splashes, light halos,
// drifting ash / embers, gusts and soft light shafts.
import * as THREE from 'three';
import { shared, fogAdditive } from './materials.js';

const LIGHTS_GLSL = /* glsl */`
uniform vec3 uLightPos[6];
uniform vec3 uLightCol[6];
vec3 lightAt( vec3 p, float k ) {
	vec3 c = vec3( 0.0 );
	for ( int i = 0; i < 6; i ++ ) { vec3 d = uLightPos[ i ] - p; c += uLightCol[ i ] / max( dot( d, d ) * k, 0.35 ); }
	return c;
}`;
const GROUND_GLSL = /* glsl */`
uniform vec4 uPlat; uniform float uPlatY; uniform vec4 uStairs;
float groundY( vec2 p ) {
	if ( p.x > uPlat.x && p.x < uPlat.y && p.y > uPlat.z && p.y < uPlat.w ) return uPlatY;
	if ( p.x > uStairs.x && p.x < uStairs.y && p.y >= uStairs.z - 0.05 && p.y <= uStairs.w ) return uPlatY * clamp( ( uStairs.w - p.y ) / ( uStairs.w - uStairs.z ), 0.0, 1.0 );
	return 0.0;
}`;
// occasional heavy sheets: a slow band of denser, brighter rain that sweeps across the courtyard
const SHEET_GLSL = /* glsl */`
float sheetAt( vec2 xz ) {
	float band = smoothstep( 0.55, 1.0, sin( dot( xz, vec2( 0.09, 0.05 ) ) - uTime * 0.22 ) * 0.5 + 0.5 );
	float env = smoothstep( 0.25, 0.8, sin( uTime * 0.13 + 1.7 ) * 0.5 + 0.5 );
	return band * env;
}`;

const quadGeo = (count, makeAttrs) => {
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-0.5, 0, 0, 0.5, 0, 0, 0.5, 1, 0, -0.5, 1, 0]), 3));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  makeAttrs(g, count);
  g.instanceCount = count;
  return g;
};
const centerQuadGeo = (count, makeAttrs) => {
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0]), 3));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  makeAttrs(g, count);
  g.instanceCount = count;
  return g;
};

const GUST_SPEED = 13;      // m/s the rain is pushed sideways at k = 1
const GUST_TIME = 1.5;       // seconds for a gust to die away

export class Weather {
  constructor(scene, level, tex) {
    this.scene = scene; this.level = level;
    this.lpos = []; this.lcol = [];
    for (let i = 0; i < 6; i++) { this.lpos.push(new THREE.Vector3(0, -100, 0)); this.lcol.push(new THREE.Color(0, 0, 0)); }
    const p = level.plat || { x0: -10, x1: 10, z0: -20, z1: -10, y: 0.9 }, s = level.stairs || { x0: -2.5, x1: 2.5, z0: -10, z1: -7, y: 0.9 };
    this.u = {
      uTime: shared.uTime, uNoise: shared.uNoise, uCam: { value: new THREE.Vector3() },
      uLightPos: { value: this.lpos }, uLightCol: { value: this.lcol },
      uPlat: { value: new THREE.Vector4(p.x0, p.x1, p.z0, p.z1) }, uPlatY: { value: p.y },
      uStairs: { value: new THREE.Vector4(s.x0, s.x1, s.z0, s.z1) },
      uAmbient: { value: new THREE.Color(0.012, 0.017, 0.028) },
      uWind: { value: new THREE.Vector3(1.6, -15.0, 0.7) },      // the base wind never changes, so nothing ever jumps
      uRain: { value: 1.0 },
      // gust: an extra velocity that decays, and the distance it has carried things so far
      uGustVel: { value: new THREE.Vector3() }, uGustOff: { value: new THREE.Vector3() },
      uMistOff: { value: new THREE.Vector2() },
      uAsh: { value: 0.35 }, uAshOff: { value: new THREE.Vector3() }, uAshVel: { value: new THREE.Vector3(0.2, -0.13, 0.09) },
    };
    this.gust = new THREE.Vector3(1, 0, 0);
    this.gustK = 0;
    this.buildRain(5600);
    this.buildMist();
    this.buildSplash(420);
    this.buildGlows(tex);
    this.buildAsh(760);
    this.buildShafts();
  }

  buildRain(count) {
    const box = new THREE.Vector3(34, 15, 34);
    const g = quadGeo(count, (geo, n) => {
      const off = new Float32Array(n * 3), rnd = new Float32Array(n * 2);
      for (let i = 0; i < n; i++) {
        off[i * 3] = Math.random() * box.x; off[i * 3 + 1] = Math.random() * box.y; off[i * 3 + 2] = Math.random() * box.z;
        rnd[i * 2] = Math.random(); rnd[i * 2 + 1] = Math.random();
      }
      geo.setAttribute('aOff', new THREE.InstancedBufferAttribute(off, 3));
      geo.setAttribute('aRand', new THREE.InstancedBufferAttribute(rnd, 2));
    });
    const m = new THREE.ShaderMaterial({
      uniforms: { ...this.u, uBox: { value: box } },
      vertexShader: /* glsl */`
attribute vec3 aOff; attribute vec2 aRand;
uniform float uTime; uniform vec3 uCam; uniform vec3 uBox; uniform vec3 uWind; uniform float uRain; uniform vec3 uGustVel; uniform vec3 uGustOff;
varying vec3 vCol; varying vec2 vUv;
${LIGHTS_GLSL}
${SHEET_GLSL}
void main() {
	float sp = 0.75 + 0.5 * aRand.x;
	vec3 p = aOff + ( uWind * uTime + uGustOff ) * sp;
	p.xz = mod( p.xz - uCam.xz + uBox.xz * 0.5, uBox.xz ) - uBox.xz * 0.5 + uCam.xz;
	p.y = mod( p.y, uBox.y );
	vec3 dir = normalize( uWind + uGustVel );
	float sheet = sheetAt( p.xz );
	// the longest streaks only fall inside a heavy sheet
	float on = step( aRand.y, 0.72 + 0.28 * sheet );
	float len = ( 0.30 + 0.55 * aRand.y ) * ( 1.0 + 0.35 * sheet );
	vec3 side = normalize( cross( dir, cameraPosition - p ) );
	vec3 wp = p - dir * ( position.y * len ) + side * ( position.x * 0.0075 );
	float dist = distance( p, cameraPosition );
	vUv = vec2( position.x + 0.5, position.y );
	vCol = ( vec3( 0.05, 0.066, 0.095 ) + lightAt( p, 1.0 ) * 0.07 ) * ( 0.35 + 0.65 * aRand.x ) * smoothstep( 0.4, 1.6, dist ) * exp( - dist * 0.04 ) * uRain * on * ( 1.0 + 1.3 * sheet );
	gl_Position = projectionMatrix * viewMatrix * vec4( wp, 1.0 );
}`,
      fragmentShader: /* glsl */`
varying vec3 vCol; varying vec2 vUv;
void main() {
	float a = ( 1.0 - abs( vUv.x - 0.5 ) * 2.0 ) * smoothstep( 0.0, 0.35, vUv.y ) * ( 1.0 - smoothstep( 0.5, 1.0, vUv.y ) );
	gl_FragColor = vec4( vCol * a, 1.0 );
}`,
      // the quad is built facing away from the camera (side = dir x toCam), so it must be double sided
      blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, fog: false, side: THREE.DoubleSide,
    });
    this.rain = new THREE.Mesh(g, m);
    this.rain.frustumCulled = false; this.rain.renderOrder = 20;
    this.scene.add(this.rain);
  }

  buildMist() {
    this.mist = [];
    for (const [y, alpha, sp] of [[0.22, 0.34, 1.0], [0.62, 0.26, 0.7], [1.25, 0.16, 0.45]]) {
      const g = new THREE.PlaneGeometry(52, 52, 1, 1);
      g.rotateX(-Math.PI / 2);
      const m = new THREE.ShaderMaterial({
        uniforms: { ...this.u, uAlpha: { value: alpha }, uSpeed: { value: sp } },
        vertexShader: /* glsl */`
varying vec3 vW;
void main() { vec4 w = modelMatrix * vec4( position, 1.0 ); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
        fragmentShader: /* glsl */`
uniform sampler2D uNoise; uniform float uTime; uniform vec3 uAmbient; uniform float uAlpha; uniform float uSpeed; uniform vec2 uMistOff;
varying vec3 vW;
${LIGHTS_GLSL}
void main() {
	vec2 p = vW.xz;
	vec2 sc = uTime * vec2( 0.007, 0.003 ) + uMistOff;
	float n = texture2D( uNoise, p * 0.031 + sc * uSpeed ).r * 0.66
	        + texture2D( uNoise, p * 0.083 - sc * uSpeed * vec2( 0.6, 1.1 ) ).g * 0.34;
	float a = smoothstep( 0.36, 0.74, n ) * uAlpha;
	a *= smoothstep( 25.0, 13.0, length( p - vec2( 0.0, 2.0 ) ) );
	float dist = distance( vW, cameraPosition );
	a *= smoothstep( 0.3, 2.2, dist ) * exp( - dist * 0.03 );
	// seen edge-on a sheet turns into a hard bright line: fade it out as the view ray flattens against it
	a *= smoothstep( 0.015, 0.16, abs( normalize( vW - cameraPosition ).y ) );
	// the firelight in the mist is capped: right at a brazier the sheet used to burn out into a hard bright band
	vec3 col = uAmbient * 3.2 + min( lightAt( vW, 0.5 ), vec3( 3.5 ) ) * 0.024;
	gl_FragColor = vec4( col, a );
}`,
        transparent: true, depthWrite: false, fog: false,
      });
      const mesh = new THREE.Mesh(g, m);
      mesh.position.set(0, y, 2); mesh.renderOrder = 10; mesh.frustumCulled = false;
      this.scene.add(mesh);
      this.mist.push(mesh);
    }
  }

  buildSplash(count) {
    const g = quadGeo(count, (geo, n) => {
      const off = new Float32Array(n * 3), rnd = new Float32Array(n * 2);
      for (let i = 0; i < n; i++) {
        off[i * 3] = Math.random() * 24; off[i * 3 + 1] = Math.random(); off[i * 3 + 2] = Math.random() * 24;
        rnd[i * 2] = Math.random(); rnd[i * 2 + 1] = Math.random();
      }
      geo.setAttribute('aOff', new THREE.InstancedBufferAttribute(off, 3));
      geo.setAttribute('aRand', new THREE.InstancedBufferAttribute(rnd, 2));
    });
    const m = new THREE.ShaderMaterial({
      uniforms: { ...this.u },
      vertexShader: /* glsl */`
attribute vec3 aOff; attribute vec2 aRand;
uniform float uTime; uniform vec3 uCam; uniform float uRain;
varying vec3 vCol; varying vec2 vUv; varying float vT;
${LIGHTS_GLSL}
${GROUND_GLSL}
${SHEET_GLSL}
void main() {
	float t = fract( uTime * ( 1.5 + aRand.x ) + aRand.y );
	vec2 xz = mod( aOff.xz - uCam.xz + 12.0, 24.0 ) - 12.0 + uCam.xz;
	float r = 0.015 + 0.11 * t;
	vec3 wp = vec3( xz.x + position.x * r * 2.0, groundY( xz ) + 0.015, xz.y + ( position.y - 0.5 ) * r * 2.0 );
	vUv = vec2( position.x, position.y - 0.5 ) * 2.0;
	vT = t;
	float dist = distance( wp, cameraPosition );
	// the rings catch the firelight: more of it close to a brazier, and more inside a heavy sheet
	vec3 lit = lightAt( wp, 1.0 );
	vCol = ( vec3( 0.04, 0.052, 0.078 ) + lit * ( 0.07 + 0.05 * smoothstep( 0.5, 3.0, max( lit.r, lit.g ) ) ) ) * exp( - dist * 0.05 ) * uRain * ( 1.0 + 0.9 * sheetAt( xz ) );
	gl_Position = projectionMatrix * viewMatrix * vec4( wp, 1.0 );
}`,
      fragmentShader: /* glsl */`
varying vec3 vCol; varying vec2 vUv; varying float vT;
void main() {
	float d = length( vUv );
	float ring = smoothstep( 0.5, 0.78, d ) * ( 1.0 - smoothstep( 0.86, 1.0, d ) );
	gl_FragColor = vec4( vCol * ring * ( 1.0 - vT ) * ( 1.0 - vT ), 1.0 );
}`,
      // the ring lies flat with its normal pointing down, so it must be double sided to be seen from above
      blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, fog: false, side: THREE.DoubleSide,
    });
    this.splash = new THREE.Mesh(g, m);
    this.splash.frustumCulled = false; this.splash.renderOrder = 19;
    this.scene.add(this.splash);
  }

  buildGlows(tex) {
    this.glows = [];
    const size = { brazier: 2.6, stone_lantern: 1.3, hanging: 1.5, candle: 0.7 };
    const gain = { brazier: 0.028, stone_lantern: 0.03, hanging: 0.035, candle: 0.02 };
    for (const l of this.level.lights) {
      const m = fogAdditive(new THREE.SpriteMaterial({ map: tex.special.dot, color: l.color.clone(), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, fog: true }));
      m.color.multiplyScalar(gain[l.kind] || 0.4);
      const s = new THREE.Sprite(m);
      s.scale.setScalar(size[l.kind] || 1.2);
      s.renderOrder = 15;
      s.userData = { pos: l.pos.clone(), base: m.color.clone(), kind: l.kind };
      this.scene.add(s);
      this.glows.push(s);
    }
  }

  /** 飞灰 / 余烬: a slow field of ash flakes and glowing embers drifting across the courtyard, lit by the fires. */
  buildAsh(count) {
    const box = new THREE.Vector3(30, 9, 30);
    const g = centerQuadGeo(count, (geo, n) => {
      const off = new Float32Array(n * 3), rnd = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) {
        off[i * 3] = Math.random() * box.x; off[i * 3 + 1] = Math.random() * box.y; off[i * 3 + 2] = Math.random() * box.z;
        rnd[i * 3] = Math.random(); rnd[i * 3 + 1] = Math.random(); rnd[i * 3 + 2] = Math.random();
      }
      geo.setAttribute('aOff', new THREE.InstancedBufferAttribute(off, 3));
      geo.setAttribute('aRand', new THREE.InstancedBufferAttribute(rnd, 3));
    });
    const m = new THREE.ShaderMaterial({
      uniforms: { ...this.u, uBox: { value: box } },
      vertexShader: /* glsl */`
attribute vec3 aOff; attribute vec3 aRand;
uniform float uTime; uniform vec3 uCam; uniform vec3 uBox; uniform vec3 uAshOff; uniform vec3 uAshVel; uniform float uAsh; uniform vec3 uGustVel;
varying vec3 vCol; varying vec2 vUv; varying float vEmber;
${LIGHTS_GLSL}
void main() {
	float on = step( aRand.x, uAsh );                      // density: only a fraction of the flakes are alive
	vec3 p = aOff + uAshOff * ( 0.6 + 0.8 * aRand.y );
	p.x += sin( uTime * 0.31 + aRand.z * 40.0 ) * 0.4;      // a slow tumble, so no two flakes fall alike
	p.z += cos( uTime * 0.27 + aRand.y * 40.0 ) * 0.4;
	p.xz = mod( p.xz - uCam.xz + uBox.xz * 0.5, uBox.xz ) - uBox.xz * 0.5 + uCam.xz;
	p.y = mod( p.y, uBox.y ) + 0.05;
	float ember = step( 0.74, aRand.z );
	float size = mix( 0.016, 0.042, aRand.y ) * ( 1.0 + 0.6 * ember ) * on;
	// a gust stretches the flake along its direction of travel
	vec4 mv = viewMatrix * vec4( p, 1.0 );
	vec3 tv = ( viewMatrix * vec4( uAshVel, 0.0 ) ).xyz;
	vec2 dir2 = normalize( tv.xy + vec2( 0.0001, 0.0 ) );
	float stretch = 1.0 + min( 2.5, length( uGustVel ) * 0.12 );
	vec2 q = dir2 * ( position.x * stretch ) + vec2( - dir2.y, dir2.x ) * position.y;
	mv.xy += q * size;
	gl_Position = projectionMatrix * mv;
	vUv = position.xy + 0.5;
	float dist = - mv.z;
	vec3 lit = vec3( 0.045, 0.052, 0.075 ) + min( lightAt( p, 1.0 ), vec3( 4.0 ) ) * 0.07;
	vec3 hot = mix( vec3( 0.85, 0.17, 0.02 ), vec3( 1.0, 0.52, 0.14 ), aRand.y ) * ( 0.45 + 0.55 * abs( sin( uTime * 1.7 + aRand.x * 50.0 ) ) );
	vCol = mix( lit, hot * 0.55, ember ) * smoothstep( 0.3, 1.5, dist ) * exp( - dist * 0.05 );
	vEmber = ember;
}`,
      fragmentShader: /* glsl */`
varying vec3 vCol; varying vec2 vUv; varying float vEmber;
void main() {
	float r = length( vUv - 0.5 ) * 2.0;
	float a = mix( ( 1.0 - smoothstep( 0.35, 1.0, r ) ) * 0.75, 1.0 - smoothstep( 0.0, 1.0, r ), vEmber );
	gl_FragColor = vec4( vCol * a, 1.0 );
}`,
      blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, fog: false,
    });
    this.ash = new THREE.Mesh(g, m);
    this.ash.frustumCulled = false; this.ash.renderOrder = 18;
    this.scene.add(this.ash);
  }

  /** Soft light cones under the hanging lanterns and over the braziers: the firelight cutting through the wet air. */
  buildShafts() {
    const list = this.level.lights.filter((l) => l.kind === 'hanging' || l.kind === 'brazier');
    if (!list.length) return;
    const g = quadGeo(list.length, (geo, n) => {
      const org = new Float32Array(n * 3), par = new Float32Array(n * 4), col = new Float32Array(n * 3);
      list.forEach((l, i) => {
        const hang = l.kind === 'hanging';
        org[i * 3] = l.pos.x; org[i * 3 + 1] = l.pos.y + (hang ? -0.1 : 0.35); org[i * 3 + 2] = l.pos.z;
        // width at the source, width at the far end, length, direction (1: downwards)
        par[i * 4] = hang ? 0.5 : 0.9; par[i * 4 + 1] = hang ? 2.0 : 2.6; par[i * 4 + 2] = hang ? 2.6 : 3.0; par[i * 4 + 3] = hang ? 1 : 0;
        const k = (hang ? 0.2 : 0.19) * (l.intensity / (hang ? 5 : 16));
        col[i * 3] = l.color.r * k; col[i * 3 + 1] = l.color.g * k; col[i * 3 + 2] = l.color.b * k;
      });
      geo.setAttribute('aOrigin', new THREE.InstancedBufferAttribute(org, 3));
      geo.setAttribute('aParam', new THREE.InstancedBufferAttribute(par, 4));
      geo.setAttribute('aColor', new THREE.InstancedBufferAttribute(col, 3));
    });
    const m = new THREE.ShaderMaterial({
      uniforms: { uNoise: shared.uNoise, uTime: shared.uTime, uGustOff: this.u.uGustOff },
      vertexShader: /* glsl */`
attribute vec3 aOrigin; attribute vec4 aParam; attribute vec3 aColor;
uniform float uTime;
varying vec2 vUv; varying vec3 vCol; varying float vSeed;
void main() {
	vec3 toCam = cameraPosition - aOrigin; toCam.y = 0.0; toCam = normalize( toCam );
	vec3 side = vec3( toCam.z, 0.0, - toCam.x );
	float y = position.y;
	vec3 wp = aOrigin + side * ( position.x * mix( aParam.x, aParam.y, y ) ) + vec3( 0.0, ( aParam.w > 0.5 ? - y : y ) * aParam.z, 0.0 );
	vUv = vec2( position.x + 0.5, y );
	float dist = distance( wp, cameraPosition );
	float breathe = 0.85 + 0.15 * sin( uTime * 3.1 + aOrigin.x * 2.0 ) * sin( uTime * 1.3 + aOrigin.z );
	vCol = aColor * breathe * smoothstep( 0.6, 3.0, dist ) * exp( - dist * 0.04 );
	vSeed = aOrigin.x * 0.13 + aOrigin.z * 0.29;
	gl_Position = projectionMatrix * viewMatrix * vec4( wp, 1.0 );
}`,
      fragmentShader: /* glsl */`
uniform sampler2D uNoise; uniform float uTime; uniform vec3 uGustOff;
varying vec2 vUv; varying vec3 vCol; varying float vSeed;
void main() {
	float x = abs( vUv.x - 0.5 ) * 2.0;
	float core = 1.0 - smoothstep( 0.0, 1.0, x );
	float along = smoothstep( 0.0, 0.1, vUv.y ) * pow( 1.0 - vUv.y, 1.5 );
	// rain drifting through the cone: a slow scrolling streak pattern, pushed along by the gust
	float n = texture2D( uNoise, vec2( vUv.x * 0.9 + vSeed, vUv.y * 0.35 + uTime * 0.06 - uGustOff.y * 0.02 ) ).r;
	float a = core * core * along * ( 0.45 + 1.0 * n );
	gl_FragColor = vec4( vCol * a, 1.0 );
}`,
      blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, fog: false, side: THREE.DoubleSide,
    });
    this.shafts = new THREE.Mesh(g, m);
    this.shafts.frustumCulled = false; this.shafts.renderOrder = 16;
    this.scene.add(this.shafts);
  }

  /** Density of the drifting ash / embers, 0..1 (default 0.35). */
  setAsh(k) { this.u.uAsh.value = Math.min(1, Math.max(0, k || 0)); }

  /** A temporary gust in the direction (dx, dz); k (0..1) decays over ~1.5 s. Bends the rain, pushes the ash, scrolls the mist. */
  setGust(dx, dz, k = 1) {
    const l = Math.hypot(dx, dz);
    if (!(l > 1e-5)) return;
    this.gust.set(dx / l, 0, dz / l);
    this.gustK = Math.max(this.gustK, Math.min(1, Math.max(0, k)));
  }

  update(dt, time, camera, sky) {
    shared.uTime.value = time;                 // the shared clock every patched material animates on
    this.u.uCam.value.copy(camera.position);
    for (let i = 0; i < 6; i++) {
      const s = sky.pool[i];
      this.lpos[i].copy(s.light.position);
      this.lcol[i].copy(s.light.color).multiplyScalar(s.light.intensity);
    }
    // ---- gust: an extra velocity that decays; the base wind is never touched, so it recovers by itself
    if (this.gustK > 0) this.gustK = Math.max(0, this.gustK - dt / GUST_TIME);
    const gk = this.gustK * this.gustK * (3 - 2 * this.gustK);
    const gv = this.u.uGustVel.value.set(this.gust.x, 0, this.gust.z).multiplyScalar(gk * GUST_SPEED);
    this.u.uGustOff.value.addScaledVector(gv, dt);
    this.u.uMistOff.value.x += gv.x * dt * 0.012; this.u.uMistOff.value.y += gv.z * dt * 0.012;
    // ---- ash drifts with a share of the wind, sinks slowly, and is shoved along by a gust
    const ao = this.u.uAshOff.value;
    ao.x += (0.2 + gv.x * 0.55) * dt; ao.y -= 0.13 * dt; ao.z += (0.09 + gv.z * 0.55) * dt;
    this.u.uAshVel.value.set(0.2 + gv.x * 0.55, -0.13, 0.09 + gv.z * 0.55);

    for (const g of this.glows) {
      const d = g.userData.pos;
      g.position.copy(d).addScaledVector(this._v || (this._v = new THREE.Vector3()).copy(camera.position).sub(d).normalize(), 0.32);
      const fl = g.userData.kind === 'brazier' ? 0.88 + 0.12 * Math.sin(time * 13.0 + d.x * 5.0) : 0.95 + 0.05 * Math.sin(time * 5.0 + d.x * 3.0);
      g.material.color.copy(g.userData.base).multiplyScalar(fl);
    }
  }
}
