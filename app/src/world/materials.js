// Material system: global shader patches (height fog, lightmapped statics, character ambient probe) and the material table.
import * as THREE from 'three';

export const LM_SCALE = 4;

/** Uniforms shared by every patched material (same object references, so one update reaches all programs). */
export const shared = {
  uFogParams: { value: new THREE.Vector3(0.2, 0.0, 0.95) },      // x: height falloff (1/m), y: base height, z: max opacity
  uFogMoonDir: { value: new THREE.Vector3(0, 1, 0) },
  uFogMoonColor: { value: new THREE.Color(0.02, 0.03, 0.05) },
  uTime: { value: 0 },
  uWet: { value: 0.85 },
  uNoise: { value: null },
  uSpecOcc: { value: 3.0 },
  uProbeSky: { value: new THREE.Color(0.02, 0.03, 0.05) },
  uProbeGround: { value: new THREE.Color(0.01, 0.01, 0.012) },
  uProbeSide: { value: new THREE.Color(0.012, 0.016, 0.026) },
  uRim: { value: new THREE.Color(0.018, 0.027, 0.05) },
  // character-only silhouette rim (kept apart from uRim, which also drives the wet-cloth sheen)
  uCharRim: { value: new THREE.Color(0.055, 0.085, 0.15) },
  // character-only soft key from the camera side, so a figure never collapses into a black cut-out
  uCharFill: { value: new THREE.Color(0.42, 0.46, 0.58) },
  uAmbSky: { value: new THREE.Color(0.02, 0.03, 0.05) },
  uAmbGround: { value: new THREE.Color(0.006, 0.007, 0.01) },
};

let installed = false;
function rep(src, find, put, label) {
  if (!src.includes(find)) { console.warn('[materials] shader patch target missing:', label); return src; }
  return src.replace(find, put);
}

/** Must run before any material compiles. */
export function installShaderPatches() {
  if (installed) return;
  installed = true;
  const C = THREE.ShaderChunk;

  // ---- analytic exponential height fog with a moon-scatter lobe, for every fogged material
  C.fog_pars_vertex = '#ifdef USE_FOG\n\tvarying vec3 vFogWorld;\n#endif';
  C.fog_vertex = '#ifdef USE_FOG\n\tvFogWorld = cameraPosition + mvPosition.xyz * mat3( viewMatrix );\n#endif';
  C.fog_pars_fragment = /* glsl */`#ifdef USE_FOG
	uniform vec3 fogColor;
	varying vec3 vFogWorld;
	uniform vec3 uFogParams;
	uniform vec3 uFogMoonDir;
	uniform vec3 uFogMoonColor;
	#ifdef FOG_EXP2
		uniform float fogDensity;
	#else
		uniform float fogNear;
		uniform float fogFar;
	#endif
#endif`;
  C.fog_fragment = /* glsl */`#ifdef USE_FOG
	#ifdef FOG_EXP2
		float fogDen = fogDensity;
	#else
		float fogDen = 0.012;
	#endif
	vec3 fogRay = vFogWorld - cameraPosition;
	float fogDist = length( fogRay );
	float fogKd = clamp( uFogParams.x * fogRay.y, -8.0, 8.0 );
	float fogHf = abs( fogKd ) > 0.001 ? ( 1.0 - exp( - fogKd ) ) / fogKd : 1.0;
	float fogTau = fogDen * exp( - uFogParams.x * ( cameraPosition.y - uFogParams.y ) ) * fogHf * fogDist;
	float fogFactor = ( 1.0 - exp( - fogTau ) ) * uFogParams.z;
	vec3 fogCol = fogColor + uFogMoonColor * pow( max( dot( fogRay / max( fogDist, 0.001 ), uFogMoonDir ), 0.0 ), 6.0 );
	#ifdef FOG_ADDITIVE
		gl_FragColor.rgb *= 1.0 - fogFactor;
	#else
		gl_FragColor.rgb = mix( gl_FragColor.rgb, fogCol, fogFactor );
	#endif
#endif`;
  // give unpatched built-in materials static defaults for the new uniforms
  for (const k of Object.keys(THREE.ShaderLib)) {
    const u = THREE.ShaderLib[k].uniforms;
    if (u && u.fogColor) { u.uFogParams = shared.uFogParams; u.uFogMoonDir = shared.uFogMoonDir; u.uFogMoonColor = shared.uFogMoonColor; }
  }

  // ---- lightmapped statics: point lights contribute specular only (their diffuse is already in the lightmap).
  // The one exception is the last point light (index 6), the hall-door light, which is not in the bake: it keeps its diffuse.
  // three unrolls the loop without braces, so the scratch variable is declared once before the loop and only assigned inside.
  let s = C.lights_fragment_begin;
  const pl = 'getPointLightInfo( pointLight, geometryPosition, directLight );';
  const call = 'RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );';
  const pi = s.indexOf(pl), ri = pi < 0 ? -1 : s.indexOf(call, pi);
  if (ri < 0) console.warn('[materials] shader patch target missing: point light RE_Direct');
  else s = s.slice(0, pi + pl.length) + '\n\t\t#if defined( STATIC_LM ) && ( UNROLLED_LOOP_INDEX < 6 )\n\t\t_ddIt = reflectedLight.directDiffuse;\n\t\t#endif'
    + s.slice(pi + pl.length, ri + call.length) + '\n\t\t#if defined( STATIC_LM ) && ( UNROLLED_LOOP_INDEX < 6 )\n\t\treflectedLight.directDiffuse = _ddIt;\n\t\t#endif' + s.slice(ri + call.length);
  s = rep(s, 'PointLight pointLight;', '#ifdef STATIC_LM\n\tvec3 _ddIt = vec3( 0.0 );\n\t#endif\n\tPointLight pointLight;', 'point light declaration');
  s = rep(s, 'vec3 irradiance = getAmbientLightIrradiance( ambientLightColor );', /* glsl */`
	#ifdef CHAR_PROBE
		vec3 probeN = inverseTransformDirection( geometryNormal, viewMatrix );
		vec3 irradiance = uProbeSky * ( 0.5 + 0.5 * probeN.y ) + uProbeGround * ( 0.5 - 0.5 * probeN.y ) + uProbeSide * ( 1.0 - abs( probeN.y ) );
	#else
		vec3 irradiance = getAmbientLightIrradiance( ambientLightColor );
	#endif
	#ifdef STATIC_NOLM
		vec3 ambN = inverseTransformDirection( geometryNormal, viewMatrix );
		irradiance += uAmbSky * ( 0.5 + 0.5 * ambN.y ) + uAmbGround * ( 0.5 - 0.5 * ambN.y );
	#endif`, 'ambient irradiance');
  C.lights_fragment_begin = s;

  // ---- no image-based diffuse on lightmapped statics (the lightmap already holds the sky)
  C.lights_fragment_maps = rep(C.lights_fragment_maps, 'iblIrradiance += getIBLIrradiance( geometryNormal );',
    '#ifdef STATIC_LM\n\t\tiblIrradiance += vec3( 0.0 );\n\t#else\n\t\tiblIrradiance += getIBLIrradiance( geometryNormal );\n\t#endif', 'ibl irradiance');
}

const SURFACE_FX = /* glsl */`
{
	vec3 wN = inverseTransformDirection( normal, viewMatrix );
	float n1 = texture2D( uNoise, vWPos.xz * 0.09 ).r;
	float n2 = texture2D( uNoise, vWPos.xz * 0.37 + vWPos.y * 0.21 ).g;
	float mm = vMask.x * uMossAmt;
	float mg = step( 0.001, mm );
	float moss = smoothstep( 0.45, 0.65, mm * 0.55 + ( ( n1 - 0.5 ) * 0.9 + ( n2 - 0.5 ) * 0.4 + ( wN.y - 0.3 ) * 0.15 ) * mg );
	diffuseColor.rgb = mix( diffuseColor.rgb, uMoss * ( 0.7 + 0.6 * n2 ), moss * 0.8 );
	roughnessFactor = mix( roughnessFactor, 0.96, moss );
	float wet = clamp( vMask.y * uWet * ( 0.55 + 0.9 * n1 ), 0.0, 1.0 );
	diffuseColor.rgb *= mix( 1.0, 0.5, wet );
	roughnessFactor = mix( roughnessFactor, roughnessFactor * 0.3 + 0.04, wet );
	float pud = 0.0;
	if ( uPuddle > 0.0 ) {
		float pn = n1 * 0.65 + n2 * 0.35;
		pud = smoothstep( uPuddle, uPuddle + 0.04, pn ) * smoothstep( 0.92, 0.99, wN.y ) * smoothstep( 0.4, 0.8, vMask.y );
		if ( pud > 0.0 ) {
			vec2 rp = texture2D( uNoise, vWPos.xz * 1.9 + vec2( 0.0, uTime * 0.21 ) ).rg
			        + texture2D( uNoise, vWPos.xz * 3.1 - vec2( uTime * 0.17, 0.0 ) ).gb - 1.0;
			vec3 upV = normalize( ( viewMatrix * vec4( rp.x * 0.05, 1.0, rp.y * 0.05, 0.0 ) ).xyz );
			normal = normalize( mix( normal, upV, pud ) );
			diffuseColor.rgb *= mix( 1.0, 0.3, pud );
			roughnessFactor = mix( roughnessFactor, 0.03, pud );
		}
	}
}
`;

/** Patch for level geometry: lightmap (or sky ambient), moss, rain wetness, puddles, cloth sway. */
export function patchStatic(mat, opt = {}) {
  mat.defines = mat.defines || {};
  if (opt.lightmap) mat.defines.STATIC_LM = ''; else mat.defines.STATIC_NOLM = '';
  const sway = !!opt.sway, lm = !!opt.lightmap;
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uNoise = shared.uNoise; shader.uniforms.uTime = shared.uTime; shader.uniforms.uWet = shared.uWet;
    shader.uniforms.uSpecOcc = shared.uSpecOcc;
    shader.uniforms.uAmbSky = shared.uAmbSky; shader.uniforms.uAmbGround = shared.uAmbGround;
    shader.uniforms.uMoss = { value: opt.mossColor || MOSS };
    shader.uniforms.uMossAmt = { value: opt.moss || 0 };
    shader.uniforms.uPuddle = { value: opt.puddle || 0 };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec2 aMask;\nvarying vec2 vMask;\nvarying vec3 vWPos;\nuniform float uTime;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n' + (sway ? SWAY : ''))
      .replace('#include <project_vertex>', '#include <project_vertex>\nvMask = aMask;\nvWPos = ( modelMatrix * vec4( transformed, 1.0 ) ).xyz;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
varying vec2 vMask;
varying vec3 vWPos;
uniform sampler2D uNoise;
uniform float uTime;
uniform float uWet;
uniform float uSpecOcc;
uniform vec3 uAmbSky;
uniform vec3 uAmbGround;
uniform vec3 uMoss;
uniform float uMossAmt;
uniform float uPuddle;`)
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n' + SURFACE_FX)
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
${lm ? 'reflectedLight.indirectSpecular *= clamp( dot( lightMapIrradiance, vec3( 0.2126, 0.7152, 0.0722 ) ) * uSpecOcc, 0.0, 1.0 );' : ''}`);
  };
  mat.customProgramCacheKey = () => 'static' + (sway ? '-sway' : '') + (lm ? '-lm' : '-nolm');
  return mat;
}
const MOSS = new THREE.Color(0.055, 0.075, 0.03);
const SWAY = /* glsl */`
	float swPh = uTime * 1.5 + position.y * 1.3 + position.x * 0.6 + position.z * 0.4;
	transformed += objectNormal * ( sin( swPh ) * 0.5 + sin( swPh * 2.3 + 1.7 ) * 0.22 ) * 0.16 * aMask.x;
	transformed.y += sin( swPh * 0.7 ) * 0.02 * aMask.x;
`;

/** Patch for characters: hemisphere ambient probe + a faint cool rim so silhouettes read against the dark. */
export function patchCharacter(mat, opt = {}) {
  mat.defines = mat.defines || {};
  mat.defines.CHAR_PROBE = '';
  // hit flash: per material (the program is shared, the uniform object is not), driven by Character.setFlash()
  mat.userData.flash = mat.userData.flash || { value: 0 };
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uProbeSky = shared.uProbeSky; shader.uniforms.uProbeGround = shared.uProbeGround;
    shader.uniforms.uProbeSide = shared.uProbeSide; shader.uniforms.uRim = shared.uRim;
    shader.uniforms.uCharRim = shared.uCharRim; shader.uniforms.uCharFill = shared.uCharFill;
    shader.uniforms.uCharFlash = mat.userData.flash;
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform vec3 uProbeSky;\nuniform vec3 uProbeGround;\nuniform vec3 uProbeSide;\nuniform vec3 uRim;\nuniform vec3 uCharRim;\nuniform vec3 uCharFill;\nuniform float uCharFlash;')
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
	float rimF = pow( 1.0 - clamp( dot( geometryNormal, geometryViewDir ), 0.0, 1.0 ), 3.0 );
	reflectedLight.indirectDiffuse += uCharRim * rimF * ( material.diffuseColor * 0.6 + 0.4 ) * ${(opt.rim ?? 1).toFixed(2)};
	// soft key from over the camera's shoulder: reads the folds of a dark garment without flattening it.
	// The small constant is a film-style fill floor, so near-black cloth still shows its shape.
	float fillF = clamp( dot( geometryNormal, normalize( vec3( 0.32, 0.42, 0.85 ) ) ), 0.0, 1.0 );
	reflectedLight.indirectDiffuse += uCharFill * ( material.diffuseColor + 0.03 ) * fillF * fillF * ${(opt.rim ?? 1).toFixed(2)};
	// the instant a blow lands: a cold flash that rides the silhouette, so the hit reads without a full-screen effect
	float flashF = 0.06 + 0.94 * pow( 1.0 - clamp( dot( geometryNormal, geometryViewDir ), 0.0, 1.0 ), 3.0 );
	reflectedLight.indirectDiffuse += uCharFlash * vec3( 1.0, 0.93, 0.86 ) * flashF;`);
  };
  mat.customProgramCacheKey = () => 'char' + (opt.rim ?? 1);
  return mat;
}

/** Additive / unlit effects fade out in fog instead of being tinted. */
export function fogAdditive(mat) {
  mat.defines = mat.defines || {};
  mat.defines.FOG_ADDITIVE = '';
  return mat;
}

// name -> look. `kind` selects the generator (or the Poly Haven set of the same name); tint multiplies albedo.
export const LOOKS = {
  stone_slab: { kind: 'stone', seed: 11, tint: [0.86, 0.86, 0.9], moss: 1.0, puddle: 0.5 },
  stone_block: { kind: 'stone', seed: 23, tint: [0.8, 0.8, 0.84], moss: 0.8 },
  stone_carved: { kind: 'stone', seed: 37, tint: [0.74, 0.75, 0.78], moss: 0.7 },
  plaster: { kind: 'plaster', seed: 41, tint: [0.84, 0.82, 0.78], moss: 0.55 },
  brick: { kind: 'brick', seed: 43, tint: [0.78, 0.74, 0.72], moss: 0.6 },
  wood_red: { kind: 'wood', seed: 47, tint: [0.8, 0.26, 0.2], moss: 0.25 },
  wood_raw: { kind: 'wood', seed: 53, tint: [0.78, 0.72, 0.64], moss: 0.35 },
  wood_under: { kind: 'wood', seed: 59, tint: [0.5, 0.46, 0.42] },
  // lifted so the moon's grazing light makes the tile ridges readable instead of a black silhouette
  roof_tile: { kind: 'tile', seed: 61, tint: [1.45, 1.5, 1.68], moss: 0.5 },
  roof_base: { kind: 'wood', seed: 67, tint: [0.42, 0.4, 0.38] },
  lattice: { special: 'lattice', tint: [1, 1, 1], emissive: [1.0, 0.6, 0.3], emissiveIntensity: 2.4, double: true },
  // The metal set's albedo is ~0.3 and the moon is dim, so the tints are lifted to keep the bronze and iron readable
  // (at the old values the burner and the bell were black silhouettes); partly diffuse so the patina shows in the lightmap.
  bronze: { kind: 'metal', seed: 71, tint: [2.6, 1.8, 1.0], metal: 0.35, moss: 0.3, rough: 0.55, envIntensity: 1.3 },
  iron: { kind: 'metal', seed: 73, tint: [1.25, 1.25, 1.35], metal: 0.55, moss: 0.25 },
  bark: { kind: 'bark', seed: 79, tint: [0.5, 0.47, 0.45], moss: 0.5 },
  cloth_banner: { kind: 'cloth', seed: 83, tint: [0.5, 0.07, 0.05], double: true, sway: true, rough: 1.0 },
  cloth_red: { kind: 'cloth', seed: 89, tint: [0.55, 0.06, 0.05], double: true, sway: true },
  paper_lantern: { special: 'lantern', tint: [0.5, 0.4, 0.3], emissive: [1.0, 0.62, 0.3], emissiveIntensity: 3.0 },
  dirt: { kind: 'dirt', seed: 97, tint: [0.8, 0.76, 0.7], moss: 0.6, puddle: 0.44 },
  charcoal: { kind: 'charcoal', seed: 101, tint: [1, 1, 1] },
  ash: { kind: 'ash', seed: 103, tint: [0.8, 0.8, 0.8] },
  plaque: { special: 'plaque', tint: [1, 1, 1], metal: 0.35, rough: 0.5 },
  stele_face: { special: 'stele', tint: [0.8, 0.8, 0.82], moss: 0.4 },
  glow: { special: 'glow', tint: [0, 0, 0], emissive: [1.0, 0.5, 0.16], emissiveIntensity: 8.0 },
  // low enough that the gradient survives the exposure: a glowing screen with the statue's silhouette, not a flat orange rectangle
  interior_glow: { special: 'glow', tint: [0, 0, 0], emissive: [1.0, 0.6, 0.28], emissiveIntensity: 1.7 },
  ceramic: { kind: 'ceramic', seed: 107, tint: [1, 1, 1] },
  water: { flat: true, tint: [0.02, 0.03, 0.035], rough: 0.04, metal: 0.0 },
  ground_far: { kind: 'dirt', seed: 109, tint: [0.55, 0.55, 0.55], moss: 0.4, puddle: 0.42 },
  // characters
  hero_cloth: { kind: 'cloth', seed: 113, tint: [0.1, 0.105, 0.125], double: true, rough: 0.86, envIntensity: 0.5 },
  hero_leather: { kind: 'leather', seed: 127, tint: [0.3, 0.22, 0.17] },
  hero_sash: { kind: 'cloth', seed: 131, tint: [0.3, 0.026, 0.022], double: true, rough: 0.86, envIntensity: 0.5 },
  hero_steel: { kind: 'metal', seed: 137, tint: [0.75, 0.78, 0.84], metal: 0.95, rough: 0.5 },
  hero_hat: { kind: 'wicker', seed: 139, tint: [0.25, 0.215, 0.17], gen: true, double: true, rough: 0.85, envIntensity: 0.5 },
  hero_straw: { kind: 'straw', seed: 143, tint: [0.6, 0.55, 0.46], gen: true, double: true },
  hero_wrap: { kind: 'cloth', seed: 145, tint: [0.30, 0.27, 0.23], gen: true },
  hero_skin: { kind: 'paper', seed: 149, tint: [0.46, 0.34, 0.28], gen: true, rough: 0.7, envIntensity: 0.4 },
  hero_robe: { kind: 'cloth', seed: 197, tint: [0.04, 0.042, 0.054], double: true, gen: true, rough: 0.9, envIntensity: 0.45 },
  hero_hair: { kind: 'cloth', seed: 191, tint: [0.028, 0.028, 0.036], rough: 0.55, gen: true },
  hero_dark: { kind: 'cloth', seed: 193, tint: [0.02, 0.018, 0.02], rough: 0.6, gen: true },
  hero_gourd: { kind: 'wood', seed: 183, tint: [0.72, 0.46, 0.22], rough: 0.4, gen: true },
  boss_metal: { kind: 'metal', seed: 151, tint: [0.58, 0.58, 0.62], metal: 0.65, double: true, rough: 0.55, envIntensity: 1.5 },
  boss_leather: { kind: 'leather', seed: 157, tint: [0.26, 0.17, 0.13], rough: 0.85, envIntensity: 0.6 },
  boss_cloth: { kind: 'cloth', seed: 163, tint: [0.15, 0.032, 0.025], double: true, rough: 0.9, envIntensity: 0.5 },
  boss_eye: { kind: 'metal', seed: 173, tint: [0.06, 0.02, 0.02], gen: true },
  boss_bead: { kind: 'wood', seed: 167, tint: [0.3, 0.12, 0.08], rough: 0.45 },
};

export class MaterialLib {
  constructor(tex) { this.tex = tex; this.mats = {}; this.envMap = null; }

  /** Load every texture set used by the given material names. */
  async load(names) {
    const jobs = [];
    for (const n of names) {
      const L = LOOKS[n];
      if (!L || !L.kind || this.tex.get(n)) continue;
      jobs.push(this.tex.set(n, L.kind, L.seed, !!L.gen));
    }
    await Promise.all(jobs);
  }

  /** Build a MeshStandardMaterial for a level material name. */
  make(name, opt = {}) {
    const key = name + (opt.lightmap ? '|lm' : '|nolm');
    if (this.mats[key]) return this.mats[key];
    const L = LOOKS[name] || { kind: 'stone', seed: 5, tint: [0.7, 0.7, 0.7] };
    const m = new THREE.MeshStandardMaterial({ name });
    m.color.setRGB(L.tint[0], L.tint[1], L.tint[2]);
    m.envMap = opt.envMap || this.envMap || null;
    m.envMapIntensity = L.envIntensity !== undefined ? L.envIntensity : 1.0;
    m.vertexColors = !!opt.vertexColors;
    if (L.special) {
      const S = this.tex.special[L.special] || {};
      if (S.map) m.map = S.map;
      if (S.normalMap) { m.normalMap = S.normalMap; m.normalScale.set(1, -1); }
      if (S.emissiveMap) { m.emissiveMap = S.emissiveMap; if (L.special === 'lantern') { S.emissiveMap.repeat.set(9.55, 1); } }
      if (L.emissive) { m.emissive.setRGB(L.emissive[0], L.emissive[1], L.emissive[2]); m.emissiveIntensity = L.emissiveIntensity || 1; }
      if (L.metal) m.metalness = L.metal;
      m.roughness = L.rough !== undefined ? L.rough : 0.7;
    } else if (L.flat) {
      m.roughness = L.rough !== undefined ? L.rough : 0.5;
      m.metalness = L.metal || 0;
    } else {
      const set = this.tex.get(name);
      if (set) {
        m.map = set.map; m.normalMap = set.normalMap; m.roughnessMap = set.armMap; m.metalnessMap = set.armMap; m.aoMap = set.armMap;
        m.normalScale.set(1, -1);
        m.roughness = L.rough !== undefined ? L.rough : 1.0;
        m.metalness = L.metal !== undefined ? L.metal : 0.0;
      } else {
        m.roughness = 0.8;
      }
    }
    if (L.double) m.side = THREE.DoubleSide;
    if (opt.lightmap) { m.lightMap = opt.lightmap; m.lightMapIntensity = LM_SCALE * Math.PI; }
    patchStatic(m, { lightmap: !!opt.lightmap, moss: L.moss || 0, puddle: L.puddle || 0, sway: L.sway });
    this.mats[key] = m;
    return m;
  }

  /** Build a character material. */
  char(name, opt = {}) {
    const L = LOOKS[name] || { kind: 'cloth', seed: 5, tint: [0.3, 0.3, 0.3] };
    const m = new THREE.MeshStandardMaterial({ name });
    m.color.setRGB(L.tint[0], L.tint[1], L.tint[2]);
    m.envMap = opt.envMap || this.envMap || null;
    m.envMapIntensity = L.envIntensity !== undefined ? L.envIntensity : 1.0;
    const set = this.tex.get(name);
    if (set) {
      m.map = set.map; m.normalMap = set.normalMap; m.roughnessMap = set.armMap; m.metalnessMap = set.armMap;
      m.normalScale.set(1, -1);
      m.roughness = L.rough !== undefined ? L.rough : 1.0;
      m.metalness = L.metal !== undefined ? L.metal : 0.0;
    } else m.roughness = 0.8;
    if (L.double || opt.side === THREE.DoubleSide) m.side = THREE.DoubleSide;
    if (opt.emissive) { m.emissive.setRGB(opt.emissive[0], opt.emissive[1], opt.emissive[2]); m.emissiveIntensity = opt.emissiveIntensity || 1; }
    patchCharacter(m, { rim: opt.rim ?? 1 });
    return m;
  }
}
