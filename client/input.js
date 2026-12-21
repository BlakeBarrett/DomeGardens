// Keyboard (WASD/arrows) + touch virtual joystick + camera orbit/zoom.
// Movement is a direction vector; main.js forwards it to the server at ~10 Hz.
//
// Pointer zones (touch): left ~35% of the screen drives the joystick;
// elsewhere drives the camera. Pinch zooms. Mouse: drag orbits, wheel zooms,
// a click without dragging is a tap.

const JOYSTICK_ZONE = 0.35; // fraction of screen width
const ORBIT_SPEED = 0.006; // radians per pixel
const PITCH_SPEED = 0.004;
const MIN_PITCH = 0.25; // don't go under the ground
const MAX_PITCH = 1.35;
const MIN_DIST = 7;
const MAX_DIST = 34;
// The default "1/4 view": low and a touch further out than the old 3/4.
const DEFAULT_PITCH = 0.42;
const DEFAULT_DIST = 20;

export class Input {
  constructor(canvas) {
    this.keys = new Set();
    this.joystick = null; // { id, cx, cy }
    this.joyVec = null;
    this.orbit = null; // { id, lastX, lastY }
    this.pinch = null; // { idA, idB, lastDist }
    this.pointers = new Map(); // id -> {x, y}
    this.tapMoved = false;

    // Camera state lives here; main.js reads it every frame.
    // Default is the low "1/4 view": near-horizontal, a little further out
    // than the old top-down 3/4 — the neighborhood reads like a diorama.
    this.camera = {
      yaw: 0, // 0 = behind the player, looking toward -z... see main.js
      pitch: DEFAULT_PITCH,
      dist: DEFAULT_DIST,
    };
    // Eased targets, set by recenter() or by dragging.
    this.target = { ...this.camera };

    this.onTap = null; // (clientX, clientY) => void — set by main.js
    this.onInteractHint = null; // reserved

    // Persistent walk pad (hidden by CSS until the game starts, and only on
    // touch devices — desktop uses WASD/arrows).
    this.ensurePad();

    window.addEventListener('keydown', (e) => {
      if (e.target instanceof HTMLInputElement) return;
      this.keys.add(e.code);
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    window.addEventListener('blur', () => this.keys.clear());

    canvas.addEventListener('pointerdown', (e) => this.pointerDown(e));
    canvas.addEventListener('pointermove', (e) => this.pointerMove(e));
    canvas.addEventListener('pointerup', (e) => this.pointerUp(e));
    canvas.addEventListener('pointercancel', (e) => this.pointerCancel(e));
    canvas.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        this.zoomBy(Math.exp(e.deltaY * 0.001));
      },
      { passive: false }
    );
  }

  pointerDown(e) {
    this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    this.tapMoved = false;

    if (this.pointers.size === 2) {
      // Pinch begins: cancel any single-pointer gesture.
      const [a, b] = [...this.pointers.values()];
      this.pinch = {
        idA: [...this.pointers.keys()][0],
        idB: [...this.pointers.keys()][1],
        lastDist: Math.hypot(a.x - b.x, a.y - b.y),
      };
      if (this.joystick) {
        this.hideStick();
        this.joystick = null;
      }
      this.orbit = null;
      return;
    }

    const isTouch = e.pointerType === 'touch';
    const inJoystickZone = isTouch && e.clientX < window.innerWidth * JOYSTICK_ZONE;
    if (inJoystickZone && !this.joystick) {
      this.joystick = { id: e.pointerId, cx: e.clientX, cy: e.clientY };
      this.showStick(e.clientX, e.clientY);
    } else {
      this.orbit = { id: e.pointerId, lastX: e.clientX, lastY: e.clientY };
    }
  }

  pointerMove(e) {
    if (!this.pointers.has(e.pointerId)) return;
    this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (this.pinch && this.pointers.size >= 2) {
      const a = this.pointers.get(this.pinch.idA);
      const b = this.pointers.get(this.pinch.idB);
      if (a && b) {
        const dist = Math.hypot(a.x - b.x, a.y - b.y);
        if (this.pinch.lastDist > 0) {
          this.zoomBy(this.pinch.lastDist / Math.max(1, dist));
        }
        this.pinch.lastDist = dist;
        this.tapMoved = true;
      }
      return;
    }

    if (this.joystick && e.pointerId === this.joystick.id) {
      const dx = e.clientX - this.joystick.cx;
      const dy = e.clientY - this.joystick.cy;
      const dist = Math.hypot(dx, dy);
      if (dist > 10) this.tapMoved = true;
      this.moveStick(dx, dy, dist);
      return;
    }

    if (this.orbit && e.pointerId === this.orbit.id) {
      const dx = e.clientX - this.orbit.lastX;
      const dy = e.clientY - this.orbit.lastY;
      this.orbit.lastX = e.clientX;
      this.orbit.lastY = e.clientY;
      if (Math.abs(dx) + Math.abs(dy) > 2) this.tapMoved = true;
      this.target.yaw -= dx * ORBIT_SPEED;
      this.target.pitch = clamp(this.target.pitch + dy * PITCH_SPEED, MIN_PITCH, MAX_PITCH);
    }
  }

  pointerUp(e) {
    this.pointers.delete(e.pointerId);
    if (this.pinch && (e.pointerId === this.pinch.idA || e.pointerId === this.pinch.idB)) {
      this.pinch = null;
    }
    if (this.joystick && e.pointerId === this.joystick.id) {
      this.hideStick();
      this.joystick = null;
    }
    if (this.orbit && e.pointerId === this.orbit.id) {
      this.orbit = null;
    }
    if (!this.tapMoved && this.onTap) this.onTap(e.clientX, e.clientY);
  }

  pointerCancel(e) {
    this.pointers.delete(e.pointerId);
    this.pinch = null;
    this.orbit = null;
    if (this.joystick) {
      this.hideStick();
      this.joystick = null;
    }
  }

  zoomBy(factor) {
    this.target.dist = clamp(this.target.dist * factor, MIN_DIST, MAX_DIST);
  }

  /** Ease the camera back to the default view (shortest yaw arc). */
  recenter() {
    const turns = Math.round(this.target.yaw / (Math.PI * 2));
    this.target.yaw = turns * Math.PI * 2; // nearest full turn to "behind"
    this.target.pitch = DEFAULT_PITCH;
    this.target.dist = DEFAULT_DIST;
  }

  /** Called each frame by main.js: ease camera toward targets. */
  updateCamera(dt) {
    const k = Math.min(1, dt * 8);
    this.camera.yaw += (this.target.yaw - this.camera.yaw) * k;
    this.camera.pitch += (this.target.pitch - this.camera.pitch) * k;
    this.camera.dist += (this.target.dist - this.camera.dist) * k;
  }

  // The walk pad is a *persistent* on-screen control (visible before any
  // touch), so movement is discoverable. Touching the left zone grabs it —
  // it snaps to the finger; on release it eases back to its home corner.
  ensurePad() {
    if (document.getElementById('walkpad')) return;
    const el = document.createElement('div');
    el.id = 'walkpad';
    el.innerHTML = '<div id="walkpad-knob"></div><span id="walkpad-label">🚶 walk</span>';
    document.body.appendChild(el);
  }

  showStick(x, y) {
    this.ensurePad();
    const el = document.getElementById('walkpad');
    el.classList.add('active');
    el.style.left = `${x - 55}px`;
    el.style.top = `${y - 55}px`;
    el.style.bottom = 'auto';
  }

  moveStick(dx, dy, dist) {
    const knob = document.getElementById('walkpad-knob');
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
    const el = document.getElementById('walkpad');
    if (el) {
      el.classList.remove('active');
      el.style.left = '';
      el.style.top = '';
      el.style.bottom = '';
      const knob = document.getElementById('walkpad-knob');
      if (knob) knob.style.transform = 'translate(0px, 0px)';
    }
    this.joyVec = null;
  }

  /**
   * Movement direction from keys + joystick, in *screen* space, rotated into
   * world space by the camera yaw so "up" always means "up on screen".
   * Screen: +x right, +z toward the camera (down-screen).
   */
  getDirection() {
    let sx = 0;
    let sz = 0;
    if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) sz -= 1;
    if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) sz += 1;
    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) sx -= 1;
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) sx += 1;
    if (this.joyVec) {
      sx += this.joyVec.x * this.joyVec.mag;
      sz += this.joyVec.y * this.joyVec.mag;
    }
    const mag = Math.hypot(sx, sz);
    if (mag > 1) {
      sx /= mag;
      sz /= mag;
    }
    const yaw = this.camera.yaw;
    return {
      x: sx * Math.cos(yaw) + sz * Math.sin(yaw),
      z: -sx * Math.sin(yaw) + sz * Math.cos(yaw),
    };
  }

  /** Blake, 2026-12-21: hold Shift with a direction to run. The factor rides
   *  the move frame as a flag; the server enforces it (a raw magnitude above
   *  1 would be clamped away by setDirection's anti-cheat). */
  getRun() {
    return this.keys.has('ShiftLeft') || this.keys.has('ShiftRight') ? 1.75 : 1;
  }
}

function clamp(v, lo, hi) {
  return Math.min(hi, Math.max(lo, v));
}
