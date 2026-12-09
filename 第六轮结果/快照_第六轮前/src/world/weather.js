// Weather and atmosphere: rain streaks lit by the nearest fires, ground mist sheets, rain splashes, light halos.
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

const quadGeo = (count, makeAttrs) => {
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-0.5, 0, 0, 0.5, 0, 0, 0.5, 1, 0, -0.5, 1, 0]), 3));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  makeAttrs(g, count);
  g.instanceCount = count;
  return g;
};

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
      uWind: { value: new THREE.Vector3(1.6, -15.0, 0.7) },
      uRain: { value: 1.0 },
    };
    this.buildRain(5600);
    this.buildMist();
    this.buildSplash(420);
    this.buildGlows(tex);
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
uniform float uTime; uniform vec3 uCam; uniform vec3 uBox; uniform vec3 uWind; uniform float uRain;
varying vec3 vCol; varying vec2 vUv;
${LIGHTS_GLSL}
void main() {
	float sp = 0.75 + 0.5 * aRand.x;
	vec3 p = aOff + uWind * uTime * sp;
	p.xz = mod( p.xz - uCam.xz + uBox.xz * 0.5, uBox.xz ) - uBox.xz * 0.5 + uCam.xz;
	p.y = mod( p.y, uBox.y );
	vec3 dir = normalize( uWind );
	float len = 0.30 + 0.55 * aRand.y;
	vec3 side = normalize( cross( dir, cameraPosition - p ) );
	vec3 wp = p - dir * ( position.y * len ) + side * ( position.x * 0.0075 );
	float dist = distance( p, cameraPosition );
	vUv = vec2( position.x + 0.5, position.y );
	vCol = ( vec3( 0.05, 0.066, 0.095 ) + lightAt( p, 1.0 ) * 0.07 ) * ( 0.35 + 0.65 * aRand.x ) * smoothstep( 0.4, 1.6, dist ) * exp( - dist * 0.04 ) * uRain;
	gl_Position = projectionMatrix * viewMatrix * vec4( wp, 1.0 );
}`,
      fragmentShader: /* glsl */`
varying vec3 vCol; varying vec2 vUv;
void main() {
	float a = ( 1.0 - abs( vUv.x - 0.5 ) * 2.0 ) * smoothstep( 0.0, 0.35, vUv.y ) * smoothstep( 1.0, 0.5, vUv.y );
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
uniform sampler2D uNoise; uniform float uTime; uniform vec3 uAmbient; uniform float uAlpha; uniform float uSpeed;
varying vec3 vW;
${LIGHTS_GLSL}
void main() {
	vec2 p = vW.xz;
	float n = texture2D( uNoise, p * 0.031 + uTime * vec2( 0.007, 0.003 ) * uSpeed ).r * 0.66
	        + texture2D( uNoise, p * 0.083 - uTime * vec2( 0.004, 0.008 ) * uSpeed ).g * 0.34;
	float a = smoothstep( 0.36, 0.74, n ) * uAlpha;
	a *= smoothstep( 25.0, 13.0, length( p - vec2( 0.0, 2.0 ) ) );
	float dist = distance( vW, cameraPosition );
	a *= smoothstep( 0.3, 2.2, dist ) * exp( - dist * 0.03 );
	vec3 col = uAmbient * 3.2 + lightAt( vW, 0.5 ) * 0.04;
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
void main() {
	float t = fract( uTime * ( 1.5 + aRand.x ) + aRand.y );
	vec2 xz = mod( aOff.xz - uCam.xz + 12.0, 24.0 ) - 12.0 + uCam.xz;
	float r = 0.015 + 0.11 * t;
	vec3 wp = vec3( xz.x + position.x * r * 2.0, groundY( xz ) + 0.015, xz.y + ( position.y - 0.5 ) * r * 2.0 );
	vUv = vec2( position.x, position.y - 0.5 ) * 2.0;
	vT = t;
	float dist = distance( wp, cameraPosition );
	vCol = ( vec3( 0.04, 0.052, 0.078 ) + lightAt( wp, 1.0 ) * 0.06 ) * exp( - dist * 0.05 ) * uRain;
	gl_Position = projectionMatrix * viewMatrix * vec4( wp, 1.0 );
}`,
      fragmentShader: /* glsl */`
varying vec3 vCol; varying vec2 vUv; varying float vT;
void main() {
	float d = length( vUv );
	float ring = smoothstep( 0.5, 0.78, d ) * smoothstep( 1.0, 0.86, d );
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
    const gain = { brazier: 0.05, stone_lantern: 0.03, hanging: 0.035, candle: 0.02 };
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

  update(dt, time, camera, sky) {
    this.u.uCam.value.copy(camera.position);
    for (let i = 0; i < 6; i++) {
      const s = sky.pool[i];
      this.lpos[i].copy(s.light.position);
      this.lcol[i].copy(s.light.color).multiplyScalar(s.light.intensity);
    }
    for (const g of this.glows) {
      const d = g.userData.pos;
      g.position.copy(d).addScaledVector(this._v || (this._v = new THREE.Vector3()).copy(camera.position).sub(d).normalize(), 0.32);
      const fl = g.userData.kind === 'brazier' ? 0.88 + 0.12 * Math.sin(time * 13.0 + d.x * 5.0) : 0.95 + 0.05 * Math.sin(time * 5.0 + d.x * 3.0);
      g.material.color.copy(g.userData.base).multiplyScalar(fl);
    }
  }
}
