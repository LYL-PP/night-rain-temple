// Fire and smoke: brazier flames (procedural, Y-billboards), rising sparks, and soft smoke / incense puffs.
import * as THREE from 'three';
import { shared } from './materials.js';

const FLAME_VS = /* glsl */`
uniform vec3 uOrigin; uniform vec2 uSize;
varying vec2 vUv;
void main() {
	vec3 toCam = cameraPosition - uOrigin; toCam.y = 0.0; toCam = normalize( toCam );
	vec3 side = vec3( toCam.z, 0.0, - toCam.x );
	vec3 wp = uOrigin + side * ( position.x * uSize.x ) + vec3( 0.0, position.y * uSize.y, 0.0 );
	vUv = vec2( position.x + 0.5, position.y );
	gl_Position = projectionMatrix * viewMatrix * vec4( wp, 1.0 );
}`;
const FLAME_FS = /* glsl */`
uniform sampler2D uNoise; uniform float uTime; uniform float uSeed; uniform float uIntensity;
varying vec2 vUv;
void main() {
	vec2 uv = vUv;
	float n1 = texture2D( uNoise, vec2( uv.x * 0.45 + uSeed, uv.y * 0.42 - uTime * 0.52 ) ).r;
	float n2 = texture2D( uNoise, vec2( uv.x * 1.05 + uSeed * 2.0, uv.y * 0.85 - uTime * 0.9 ) ).g;
	float n = n1 * 0.65 + n2 * 0.35;
	float x = ( uv.x - 0.5 ) * 2.0 + ( n - 0.5 ) * 0.8 * uv.y;
	float width = mix( 0.66, 0.0, pow( uv.y, 0.75 ) );
	float shape = smoothstep( width, width * 0.3, abs( x ) );
	float erode = smoothstep( uv.y * 0.95 - 0.2, uv.y * 0.95 + 0.2, n + 0.28 );
	float a = shape * erode * smoothstep( 0.0, 0.07, uv.y );
	float heat = a * ( 1.0 - uv.y * 0.65 );
	vec3 col = mix( vec3( 1.0, 0.16, 0.02 ), vec3( 1.0, 0.56, 0.16 ), smoothstep( 0.1, 0.7, heat ) );
	col = mix( col, vec3( 1.0, 0.9, 0.62 ), smoothstep( 0.65, 1.0, heat ) );
	gl_FragColor = vec4( col * a * uIntensity, 1.0 );
}`;

const SPARK_VS = /* glsl */`
attribute vec3 aSeed;
uniform float uTime; uniform vec3 uOrigin; uniform float uScale;
varying float vA;
void main() {
	float t = fract( uTime * ( 0.22 + 0.2 * aSeed.x ) + aSeed.y );
	float ang = aSeed.z * 6.2831 + t * ( 2.0 + 4.0 * aSeed.x );
	float rad = ( 0.08 + 0.5 * aSeed.y ) * t * t + 0.1 * t;
	vec3 p = uOrigin + vec3( cos( ang ) * rad, 0.15 + t * ( 1.6 + 1.8 * aSeed.x ), sin( ang ) * rad );
	p.x += sin( uTime * 1.3 + aSeed.z * 20.0 ) * 0.12 * t;
	vec4 mv = viewMatrix * vec4( p, 1.0 );
	gl_Position = projectionMatrix * mv;
	gl_PointSize = uScale * ( 0.012 + 0.014 * aSeed.x ) / max( 0.1, - mv.z );
	vA = ( 1.0 - t ) * ( 1.0 - t ) * smoothstep( 0.0, 0.06, t );
}`;
const SPARK_FS = /* glsl */`
varying float vA;
void main() {
	vec2 d = gl_PointCoord - 0.5;
	float a = smoothstep( 0.5, 0.1, length( d ) );
	gl_FragColor = vec4( vec3( 1.0, 0.5, 0.16 ) * a * vA * 7.0, 1.0 );
}`;

const PUFF_VS = /* glsl */`
attribute vec3 aSeed;
uniform float uTime; uniform vec3 uOrigin; uniform vec4 uP;      // uP: rise, spread, life, swirl
uniform vec2 uSize; uniform vec2 uAlpha; uniform vec3 uDrift;
varying vec2 vUv; varying float vA; varying float vR;
void main() {
	float t = fract( uTime / uP.z * ( 0.8 + 0.4 * aSeed.x ) + aSeed.y );
	float ang = aSeed.z * 6.2831 + t * uP.w;
	float rad = uP.y * ( 0.25 + 0.75 * aSeed.x ) * t;
	vec3 p = uOrigin + vec3( cos( ang ) * rad, uP.x * t, sin( ang ) * rad ) + uDrift * t * t;
	float size = mix( uSize.x, uSize.y, t );
	vec4 mv = viewMatrix * vec4( p, 1.0 );
	float rot = aSeed.z * 6.2831 + t * ( aSeed.x - 0.5 ) * 2.5;
	vec2 q = vec2( position.x * cos( rot ) - position.y * sin( rot ), position.x * sin( rot ) + position.y * cos( rot ) );
	mv.xy += q * size;
	gl_Position = projectionMatrix * mv;
	vUv = position.xy + 0.5;
	vA = mix( uAlpha.x, uAlpha.y, t ) * smoothstep( 0.0, 0.12, t ) * smoothstep( 1.0, 0.55, t );
	vR = aSeed.y;
}`;
const PUFF_FS = /* glsl */`
uniform sampler2D uMap; uniform vec3 uColor; uniform float uTime; uniform sampler2D uNoise;
varying vec2 vUv; varying float vA; varying float vR;
void main() {
	float a = texture2D( uMap, vUv ).a * vA;
	if ( a < 0.002 ) discard;
	float n = texture2D( uNoise, vUv * 0.6 + vR ).r;
	gl_FragColor = vec4( uColor * ( 0.6 + 0.8 * n ), a );
}`;

function baseQuad() {
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0]), 3));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  return g;
}
function seeds(g, n, seed) {
  const a = new Float32Array(n * 3);
  let s = seed * 9301 + 49297;
  const r = () => { s = (s * 9301 + 49297) % 233280; return s / 233280; };
  for (let i = 0; i < n * 3; i++) a[i] = r();
  g.setAttribute('aSeed', new THREE.InstancedBufferAttribute(a, 3));
  g.instanceCount = n;
  return g;
}

export class Fires {
  constructor(scene, level, tex) {
    this.group = new THREE.Group();
    scene.add(this.group);
    this.flames = [];
    const fg = baseQuad();
    fg.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-0.5, 0, 0, 0.5, 0, 0, 0.5, 1, 0, -0.5, 1, 0]), 3));
    for (const p of level.fires) {
      for (let k = 0; k < 2; k++) {
        const m = new THREE.ShaderMaterial({
          uniforms: { uNoise: shared.uNoise, uTime: shared.uTime, uSeed: { value: Math.abs(p.x) * 0.37 + k * 0.31 }, uIntensity: { value: 7.0 },
            uOrigin: { value: p.clone().add(new THREE.Vector3(0, -0.06, 0)) }, uSize: { value: new THREE.Vector2(k ? 0.62 : 0.95, k ? 0.95 : 1.35) } },
          vertexShader: FLAME_VS, fragmentShader: FLAME_FS, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, fog: false,
        });
        const mesh = new THREE.Mesh(fg, m);
        mesh.frustumCulled = false; mesh.renderOrder = 12;
        this.group.add(mesh); this.flames.push(mesh);
      }
      const sg = seeds(new THREE.BufferGeometry(), 36, Math.round(p.x * 10 + 50));
      sg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(36 * 3), 3));
      const sm = new THREE.ShaderMaterial({
        uniforms: { uTime: shared.uTime, uOrigin: { value: p.clone() }, uScale: { value: 900 } },
        vertexShader: SPARK_VS, fragmentShader: SPARK_FS, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, fog: false,
      });
      const sp = new THREE.Points(sg, sm);
      sp.frustumCulled = false; sp.renderOrder = 13;
      this.group.add(sp);
      this.addPuffs(tex, p.clone().add(new THREE.Vector3(0, 1.0, 0)), { rise: 3.2, spread: 0.7, life: 5.0, swirl: 1.5 }, [0.5, 2.4], [0.05, 0.0], new THREE.Color(0.05, 0.04, 0.035), new THREE.Vector3(0.9, 0, 0.4), 9, 3);
    }
    for (const p of level.smoke) {
      this.addPuffs(tex, p.clone(), { rise: 2.2, spread: 0.45, life: 6.5, swirl: 2.2 }, [0.25, 1.5], [0.16, 0.0], new THREE.Color(0.09, 0.085, 0.08), new THREE.Vector3(0.5, 0, 0.25), 14, 7);
    }
  }

  addPuffs(tex, origin, P, size, alpha, color, drift, n, seed) {
    const g = seeds(baseQuad(), n, seed);
    const m = new THREE.ShaderMaterial({
      uniforms: { uTime: shared.uTime, uOrigin: { value: origin }, uP: { value: new THREE.Vector4(P.rise, P.spread, P.life, P.swirl) },
        uSize: { value: new THREE.Vector2(size[0], size[1]) }, uAlpha: { value: new THREE.Vector2(alpha[0], alpha[1]) },
        uColor: { value: color }, uDrift: { value: drift }, uMap: { value: tex.special.smoke }, uNoise: shared.uNoise },
      vertexShader: PUFF_VS, fragmentShader: PUFF_FS, transparent: true, depthWrite: false, fog: false,
    });
    const mesh = new THREE.Mesh(g, m);
    mesh.frustumCulled = false; mesh.renderOrder = 11;
    this.group.add(mesh);
    return mesh;
  }

  update(dt, time, viewH) {
    for (const f of this.flames) f.material.uniforms.uIntensity.value = 6.0 + 1.6 * Math.sin(time * 9.0 + f.material.uniforms.uSeed.value * 40.0) + 0.9 * Math.sin(time * 21.0);
    this.group.traverse((o) => { if (o.isPoints) o.material.uniforms.uScale.value = viewH * 1.1; });
  }
}
