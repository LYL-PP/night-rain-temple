// Asset loading with progress tracking and graceful failure (the game still runs when an optional file is missing).
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

export class Assets {
  constructor() {
    this.gltf = new GLTFLoader();
    this.tex = new THREE.TextureLoader();
    this.total = 0; this.done = 0; this.failed = [];
    this.onProgress = null;
    this.maxAniso = 4;
  }
  _track(p, label) {
    this.total++;
    const fin = (v) => { this.done++; if (this.onProgress) this.onProgress(this.done / Math.max(1, this.total), label); return v; };
    return p.then(fin, (e) => { this.failed.push(label); fin(null); return null; });
  }
  /** Retry transient network/gateway errors (e.g. a 502 while many assets load at once). */
  async _retry(fn, tries = 3) {
    let last;
    for (let i = 0; i < tries; i++) {
      try { return await fn(); }
      catch (e) { last = e; if (i < tries - 1) await new Promise((r) => setTimeout(r, 250 * (i + 1))); }
    }
    throw last;
  }
  json(path) {
    return this._track(this._retry(() => fetch(path).then((r) => { if (!r.ok) throw new Error(r.status + ' ' + path); return r.json(); })), path);
  }
  glb(path) {
    return this._track(this._retry(() => new Promise((res, rej) => this.gltf.load(path, res, undefined, rej))), path);
  }
  /** Returns a THREE.Texture or null. `srgb` marks colour data; textures follow the glTF convention (flipY = false). */
  texture(path, srgb = false, repeat = true) {
    return this._track(this._retry(() => new Promise((res, rej) => {
      this.tex.load(path, (t) => {
        t.flipY = false;
        t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
        t.wrapS = t.wrapT = repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
        t.anisotropy = this.maxAniso;
        t.needsUpdate = true;
        res(t);
      }, undefined, () => rej(new Error('texture ' + path)));
    })), path);
  }
}
