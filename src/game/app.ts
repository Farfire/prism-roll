// Application shell: boot, loading, the play loop, global keys, debug overlay and automation hooks.

import * as THREE from 'three';
import { Engine } from '../render/engine';
import { Input } from '../input/input';
import { Hud } from '../ui/hud';
import { Play } from './play';
import { LEVELS, levelById } from '../levels';
import type { QualityName } from '../render/quality';
import { PHYS, SURFACE_IDS } from '../physics/constants';
import { decodeReplay, encodeReplay, type Replay } from './replay';

export class App {
  readonly root: HTMLElement;
  readonly canvas: HTMLCanvasElement;
  engine!: Engine;
  input!: Input;
  hud!: Hud;
  play: Play | null = null;
  private loading!: HTMLDivElement;
  private loadingBar!: HTMLElement;
  private loadingLabel!: HTMLElement;
  private last = 0;
  private debugOn = false;
  private showFps = false;
  private fpsAcc = 0;
  private fpsFrames = 0;
  private frameTimes: number[] = [];
  private debugLines: THREE.LineSegments | null = null;
  physicsMs = 0;
  /** For automation: fixed dt per frame instead of wall-clock (0 = real time). */
  fixedDt = 0;
  lastFinish: { time: number; replay: Replay } | null = null;
  readonly events: { type: string; data: Record<string, unknown> }[] = [];

  constructor(root: HTMLElement) {
    this.root = root;
    this.canvas = document.createElement('canvas');
    this.canvas.id = 'view';
    root.appendChild(this.canvas);
  }

  async boot(): Promise<void> {
    const params = new URLSearchParams(location.search);
    const quality = (params.get('quality') as QualityName) || 'high';
    this.engine = new Engine({ canvas: this.canvas, quality });
    this.input = new Input(this.canvas);
    this.hud = new Hud(this.root);
    this.buildLoading();
    const resize = () => this.engine.resize(window.innerWidth, window.innerHeight);
    window.addEventListener('resize', resize);
    resize();
    this.input.listeners.push((a) => this.onAction(a));
    await document.fonts.ready;
    const levelId = params.get('level') ?? 'golden-causeway';
    await this.loadLevel(levelId);
    this.last = performance.now();
    requestAnimationFrame(this.loop);
  }

  private buildLoading(): void {
    const l = document.createElement('div');
    l.id = 'loading';
    l.innerHTML = `<div class="title">PRISM ROLL</div><div class="bar"><i></i></div><div class="sub">Loading</div>`;
    this.root.appendChild(l);
    this.loading = l;
    this.loadingBar = l.querySelector('.bar i')!;
    this.loadingLabel = l.querySelector('.sub')!;
  }

  private setLoading(f: number, label: string): void {
    this.loadingBar.style.width = `${Math.round(f * 100)}%`;
    this.loadingLabel.textContent = label;
  }

  async loadLevel(id: string): Promise<void> {
    const def = levelById(id) ?? LEVELS[0];
    this.loading.classList.remove('fade');
    this.hud.show(false);
    this.setLoading(0, 'Loading');
    if (this.play) {
      this.play.dispose();
      this.play = null;
      this.engine.disposeLevelAssets();
    }
    const p = new Play(this.engine, this.input, this.hud, {
      onEvent: (type, data) => {
        this.events.push({ type, data });
        if (this.events.length > 500) this.events.shift();
      },
      onFinish: (time, replay) => {
        this.lastFinish = { time, replay };
        this.hud.big('Finish', true, 2500);
      },
    });
    document.documentElement.style.setProperty('--accent', def.theme.accent);
    const ac = new THREE.Color(def.theme.accent);
    document.documentElement.style.setProperty('--accent-rgb', `${Math.round(ac.r * 255)}, ${Math.round(ac.g * 255)}, ${Math.round(ac.b * 255)}`);
    await p.load(def, (f, l) => this.setLoading(f, l));
    this.play = p;
    this.loading.classList.add('fade');
    this.hud.show(true);
    this.input.wantLock = true;
    document.body.classList.add('playing');
  }

  private onAction(a: string): void {
    const p = this.play;
    if (a === 'debug') { this.debugOn = !this.debugOn; this.hud.debug.classList.toggle('hidden', !this.debugOn); this.hud.fps.classList.toggle('hidden', !this.debugOn && !this.showFps); }
    if (!p) return;
    if (a === 'slowmo' && this.debugOn) p.timeScale = p.timeScale === 1 ? 0.25 : 1;
    if (a === 'step' && this.debugOn) { p.paused = false; p.singleStep = true; }
    if (a === 'respawn') p.requestRespawn();
    if (a === 'pause') {
      p.paused = !p.paused;
      if (p.paused) this.input.releaseLock(); else this.input.requestLock();
      this.hud.toast(p.paused ? '<b>Paused</b> — Esc to resume' : 'Resumed', 1200);
    }
  }

  private loop = (now: number): void => {
    requestAnimationFrame(this.loop);
    let dt = (now - this.last) / 1000;
    this.last = now;
    if (this.fixedDt > 0) dt = this.fixedDt;
    dt = Math.min(dt, 0.1);
    this.frameTimes.push(dt * 1000);
    if (this.frameTimes.length > 600) this.frameTimes.shift();
    this.input.pollPad();
    const p = this.play;
    if (p) {
      // hold R for 0.4 s to restart
      if (this.input.heldFor('restart') > 0.4) {
        this.input.heldSince.delete('restart');
        p.restart();
      }
      const t0 = performance.now();
      p.frame(dt);
      this.physicsMs = performance.now() - t0;
    }
    this.engine.render(dt);
    // reflection cube after the main frame (uses this frame's shadow maps)
    if (p) p.marble.updateCube(this.engine.renderer, this.engine.scene);
    this.updateDebug(dt);
  };

  private updateDebug(dt: number): void {
    this.fpsAcc += dt;
    this.fpsFrames++;
    if (this.fpsAcc >= 0.5) {
      if (this.debugOn || this.showFps) this.hud.fps.textContent = `${Math.round(this.fpsFrames / this.fpsAcc)} fps`;
      this.fpsAcc = 0;
      this.fpsFrames = 0;
    }
    const p = this.play;
    if (!this.debugOn || !p) {
      if (this.debugLines) this.debugLines.visible = false;
      return;
    }
    const m = p.session.marble;
    const info = this.engine.renderer.info;
    const sp = m.v.length();
    this.hud.debug.textContent =
      `frame   ${(dt * 1000).toFixed(2)} ms\n` +
      `physics ${this.physicsMs.toFixed(2)} ms  (${m.physicsSubsteps} substeps)\n` +
      `speed   ${sp.toFixed(2)} u/s\n` +
      `pos     ${m.p.x.toFixed(2)} ${m.p.y.toFixed(2)} ${m.p.z.toFixed(2)}\n` +
      `ground  ${m.grounded ? 'yes' : 'no'}  contacts ${m.contactCount}\n` +
      `surface ${SURFACE_IDS[m.groundSurf]}\n` +
      `gravity ${m.g.x.toFixed(2)} ${m.g.y.toFixed(2)} ${m.g.z.toFixed(2)}\n` +
      `slip    ${m.slipSpeed.toFixed(3)}\n` +
      `draws   ${info.render.calls}  tris ${(info.render.triangles / 1000).toFixed(0)}k\n` +
      `time x  ${p.timeScale}${p.paused ? '  (paused, F5 step)' : ''}`;
    // contact normals
    if (!this.debugLines) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(8 * 6), 3));
      this.debugLines = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: '#00ffd0', depthTest: false }));
      this.debugLines.frustumCulled = false;
      this.debugLines.renderOrder = 999;
      this.engine.scene.add(this.debugLines);
    }
    this.debugLines.visible = true;
    const arr = this.debugLines.geometry.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < 8; i++) {
      const on = i < m.debugCount;
      const nx = m.debugNormals[i * 3], ny = m.debugNormals[i * 3 + 1], nz = m.debugNormals[i * 3 + 2];
      const bx = m.p.x - nx * PHYS.radius, by = m.p.y - ny * PHYS.radius, bz = m.p.z - nz * PHYS.radius;
      arr.setXYZ(i * 2, bx, by, bz);
      arr.setXYZ(i * 2 + 1, on ? bx + nx : bx, on ? by + ny : by, on ? bz + nz : bz);
    }
    arr.needsUpdate = true;
  }

  // ---------------------------------------------------------------------------------------------
  // Automation hooks (Playwright: screenshots, perf, replays)

  frameStats(): { count: number; p50: number; p95: number; p99: number; avg: number } {
    const s = [...this.frameTimes].sort((a, b) => a - b);
    const q = (f: number) => s[Math.min(s.length - 1, Math.floor(f * s.length))] ?? 0;
    return { count: s.length, p50: q(0.5), p95: q(0.95), p99: q(0.99), avg: s.reduce((a, b) => a + b, 0) / Math.max(1, s.length) };
  }

  resetFrameStats(): void {
    this.frameTimes = [];
  }

  /** Freeze the sim and place the camera at a pose (for screenshots). */
  setCameraPose(pos: [number, number, number], look: [number, number, number]): void {
    const p = this.play;
    if (!p) return;
    p.freezeSim = true;
    const cam = this.engine.cam.camera;
    // detach from the orbit controller for this frame onward
    (this.engine.cam as unknown as { update: () => void }).update = () => undefined;
    cam.position.set(...pos);
    cam.up.set(0, 1, 0);
    cam.lookAt(...look);
    cam.fov = 55;
    cam.updateProjectionMatrix();
  }

  playReplay(encoded: string): void {
    const p = this.play;
    if (!p) return;
    const r = decodeReplay(encoded);
    p.playback = r;
    p.restart();
  }

  encodeLastReplay(): string | null {
    return this.lastFinish ? encodeReplay(this.lastFinish.replay) : null;
  }

  state(): Record<string, unknown> {
    const p = this.play;
    if (!p) return { loaded: false };
    const s = p.session;
    return {
      loaded: true, level: s.level.def.id, state: s.state, time: s.time, gems: s.gemCount, totalGems: s.gems.length,
      pos: [s.marble.p.x, s.marble.p.y, s.marble.p.z], respawns: s.respawns, tick: s.tick,
      gl: this.engine.renderer.getContext() instanceof WebGL2RenderingContext,
      draws: this.engine.renderer.info.render.calls, tris: this.engine.renderer.info.render.triangles,
    };
  }
}
