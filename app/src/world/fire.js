// Fire and smoke: layered brazier flames (procedural, Y-billboards), glowing ember beds, rising embers and ash,
// localized bursts and soft smoke puffs. Every system is instanced: one draw call each.
import * as THREE from 'three';
import { shared } from './materials.js';

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

// ---------------------------------------------------------------- flames
// One instanced quad per flame layer. kind 0: wide low body, 1: tall core tongue, 2: detached tongue that climbs
// out of the body, stretches and dies. aFlick = (brightness, height scale) per brazier, written every frame.
const FLAME_VS = /* glsl */`
attribute vec3 aOrigin; attribute vec2 aSize; attribute vec4 aParam; attribute vec2 aFlick;
uniform float uTime; uniform vec3 uWind;
varying vec2 vUv; varying vec4 vP; varying float vS;      // vP: seed, kind, life, gain; vS: height scale
void main() {
	float seed = aParam.x, kind = aParam.y, sp = aParam.z;
	vec3 toCam = cameraPosition - aOrigin; toCam.y = 0.0; toCam = normalize( toCam );
	vec3 side = vec3( toCam.z, 0.0, - toCam.x );
	float hgt = aSize.y * aFlick.y;
	float wid = aSize.x * ( 0.85 + 0.15 * aFlick.y );
	float life = 1.0, rise = 0.0, off = 0.0;
	if ( kind > 1.5 ) {
		// a detached tongue: it climbs out of the body, stretches, dies, and a new one starts somewhere else
		float cyc = fract( uTime * sp + seed * 7.31 );
		life = smoothstep( 0.0, 0.14, cyc ) * ( 1.0 - smoothstep( 0.42, 1.0, cyc ) );
		rise = cyc * 0.5 * hgt;
		hgt *= 0.5 + 0.4 * cyc;
		wid *= 0.9 - 0.35 * cyc;
		off = ( fract( seed * 13.7 ) - 0.5 ) * aSize.x * 0.9;
	} else {
		// the fire changes height: three incommensurate beats per layer
		hgt *= 1.0 + 0.17 * sin( uTime * sp * 2.1 + seed * 11.0 ) + 0.11 * sin( uTime * sp * 3.7 + seed * 23.0 ) + 0.06 * sin( uTime * sp * 6.3 + seed * 5.0 );
	}
	// slow large-scale sway: the wind bends the whole flame, more the higher it gets
	float lean = clamp( dot( uWind, side ) * 0.22, -0.55, 0.55 ) + 0.04 * sin( uTime * 1.7 + seed * 9.0 );
	float y = position.y;
	vec3 wp = aOrigin + side * ( position.x * wid + off + lean * hgt * y * y ) + vec3( 0.0, y * hgt + rise, 0.0 );
	vUv = vec2( position.x + 0.5, y );
	vS = hgt / aSize.y;
	vP = vec4( seed, kind, life, aParam.w * aFlick.x );
	gl_Position = projectionMatrix * viewMatrix * vec4( wp, 1.0 );
}`;
const FLAME_FS = /* glsl */`
uniform sampler2D uNoise; uniform float uTime;
varying vec2 vUv; varying vec4 vP; varying float vS;
void main() {
	float seed = vP.x;
	float sp = vP.y > 1.5 ? 1.3 : 1.0;
	vec2 uv = vUv;
	// the noise is sampled in world height, so a surging flame breaks into tongues instead of stretching into a column
	float ny = uv.y * vS;
	float n1 = texture2D( uNoise, vec2( uv.x * 0.45 + seed, ny * 0.42 - uTime * 0.52 * sp ) ).r;
	float n2 = texture2D( uNoise, vec2( uv.x * 1.05 + seed * 2.0, ny * 0.85 - uTime * 0.9 * sp ) ).g;
	float n = n1 * 0.65 + n2 * 0.35;
	float x = ( uv.x - 0.5 ) * 2.0 + ( n - 0.5 ) * 0.85 * uv.y;
	float width = max( mix( 0.78, 0.0, pow( uv.y, 1.05 ) ), 0.004 );
	float shape = 1.0 - smoothstep( width * 0.3, width, abs( x ) );
	float erode = smoothstep( uv.y * 0.95 - 0.2, uv.y * 0.95 + 0.2, n + 0.28 );
	float a = shape * erode * smoothstep( 0.0, 0.07, uv.y ) * vP.z;
	if ( a < 0.004 ) discard;
	// the eroded silhouette is only a dull red; the inner tongue is what burns orange to yellow
	float inner = ( 1.0 - smoothstep( width * 0.1, width * 0.75, abs( x ) ) ) * erode * ( 1.0 - uv.y * 0.75 );
	float heat = clamp( inner * 1.2 + a * 0.15, 0.0, 1.0 );
	vec3 col = mix( vec3( 0.55, 0.04, 0.004 ), vec3( 1.0, 0.25, 0.03 ), smoothstep( 0.05, 0.5, heat ) );
	col = mix( col, vec3( 1.0, 0.66, 0.24 ), smoothstep( 0.5, 1.0, heat ) );
	// the foot of the flame sits inside the bowl: keep it dim, so the coals drawn in front of it stay readable
	float foot = mix( 0.4, 1.0, smoothstep( 0.0, 0.36, uv.y ) );
	gl_FragColor = vec4( col * a * vP.w * foot, 1.0 );
}`;

// ---------------------------------------------------------------- ember bed (the burning material)
const BED_VS = /* glsl */`
attribute vec3 aOrigin; attribute vec3 aBed; attribute float aFlick;     // aBed: radius, height, kind (0 mound, 1 flat disc)
varying vec2 vUv; varying vec3 vP;        // vP: seed, kind, flicker
void main() {
	vec3 wp;
	if ( aBed.z > 0.5 ) {
		wp = aOrigin + vec3( position.x * aBed.x * 2.0, 0.0, ( position.y - 0.5 ) * aBed.x * 2.0 );
	} else {
		vec3 toCam = cameraPosition - aOrigin; toCam.y = 0.0; toCam = normalize( toCam );
		vec3 side = vec3( toCam.z, 0.0, - toCam.x );
		wp = aOrigin + side * ( position.x * aBed.x * 2.0 ) + vec3( 0.0, position.y * aBed.y, 0.0 );
	}
	vUv = vec2( position.x + 0.5, position.y );
	vP = vec3( aOrigin.x * 0.37 + aOrigin.z * 0.11, aBed.z, aFlick );
	vec4 mv = viewMatrix * vec4( wp, 1.0 );
	gl_Position = projectionMatrix * mv;
	// The level's own charcoal lumps sit in the bowl and are lit white by the brazier light. Slide the coals a fixed
	// world distance toward the camera (same pixels, nearer depth) so they lie in front of those lumps.
	float zv = min( mv.z + 0.46, - 0.05 );
	gl_Position.z = ( - projectionMatrix[ 2 ][ 2 ] - projectionMatrix[ 3 ][ 2 ] / zv ) * gl_Position.w;
}`;
const BED_FS = /* glsl */`
uniform sampler2D uNoise; uniform float uTime;
varying vec2 vUv; varying vec3 vP;
void main() {
	vec2 q = vUv * 2.0 - 1.0;
	float m = vP.y > 0.5 ? 1.0 - smoothstep( 0.7, 1.0, length( q ) ) : 1.0 - smoothstep( 0.72, 1.0, length( vec2( q.x, max( q.y, 0.0 ) * 1.15 ) ) );
	if ( m < 0.01 ) discard;
	// dark lumps of charcoal with glowing cracks between them, breathing with the flame
	float n1 = texture2D( uNoise, vUv * vec2( 1.3, 0.7 ) + vP.x ).r;
	float n2 = texture2D( uNoise, vUv * vec2( 3.1, 1.7 ) + vP.x * 3.0 + vec2( 0.0, uTime * 0.013 ) ).g;
	float lump = n1 * 0.6 + n2 * 0.4;
	float breathe = 0.5 + 0.5 * sin( uTime * 1.9 + vP.x * 20.0 + n1 * 6.0 );
	float crack = ( 1.0 - smoothstep( 0.0, 0.11, abs( lump - 0.48 ) ) ) * ( 0.5 + 0.5 * breathe );
	float hot = smoothstep( 0.52, 0.85, n1 * 0.55 + n2 * 0.6 ) * ( 0.55 + 0.45 * breathe );
	float g = clamp( crack * 0.85 + hot, 0.0, 1.0 ) * clamp( vP.z, 0.3, 1.6 );
	// (the scene exposure is high: a glow above ~0.25 linear already reads as a hot orange, more turns white)
	vec3 col = mix( vec3( 0.012, 0.01, 0.009 ), vec3( 0.95, 0.22, 0.03 ) * 0.2, g );
	col = mix( col, vec3( 1.0, 0.5, 0.15 ) * 0.3, smoothstep( 0.6, 1.0, g ) );
	gl_FragColor = vec4( col, m * 0.94 );
}`;

// ---------------------------------------------------------------- rising embers and ash
const EMBER_VS = /* glsl */`
attribute vec4 aSeed; attribute vec3 aOrigin; attribute float aKind;      // aKind: 0 ember, 1 slow ash firefly
uniform float uTime; uniform vec3 uWind; uniform float uScale; uniform float uSurge; uniform float uShow;
varying vec3 vCol; varying float vA;
void main() {
	float t = fract( uTime * ( 0.16 + 0.2 * aSeed.x ) + aSeed.y );
	float on = step( aSeed.w, uShow );
	float ash = aKind;
	float ang = aSeed.z * 6.2831 + t * ( 1.5 + 4.0 * aSeed.x );
	float rad = ( 0.05 + 0.4 * aSeed.y ) * t * t + 0.07 * t;
	float rise = ( 1.5 + 1.9 * aSeed.x ) * ( 1.0 + 0.6 * uSurge ) * ( 1.0 + 0.5 * ash );
	vec3 p = aOrigin + vec3( cos( ang ) * rad, 0.1 + t * rise, sin( ang ) * rad );
	p.xz += uWind.xz * t * t * ( 1.2 + 1.6 * ash );            // they lean with the wind
	p.x += sin( uTime * 1.3 + aSeed.z * 20.0 ) * 0.12 * t;
	vec4 mv = viewMatrix * vec4( p, 1.0 );
	gl_Position = projectionMatrix * mv;
	float size = mix( 0.012 + 0.014 * aSeed.x, 0.03 + 0.02 * aSeed.x, ash );
	gl_PointSize = on * uScale * size / max( 0.1, - mv.z );
	// embers cool from bright orange to dark red as they climb; ash only glows at the very start
	float cool = 1.0 - t;
	vec3 ember = mix( vec3( 0.45, 0.02, 0.002 ), vec3( 1.0, 0.5, 0.13 ), cool * cool ) * 2.2;
	vec3 grey = vec3( 0.11, 0.1, 0.095 ) * ( 0.4 + 0.6 * cool ) + vec3( 0.9, 0.25, 0.04 ) * pow( cool, 6.0 );
	vCol = mix( ember, grey, ash );
	vA = smoothstep( 0.0, 0.06, t ) * ( 1.0 - smoothstep( 0.75, 1.0, t ) );
}`;
const EMBER_FS = /* glsl */`
varying vec3 vCol; varying float vA;
void main() {
	float a = 1.0 - smoothstep( 0.08, 0.5, length( gl_PointCoord - 0.5 ) );
	gl_FragColor = vec4( vCol * a * vA, 1.0 );
}`;

// ---------------------------------------------------------------- smoke puffs
const PUFF_VS = /* glsl */`
attribute vec3 aSeed; attribute vec3 aOrigin;
uniform float uTime; uniform vec4 uP;      // uP: rise, spread, life, swirl
uniform vec2 uSize; uniform vec2 uAlpha; uniform vec3 uWind; uniform float uGain; uniform float uSurge;
varying vec2 vUv; varying float vA; varying float vR; varying float vT;
void main() {
	float t = fract( uTime / uP.z * ( 0.8 + 0.4 * aSeed.x ) + aSeed.y );
	float ang = aSeed.z * 6.2831 + t * uP.w;
	float rad = uP.y * ( 0.25 + 0.75 * aSeed.x ) * t;
	vec3 p = aOrigin + vec3( 0.0, uSurge * 0.9, 0.0 ) + vec3( cos( ang ) * rad, uP.x * t, sin( ang ) * rad ) + uWind * ( t * t );
	float size = mix( uSize.x, uSize.y, t );
	vec4 mv = viewMatrix * vec4( p, 1.0 );
	float rot = aSeed.z * 6.2831 + t * ( aSeed.x - 0.5 ) * 2.5;
	vec2 q = vec2( position.x * cos( rot ) - position.y * sin( rot ), position.x * sin( rot ) + position.y * cos( rot ) );
	mv.xy += q * size;
	gl_Position = projectionMatrix * mv;
	vUv = position.xy + 0.5;
	vA = mix( uAlpha.x, uAlpha.y, t ) * smoothstep( 0.0, 0.12, t ) * ( 1.0 - smoothstep( 0.55, 1.0, t ) ) * uGain;
	vR = aSeed.y;
	vT = t;
}`;
const PUFF_FS = /* glsl */`
uniform sampler2D uMap; uniform vec3 uColor; uniform vec3 uLit; uniform float uTime; uniform sampler2D uNoise;
varying vec2 vUv; varying float vA; varying float vR; varying float vT;
void main() {
	float a = texture2D( uMap, vUv ).a * vA;
	if ( a < 0.002 ) discard;
	float n = texture2D( uNoise, vUv * 0.6 + vR ).r;
	// the fire lights the smoke from below: warm where it leaves the flame, cold and dark once it has climbed away
	float k = 1.0 - vT;
	gl_FragColor = vec4( ( uColor + uLit * k * k ) * ( 0.6 + 0.8 * n ), a );
}`;

// ---------------------------------------------------------------- burning ground under a wildfire patch
// A flat additive disc of glowing cracks and embers: the patch of stone the fire is eating. aP: radius, seed, lit, -
const GLOW_VS = /* glsl */`
attribute vec3 aOrigin; attribute vec4 aP;
varying vec2 vUv; varying vec4 vP;
void main() {
	vUv = position.xy; vP = aP;
	vec3 wp = aOrigin + vec3( position.x * aP.x * 2.0, 0.04, position.y * aP.x * 2.0 );
	gl_Position = projectionMatrix * viewMatrix * vec4( wp, 1.0 );
}`;
const GLOW_FS = /* glsl */`
uniform sampler2D uNoise; uniform float uTime;
varying vec2 vUv; varying vec4 vP;
void main() {
	float r = length( vUv ) * 2.0;
	if ( r > 1.0 ) discard;
	float fall = 1.0 - smoothstep( 0.3, 1.0, r );
	float n1 = texture2D( uNoise, vUv * 1.4 + vP.y ).r;
	float n2 = texture2D( uNoise, vUv * 3.3 + vP.y * 2.0 + vec2( 0.0, uTime * 0.02 ) ).g;
	float lump = n1 * 0.6 + n2 * 0.4;
	float breathe = 0.5 + 0.5 * sin( uTime * 1.7 + vP.y * 20.0 + n1 * 6.0 );
	float crack = ( 1.0 - smoothstep( 0.0, 0.1, abs( lump - 0.48 ) ) ) * ( 0.5 + 0.5 * breathe );
	float hot = smoothstep( 0.55, 0.9, lump ) * ( 0.5 + 0.5 * breathe );
	float g = clamp( crack * 0.8 + hot, 0.0, 1.0 ) * fall * fall * vP.z;
	vec3 col = mix( vec3( 0.5, 0.06, 0.01 ), vec3( 1.0, 0.45, 0.12 ), g ) * g;
	gl_FragColor = vec4( col * 0.5, 1.0 );
}`;

// ---------------------------------------------------------------- localized burst (fires.burst)
// aB: origin xyz + start time, aK: strength + life. An unused slot has a start time far in the past.
const BURST_VS = /* glsl */`
attribute vec4 aB; attribute vec2 aK;
uniform float uTime; uniform vec3 uWind;
varying vec2 vUv; varying vec4 vP; varying float vS;
void main() {
	float age = ( uTime - aB.w ) / max( aK.y, 0.01 );
	float on = step( 0.0, age ) * step( age, 1.0 );
	float grow = smoothstep( 0.0, 0.1, age ) * ( 1.0 - smoothstep( 0.3, 1.0, age ) );
	float hgt = ( 1.0 + 1.9 * aK.x ) * ( 0.3 + 0.7 * grow ) * on;
	float wid = ( 0.45 + 0.55 * aK.x ) * ( 0.55 + 0.45 * grow ) * on;
	vec3 toCam = cameraPosition - aB.xyz; toCam.y = 0.0; toCam = normalize( toCam );
	vec3 side = vec3( toCam.z, 0.0, - toCam.x );
	float y = position.y;
	float lean = clamp( dot( uWind, side ) * 0.2, -0.5, 0.5 );
	vec3 wp = aB.xyz + side * ( position.x * wid + lean * hgt * y * y ) + vec3( 0.0, y * hgt, 0.0 );
	vUv = vec2( position.x + 0.5, y );
	vS = hgt / 1.4;
	vP = vec4( aB.w * 3.7, 0.0, grow * on, 0.28 + 0.3 * aK.x );
	gl_Position = projectionMatrix * viewMatrix * vec4( wp, 1.0 );
}`;
const BURST_EMBER_VS = /* glsl */`
attribute vec4 aSeed; attribute float aSlot;
uniform vec4 uB[ 4 ]; uniform vec2 uBK[ 4 ];
uniform float uTime; uniform vec3 uWind; uniform float uScale;
varying vec3 vCol; varying float vA;
void main() {
	int i = int( aSlot + 0.5 );
	vec4 b = uB[ i ]; vec2 k = uBK[ i ];
	float age = uTime - b.w;
	float life = k.y * ( 0.7 + 0.7 * aSeed.x );
	float t = clamp( age / life, 0.0, 1.0 );
	float on = step( 0.0, age ) * step( age, life ) * step( aSeed.w, 0.25 + 0.75 * k.x );
	float ang = aSeed.z * 6.2831;
	float sp = ( 1.0 + 3.4 * aSeed.y ) * ( 0.55 + 0.9 * k.x );
	vec3 v = vec3( cos( ang ) * sp * 0.6, sp * ( 0.7 + 0.8 * aSeed.x ), sin( ang ) * sp * 0.6 );
	vec3 p = b.xyz + v * age * ( 1.0 - 0.4 * t ) + vec3( 0.0, - 1.1 * age * age, 0.0 ) + uWind * ( age * age * 0.5 );
	vec4 mv = viewMatrix * vec4( p, 1.0 );
	gl_Position = projectionMatrix * mv;
	gl_PointSize = on * uScale * ( 0.012 + 0.016 * aSeed.x ) / max( 0.1, - mv.z );
	float cool = 1.0 - t;
	vCol = mix( vec3( 0.5, 0.02, 0.002 ), vec3( 1.0, 0.55, 0.16 ), cool * cool ) * 2.6;
	vA = smoothstep( 0.0, 0.05, t ) * on;
}`;

// ---------------------------------------------------------------- geometry helpers
function baseQuad() {
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0]), 3));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  return g;
}
function rootQuad() {                       // the same quad with its origin on the bottom edge
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-0.5, 0, 0, 0.5, 0, 0, 0.5, 1, 0, -0.5, 1, 0]), 3));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  return g;
}
function seeds(g, n, seed, size = 3) {
  const a = new Float32Array(n * size);
  let s = seed * 9301 + 49297;
  const r = () => { s = (s * 9301 + 49297) % 233280; return s / 233280; };
  for (let i = 0; i < n * size; i++) a[i] = r();
  g.setAttribute('aSeed', new THREE.InstancedBufferAttribute(a, size));
  g.instanceCount = n;
  return g;
}
function origins(g, n, list) {               // list: array of Vector3, cycled if shorter than n
  const a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { const p = list[i % list.length]; a[i * 3] = p.x; a[i * 3 + 1] = p.y; a[i * 3 + 2] = p.z; }
  g.setAttribute('aOrigin', new THREE.InstancedBufferAttribute(a, 3));
  return g;
}
/** Smooth 1D value noise in 0..1 (no state, no allocation). */
const valueNoise = (x) => {
  const i = Math.floor(x), f = x - i, u = f * f * (3 - 2 * f);
  const a = Math.sin(i * 127.1) * 43758.5453, b = Math.sin((i + 1) * 127.1) * 43758.5453;
  const fa = a - Math.floor(a), fb = b - Math.floor(b);
  return fa + (fb - fa) * u;
};

// per brazier: width, height, kind, speed, gain, seed offset
const LAYERS = [
  [1.15, 1.05, 0, 1.0, 0.4, 0.0],        // wide low body
  [0.64, 1.45, 1, 1.35, 0.6, 0.37],      // tall core tongue
  [0.5, 1.2, 2, 0.42, 0.42, 0.71],       // detached licking tongues: they rise and die
  [0.42, 1.0, 2, 0.63, 0.36, 0.19],
];
const EMBERS_PER_FIRE = 110, BURST_SLOTS = 4, BURST_EMBERS = 64;

// 火海 (phase 2): what catches fire once the warden awakens. Purely visual — nothing here hurts.
// x, y, z, scale, gate (0 = catches at once, 1 = the last to catch: the fire spreads out from the hall)
const WILD = [
  [0, 5.58, -14.2, 4.4, 0.0, 1.6], [-5.6, 5.58, -15.0, 3.8, 0.06, 1.6], [5.8, 5.58, -14.6, 4.0, 0.12, 1.6],   // the hall roof
  [-2.8, 5.58, -16.6, 3.4, 0.16, 1.6], [3.0, 5.58, -16.9, 3.4, 0.2, 1.6],                                    // (its glow must stay on the tiles)
  [-7.6, 0.9, -12.6, 1.7, 0.24], [7.6, 0.9, -12.6, 1.7, 0.3], [-3.4, 0.9, -12.4, 1.3, 0.36], [3.4, 0.9, -12.4, 1.3, 0.42],   // the colonnade
  [-9.9, 0, -4.5, 1.2, 0.5], [9.9, 0, -3.0, 1.2, 0.55], [-9.9, 0, 4.0, 1.1, 0.62], [9.9, 0, 6.5, 1.1, 0.68],   // the side walls
  [-6.5, 0, 13.7, 1.2, 0.74], [5.5, 0, 13.8, 1.2, 0.8],                                                        // the gate wall
];

export class Fires {
  constructor(scene, level, tex) {
    this.group = new THREE.Group();
    scene.add(this.group);
    this.fires = level.fires.map((p) => p.clone());
    this.smokeOrigins = level.smoke || [];
    const n = this.fires.length;
    /** Per-brazier flicker, indexed like level.fires. Roughly 0.35..1.25, mean about 0.8 (1 = brightest). Read it to drive lights / audio. */
    this.flicker = new Array(n).fill(0.8);
    /** Current eased surge (0..1), the value the flames are actually using. */
    this.surge = 0;
    this.surgeTarget = 0;
    /** The wind the flames lean with (x / z only). update(dt, time, viewH, wind) overwrites it. */
    this.wind = new THREE.Vector3(0.85, 0, 0.4);
    this.windCur = this.wind.clone();
    this.kick = new Array(n).fill(0);
    this.phase = this.fires.map((p, i) => p.x * 1.7 + p.z * 0.9 + i * 2.3);
    /** 火海: the patches that burn in phase 2, and how far the fire has spread (0..1, eased). */
    this.wild = WILD.map(([x, y, z, s, gate, glow], i) => ({ pos: new THREE.Vector3(x, y, z), s, gate, glow: glow || 1.5 * s, ph: x * 1.3 + z * 0.7 + i * 1.9, lit: 0 }));
    this.blaze = 0;
    this.blazeTarget = 0;
    this.time = 0;
    this.burstN = 0;
    this.bursts = [];
    for (let i = 0; i < BURST_SLOTS; i++) this.bursts.push({ pos: new THREE.Vector3(), t0: -1000, k: 0, life: 1 });
    this.buildFlames();
    this.buildBeds();
    this.buildEmbers();
    this.buildSmoke(tex);
    this.buildWild(tex);
    this.buildBursts();
  }

  buildFlames() {
    const L = LAYERS.length, n = this.fires.length * L;
    const g = rootQuad();
    const org = new Float32Array(n * 3), size = new Float32Array(n * 2), par = new Float32Array(n * 4);
    this.flick = new Float32Array(n * 2);
    let i = 0;
    for (const p of this.fires) for (const l of LAYERS) {
      org[i * 3] = p.x; org[i * 3 + 1] = p.y - 0.05; org[i * 3 + 2] = p.z;
      size[i * 2] = l[0]; size[i * 2 + 1] = l[1];
      par[i * 4] = Math.abs(p.x) * 0.37 + p.z * 0.13 + l[5]; par[i * 4 + 1] = l[2]; par[i * 4 + 2] = l[3]; par[i * 4 + 3] = l[4];
      this.flick[i * 2] = 1; this.flick[i * 2 + 1] = 1;
      i++;
    }
    g.setAttribute('aOrigin', new THREE.InstancedBufferAttribute(org, 3));
    g.setAttribute('aSize', new THREE.InstancedBufferAttribute(size, 2));
    g.setAttribute('aParam', new THREE.InstancedBufferAttribute(par, 4));
    this.flickAttr = new THREE.InstancedBufferAttribute(this.flick, 2);
    this.flickAttr.setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('aFlick', this.flickAttr);
    g.instanceCount = n;
    const m = new THREE.ShaderMaterial({
      uniforms: { uNoise: shared.uNoise, uTime: shared.uTime, uWind: { value: this.windCur } },
      vertexShader: FLAME_VS, fragmentShader: FLAME_FS, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, fog: false,
    });
    const mesh = new THREE.Mesh(g, m);
    mesh.frustumCulled = false; mesh.renderOrder = 12;
    this.group.add(mesh);
    this.flameMesh = mesh;
  }

  buildBeds() {
    const n = this.fires.length * 2;
    const g = rootQuad();
    const org = new Float32Array(n * 3), bed = new Float32Array(n * 3);
    this.bedFlick = new Float32Array(n);
    let i = 0;
    for (const p of this.fires) for (const kind of [0, 1]) {
      org[i * 3] = p.x; org[i * 3 + 1] = p.y - (kind ? 0.02 : 0.07); org[i * 3 + 2] = p.z;
      bed[i * 3] = kind ? 0.33 : 0.4; bed[i * 3 + 1] = 0.25; bed[i * 3 + 2] = kind;
      this.bedFlick[i] = 1;
      i++;
    }
    g.setAttribute('aOrigin', new THREE.InstancedBufferAttribute(org, 3));
    g.setAttribute('aBed', new THREE.InstancedBufferAttribute(bed, 3));
    this.bedAttr = new THREE.InstancedBufferAttribute(this.bedFlick, 1);
    this.bedAttr.setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('aFlick', this.bedAttr);
    g.instanceCount = n;
    const m = new THREE.ShaderMaterial({
      uniforms: { uNoise: shared.uNoise, uTime: shared.uTime },
      vertexShader: BED_VS, fragmentShader: BED_FS, transparent: true, depthWrite: false, fog: false, side: THREE.DoubleSide,
    });
    const mesh = new THREE.Mesh(g, m);
    mesh.frustumCulled = false; mesh.renderOrder = 12.5;      // after the flames: the coals sit in front of the base of the fire
    this.group.add(mesh);
  }

  buildEmbers() {
    const n = this.fires.length * EMBERS_PER_FIRE;
    // one dummy vertex, n instances: the points are drawn instanced
    const g = seeds(new THREE.InstancedBufferGeometry(), n, 7, 4);
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(3), 3));
    origins(g, n, this.fires);
    const kind = new Float32Array(n);
    for (let i = 0; i < n; i++) kind[i] = i % 9 === 4 ? 1 : 0;          // a few larger, slower ash fireflies
    g.setAttribute('aKind', new THREE.BufferAttribute(kind, 1));
    this.emberU = { uTime: shared.uTime, uWind: { value: this.windCur }, uScale: { value: 900 }, uSurge: { value: 0 }, uShow: { value: 0.55 } };
    const m = new THREE.ShaderMaterial({
      uniforms: this.emberU, vertexShader: EMBER_VS, fragmentShader: EMBER_FS, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, fog: false,
    });
    const pts = new THREE.Points(g, m);
    pts.frustumCulled = false; pts.renderOrder = 13;
    this.group.add(pts);
    this.emberPoints = pts;
  }

  buildSmoke(tex) {
    // fire smoke: dark and thick where it leaves the top of the flame, thinning as it climbs; one mesh for every brazier
    const tops = this.fires.map((p) => p.clone().add(new THREE.Vector3(0, 0.85, 0)));
    const n = 12 * this.fires.length;
    const g = origins(seeds(baseQuad(), n, 3), n, tops);
    this.smokeU = {
      uTime: shared.uTime, uP: { value: new THREE.Vector4(3.4, 0.7, 5.0, 1.5) }, uSize: { value: new THREE.Vector2(0.45, 2.4) },
      uAlpha: { value: new THREE.Vector2(0.3, 0.0) }, uGain: { value: 1 }, uSurge: { value: 0 }, uWind: { value: this.windCur },
      uColor: { value: new THREE.Color(0.03, 0.026, 0.024) }, uLit: { value: new THREE.Color(0.32, 0.13, 0.04) }, uMap: { value: tex.special.smoke }, uNoise: shared.uNoise,
    };
    const m = new THREE.ShaderMaterial({ uniforms: this.smokeU, vertexShader: PUFF_VS, fragmentShader: PUFF_FS, transparent: true, depthWrite: false, fog: false });
    const mesh = new THREE.Mesh(g, m);
    mesh.frustumCulled = false; mesh.renderOrder = 11;
    this.group.add(mesh);
    this.smokeMesh = mesh;
    // incense / chimney smoke from the level data
    for (const p of this.smokeOrigins) this.addPuffs(tex, p.clone(), { rise: 2.2, spread: 0.45, life: 6.5, swirl: 2.2 }, [0.25, 1.5], [0.16, 0.0], new THREE.Color(0.09, 0.085, 0.08), 14, 7);
  }

  /**
   * 火海: the flames, the burning ground and the smoke of the phase-2 wildfire patches. Every instance is gated by
   * how far the fire has spread, so the hall catches first and the courtyard walls last.
   */
  buildWild(tex) {
    const L = LAYERS.length, W = this.wild.length, n = W * L;
    const g = rootQuad();
    const org = new Float32Array(n * 3), size = new Float32Array(n * 2), par = new Float32Array(n * 4);
    this.wildFlick = new Float32Array(n * 2);
    let i = 0;
    for (const w of this.wild) for (const l of LAYERS) {
      org[i * 3] = w.pos.x; org[i * 3 + 1] = w.pos.y - 0.05; org[i * 3 + 2] = w.pos.z;
      size[i * 2] = l[0] * w.s; size[i * 2 + 1] = l[1] * w.s;
      par[i * 4] = Math.abs(w.pos.x) * 0.37 + w.pos.z * 0.13 + l[5] + 3.1; par[i * 4 + 1] = l[2]; par[i * 4 + 2] = l[3]; par[i * 4 + 3] = l[4];
      i++;
    }
    g.setAttribute('aOrigin', new THREE.InstancedBufferAttribute(org, 3));
    g.setAttribute('aSize', new THREE.InstancedBufferAttribute(size, 2));
    g.setAttribute('aParam', new THREE.InstancedBufferAttribute(par, 4));
    this.wildAttr = new THREE.InstancedBufferAttribute(this.wildFlick, 2);
    this.wildAttr.setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('aFlick', this.wildAttr);
    g.instanceCount = n;
    const m = new THREE.ShaderMaterial({
      uniforms: { uNoise: shared.uNoise, uTime: shared.uTime, uWind: { value: this.windCur } },
      vertexShader: FLAME_VS, fragmentShader: FLAME_FS, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, fog: false,
    });
    const mesh = new THREE.Mesh(g, m);
    mesh.frustumCulled = false; mesh.renderOrder = 12;
    this.group.add(mesh);
    this.wildMesh = mesh;

    // the patch of ground the fire is eating
    const gg = baseQuad();
    const gorg = new Float32Array(W * 3);
    this.wildP = new Float32Array(W * 4);
    for (let k = 0; k < W; k++) {
      const w = this.wild[k];
      gorg[k * 3] = w.pos.x; gorg[k * 3 + 1] = w.pos.y; gorg[k * 3 + 2] = w.pos.z;
      this.wildP[k * 4] = w.glow; this.wildP[k * 4 + 1] = Math.abs(w.pos.x) * 0.21 + w.pos.z * 0.17; this.wildP[k * 4 + 2] = 0;
    }
    gg.setAttribute('aOrigin', new THREE.InstancedBufferAttribute(gorg, 3));
    this.wildPAttr = new THREE.InstancedBufferAttribute(this.wildP, 4);
    this.wildPAttr.setUsage(THREE.DynamicDrawUsage);
    gg.setAttribute('aP', this.wildPAttr);
    gg.instanceCount = W;
    const gm = new THREE.ShaderMaterial({
      uniforms: { uNoise: shared.uNoise, uTime: shared.uTime },
      vertexShader: GLOW_VS, fragmentShader: GLOW_FS, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, fog: false,
    });
    const gmesh = new THREE.Mesh(gg, gm);
    gmesh.frustumCulled = false; gmesh.renderOrder = 11.5;
    this.group.add(gmesh);
    this.wildGlow = gmesh;

    // one smoke column per patch
    const tops = this.wild.map((w) => w.pos.clone().add(new THREE.Vector3(0, 0.85 * w.s, 0)));
    const sn = 10 * W;
    const sg = origins(seeds(baseQuad(), sn, 23), sn, tops);
    this.wildSmokeU = {
      uTime: shared.uTime, uP: { value: new THREE.Vector4(3.2, 0.9, 4.6, 1.4) }, uSize: { value: new THREE.Vector2(0.7, 3.2) },
      uAlpha: { value: new THREE.Vector2(0.34, 0.0) }, uGain: { value: 0 }, uSurge: { value: 0 }, uWind: { value: this.windCur },
      uColor: { value: new THREE.Color(0.03, 0.026, 0.024) }, uLit: { value: new THREE.Color(0.4, 0.16, 0.04) }, uMap: { value: tex.special.smoke }, uNoise: shared.uNoise,
    };
    const sm = new THREE.ShaderMaterial({ uniforms: this.wildSmokeU, vertexShader: PUFF_VS, fragmentShader: PUFF_FS, transparent: true, depthWrite: false, fog: false });
    const smesh = new THREE.Mesh(sg, sm);
    smesh.frustumCulled = false; smesh.renderOrder = 11;
    this.group.add(smesh);
    this.wildSmoke = smesh;
  }

  /** A single puff system at one origin (kept for the level's incense smoke). */
  addPuffs(tex, origin, P, size, alpha, color, n, seed) {
    const g = origins(seeds(baseQuad(), n, seed), n, [origin]);
    const m = new THREE.ShaderMaterial({
      uniforms: {
        uTime: shared.uTime, uP: { value: new THREE.Vector4(P.rise, P.spread, P.life, P.swirl) },
        uSize: { value: new THREE.Vector2(size[0], size[1]) }, uAlpha: { value: new THREE.Vector2(alpha[0], alpha[1]) },
        uGain: { value: 1 }, uSurge: { value: 0 }, uWind: { value: this.windCur },
        uColor: { value: color }, uLit: { value: new THREE.Color(0, 0, 0) }, uMap: { value: tex.special.smoke }, uNoise: shared.uNoise,
      },
      vertexShader: PUFF_VS, fragmentShader: PUFF_FS, transparent: true, depthWrite: false, fog: false,
    });
    const mesh = new THREE.Mesh(g, m);
    mesh.frustumCulled = false; mesh.renderOrder = 11;
    this.group.add(mesh);
    return mesh;
  }

  buildBursts() {
    const g = rootQuad();
    this.bA = new Float32Array(BURST_SLOTS * 4);
    this.bK = new Float32Array(BURST_SLOTS * 2);
    for (let i = 0; i < BURST_SLOTS; i++) { this.bA[i * 4 + 3] = -1000; this.bK[i * 2 + 1] = 1; }
    this.bAttr = new THREE.InstancedBufferAttribute(this.bA, 4);
    this.bAttr.setUsage(THREE.DynamicDrawUsage);
    this.bkAttr = new THREE.InstancedBufferAttribute(this.bK, 2);
    this.bkAttr.setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('aB', this.bAttr);
    g.setAttribute('aK', this.bkAttr);
    g.instanceCount = BURST_SLOTS;
    const m = new THREE.ShaderMaterial({
      uniforms: { uNoise: shared.uNoise, uTime: shared.uTime, uWind: { value: this.windCur } },
      vertexShader: BURST_VS, fragmentShader: FLAME_FS, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, fog: false,
    });
    const mesh = new THREE.Mesh(g, m);
    mesh.frustumCulled = false; mesh.renderOrder = 14;
    this.group.add(mesh);

    const n = BURST_SLOTS * BURST_EMBERS;
    const pg = seeds(new THREE.InstancedBufferGeometry(), n, 11, 4);
    pg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(3), 3));
    const slot = new Float32Array(n);
    for (let i = 0; i < n; i++) slot[i] = Math.floor(i / BURST_EMBERS);
    pg.setAttribute('aSlot', new THREE.BufferAttribute(slot, 1));
    this.burstU = {
      uTime: shared.uTime, uWind: { value: this.windCur }, uScale: { value: 900 },
      uB: { value: [new THREE.Vector4(0, -100, 0, -1000), new THREE.Vector4(0, -100, 0, -1000), new THREE.Vector4(0, -100, 0, -1000), new THREE.Vector4(0, -100, 0, -1000)] },
      uBK: { value: [new THREE.Vector2(0, 1), new THREE.Vector2(0, 1), new THREE.Vector2(0, 1), new THREE.Vector2(0, 1)] },
    };
    const pm = new THREE.ShaderMaterial({
      uniforms: this.burstU, vertexShader: BURST_EMBER_VS, fragmentShader: EMBER_FS, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, fog: false,
    });
    const pts = new THREE.Points(pg, pm);
    pts.frustumCulled = false; pts.renderOrder = 14;
    this.group.add(pts);
    this.burstPoints = pts;
  }

  /** 0..1. Flames grow up to ~2.2x taller and brighter, more embers rise, the smoke thickens. Eases in over ~0.4 s, out over ~1.5 s. */
  setSurge(k) { this.surgeTarget = clamp(k || 0, 0, 1); }

  /** 火海 0..1: the hall and then the courtyard walls catch fire. Spreads over ~3 s, dies down over ~2 s. */
  setBlaze(k) { this.blazeTarget = clamp(k || 0, 0, 1); }

  /** A localized flare at a world position: a short-lived pillar of flame and a shower of embers. k = strength 0..1. */
  burst(pos, k = 1) {
    const i = this.burstN = (this.burstN + 1) % BURST_SLOTS;
    const b = this.bursts[i];
    const kk = clamp(k, 0, 1);
    b.pos.copy(pos); b.t0 = this.time; b.k = kk; b.life = 0.7 + 0.8 * kk;
    this.bA[i * 4] = pos.x; this.bA[i * 4 + 1] = pos.y; this.bA[i * 4 + 2] = pos.z; this.bA[i * 4 + 3] = this.time;
    this.bK[i * 2] = kk; this.bK[i * 2 + 1] = b.life;
    this.burstU.uB.value[i].set(pos.x, pos.y, pos.z, this.time);
    this.burstU.uBK.value[i].set(kk, b.life);
    this.bAttr.needsUpdate = true; this.bkAttr.needsUpdate = true;
    // a heavy blow close to a brazier makes it flare for a moment
    for (let j = 0; j < this.fires.length; j++) {
      const d = Math.hypot(this.fires[j].x - pos.x, this.fires[j].z - pos.z);
      if (d < 5) this.kick[j] = Math.max(this.kick[j], (1 - d / 5) * kk);
    }
  }

  update(dt, time, viewH, wind) {
    this.time = time;
    shared.uTime.value = time;                 // the shared clock every patched material animates on
    if (wind) this.wind.set(wind.x, 0, wind.z);
    const wl = Math.hypot(this.wind.x, this.wind.z);
    if (wl > 5) this.wind.multiplyScalar(5 / wl);
    this.windCur.lerp(this.wind, 1 - Math.exp(-dt * 3.0));

    const st = this.surgeTarget;
    this.surge += (st - this.surge) * (1 - Math.exp(-dt / (st > this.surge ? 0.13 : 0.5)));
    if (this.surge < 0.0005 && st === 0) this.surge = 0;

    // 火海: the fire spreads out from the hall, patch by patch
    const bt = this.blazeTarget;
    this.blaze += (bt - this.blaze) * (1 - Math.exp(-dt / (bt > this.blaze ? 0.9 : 0.6)));
    if (this.blaze < 0.0005 && bt === 0) this.blaze = 0;
    const bz = this.blaze, wf = this.wildFlick, wp = this.wildP;
    for (let i = 0; i < this.wild.length; i++) {
      const w = this.wild[i];
      const lit = clamp((bz - w.gate) / 0.22, 0, 1);
      w.lit = lit * lit * (3 - 2 * lit);
      const f = clamp(0.8 + 0.15 * Math.sin(time * 6.1 + w.ph) + 0.1 * Math.sin(time * 11.3 + w.ph * 1.7) + 0.07 * Math.sin(time * 19.7 + w.ph * 2.9)
        + 0.22 * (valueNoise(time * 0.7 + w.ph * 3.1) - 0.5), 0.25, 1.25);
      const gain = w.lit * f * 0.8, hgt = w.lit * (0.8 + 0.25 * f);
      for (let j = 0; j < LAYERS.length; j++) { const o = (i * LAYERS.length + j) * 2; wf[o] = gain; wf[o + 1] = hgt; }
      wp[i * 4 + 2] = w.lit * (0.75 + 0.25 * f);
    }
    this.wildAttr.needsUpdate = true; this.wildPAttr.needsUpdate = true;
    this.wildSmokeU.uGain.value = bz;
    this.wildSmoke.visible = bz > 0.01;
    this.wildGlow.visible = bz > 0.01;
    this.wildMesh.visible = bz > 0.01;

    const L = LAYERS.length, fl = this.flick, bf = this.bedFlick;
    for (let i = 0; i < this.fires.length; i++) {
      const ph = this.phase[i];
      // three incommensurate sines plus a slow noise walk: no two braziers breathe alike
      const f = clamp(0.8 + 0.15 * Math.sin(time * 7.3 + ph) + 0.1 * Math.sin(time * 12.7 + ph * 1.7) + 0.07 * Math.sin(time * 23.1 + ph * 2.9)
        + 0.22 * (valueNoise(time * 0.8 + ph * 3.1) - 0.5), 0.25, 1.25);
      this.flicker[i] = f;
      const kk = this.kick[i] = Math.max(0, this.kick[i] - dt * 1.3);
      const gain = f * (1 + 0.1 * this.surge + 0.6 * kk);
      const hgt = (1 + 1.2 * this.surge + 0.9 * kk) * (0.84 + 0.2 * f);
      for (let j = 0; j < L; j++) { const o = (i * L + j) * 2; fl[o] = gain; fl[o + 1] = hgt; }
      bf[i * 2] = gain; bf[i * 2 + 1] = gain;
    }
    this.flickAttr.needsUpdate = true;
    this.bedAttr.needsUpdate = true;

    const s = Math.max(this.surge, this.blaze * 0.8);       // the embers of the braziers answer the wildfire too
    this.emberU.uScale.value = viewH * 1.1;
    this.emberU.uSurge.value = s;
    this.emberU.uShow.value = 0.55 + 0.45 * s;
    this.smokeU.uSurge.value = s;
    this.smokeU.uGain.value = 1 + 1.2 * s;
    this.burstU.uScale.value = viewH * 1.1;
  }
}
