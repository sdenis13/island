// Keyboard + mouse input with pointer lock. `pressed` is true only on the frame a key went down.
export class Input {
  constructor(canvas) {
    this.canvas = canvas;
    this.down = new Set();
    this.pressedSet = new Set();
    this.mouseDX = 0; this.mouseDY = 0;
    this.mouseDown = [false, false, false];
    this.mousePressed = [false, false, false];
    this.wheel = 0;
    this.locked = false;
    this.enabled = true;
    this.sensitivity = 0.0022;
    this.invertY = false;

    addEventListener('keydown', (e) => {
      if (!this.enabled || e.target.tagName === 'INPUT') return;
      if (!this.down.has(e.code)) this.pressedSet.add(e.code);
      this.down.add(e.code);
      if (['Space', 'Tab'].includes(e.code)) e.preventDefault();
    });
    addEventListener('keyup', (e) => this.down.delete(e.code));
    addEventListener('blur', () => { this.down.clear(); this.mouseDown = [false, false, false]; });
    canvas.addEventListener('mousedown', (e) => {
      if (!this.enabled) return;
      if (e.button === 1) e.preventDefault();
      if (!this.locked) { this.requestLock(); return; }
      this.mouseDown[e.button] = true; this.mousePressed[e.button] = true;
    });
    addEventListener('mouseup', (e) => { this.mouseDown[e.button] = false; });
    addEventListener('mousemove', (e) => {
      if (!this.locked) return;
      this.mouseDX += e.movementX; this.mouseDY += e.movementY;
    });
    addEventListener('wheel', (e) => { if (this.locked) this.wheel += Math.sign(e.deltaY); }, { passive: true });
    document.addEventListener('pointerlockchange', () => {
      this.locked = document.pointerLockElement === canvas;
      if (!this.locked) this.mouseDown = [false, false, false];
      this.onLockChange?.(this.locked);
    });
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  }
  requestLock() {
    try { const p = this.canvas.requestPointerLock(); if (p?.catch) p.catch(() => {}); } catch { /* ignore */ }
  }
  isDown(code) { return this.enabled && this.down.has(code); }
  pressed(code) { return this.enabled && this.pressedSet.has(code); }
  endFrame() {
    this.pressedSet.clear();
    this.mousePressed = [false, false, false];
    this.mouseDX = 0; this.mouseDY = 0; this.wheel = 0;
  }
}
