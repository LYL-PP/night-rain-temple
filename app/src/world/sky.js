// Sky dome (moon, clouds, stars), image-based reflections, the moon light with a static shadow map,
// the pooled point lights, character ambient probes and fog setup.
import * as THREE from 'three';
import { shared } from './materials.js';

const SKY_VS = /* glsl */`
varying vec3 vDir;
void main() {
	vDir = position;
	vec4 p = projectionMatrix * mat4( mat3( viewMatrix ) ) * vec4( position, 1.0 );
	gl_Position = p.xyww;
}`;
const SKY_FS = /* glsl */`
uniform vec3 uMoonDir; uniform vec3 uMoonColor; uniform vec3 uHorizon; uniform vec3 uWarm;
uniform float uTime; uniform float uEnv; uniform sampler2D uNoise;
varying vec3 vDir;
float hash21( vec2 p ) { vec3 p3 = fract( vec3( p.xyx ) * 0.1031 ); p3 += dot( p3, p3.yzx + 33.33 ); return fract( ( p3.x + p3.y ) * p3.z ); }
void main() {
	vec3 d = normalize( vDir );
	float h = max( d.y, 0.0 );
	vec3 col = mix( uHorizon, vec3( 0.005, 0.009, 0.019 ), pow( h, 0.42 ) );
	float cosA = dot( d, uMoonDir );
	float ang = acos( clamp( cosA, -1.0, 1.0 ) );
	vec2 cuv = d.xz / ( max( d.y, 0.0 ) + 0.2 ) * 0.11 + uTime * vec2( 0.0035, 0.0018 );
	float c1 = texture2D( uNoise, cuv ).r, c2 = texture2D( uNoise, cuv * 2.9 + 0.37 ).g, c3 = texture2D( uNoise, cuv * 7.3 ).b;
	float cl = smoothstep( 0.30, 0.70, c1 * 0.72 + c2 * 0.42 + c3 * 0.10 ) * smoothstep( -0.02, 0.22, d.y );
	vec3 ccol = mix( vec3( 0.010, 0.014, 0.024 ), uMoonColor * 0.22, pow( max( cosA, 0.0 ), 5.0 ) ) * ( 0.55 + 0.9 * ( 1.0 - cl ) );
	col = mix( col, ccol, cl * 0.94 );
	float disc = smoothstep( 0.032, 0.027, ang );
	float halo = exp( - ang * 13.0 ) * 0.55 + exp( - ang * 3.2 ) * 0.10;
	float vis = mix( 1.0, 0.12, smoothstep( 0.3, 0.9, cl ) );
	float discI = mix( 7.0, 2.5, uEnv );
	col += uMoonColor * ( disc * discI * vis + halo * 0.4 ) * ( 1.0 - cl * 0.7 );
	// an overcast, rainy night: no stars
	col = mix( col, uHorizon * 0.55, smoothstep( 0.0, -0.25, d.y ) );
	col += uWarm * smoothstep( 0.35, -0.1, d.y ) * ( 1.0 - uEnv * 0.0 );
	gl_FragColor = vec4( col, 1.0 );
}`;

export class Sky {
  constructor(renderer, scene, level, tex, matlib) {
    this.renderer = renderer; this.scene = scene; this.level = level;
    const horizon = new THREE.Color().copy(level.sky.color).multiplyScalar(1.35);
    this.horizon = horizon;

    // ---- dome
    this.uniforms = {
      uMoonDir: { value: level.moon.dir.clone() }, uMoonColor: { value: level.moon.color.clone() },
      uHorizon: { value: horizon.clone() }, uWarm: { value: new THREE.Color(0.012, 0.006, 0.002) },
      uTime: shared.uTime, uEnv: { value: 0 }, uNoise: shared.uNoise,
    };
    const geo = new THREE.SphereGeometry(1, 48, 24);
    this.dome = new THREE.Mesh(geo, new THREE.ShaderMaterial({ vertexShader: SKY_VS, fragmentShader: SKY_FS, uniforms: this.uniforms, side: THREE.BackSide, depthWrite: false, fog: false }));
    this.dome.frustumCulled = false; this.dome.renderOrder = -100;
    scene.add(this.dome);

    // ---- reflections from the same sky (moon dimmed so the prefiltered map stays clean)
    const envScene = new THREE.Scene();
    const envU = { ...this.uniforms, uEnv: { value: 1 }, uWarm: { value: new THREE.Color(0.03, 0.014, 0.005) } };
    envScene.add(new THREE.Mesh(geo, new THREE.ShaderMaterial({ vertexShader: SKY_VS, fragmentShader: SKY_FS, uniforms: envU, side: THREE.BackSide, depthWrite: false, fog: false })));
    const gl = renderer.r || renderer;                 // Renderer wrapper -> the THREE.WebGLRenderer inside it
    const pm = new THREE.PMREMGenerator(gl);
    this.envRT = pm.fromScene(envScene, 0.0, 0.1, 10);
    pm.dispose();
    this.envMap = this.envRT.texture;
    matlib.envMap = this.envMap;

    // ---- fog
    scene.fog = new THREE.FogExp2(horizon.getHex(), 0.016);
    scene.fog.color.copy(horizon);
    shared.uFogMoonDir.value.copy(level.moon.dir);
    shared.uFogMoonColor.value.copy(level.moon.color).multiplyScalar(0.06);

    // ---- moon light, one static shadow map for the whole level
    const moon = this.moon = new THREE.DirectionalLight(level.moon.color, level.moon.intensity);
    const center = new THREE.Vector3(0, 0, -2.5);
    moon.position.copy(center).addScaledVector(level.moon.dir, 46);
    moon.target.position.copy(center);
    moon.castShadow = true;
    const sh = moon.shadow;
    sh.mapSize.set(2048, 2048);
    sh.camera.left = -21; sh.camera.right = 21; sh.camera.top = 21; sh.camera.bottom = -21;
    sh.camera.near = 4; sh.camera.far = 100;
    sh.bias = -0.0005; sh.normalBias = 0.035; sh.radius = 2.5;
    scene.add(moon, moon.target);
    gl.shadowMap.autoUpdate = false;
    gl.shadowMap.needsUpdate = true;

    // ---- pooled point lights (no shadows): the nearest anchors get a real light, the rest live in the lightmap
    this.pool = [];
    for (let i = 0; i < 6; i++) {
      const l = new THREE.PointLight(0xffffff, 0, 10, 2);
      scene.add(l);
      this.pool.push({ light: l, anchor: null, w: 0 });
    }
    // the hall-door light: always on, added last so it is point light #6 (the only one whose diffuse reaches the lightmapped level)
    this.door = null;
    if (level.doorLight) {
      const d = level.doorLight;
      this.door = new THREE.PointLight(d.color, d.intensity, d.range, 2);
      this.door.position.copy(d.pos);
      scene.add(this.door);
    }
    this.probePos = new THREE.Vector3(1e9, 0, 0);
    this.moonUv = new THREE.Vector2(0.5, 0.5);
    this.moonVis = 0;
    this._v = new THREE.Vector3();
  }

  /** Distance of the nearest fire light to a point (used for exposure / audio). */
  update(dt, time, camera, focus) {
    this.uniforms.uTime.value = time;
    this.dome.position.copy(camera.position);
    this.dome.scale.setScalar(camera.far * 0.9);

    // moon screen position for the god-ray pass
    const v = this._v.copy(camera.position).addScaledVector(this.level.moon.dir, 500).project(camera);
    const front = v.z < 1 && this._v.copy(camera.position).addScaledVector(this.level.moon.dir, 500).dot(camera.getWorldDirection(new THREE.Vector3())) > 0;
    this.moonUv.set(v.x * 0.5 + 0.5, v.y * 0.5 + 0.5);
    const off = Math.max(Math.abs(v.x), Math.abs(v.y));
    this.moonVis = front ? THREE.MathUtils.clamp(1.6 - off, 0, 1) : 0;

    // ---- assign the pool
    const anchors = this.level.lights, f = focus || camera.position;
    for (const a of anchors) a._score = a.pos.distanceTo(f) - a.range * 0.35;
    const best = anchors.slice().sort((a, b) => a._score - b._score).slice(0, this.pool.length);
    for (const s of this.pool) s.want = s.anchor && best.includes(s.anchor);
    for (const s of this.pool) {
      if (s.want) { s.w = Math.min(1, s.w + dt * 2.5); continue; }
      s.w = Math.max(0, s.w - dt * 2.5);
      if (s.w === 0) {
        const taken = new Set(this.pool.map((p) => p.anchor));
        const next = best.find((a) => !taken.has(a));
        if (next) { s.anchor = next; s.light.position.copy(next.pos); s.light.color.copy(next.color); s.light.distance = next.range; s.w = 0.001; }
        else s.anchor = null;
      }
    }
    for (const s of this.pool) {
      if (!s.anchor) { s.light.intensity = 0; continue; }
      const fl = s.anchor.kind === 'brazier' || s.anchor.kind === 'candle'
        ? 0.86 + 0.09 * Math.sin(time * 11.3 + s.anchor.pos.x * 3.1) + 0.07 * Math.sin(time * 23.7 + s.anchor.pos.z * 1.7)
        : 0.95 + 0.05 * Math.sin(time * 6.1 + s.anchor.pos.x);
      s.light.intensity = s.anchor.intensity * s.w * fl;
      s.light.position.copy(s.anchor.pos);
      s.light.position.y += s.anchor.kind === 'brazier' ? 0.12 + 0.03 * Math.sin(time * 9.0 + s.anchor.pos.x) : 0;
    }

    if (this.door) this.door.intensity = this.level.doorLight.intensity * (0.94 + 0.04 * Math.sin(time * 2.7) + 0.02 * Math.sin(time * 7.3));

    // ---- ambient probe for the characters at the focus point
    if (f.distanceToSquared(this.probePos) > 0.25 || (this._probeT = (this._probeT || 0) + dt) > 0.2) {
      this.probePos.copy(f); this._probeT = 0;
      const sky = shared.uProbeSky.value, gr = shared.uProbeGround.value, sd = shared.uProbeSide.value;
      sky.copy(this.level.sky.color).multiplyScalar(Math.PI * this.level.sky.strength);
      gr.setRGB(0.004, 0.005, 0.007); sd.setRGB(0, 0, 0);
      for (const a of anchors) {
        const d = a.pos.distanceTo(f);
        const w = Math.max(0, 1 - d / (a.range * 1.6));
        if (w <= 0) continue;
        const e = (a.intensity / Math.max(1, d * d)) * w * w;
        const c = this._c || (this._c = new THREE.Color());
        c.copy(a.color).multiplyScalar(e);
        gr.r += c.r * 0.3; gr.g += c.g * 0.3; gr.b += c.b * 0.3;
        sd.r += c.r * 0.2; sd.g += c.g * 0.2; sd.b += c.b * 0.2;
      }
      sd.r += sky.r * 0.45; sd.g += sky.g * 0.45; sd.b += sky.b * 0.45;
    }
  }
}
