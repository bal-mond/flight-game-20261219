// Aurora Runway — keyboard and mouse flight controls.
//
// The stick is the arrow keys (or A/D for bank): ArrowDown pulls the nose
// up and ArrowUp pushes it down, the way a real stick moves. The mouse is
// the gentle alternative — the aeroplane banks and pitches toward wherever
// the pointer sits relative to screen centre. W/S and the wheel work the
// throttle lever; single keys toggle flaps, gear, camera, pause and mute,
// reported to the caller as one-shot actions.

import { clamp } from './config.js';

const PREVENT = new Set([
  'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space',
]);

export class FlightInput {
  constructor(canvas, onAction) {
    this.keys = new Set();
    this.mouse = { x: 0.5, y: 0.5, seen: false, down: false };
    this.wheelThrottle = 0;
    this.onAction = onAction;
    this.canvas = canvas;

    window.addEventListener('keydown', (e) => {
      if (PREVENT.has(e.code)) e.preventDefault();
      if (e.repeat) return;
      this.keys.add(e.code);
      const action = {
        KeyF: 'flaps', KeyG: 'gear', KeyC: 'camera', KeyP: 'pause',
        KeyR: 'restart', KeyM: 'mute', Enter: 'confirm', Space: 'confirm',
        Digit1: 'mission0', Digit2: 'mission1', Digit3: 'mission2',
        Escape: 'pause',
      }[e.code];
      if (action) this.onAction(action);
      if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') this.onAction('fullThrottle');
      if (e.code === 'ControlLeft' || e.code === 'ControlRight') this.onAction('idleThrottle');
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    window.addEventListener('blur', () => this.keys.clear());

    canvas.addEventListener('pointermove', (e) => {
      const rect = canvas.getBoundingClientRect();
      this.mouse.x = (e.clientX - rect.left) / rect.width;
      this.mouse.y = (e.clientY - rect.top) / rect.height;
      this.mouse.seen = true;
    });
    canvas.addEventListener('pointerdown', (e) => {
      this.mouse.down = true;
      const rect = canvas.getBoundingClientRect();
      this.onAction('click', {
        x: (e.clientX - rect.left) / rect.width,
        y: (e.clientY - rect.top) / rect.height,
      });
    });
    window.addEventListener('pointerup', () => { this.mouse.down = false; });
    canvas.addEventListener('wheel', (e) => {
      e.preventDefault();
      this.wheelThrottle += e.deltaY < 0 ? 0.09 : -0.09;
    }, { passive: false });
    // Touch: drag to steer, two-finger tap pauses — handled via pointer
    // events above; the title screen buttons are plain clicks/taps.
    canvas.addEventListener('touchmove', (e) => e.preventDefault(), { passive: false });
  }

  /**
   * The current stick position. Keyboard wins when touched; otherwise the
   * mouse steers with a soft dead zone around screen centre so the plane
   * can be left to cruise hands-off.
   */
  poll() {
    const k = this.keys;
    let roll = 0;
    let pitch = 0;
    if (k.has('ArrowLeft') || k.has('KeyA')) roll -= 1;
    if (k.has('ArrowRight') || k.has('KeyD')) roll += 1;
    if (k.has('ArrowDown')) pitch += 1; // pull back to climb
    if (k.has('ArrowUp')) pitch -= 1; // push forward to descend

    if (roll === 0 && pitch === 0 && this.mouse.seen) {
      const dx = (this.mouse.x - 0.5) * 2;
      const dy = (this.mouse.y - 0.5) * 2;
      const dead = 0.09;
      if (Math.abs(dx) > dead) roll = clamp((Math.abs(dx) - dead) / 0.75, 0, 1) * Math.sign(dx);
      if (Math.abs(dy) > dead) pitch = clamp((Math.abs(dy) - dead) / 0.75, 0, 1) * -Math.sign(dy);
    }

    let throttle = 0;
    if (k.has('KeyW')) throttle += 1;
    if (k.has('KeyS')) throttle -= 1;
    if (this.wheelThrottle !== 0) {
      throttle += clamp(this.wheelThrottle * 6, -1.6, 1.6);
      this.wheelThrottle *= 0.55;
      if (Math.abs(this.wheelThrottle) < 0.004) this.wheelThrottle = 0;
    }
    return {
      pitch: clamp(pitch, -1, 1),
      roll: clamp(roll, -1, 1),
      throttle: clamp(throttle, -1.6, 1.6),
      brake: k.has('KeyB') || k.has('Space'),
    };
  }
}
