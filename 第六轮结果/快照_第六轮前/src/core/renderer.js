// WebGL renderer + HDR post chain (bloom, moon shafts, ACES tonemap, grade, vignette, grain, FXAA).
import * as THREE from 'three';

const VS = /* glsl */`
varying vec2 vUv;
void main() { vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

const FS_DOWN = /* glsl */`
uniform sampler2D tSrc; uniform vec2 uTexel; uniform float uFirst; uniform float uThreshold; uniform float uKnee;
varying vec2 vUv;
vec3 s(vec2 o) { return texture2D(tSrc, vUv + o * uTexel).rgb; }
float luma(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
void main() {
  vec3 a = s(vec2(-2.0, 2.0)), b = s(vec2(0.0, 2.0)), c = s(vec2(2.0, 2.0));
  vec3 d = s(vec2(-2.0, 0.0)), e = s(vec2(0.0, 0.0)), f = s(vec2(2.0, 0.0));
  vec3 g = s(vec2(-2.0, -2.0)), h = s(vec2(0.0, -2.0)), i = s(vec2(2.0, -2.0));
  vec3 j = s(vec2(-1.0, 1.0)), k = s(vec2(1.0, 1.0)), l = s(vec2(-1.0, -1.0)), m = s(vec2(1.0, -1.0));
  vec3 col;
  if (uFirst > 0.5) {
    vec3 g0 = (a + b + d + e) * 0.25, g1 = (b + c + e + f) * 0.25, g2 = (d + e + g + h) * 0.25, g3 = (e + f + h + i) * 0.25, g4 = (j + k + l + m) * 0.25;
    float w0 = 0.125 / (1.0 + luma(g0)), w1 = 0.125 / (1.0 + luma(g1)), w2 = 0.125 / (1.0 + luma(g2)), w3 = 0.125 / (1.0 + luma(g3)), w4 = 0.5 / (1.0 + luma(g4));
    col = (g0 * w0 + g1 * w1 + g2 * w2 + g3 * w3 + g4 * w4) / (w0 + w1 + w2 + w3 + w4);
    float br = max(col.r, max(col.g, col.b));
    float soft = clamp(br - uThreshold + uKnee, 0.0, 2.0 * uKnee);
    soft = soft * soft / (4.0 * uKnee + 1e-4);
    col *= max(soft, br - uThreshold) / max(br, 1e-4);
    col = min(col, vec3(48.0));
  } else {
    col = e * 0.125 + (a + c + g + i) * 0.03125 + (b + d + f + h) * 0.0625 + (j + k + l + m) * 0.125;
  }
  gl_FragColor = vec4(max(col, vec3(0.0)), 1.0);
}`;

const FS_UP = /* glsl */`
uniform sampler2D tSrc; uniform vec2 uTexel; uniform float uRadius;
varying vec2 vUv;
vec3 s(vec2 o) { return texture2D(tSrc, vUv + o * uTexel).rgb; }
void main() {
  vec2 d = uTexel * uRadius;
  vec3 c = s(vec2(-d.x, d.y)) + s(vec2(0.0, d.y)) * 2.0 + s(vec2(d.x, d.y))
         + s(vec2(-d.x, 0.0)) * 2.0 + s(vec2(0.0, 0.0)) * 4.0 + s(vec2(d.x, 0.0)) * 2.0
         + s(vec2(-d.x, -d.y)) + s(vec2(0.0, -d.y)) * 2.0 + s(vec2(d.x, -d.y));
  gl_FragColor = vec4(c / 16.0, 1.0);
}`;

const FS_COMPOSITE = /* glsl */`
uniform sampler2D tScene; uniform sampler2D tBloom;
uniform vec2 uRes; uniform float uTime;
uniform float uExposure, uBloom, uVignette, uGrain, uCA, uSat, uContrast, uFade, uRays, uHurt;
uniform vec3 uLift, uGain, uFlash; uniform vec2 uMoonUv;
varying vec2 vUv;
vec3 RRTAndODTFit(vec3 v) { vec3 a = v * (v + 0.0245786) - 0.000090537; vec3 b = v * (0.983729 * v + 0.4329510) + 0.238081; return a / b; }
vec3 aces(vec3 c) {
  const mat3 I = mat3(0.59719, 0.07600, 0.02840, 0.35458, 0.90834, 0.13383, 0.04823, 0.01566, 0.83777);
  const mat3 O = mat3(1.60475, -0.10208, -0.00327, -0.53108, 1.10813, -0.07276, -0.07367, -0.00605, 1.07602);
  return clamp(O * RRTAndODTFit(I * c), 0.0, 1.0);
}
vec3 toSRGB(vec3 c) { return mix(c * 12.92, 1.055 * pow(max(c, vec3(0.0)), vec3(1.0 / 2.4)) - 0.055, step(vec3(0.0031308), c)); }
float hash(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
void main() {
  vec2 c = vUv - 0.5;
  float r2 = dot(c, c);
  vec2 off = c * r2 * uCA;
  vec3 col = vec3(texture2D(tScene, vUv + off).r, texture2D(tScene, vUv).g, texture2D(tScene, vUv - off).b);
  vec3 bloom = texture2D(tBloom, vUv).rgb;
  col += bloom * uBloom;
  if (uRays > 0.001) {
    vec2 dir = uMoonUv - vUv;
    float len = length(dir);
    vec2 stp = dir / 18.0 * 0.92;
    vec2 p = vUv; vec3 acc = vec3(0.0); float w = 1.0, ws = 0.0;
    for (int i = 0; i < 18; i++) {
      p += stp;
      float near = smoothstep(0.55, 0.0, distance(p, uMoonUv));
      acc += texture2D(tBloom, p).rgb * w * near; ws += w; w *= 0.93;
    }
    col += acc / ws * uRays * smoothstep(1.5, 0.15, len);
  }
  col += uFlash;
  col = aces(col * uExposure);
  float l = dot(col, vec3(0.2126, 0.7152, 0.0722));
  col = mix(vec3(l), col, uSat);
  col = pow(max(col, vec3(0.0)), vec3(uContrast));
  col += uLift * (1.0 - l) * (1.0 - l);
  col *= mix(vec3(1.0), uGain, smoothstep(0.25, 1.0, l));
  float asp = uRes.x / uRes.y;
  float vg = smoothstep(0.95, 0.25, length(c * vec2(asp * 0.82, 1.0)));
  col *= mix(1.0, vg, uVignette);
  // taking a hit tints the frame edges only: the fight in the middle has to stay readable
  col = mix(col, vec3(0.42, 0.02, 0.01) * (0.4 + l), uHurt * 0.32 * smoothstep(0.66, 1.18, length(c * vec2(asp * 0.8, 1.0))));
  col *= 1.0 - uFade;
  col = toSRGB(clamp(col, 0.0, 1.0));
  float g = hash(gl_FragCoord.xy + fract(uTime) * 311.7) - 0.5;
  col += g * uGrain * (1.0 - 0.6 * l);
  gl_FragColor = vec4(col, 1.0);
}`;

const FS_FXAA = /* glsl */`
uniform sampler2D tSrc; uniform vec2 uTexel; uniform float uSharp;
varying vec2 vUv;
void main() {
  vec3 rgbNW = texture2D(tSrc, vUv + vec2(-1.0, -1.0) * uTexel).rgb;
  vec3 rgbNE = texture2D(tSrc, vUv + vec2(1.0, -1.0) * uTexel).rgb;
  vec3 rgbSW = texture2D(tSrc, vUv + vec2(-1.0, 1.0) * uTexel).rgb;
  vec3 rgbSE = texture2D(tSrc, vUv + vec2(1.0, 1.0) * uTexel).rgb;
  vec3 rgbM = texture2D(tSrc, vUv).rgb;
  const vec3 L = vec3(0.299, 0.587, 0.114);
  float lNW = dot(rgbNW, L), lNE = dot(rgbNE, L), lSW = dot(rgbSW, L), lSE = dot(rgbSE, L), lM = dot(rgbM, L);
  float lMin = min(lM, min(min(lNW, lNE), min(lSW, lSE)));
  float lMax = max(lM, max(max(lNW, lNE), max(lSW, lSE)));
  vec2 dir = vec2(-((lNW + lNE) - (lSW + lSE)), (lNW + lSW) - (lNE + lSE));
  float dirReduce = max((lNW + lNE + lSW + lSE) * 0.03125, 0.0078125);
  float rcp = 1.0 / (min(abs(dir.x), abs(dir.y)) + dirReduce);
  dir = clamp(dir * rcp, vec2(-8.0), vec2(8.0)) * uTexel;
  vec3 A = 0.5 * (texture2D(tSrc, vUv + dir * (1.0 / 3.0 - 0.5)).rgb + texture2D(tSrc, vUv + dir * (2.0 / 3.0 - 0.5)).rgb);
  vec3 B = A * 0.5 + 0.25 * (texture2D(tSrc, vUv - dir * 0.5).rgb + texture2D(tSrc, vUv + dir * 0.5).rgb);
  float lB = dot(B, L);
  vec3 res = (lB < lMin || lB > lMax) ? A : B;
  // mild contrast-adaptive sharpen on flat areas only (edges were just blended by FXAA)
  vec3 blur = (rgbNW + rgbNE + rgbSW + rgbSE) * 0.25;
  res += (res - blur) * uSharp * (1.0 - smoothstep(0.06, 0.3, lMax - lMin));
  gl_FragColor = vec4(clamp(res, 0.0, 1.0), 1.0);
}`;

function mat(frag, uniforms, extra) {
  return new THREE.ShaderMaterial({ vertexShader: VS, fragmentShader: frag, uniforms, depthTest: false, depthWrite: false, ...extra });
}

export class Renderer {
  constructor(canvas, opts = {}) {
    const r = this.r = new THREE.WebGLRenderer({
      canvas, antialias: false, alpha: false, depth: false, stencil: false, powerPreference: 'high-performance',
      preserveDrawingBuffer: !!opts.preserveDrawingBuffer,        // frame-stepped capture (?manual=1) screenshots between frames
    });
    r.setPixelRatio(1);
    r.outputColorSpace = THREE.SRGBColorSpace;
    r.toneMapping = THREE.NoToneMapping;
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFSoftShadowMap;
    r.autoClear = false;
    r.info.autoReset = false;
    this.canvas = canvas;
    this.maxDpr = opts.maxDpr || 1.0;
    this.scale = opts.scale || 0.8;
    this.autoScale = opts.autoScale !== false;
    this.minScale = 0.5;
    this.maxScale = opts.maxScale || 1.0;
    this.W = 0; this.H = 0;
    this.hdr = r.capabilities.isWebGL2 && (r.extensions.has('EXT_color_buffer_float') || r.extensions.has('EXT_color_buffer_half_float'));
    this.targets = [];
    this.mips = [];
    this.frame = 0;
    this.acc = 0; this.accN = 0; this.lastScaleChange = 0;

    const tri = new THREE.BufferGeometry();
    tri.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
    this.quad = new THREE.Mesh(tri, null);
    this.quad.frustumCulled = false;
    this.qscene = new THREE.Scene();
    this.qscene.add(this.quad);
    this.qcam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

    this.mDown = mat(FS_DOWN, { tSrc: { value: null }, uTexel: { value: new THREE.Vector2() }, uFirst: { value: 0 }, uThreshold: { value: 1.0 }, uKnee: { value: 0.6 } });
    this.mUp = mat(FS_UP, { tSrc: { value: null }, uTexel: { value: new THREE.Vector2() }, uRadius: { value: 1.0 } }, { blending: THREE.AdditiveBlending, transparent: true });
    this.u = {
      tScene: { value: null }, tBloom: { value: null }, uRes: { value: new THREE.Vector2(1, 1) }, uTime: { value: 0 },
      uExposure: { value: 4.5 }, uBloom: { value: 0.55 }, uVignette: { value: 0.85 }, uGrain: { value: 0.045 }, uCA: { value: 0.0022 },
      uSat: { value: 0.92 }, uContrast: { value: 1.06 }, uFade: { value: 0 }, uRays: { value: 0 }, uHurt: { value: 0 },
      uLift: { value: new THREE.Vector3(0.0, 0.006, 0.014) }, uGain: { value: new THREE.Vector3(1.04, 1.0, 0.94) },
      uFlash: { value: new THREE.Vector3() }, uMoonUv: { value: new THREE.Vector2(0.5, 0.5) },
    };
    this.mComp = mat(FS_COMPOSITE, this.u);
    this.mFxaa = mat(FS_FXAA, { tSrc: { value: null }, uTexel: { value: new THREE.Vector2() }, uSharp: { value: 0.45 } });
    this.resize();
  }

  setScale(s) { s = Math.min(this.maxScale, Math.max(this.minScale, s)); if (Math.abs(s - this.scale) > 1e-3) { this.scale = s; this.resize(); } }

  resize() {
    const w = window.innerWidth || 1280, h = window.innerHeight || 720;
    const dpr = Math.min(window.devicePixelRatio || 1, this.maxDpr);
    const W = Math.max(320, Math.round(w * dpr * this.scale)), H = Math.max(180, Math.round(h * dpr * this.scale));
    if (W === this.W && H === this.H) return;
    this.W = W; this.H = H;
    this.r.setSize(W, H, false);
    for (const t of this.targets) t.dispose();
    this.targets = []; this.mips = [];
    const type = this.hdr ? THREE.HalfFloatType : THREE.UnsignedByteType;
    const mk = (w2, h2, depth, ty = type) => {
      const t = new THREE.WebGLRenderTarget(w2, h2, { type: ty, format: THREE.RGBAFormat, depthBuffer: depth, stencilBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: false });
      this.targets.push(t);
      return t;
    };
    this.rtScene = mk(W, H, true);
    this.rtLDR = mk(W, H, false, THREE.UnsignedByteType);
    let mw = W, mh = H;
    for (let i = 0; i < 6; i++) {
      mw = Math.max(2, mw >> 1); mh = Math.max(2, mh >> 1);
      this.mips.push(mk(mw, mh, false));
      if (mw <= 16 || mh <= 16) break;
    }
    this.u.uRes.value.set(W, H);
  }

  blit(material, target) {
    this.quad.material = material;
    this.r.setRenderTarget(target);
    this.r.render(this.qscene, this.qcam);
  }

  /** Render the scene through the post chain. */
  render(scene, camera, time, dt) {
    const r = this.r;
    r.info.reset();
    r.setRenderTarget(this.rtScene);
    r.setClearColor(0x000000, 1);
    r.clear(true, true, false);
    r.render(scene, camera);

    // bloom: threshold + downsample chain
    let src = this.rtScene;
    for (let i = 0; i < this.mips.length; i++) {
      const u = this.mDown.uniforms;
      u.tSrc.value = src.texture; u.uTexel.value.set(1 / src.width, 1 / src.height); u.uFirst.value = i === 0 ? 1 : 0;
      this.blit(this.mDown, this.mips[i]);
      src = this.mips[i];
    }
    // upsample, accumulating into the larger mip
    for (let i = this.mips.length - 2; i >= 0; i--) {
      const s = this.mips[i + 1];
      this.mUp.uniforms.tSrc.value = s.texture; this.mUp.uniforms.uTexel.value.set(1 / s.width, 1 / s.height);
      this.blit(this.mUp, this.mips[i]);
    }
    this.u.tScene.value = this.rtScene.texture;
    this.u.tBloom.value = this.mips[0].texture;
    this.u.uTime.value = time;
    this.blit(this.mComp, this.rtLDR);
    this.mFxaa.uniforms.tSrc.value = this.rtLDR.texture; this.mFxaa.uniforms.uTexel.value.set(1 / this.W, 1 / this.H);
    this.blit(this.mFxaa, null);

    // adaptive resolution
    this.frame++;
    if (this.autoScale && dt > 0) {
      this.acc += dt; this.accN++;
      if (this.accN >= 45) {
        const ms = (this.acc / this.accN) * 1000;
        this.avgMs = ms;
        if (ms > 30 && this.scale > this.minScale) this.setScale(this.scale - 0.1);
        else if (ms < 15 && this.scale < this.maxScale) this.setScale(this.scale + 0.05);
        this.acc = 0; this.accN = 0;
      }
    }
  }

  info() {
    const i = this.r.info.render;
    return { calls: i.calls, tris: i.triangles, w: this.W, h: this.H, scale: +this.scale.toFixed(2), ms: this.avgMs ? +this.avgMs.toFixed(1) : null };
  }
}
