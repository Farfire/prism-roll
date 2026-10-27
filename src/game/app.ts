// Application shell: boot, loading, the play loop, global keys, debug overlay and automation hooks.

import * as THREE from 'three';
import { Engine } from '../render/engine';
import { Input } from '../input/input';
import { Hud } from '../ui/hud';
import { Play } from './play';
import { LEVELS, levelById } from '../levels';
import type { QualityName } from '../render/quality';
import { GfxPanel } from '../ui/gfxpanel';
import type { GfxToggle } from '../render/engine';
import { PHYS, SURFACE_IDS } from '../physics/constants';
import { decodeReplay, encodeReplay, type Replay } from './replay';
import { Menus, type NavAction } from '../ui/menus';
import {
  loadSave, writeSave, defaultSave, medalFor, recordFinish, updateUnlocks, host, type SaveData, type Settings,
} from './save';
import { SKINS, type SkinId } from '../render/marble';
import { AudioEngine, type SurfaceSound } from '../audio/audio';

export type Mode = 'menu' | 'play' | 'paused' | 'finish' | 'loading';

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
  private gfx!: GfxPanel;
  private frameMsAcc = 0;
  private showFps = false;
  private fpsAcc = 0;
  private fpsFrames = 0;
  private frameTimes: number[] = [];
  /** Frames over 22 ms with the session tick they happened at (perf diagnostics). */
  readonly spikeLog: { ms: number; tick: number; cpu: number }[] = [];
  private lastCpu = 0;
  private debugLines: THREE.LineSegments | null = null;
  physicsMs = 0;
  /** For automation: fixed dt per frame instead of wall-clock (0 = real time). */
  fixedDt = 0;
  lastFinish: { time: number; replay: Replay } | null = null;
  save: SaveData = defaultSave();
  menus!: Menus;
  mode: Mode = 'loading';
  /** Launched with ?level=…: straight into play (automation), no menu or intro. */
  private direct = false;
  private lastRender = 0;
  private ignorePauseUntil = 0;
  private finishTimer = 0;
  readonly audio = new AudioEngine();
  private muted = false;
  private freezeTickAt = 0;
  private camFwd = new THREE.Vector3();
  readonly events: { type: string; data: Record<string, unknown> }[] = [];

  constructor(root: HTMLElement) {
    this.root = root;
    this.canvas = document.createElement('canvas');
    this.canvas.id = 'view';
    root.appendChild(this.canvas);
  }

  async boot(): Promise<void> {
    const params = new URLSearchParams(location.search);
    this.save = await loadSave();
    this.muted = params.has('mute');
    this.audio.init();
    // a first click/key also resumes audio if the context started suspended
    const kick = () => this.audio.resume();
    window.addEventListener('pointerdown', kick);
    window.addEventListener('keydown', kick);
    window.addEventListener('focus', () => { if (this.mode !== 'paused') this.audio.duck(false); });
    // a preset picked in the graphics panel wins over a ?quality= launch parameter (automation)
    let picked: string | null = null;
    try { picked = sessionStorage.getItem('prism-quality'); } catch { /* none */ }
    const quality = (picked as QualityName) || (params.get('quality') as QualityName) || this.save.settings.quality;
    this.engine = new Engine({ canvas: this.canvas, quality });
    this.input = new Input(this.canvas);
    this.hud = new Hud(this.root);
    this.buildGfxPanel();
    this.buildLoading();
    this.buildMenus();
    this.applySettings();
    if (this.save.settings.fullscreen) void host()?.toggleFullscreen(true);
    // auto-pause on focus loss or when the pointer lock is dropped (Esc while locked)
    window.addEventListener('blur', () => { this.audio.duck(true); this.autoPause(); });
    document.addEventListener('pointerlockchange', () => {
      if (!document.pointerLockElement && this.mode === 'play' && !this.direct && !this.gfx.open) {
        this.autoPause();
        this.ignorePauseUntil = performance.now() + 250;
      }
    });
    const resize = () => this.engine.resize(window.innerWidth, window.innerHeight);
    window.addEventListener('resize', resize);
    resize();
    this.input.listeners.push((a) => this.onAction(a));
    await document.fonts.ready;
    const levelId = params.get('level');
    this.direct = !!levelId;
    let resume: string | null = null;
    try { resume = sessionStorage.getItem('prism-resume'); sessionStorage.removeItem('prism-resume'); } catch { /* none */ }
    if (levelId) {
      await this.loadLevel(levelId);
      this.mode = 'play';
      this.startPlaying(false);
    } else if (resume && LEVELS.some((l) => l.id === resume)) {
      // back from a graphics-preset change: straight into the same level, panel open
      await this.loadLevel(resume);
      this.mode = 'play';
      this.startPlaying(false);
      this.toggleGfx(true);
    } else {
      await this.loadLevel(this.lastPlayedLevel());
      this.toMenu();
    }
    this.last = performance.now();
    requestAnimationFrame(this.loop);
  }

  private lastPlayedLevel(): string {
    const ids = LEVELS.map((l) => l.id);
    return LEVELS.find((l) => this.save.levels[l.id]?.best == null)?.id ?? ids[0];
  }

  private buildMenus(): void {
    this.menus = new Menus(this.root, {
      levels: LEVELS,
      save: () => this.save,
      play: (id) => void this.playLevel(id),
      resume: () => this.resume(),
      restart: () => { this.menus.hide(); this.play?.restart(); this.startPlaying(false); },
      quitToMenu: () => this.toMenu(),
      quitApp: () => { const h = host(); if (h) void h.quit(); else window.close(); },
      watchReplay: () => this.watchReplay(),
      nextLevel: () => {
        const i = LEVELS.findIndex((l) => l.id === this.play?.level.def.id);
        const n = LEVELS[i + 1];
        if (n) void this.playLevel(n.id);
        else this.toMenu();
      },
      setSkin: (id) => {
        this.save.skin = id;
        void writeSave(this.save);
        this.applySkin();
      },
      changeSetting: (k, v) => this.changeSetting(k, v),
      openGfx: () => { this.resume(); this.toggleGfx(true); },
      unlockAll: () => { this.save.allLevels = true; void writeSave(this.save); },
      sound: (s) => this.audio.play(s),
    });
  }

  private changeSetting<K extends keyof Settings>(k: K, v: Settings[K]): void {
    this.save.settings[k] = v;
    void writeSave(this.save);
    if (k === 'quality') {
      // the render pipeline is rebuilt from scratch with the new preset
      void writeSave(this.save).then(() => location.reload());
      return;
    }
    if (k === 'fullscreen') void host()?.toggleFullscreen(v as boolean);
    this.applySettings();
  }

  applySettings(): void {
    const st = this.save.settings;
    this.input.settings.mouseSensitivity = st.mouseSensitivity;
    this.input.settings.stickSensitivity = st.stickSensitivity;
    this.input.settings.steer = st.steer;
    this.input.settings.invertY = st.invertY;
    this.engine.cam.settings.fov = st.fov;
    this.engine.cam.settings.autoFollow = st.autoFollow;
    this.engine.cam.settings.shake = st.cameraShake;
    if (this.engine.resScale !== st.resScale) {
      this.engine.resScale = st.resScale;
      this.engine.resize(window.innerWidth, window.innerHeight);
    }
    this.showFps = st.showFps;
    this.engine.dynamicRes = st.dynamicRes && !this.direct;
    this.engine.off.clear();
    for (const t of st.gfxOff) this.engine.off.add(t as GfxToggle);
    this.engine.applyToggles();
    if (this.play) this.play.marble.cubeEvery = this.engine.off.has('reflections') ? 0 : this.engine.quality.cubeEvery;
    if (this.muted) this.audio.setVolumes(0, 0, 0);
    else this.audio.setVolumes(st.masterVolume, st.musicVolume, st.sfxVolume);
    this.hud.fps.classList.toggle('hidden', !this.debugOn && !this.showFps);
    if (this.play) {
      this.play.autoRepeatJump = st.autoRepeatJump;
      this.play.session.marble.autoRepeatJump = st.autoRepeatJump;
    }
  }

  private applySkin(): void {
    const p = this.play;
    if (!p) return;
    const id = (SKINS.some((s) => s.id === this.save.skin) ? this.save.skin : 'steel') as SkinId;
    p.skin = id;
    p.marble.setSkin(id);
    p.marble.setCausticColor(new THREE.Color(SKINS.find((s) => s.id === id)?.color ?? '#ffb14a'));
    p.marble.updateCube(this.engine.renderer, this.engine.scene, true);
  }

  /** Main menu over the slowly orbiting level. */
  toMenu(): void {
    const p = this.play;
    window.clearTimeout(this.finishTimer);
    this.mode = 'menu';
    if (p) {
      p.playback = null;
      p.paused = false;
      p.intro = -1;
      p.freezeSim = false;
      p.restart();
      p.menuOrbit = true;
    }
    this.hud.show(false);
    this.input.wantLock = false;
    this.input.releaseLock();
    document.body.classList.remove('playing');
    this.menus.show('main');
    this.audio.duck(false);
    this.audio.setMood('menu');
  }

  async playLevel(id: string): Promise<void> {
    this.menus.hide();
    if (!this.play || this.play.level.def.id !== id) {
      this.mode = 'loading';
      await this.loadLevel(id);
    }
    this.startPlaying(true);
  }

  /** Begin a run: ghost, intro flyover (from menus) and countdown. */
  private startPlaying(intro: boolean): void {
    const p = this.play;
    if (!p) return;
    window.clearTimeout(this.finishTimer);
    this.mode = 'play';
    p.menuOrbit = false;
    p.paused = false;
    p.playback = null;
    this.audio.duck(false);
    this.audio.setMood(p.level.def.theme.music, p.level.def.theme.ambient);
    const rec = this.save.levels[p.level.def.id];
    p.setGhost(this.save.settings.ghost && rec?.replay && !this.direct ? safeDecode(rec.replay) : null);
    p.restart();
    if (intro && !this.direct) p.startIntro();
    this.hud.show(true);
    this.hud.setReplay(false);
    this.input.clearPressed();
    this.input.wantLock = !this.direct;
    if (!this.direct) this.input.requestLock();
    document.body.classList.add('playing');
  }

  private buildGfxPanel(): void {
    const st = () => this.save.settings;
    const persist = () => void writeSave(this.save);
    this.gfx = new GfxPanel(this.root, {
      quality: () => this.engine.quality.name,
      setQuality: (q) => {
        st().quality = q;
        // the pipeline is rebuilt from scratch: reload straight back into this level, panel open
        const id = this.play?.level.def.id;
        // (the window refuses navigation, so carry the level through sessionStorage and reload)
        try {
          sessionStorage.setItem('prism-quality', q);
          if (id && !this.direct) sessionStorage.setItem('prism-resume', id);
        } catch { /* resume is optional */ }
        void writeSave(this.save).then(() => location.reload());
      },
      resScale: () => st().resScale,
      setResScale: (v) => { st().resScale = v; persist(); this.applySettings(); },
      fpsCap: () => st().fpsCap,
      setFpsCap: (v) => { st().fpsCap = v; persist(); },
      dynamicRes: () => st().dynamicRes,
      setDynamicRes: (on) => { st().dynamicRes = on; persist(); this.applySettings(); },
      isOn: (t) => !st().gfxOff.includes(t),
      setToggle: (t, on) => {
        st().gfxOff = st().gfxOff.filter((x) => x !== t).concat(on ? [] : [t]);
        persist();
        this.applySettings();
      },
      close: () => this.toggleGfx(false),
    });
  }

  private toggleGfx(on = !this.gfx.open): void {
    this.gfx.show(on);
    // the panel has its own, larger readout
    this.hud.fps.classList.toggle('hidden', on || (!this.debugOn && !this.showFps));
    // the cursor is needed for the panel; the game keeps running (keyboard still drives it)
    if (on) this.input.releaseLock();
  }

  private autoPause(): void {
    if (this.mode === 'play' && !this.direct && this.play && this.play.intro < 0) this.pause();
  }

  pause(): void {
    const p = this.play;
    if (!p || this.mode !== 'play') return;
    p.paused = true;
    this.mode = 'paused';
    this.audio.duck(true);
    this.input.releaseLock();
    document.body.classList.remove('playing');
    this.menus.show('pause');
  }

  resume(): void {
    const p = this.play;
    if (!p) return;
    this.menus.hide();
    p.paused = false;
    this.mode = 'play';
    this.audio.duck(false);
    this.input.clearPressed();
    this.input.requestLock();
    document.body.classList.add('playing');
  }

  private watchReplay(): void {
    const p = this.play;
    const r = this.lastFinish?.replay ?? safeDecode(this.save.levels[p?.level.def.id ?? '']?.replay ?? null);
    if (!p || !r) return;
    this.menus.hide();
    window.clearTimeout(this.finishTimer);
    this.mode = 'play';
    p.menuOrbit = false;
    p.setGhost(null);
    p.playback = r;
    p.paused = false;
    p.restart();
    this.hud.show(true);
    this.hud.setReplay(true);
    this.input.wantLock = false;
    document.body.classList.remove('playing');
  }

  private onFinish(time: number, replay: Replay): void {
    const p = this.play;
    if (!p) return;
    const def = p.level.def;
    const watching = !!p.playback;
    let record = false, medal = medalFor(time, def.par);
    const previousBest = this.save.levels[def.id]?.best ?? null;
    let unlocked: string[] = [];
    if (!watching) {
      this.lastFinish = { time, replay };
      record = recordFinish(this.save, def.id, time, medal, encodeReplay(replay));
      unlocked = updateUnlocks(this.save, LEVELS.map((l) => l.id)).map((id) => SKINS.find((s) => s.id === id)?.name ?? id);
      if (!this.direct) void writeSave(this.save);
    } else {
      medal = medalFor(time, def.par);
    }
    this.hud.big(record && !watching ? 'New Record' : 'Finish', true, 2200);
    if (this.direct) return;
    this.finishTimer = window.setTimeout(() => {
      this.mode = 'finish';
      this.hud.show(false);
      this.input.wantLock = false;
      this.input.releaseLock();
      document.body.classList.remove('playing');
      const i = LEVELS.findIndex((l) => l.id === def.id);
      this.menus.showFinish({
        level: def, time, medal, record, previousBest, replay: watching, unlocked,
        hasNext: i >= 0 && i < LEVELS.length - 1,
      });
    }, 1500);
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
    if ((window as unknown as { __loadLog?: string[] }).__loadLog) (window as unknown as { __loadLog: string[] }).__loadLog.push(`${performance.now().toFixed(0)} ${label}`);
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
      onFinish: (time, replay) => this.onFinish(time, replay),
    });
    document.documentElement.style.setProperty('--accent', def.theme.accent);
    const ac = new THREE.Color(def.theme.accent);
    document.documentElement.style.setProperty('--accent-rgb', `${Math.round(ac.r * 255)}, ${Math.round(ac.g * 255)}, ${Math.round(ac.b * 255)}`);
    p.skin = (SKINS.some((s) => s.id === this.save.skin) ? this.save.skin : 'steel') as SkinId;
    p.autoRepeatJump = this.save.settings.autoRepeatJump;
    p.onSound = (type, a, b, pos) => this.audio.play(type, a, b, pos);
    await p.load(def, (f, l) => this.setLoading(f, l));
    this.play = p;
    this.applySettings();
    this.lastFinish = null;
    this.loading.classList.add('fade');
  }

  private onAction(a: string): void {
    if (this.menus.open) {
      if (a === 'pause' && this.menus.current === 'pause' && performance.now() > this.ignorePauseUntil) { this.resume(); return; }
      if (['up', 'down', 'left', 'right', 'confirm', 'back'].includes(a)) this.menus.nav(a as NavAction);
      return;
    }
    const p = this.play;
    if (p && p.intro >= 0 && (a === 'confirm' || a === 'jump' || a === 'pause' || a === 'use')) {
      p.skipIntro();
      this.input.clearPressed();
      return;
    }
    if (p && p.playback && this.mode === 'play' && (a === 'pause' || a === 'back')) { this.toMenu(); return; }
    if (a === 'gfx') { this.toggleGfx(); return; }
    if (a === 'debug') { this.debugOn = !this.debugOn; this.hud.debug.classList.toggle('hidden', !this.debugOn); this.hud.fps.classList.toggle('hidden', !this.debugOn && !this.showFps); }
    if (!p) return;
    if (a === 'slowmo' && this.debugOn) p.timeScale = p.timeScale === 1 ? 0.25 : 1;
    if (a === 'step' && this.debugOn) { p.paused = false; p.singleStep = true; }
    if (a === 'respawn') p.requestRespawn();
    if (a === 'pause' && performance.now() > this.ignorePauseUntil) {
      if (this.direct) {
        p.paused = !p.paused;
      } else if (this.mode === 'play') this.pause();
    }
  }

  private loop = (now: number): void => {
    requestAnimationFrame(this.loop);
    const cap = this.save.settings.fpsCap;
    if (cap > 0 && this.fixedDt === 0 && now - this.lastRender < 1000 / cap - 1.5) return;
    this.lastRender = now;
    const cpu0 = performance.now();
    let dt = (now - this.last) / 1000;
    this.last = now;
    if (this.fixedDt > 0) dt = this.fixedDt;
    dt = Math.max(0, Math.min(dt, 0.1)); // the first rAF timestamp can predate performance.now() at boot
    this.frameTimes.push(dt * 1000);
    this.frameMsAcc += dt * 1000;
    this.gfx.pushFrame(dt * 1000);
    this.engine.updateDynamicRes(dt * 1000, cap > 0 ? 1000 / cap : 1000 / 60, now);
    if (this.frameTimes.length > 6000) this.frameTimes.shift();
    if (dt > 0.022 && this.spikeLog.length < 200) this.spikeLog.push({ ms: Math.round(dt * 1000), tick: this.play?.session.tick ?? -1, cpu: this.lastCpu });
    this.input.pollPad();
    const p = this.play;
    if (p) {
      // hold R for 0.4 s to restart
      if (this.input.heldFor('restart') > 0.4 && this.mode === 'play' && !p.playback && p.intro < 0) {
        this.input.heldSince.delete('restart');
        window.clearTimeout(this.finishTimer);
        p.restart();
      }
      const t0 = performance.now();
      p.frame(dt);
      this.physicsMs = performance.now() - t0;
      const m = p.session.marble;
      const sp = Math.hypot(m.v.x, m.v.y, m.v.z);
      const live = this.mode === 'play' && !p.paused && p.intro < 0 && !p.menuOrbit;
      this.audio.updateRolling(sp, m.grounded, SURF_SOUND[m.groundSurf] ?? 'default', live && p.session.state !== 'countdown');
      const cam = this.engine.cam.camera;
      cam.getWorldDirection(this.camFwd);
      this.audio.setListener(cam.position.x, cam.position.y, cam.position.z, this.camFwd.x, this.camFwd.y, this.camFwd.z, cam.up.x, cam.up.y, cam.up.z);
      if (live && p.session.tick < p.session.freezeUntil && now > this.freezeTickAt) { this.freezeTickAt = now + 500; this.audio.play('tick'); }
      this.hud.setSpeed(this.save.settings.showSpeed && this.mode === 'play' ? Math.hypot(m.v.x, m.v.y, m.v.z) : null);
    }
    this.engine.render(dt);
    // reflection cube after the main frame (uses this frame's shadow maps)
    if (p) p.marble.updateCube(this.engine.renderer, this.engine.scene);
    this.updateDebug(dt);
    this.lastCpu = Math.round((performance.now() - cpu0) * 10) / 10;
  };

  private updateDebug(dt: number): void {
    this.fpsAcc += dt;
    this.fpsFrames++;
    if (this.fpsAcc >= 0.5) {
      const fps = this.fpsFrames / this.fpsAcc, avg = this.frameMsAcc / this.fpsFrames;
      if (this.debugOn || this.showFps) this.hud.fps.textContent = `${Math.round(fps)} fps · ${avg.toFixed(1)} ms${this.gfx.open ? '' : ' · F2 graphics'}`;
      if (this.gfx.open) {
        const recent = this.frameTimes.slice(-240).sort((x, y) => x - y);
        const r = this.engine.renderer, c = r.domElement;
        const cap = this.save.settings.fpsCap;
        this.gfx.update({ fps, avgMs: avg, lowMs: recent[Math.floor(recent.length * 0.99)] ?? avg, width: c.width, height: c.height, drs: this.engine.drs, draws: r.info.render.calls, tris: r.info.render.triangles }, cap > 0 ? 1000 / cap : 1000 / 60);
      }
      this.frameMsAcc = 0;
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
    this.spikeLog.length = 0;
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

function safeDecode(s: string | null): Replay | null {
  if (!s) return null;
  try { return decodeReplay(s); } catch { return null; }
}

const SURF_SOUND: SurfaceSound[] = ['default', 'ice', 'bouncy', 'grip', 'boost', 'gravity', 'bouncy', 'default'];
