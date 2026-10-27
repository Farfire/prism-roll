// Unified input: keyboard, mouse (pointer lock) and gamepad mapped to game actions.

export type Action = 'up' | 'down' | 'left' | 'right' | 'jump' | 'use' | 'restart' | 'respawn' | 'pause' | 'debug' | 'gfx' | 'slowmo' | 'step' | 'confirm' | 'back';

export const DEFAULT_KEYS: Record<Action, string[]> = {
  up: ['KeyW', 'ArrowUp'],
  down: ['KeyS', 'ArrowDown'],
  left: ['KeyA', 'ArrowLeft'],
  right: ['KeyD', 'ArrowRight'],
  jump: ['Space'],
  use: ['KeyE'],
  restart: ['KeyR'],
  respawn: ['Backspace', 'KeyQ'],
  pause: ['Escape'],
  debug: ['F3'],
  gfx: ['F2'],
  slowmo: ['F4'],
  step: ['F5'],
  confirm: ['Enter', 'Space'],
  back: ['Escape', 'Backspace'],
};

export interface InputSettings {
  mouseSensitivity: number; // multiplier
  invertY: boolean;
  stickSensitivity: number;
  /** Keyboard steering response: 1 = full roll input reached in ~0.2 s; higher is snappier. */
  steer: number;
  keys: Record<Action, string[]>;
}

const DEADZONE = 0.16;

function radial(x: number, y: number): [number, number] {
  const m = Math.hypot(x, y);
  if (m < DEADZONE) return [0, 0];
  const k = Math.min(1, (m - DEADZONE) / (1 - DEADZONE));
  const curved = k * k * (3 - 2 * k) * 0.35 + k * 0.65; // gentle response curve
  return [(x / m) * curved, (y / m) * curved];
}

export class Input {
  settings: InputSettings = { mouseSensitivity: 0.75, invertY: false, stickSensitivity: 1, steer: 1, keys: structuredClone(DEFAULT_KEYS) };
  private down = new Set<string>();
  private pressedQ = new Set<Action>();
  private mouseDX = 0;
  private mouseDY = 0;
  private mouseLeftEdge = false;
  pointerLocked = false;
  /** Whether gameplay wants pointer lock (set by the app). */
  wantLock = false;
  private prevPad = new Map<number, boolean>();
  padConnected = false;
  lastDevice: 'kbm' | 'pad' = 'kbm';
  /** Held-action start times (for hold-to-restart). */
  heldSince = new Map<Action, number>();
  listeners: ((a: Action) => void)[] = [];
  /** Synthetic gamepad state for automated tests. */
  virtualPad: { axes: number[]; buttons: boolean[] } | null = null;

  constructor(private el: HTMLElement) {
    window.addEventListener('keydown', (e) => {
      if (e.repeat) { if (this.isGameKey(e.code)) e.preventDefault(); return; }
      this.down.add(e.code);
      this.lastDevice = 'kbm';
      for (const a of this.actionsFor(e.code)) this.fire(a);
      if (this.isGameKey(e.code)) e.preventDefault();
    });
    window.addEventListener('keyup', (e) => {
      this.down.delete(e.code);
      for (const a of this.actionsFor(e.code)) if (!this.isHeld(a)) this.heldSince.delete(a);
    });
    window.addEventListener('blur', () => { this.down.clear(); this.heldSince.clear(); });
    el.addEventListener('mousedown', (e) => {
      if (this.wantLock && !this.pointerLocked) { this.requestLock(); return; }
      if (e.button === 0 && this.pointerLocked) { this.mouseLeftEdge = true; this.fire('use'); }
    });
    document.addEventListener('mousemove', (e) => {
      if (!this.pointerLocked) return;
      this.mouseDX += e.movementX;
      this.mouseDY += e.movementY;
      this.lastDevice = 'kbm';
    });
    document.addEventListener('pointerlockchange', () => {
      this.pointerLocked = document.pointerLockElement === this.el;
    });
    window.addEventListener('gamepadconnected', () => { this.padConnected = true; });
    window.addEventListener('gamepaddisconnected', () => { this.padConnected = this.pads().length > 0; });
  }

  requestLock(): void {
    try {
      const p = this.el.requestPointerLock() as unknown as Promise<void> | undefined;
      p?.catch?.(() => undefined);
    } catch { /* ignore */ }
  }

  releaseLock(): void {
    if (document.pointerLockElement) document.exitPointerLock();
  }

  private isGameKey(code: string): boolean {
    return code.startsWith('Arrow') || code === 'Space' || code === 'Backspace' || code === 'F2' || code === 'F3' || code === 'F4' || code === 'F5';
  }

  private actionsFor(code: string): Action[] {
    const out: Action[] = [];
    for (const [a, keys] of Object.entries(this.settings.keys) as [Action, string[]][]) if (keys.includes(code)) out.push(a);
    return out;
  }

  private fire(a: Action): void {
    this.pressedQ.add(a);
    if (!this.heldSince.has(a)) this.heldSince.set(a, performance.now());
    for (const l of this.listeners) l(a);
  }

  /** Consume an edge-triggered press. */
  pressed(a: Action): boolean {
    if (this.pressedQ.has(a)) { this.pressedQ.delete(a); return true; }
    return false;
  }

  clearPressed(): void {
    this.pressedQ.clear();
  }

  isHeld(a: Action): boolean {
    for (const k of this.settings.keys[a]) if (this.down.has(k)) return true;
    return this.padHeld.has(a);
  }

  /** Seconds the action has been held (0 if not held). */
  heldFor(a: Action): number {
    if (!this.isHeld(a)) return 0;
    const t = this.heldSince.get(a);
    return t === undefined ? 0 : (performance.now() - t) / 1000;
  }

  private padHeld = new Set<Action>();
  padMove: [number, number] = [0, 0];
  padLook: [number, number] = [0, 0];

  private pads(): Gamepad[] {
    const list = (navigator.getGamepads?.() ?? []).filter((p): p is Gamepad => !!p && p.connected);
    return list;
  }

  /** Poll gamepads once per frame. */
  pollPad(): void {
    this.padHeld.clear();
    this.padMove = [0, 0];
    this.padLook = [0, 0];
    let axes: readonly number[] = [];
    let buttons: boolean[] = [];
    const vp = this.virtualPad;
    if (vp) { axes = vp.axes; buttons = vp.buttons; }
    else {
      const p = this.pads()[0];
      if (!p) return;
      axes = p.axes;
      buttons = p.buttons.map((b) => b.pressed);
    }
    this.padConnected = true;
    const btn = (i: number) => !!buttons[i];
    const map: [number, Action][] = [[0, 'jump'], [2, 'use'], [7, 'use'], [9, 'pause'], [8, 'restart'], [12, 'up'], [13, 'down'], [14, 'left'], [15, 'right'], [1, 'back'], [3, 'respawn']];
    for (const [i, a] of map) {
      const now = btn(i);
      const was = this.prevPad.get(i) ?? false;
      if (now) this.padHeld.add(a);
      if (now && !was) { this.lastDevice = 'pad'; this.fire(a); if (i === 0) this.fire('confirm'); }
      if (!now && was && !this.isHeld(a)) this.heldSince.delete(a);
      this.prevPad.set(i, now);
    }
    this.padMove = radial(axes[0] ?? 0, axes[1] ?? 0);
    this.padLook = radial(axes[2] ?? 0, axes[3] ?? 0);
    if (Math.hypot(...this.padMove) > 0.01 || Math.hypot(...this.padLook) > 0.01) this.lastDevice = 'pad';
    // menu navigation from the stick (edge on crossing 0.6)
    const sy = axes[1] ?? 0, sx = axes[0] ?? 0;
    const navEdge = (key: string, active: boolean, a: Action) => {
      const was = this.prevPad.get(key as unknown as number) ?? false;
      if (active && !was) this.fire(a);
      this.prevPad.set(key as unknown as number, active);
    };
    navEdge('su', sy < -0.6, 'up'); navEdge('sd', sy > 0.6, 'down'); navEdge('sl', sx < -0.6, 'left'); navEdge('sr', sx > 0.6, 'right');
  }

  private dirX = 0;
  private dirY = 1;
  private mag = 0;

  /**
   * Movement for one physics tick. Keys are digital, so they behave like a stick pushed over:
   * magnitude ramps to full in ~0.2 s (steer 1), falls in ~0.08 s, and the direction turns over
   * ~0.06 s instead of snapping. The stick is already analog and passes straight through.
   */
  moveSmoothed(dt: number): [number, number] {
    const keys = this.isHeld('right') || this.isHeld('left') || this.isHeld('up') || this.isHeld('down');
    const [tx, ty] = this.move();
    if (!keys) {
      if (Math.hypot(tx, ty) > 0.01) { this.mag = 0; return [tx, ty]; }
      this.mag = Math.max(0, this.mag - dt / 0.08);
      return [this.dirX * this.mag, this.dirY * this.mag];
    }
    if (this.mag < 0.05) { this.dirX = tx; this.dirY = ty; } // a fresh press starts in its own direction
    const k = Math.min(1, dt / 0.06);
    this.dirX += (tx - this.dirX) * k;
    this.dirY += (ty - this.dirY) * k;
    const l = Math.hypot(this.dirX, this.dirY) || 1;
    this.dirX /= l; this.dirY /= l;
    this.mag = Math.min(1, this.mag + (dt / 0.2) * Math.max(0.3, this.settings.steer));
    return [this.dirX * this.mag, this.dirY * this.mag];
  }

  /** Movement vector: x = right, y = forward (−1..1), analog magnitude preserved. */
  move(): [number, number] {
    let x = 0, y = 0;
    if (this.isHeld('right')) x += 1;
    if (this.isHeld('left')) x -= 1;
    if (this.isHeld('up')) y += 1;
    if (this.isHeld('down')) y -= 1;
    if (x !== 0 || y !== 0) {
      const m = Math.hypot(x, y);
      return [x / m, y / m];
    }
    return [this.padMove[0], -this.padMove[1]];
  }

  /** Camera rotation delta in radians since the last call. */
  look(dt: number): [number, number] {
    const s = 0.0022 * this.settings.mouseSensitivity;
    let dx = this.mouseDX * s, dy = this.mouseDY * s;
    this.mouseDX = 0;
    this.mouseDY = 0;
    const ps = 3.2 * this.settings.stickSensitivity * dt;
    dx += this.padLook[0] * ps;
    dy += this.padLook[1] * ps * 0.75;
    if (this.settings.invertY) dy = -dy;
    return [dx, dy];
  }

  consumeMouseUse(): boolean {
    const r = this.mouseLeftEdge;
    this.mouseLeftEdge = false;
    return r;
  }
}
