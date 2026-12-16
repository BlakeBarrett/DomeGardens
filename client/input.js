// Keyboard (WASD/arrows) + touch virtual joystick. Produces a direction
// vector in camera space; main.js forwards it to the server at ~10 Hz.

export class Input {
  constructor(canvas) {
    this.dir = { x: 0, z: 0 }; // world-space desired direction (camera-relative set by caller)
    this.keys = new Set();
    this.joystick = null; // { baseEl, knobEl, id, cx, cy }
    this.onTap = null; // (clientX, clientY) => void — set by main.js
    this.tapMoved = false;

    window.addEventListener('keydown', (e) => {
      if (e.target instanceof HTMLInputElement) return;
      this.keys.add(e.code);
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    window.addEventListener('blur', () => this.keys.clear());

    canvas.addEventListener('pointerdown', (e) => this.pointerDown(e));
    canvas.addEventListener('pointermove', (e) => this.pointerMove(e));
    canvas.addEventListener('pointerup', (e) => this.pointerUp(e));
    canvas.addEventListener('pointercancel', () => (this.joystick = null));
  }

  pointerDown(e) {
    this.tapMoved = false;
    // Left half of screen = joystick zone on touch; anywhere = tap candidate.
    if (e.pointerType === 'touch') {
      this.joystick = { id: e.pointerId, cx: e.clientX, cy: e.clientY };
      this.showStick(e.clientX, e.clientY);
    }
  }

  pointerMove(e) {
    if (this.joystick && e.pointerId === this.joystick.id) {
      const dx = e.clientX - this.joystick.cx;
      const dy = e.clientY - this.joystick.cy;
      const dist = Math.hypot(dx, dy);
      if (dist > 10) this.tapMoved = true;
      this.moveStick(dx, dy, dist);
    }
  }

  pointerUp(e) {
    if (this.joystick && e.pointerId === this.joystick.id) {
      this.hideStick();
      this.joystick = null;
    }
    if (!this.tapMoved && this.onTap) this.onTap(e.clientX, e.clientY);
  }

  showStick(x, y) {
    let el = document.getElementById('joystick');
    if (!el) {
      el = document.createElement('div');
      el.id = 'joystick';
      el.style.cssText =
        'position:fixed;width:110px;height:110px;border-radius:50%;background:rgba(255,248,236,0.35);border:2px solid rgba(42,157,143,0.5);pointer-events:none;z-index:15;';
      const knob = document.createElement('div');
      knob.id = 'joystick-knob';
      knob.style.cssText =
        'position:absolute;left:50%;top:50%;width:44px;height:44px;margin:-22px;border-radius:50%;background:rgba(233,196,106,0.9);';
      el.appendChild(knob);
      document.body.appendChild(el);
    }
    el.style.left = `${x - 55}px`;
    el.style.top = `${y - 55}px`;
  }

  moveStick(dx, dy, dist) {
    const knob = document.getElementById('joystick-knob');
    const clamp = Math.min(dist, 40);
    const nx = (dx / dist) * clamp;
    const ny = (dy / dist) * clamp;
    if (knob) knob.style.transform = `translate(${nx}px, ${ny}px)`;
    this.joyVec = {
      x: dx / Math.max(dist, 1),
      y: dy / Math.max(dist, 1),
      mag: Math.min(1, dist / 40),
    };
  }

  hideStick() {
    document.getElementById('joystick')?.remove();
    this.joyVec = null;
  }

  /** Camera-relative direction from keys + joystick. Forward = -z screen. */
  getDirection() {
    let x = 0;
    let z = 0;
    if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) z -= 1;
    if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) z += 1;
    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) x -= 1;
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) x += 1;
    if (this.joyVec) {
      x += this.joyVec.x * this.joyVec.mag;
      z += this.joyVec.y * this.joyVec.mag;
    }
    const mag = Math.hypot(x, z);
    if (mag > 1) {
      x /= mag;
      z /= mag;
    }
    return { x, z };
  }
}
