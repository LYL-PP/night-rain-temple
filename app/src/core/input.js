// Keyboard / mouse / gamepad input with per-frame edge detection.

const ACTIONS = {
  light: ['Mouse0', 'KeyJ', 'PadX'],
  heavy: ['KeyK', 'KeyU', 'PadY'],
  guard: ['Mouse2', 'KeyL', 'PadLB'],
  dodge: ['Space', 'PadB', 'PadA'],
  lock: ['KeyQ', 'Mouse1', 'Tab', 'PadR3'],
  execute: ['KeyF', 'KeyE', 'PadRB'],
  weapon1: ['Digit1', 'PadLeft'],
  weapon2: ['Digit2', 'PadDown'],
  weapon3: ['Digit3', 'PadRight'],
  weaponNext: ['KeyC', 'PadLT'],
  heal: ['KeyR', 'KeyH', 'PadUp'],
  shadow: ['KeyV', 'KeyI', 'PadRT'],
  ult: ['KeyO', 'KeyG', 'PadSelect'],
  pause: ['Escape', 'KeyP', 'PadStart'],
  confirm: ['Enter', 'Space', 'Mouse0', 'KeyF', 'PadA'],
};

export class Input {
  constructor(canvas) {
    this.canvas = canvas;
    this.down = new Set();
    this.pressed = new Set();
    this.released = new Set();
    this.mx = 0; this.my = 0;            // accumulated mouse deltas (px)
    this.wheel = 0;
    this.locked = false;
    this.enabled = true;
    this.anyPressed = false;
    this.usingPad = false;
    this.pad = { lx: 0, ly: 0, rx: 0, ry: 0, btn: new Array(17).fill(false), prev: new Array(17).fill(false) };

    const kd = (e) => {
      if (e.repeat) return;
      this.down.add(e.code); this.pressed.add(e.code); this.anyPressed = true;
      if (['Space', 'Tab', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault();
    };
    const ku = (e) => { this.down.delete(e.code); this.released.add(e.code); };
    window.addEventListener('keydown', kd);
    window.addEventListener('keyup', ku);
    window.addEventListener('blur', () => { this.down.clear(); });
    canvas.addEventListener('mousedown', (e) => {
      this.down.add('Mouse' + e.button); this.pressed.add('Mouse' + e.button); this.anyPressed = true;
      e.preventDefault();
    });
    window.addEventListener('mouseup', (e) => { this.down.delete('Mouse' + e.button); this.released.add('Mouse' + e.button); });
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    window.addEventListener('mousemove', (e) => {
      if (this.locked || this.down.has('Mouse0') || this.down.has('Mouse2')) { this.mx += e.movementX || 0; this.my += e.movementY || 0; }
    });
    window.addEventListener('wheel', (e) => { this.wheel += Math.sign(e.deltaY); }, { passive: true });
    document.addEventListener('pointerlockchange', () => { this.locked = document.pointerLockElement === canvas; });
  }

  requestLock() {
    try { const p = this.canvas.requestPointerLock && this.canvas.requestPointerLock(); if (p && p.catch) p.catch(() => {}); } catch (e) { /* ignore */ }
  }
  exitLock() { try { if (document.pointerLockElement) document.exitPointerLock(); } catch (e) { /* ignore */ } }

  pollPad() {
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    const p = pads && Array.from(pads).find((g) => g && g.connected && g.mapping === 'standard');
    const pad = this.pad;
    pad.prev = pad.btn;
    if (!p) { pad.lx = pad.ly = pad.rx = pad.ry = 0; pad.btn.fill(false); return; }
    const dz = (v) => (Math.abs(v) < 0.16 ? 0 : (v - Math.sign(v) * 0.16) / 0.84);
    pad.lx = dz(p.axes[0]); pad.ly = dz(p.axes[1]); pad.rx = dz(p.axes[2]); pad.ry = dz(p.axes[3]);
    for (let i = 0; i < 17; i++) pad.btn[i] = !!(p.buttons[i] && (p.buttons[i].pressed || p.buttons[i].value > 0.5));
    if (pad.lx || pad.ly || pad.rx || pad.ry || pad.btn.some(Boolean)) this.usingPad = true;
    // map buttons to virtual codes (standard mapping)
    const map = { 0: 'PadA', 1: 'PadB', 2: 'PadX', 3: 'PadY', 4: 'PadLB', 5: 'PadRB', 6: 'PadLT', 7: 'PadRT', 8: 'PadSelect', 9: 'PadStart', 11: 'PadR3',
      12: 'PadUp', 13: 'PadDown', 14: 'PadLeft', 15: 'PadRight' };
    for (const [i, code] of Object.entries(map)) {
      if (pad.btn[i] && !pad.prev[i]) { this.down.add(code); this.pressed.add(code); this.anyPressed = true; }
      if (!pad.btn[i] && pad.prev[i]) { this.down.delete(code); this.released.add(code); }
    }
  }

  isDown(action) {
    const codes = ACTIONS[action];
    if (!codes) return false;
    for (const c of codes) if (this.down.has(c)) return true;
    return false;
  }
  wasPressed(action) {
    const codes = ACTIONS[action];
    if (!codes) return false;
    for (const c of codes) if (this.pressed.has(c)) return true;
    return false;
  }
  wasReleased(action) {
    const codes = ACTIONS[action];
    if (!codes) return false;
    for (const c of codes) if (this.released.has(c)) return true;
    return false;
  }
  consume(action) { const v = this.wasPressed(action); if (v) for (const c of ACTIONS[action]) this.pressed.delete(c); return v; }

  /** Movement vector in screen space: x = right, y = forward. Length <= 1. */
  moveAxis() {
    let x = 0, y = 0;
    if (this.down.has('KeyD') || this.down.has('ArrowRight')) x += 1;
    if (this.down.has('KeyA') || this.down.has('ArrowLeft')) x -= 1;
    if (this.down.has('KeyW') || this.down.has('ArrowUp')) y += 1;
    if (this.down.has('KeyS') || this.down.has('ArrowDown')) y -= 1;
    x += this.pad.lx; y -= this.pad.ly;
    const l = Math.hypot(x, y);
    if (l > 1) { x /= l; y /= l; }
    return { x, y };
  }
  /** Look delta in radians-ish units (already scaled by sensitivity). */
  lookDelta(sens = 0.0022) {
    return { x: this.mx * sens + this.pad.rx * 0.045, y: this.my * sens + this.pad.ry * 0.035 };
  }
  /** For the UI: pad button A / any key edge, cleared with endFrame. */
  takeAny() { const v = this.anyPressed; this.anyPressed = false; return v; }
  /** Mouse wheel steps since the last call (-1 up, +1 down). */
  takeWheel() { const w = this.wheel; this.wheel = 0; return w; }

  endFrame() {
    this.pressed.clear(); this.released.clear();
    this.mx = 0; this.my = 0; this.wheel = 0;
    this.anyPressed = false;      // a press only counts for the frame it lands in (no stale "any key")
  }
}
