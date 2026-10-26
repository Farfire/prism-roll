// A level being played: owns the session (rules + physics), the level visuals, the marble view and
// the per-frame glue (fixed-step loop, interpolation, camera, HUD, events).

import * as THREE from 'three';
import type { Engine } from '../render/engine';
import { compileLevel, type CompiledLevel } from '../level/compile';
import type { LevelDef } from '../level/types';
import { LevelView } from '../render/levelview';
import { Items, makePlaque } from '../render/items';
import { MarbleView, SKINS, type SkinId } from '../render/marble';
import { GameSession, GameInput, emptyGameInput, quantizeInput, COUNTDOWN_TICKS, FEATHER_TICKS, FREEZE_TICKS } from './session';
import { FixedStepper } from '../physics/step';
import { TICK_DT } from '../physics/constants';
import { V3 } from '../physics/vec';
import type { Input } from '../input/input';
import type { Hud } from '../ui/hud';
import { ReplayRecorder, type Replay } from './replay';

export interface PlayHooks {
  onEvent?: (type: string, data: Record<string, unknown>) => void;
  onFinish?: (time: number, replay: Replay) => void;
}

export class Play {
  level!: CompiledLevel;
  view!: LevelView;
  items!: Items;
  marble!: MarbleView;
  session!: GameSession;
  readonly stepper = new FixedStepper();
  private prevP = new THREE.Vector3();
  private curP = new THREE.Vector3();
  private prevQ = new THREE.Quaternion();
  private curQ = new THREE.Quaternion();
  private renderP = new THREE.Vector3();
  private renderQ = new THREE.Quaternion();
  private vel = new THREE.Vector3();
  private grav = new THREE.Vector3();
  private fwd = new THREE.Vector3();
  private gi: GameInput = emptyGameInput();
  private extra: THREE.Object3D[] = [];
  recorder = new ReplayRecorder();
  /** When set, inputs come from this replay instead of the player. */
  playback: Replay | null = null;
  private playbackIdx = 0;
  paused = false;
  timeScale = 1;
  singleStep = false;
  freezeSim = false;
  skin: SkinId = 'catseye';
  autoRepeatJump = false;
  private groundRayO = new V3();
  private groundRayD = new V3();
  private ground = { point: new THREE.Vector3(), normal: new THREE.Vector3(), dist: 0 };
  private lastCountdown = -1;
  private disposed = false;
  respawnFade = 0;

  constructor(private engine: Engine, private input: Input, private hud: Hud, public hooks: PlayHooks = {}) {}

  async load(def: LevelDef, onProgress?: (f: number, label: string) => void): Promise<void> {
    const e = this.engine;
    this.level = compileLevel(def);
    await e.setupTheme(def.theme, onProgress);
    this.view = new LevelView(this.level, e.mats, e.assets);
    await this.view.build(e.quality, (f, l) => onProgress?.(0.15 + f * 0.7, l));
    e.scene.add(this.view.group);
    const brass = await e.mats.get('brass');
    const stone = await e.mats.get('travertine');
    this.items = new Items(def, brass, stone);
    e.scene.add(this.items.group);
    for (const s of def.signs ?? []) {
      const p = makePlaque(s.title, s.text, brass);
      p.position.set(...s.pos);
      p.position.y += 1.25;
      p.rotation.y = (-s.yaw * Math.PI) / 180;
      p.rotation.x = -0.12;
      e.scene.add(p);
      this.extra.push(p);
    }
    this.marble = new MarbleView(e.quality.cubeRes);
    this.marble.cubeEvery = e.quality.cubeEvery;
    this.marble.setSkin(this.skin);
    this.marble.setCausticColor(new THREE.Color(SKINS.find((s) => s.id === this.skin)?.color ?? '#ffb14a'));
    e.scene.add(this.marble.group, this.marble.shadow, this.marble.caustic);
    e.prepareMaterials();
    onProgress?.(0.9, 'Warming shaders');
    this.restart();
    // Shader warm-up: compile everything that can appear during play, then render the cube once.
    await e.renderer.compileAsync(e.scene, e.cam.camera);
    // one full frame first so shadow maps exist before the reflection cube samples them
    this.frame(0);
    e.render(0);
    this.marble.updateCube(e.renderer, e.scene, true);
    onProgress?.(1, 'Ready');
  }

  restart(skipCountdown = false): void {
    this.session = new GameSession(this.level, { skipCountdown });
    this.session.marble.autoRepeatJump = this.autoRepeatJump;
    this.recorder.reset(this.level.def.id);
    this.playbackIdx = 0;
    this.stepper.reset();
    this.lastCountdown = -1;
    this.syncPrev();
    const m = this.session.marble;
    this.engine.cam.snap(new THREE.Vector3(m.p.x, m.p.y, m.p.z), this.level.def.start.yaw, new THREE.Vector3(m.g.x, m.g.y, m.g.z));
    this.hud.setGems(0, this.level.def.gems.length);
    this.hooks.onEvent?.('restart', {});
  }

  private syncPrev(): void {
    const m = this.session.marble;
    this.prevP.set(m.p.x, m.p.y, m.p.z);
    this.curP.copy(this.prevP);
    this.prevQ.set(m.q.x, m.q.y, m.q.z, m.q.w);
    this.curQ.copy(this.prevQ);
  }

  /** Build this tick's input from the devices (or the replay). */
  private buildInput(firstTickOfFrame: boolean): GameInput {
    const gi = this.gi;
    if (this.playback) {
      const r = this.playback;
      const i = this.playbackIdx++;
      if (i < r.frames.length) Object.assign(gi, r.frames[i]);
      else Object.assign(gi, emptyGameInput());
      return gi;
    }
    const [mx, my] = this.input.move();
    gi.moveX = mx;
    gi.moveY = my;
    this.engine.cam.forward(this.fwd);
    gi.camX = this.fwd.x; gi.camY = this.fwd.y; gi.camZ = this.fwd.z;
    gi.jump = this.input.isHeld('jump');
    gi.jumpPressed = firstTickOfFrame ? this.input.pressed('jump') : false;
    gi.usePressed = firstTickOfFrame ? this.input.pressed('use') : false;
    return quantizeInput(gi);
  }

  /** Per-frame update. dt in seconds (real time). */
  frame(dt: number): void {
    if (this.disposed) return;
    const e = this.engine;
    const s = this.session;
    let ticks = 0;
    if (!this.paused && !this.freezeSim) {
      ticks = this.stepper.advance(dt * this.timeScale);
      if (this.singleStep) { ticks = 1; this.singleStep = false; this.paused = true; }
    }
    for (let k = 0; k < ticks; k++) {
      const gi = this.buildInput(k === 0);
      this.prevP.copy(this.curP);
      this.prevQ.copy(this.curQ);
      if (!this.playback) this.recorder.push(gi);
      s.step(gi);
      const m = s.marble;
      this.curP.set(m.p.x, m.p.y, m.p.z);
      this.curQ.set(m.q.x, m.q.y, m.q.z, m.q.w);
      this.handleEvents();
      if (s.events.some((ev) => ev.type === 'respawn')) {
        // no interpolation across a teleport
        this.prevP.copy(this.curP);
        this.prevQ.copy(this.curQ);
      }
      if (s.finished) break;
    }
    if (ticks === 0 && !this.paused) {
      // keep edge-triggered presses from leaking into a later frame
      this.input.pressed('jump');
    }
    const a = this.stepper.alpha;
    this.renderP.lerpVectors(this.prevP, this.curP, a);
    this.renderQ.slerpQuaternions(this.prevQ, this.curQ, a);
    this.view.syncMovers(a);

    const m = s.marble;
    this.vel.set(m.v.x, m.v.y, m.v.z);
    this.grav.set(m.g.x, m.g.y, m.g.z);
    if (!this.paused) {
      const [lx, ly] = this.input.look(dt);
      e.cam.rotate(lx, ly);
    }
    e.cam.update(dt, this.renderP, this.vel, this.grav, this.level.world);

    // ground probe for contact shadow / caustic
    this.groundRayO.set(this.renderP.x, this.renderP.y, this.renderP.z);
    this.groundRayD.set(m.g.x, m.g.y, m.g.z);
    const hit = this.level.world.raycast(this.groundRayO, this.groundRayD, 40, true);
    if (hit < 40) {
      this.ground.point.copy(this.renderP).addScaledVector(this.grav, hit);
      this.ground.normal.copy(this.grav).multiplyScalar(-1);
      this.ground.dist = hit;
      this.marble.update(this.renderP, this.renderQ, this.ground, e.sunDir, e.time);
    } else {
      this.marble.update(this.renderP, this.renderQ, null, e.sunDir, e.time);
    }
    this.items.update(e.time, dt, s.gems, s.powerups, s.allGems, s.checkpoint.index, e.cam.camera.position);
    e.updateLighting(this.renderP);

    // HUD
    const frozen = s.tick < s.freezeUntil;
    this.hud.setTime(s.time, frozen);
    this.hud.setGems(s.gemCount, s.gems.length);
    this.hud.setPower(s.slot, s.tick < s.featherUntil || frozen, this.input.lastDevice === 'pad');
    if (s.state === 'countdown') {
      const c = s.tick < Math.round(COUNTDOWN_TICKS / 2) ? 0 : 1;
      if (c !== this.lastCountdown) { this.lastCountdown = c; this.hud.big(c === 0 ? 'Ready' : 'Set', false, 1100); }
    }
    void FEATHER_TICKS; void FREEZE_TICKS;
  }

  private handleEvents(): void {
    const s = this.session;
    for (const ev of s.events) {
      switch (ev.type) {
        case 'go': this.hud.big('GO!', true, 700); break;
        case 'gem': {
          const left = s.gems.length - s.gemCount;
          this.hud.toast(left > 0 ? `Gem collected — <b>${left}</b> to go` : '<b>All gems!</b> The portal is open');
          break;
        }
        case 'checkpoint': this.hud.toast('<b>Checkpoint</b>'); break;
        case 'respawn': {
          const m = s.marble;
          this.engine.cam.snap(new THREE.Vector3(m.p.x, m.p.y, m.p.z), s.respawnYaw, new THREE.Vector3(m.g.x, m.g.y, m.g.z));
          this.respawnFade = 1;
          break;
        }
        case 'finish': {
          this.hooks.onFinish?.(s.time, this.recorder.finish(s.time, s.timerTicks));
          break;
        }
      }
      this.hooks.onEvent?.(ev.type, { ...ev });
    }
    for (let i = 0; i < s.marble.eventCount; i++) {
      const me = s.marble.events[i];
      if (me.type === 'impact' && me.speed > 8 && me.ny > 0.5) this.engine.cam.landingShake(me.speed);
      this.hooks.onEvent?.(`marble:${me.type}`, { ...me });
    }
  }

  requestRespawn(): void {
    if (this.session.state === 'playing') this.session.respawn();
    const m = this.session.marble;
    this.engine.cam.snap(new THREE.Vector3(m.p.x, m.p.y, m.p.z), this.session.respawnYaw, new THREE.Vector3(m.g.x, m.g.y, m.g.z));
    this.syncPrev();
  }

  get tickDt(): number {
    return TICK_DT;
  }

  dispose(): void {
    this.disposed = true;
    const e = this.engine;
    e.scene.remove(this.view.group, this.items.group, this.marble.group, this.marble.shadow, this.marble.caustic, ...this.extra);
    this.view.dispose();
    this.items.dispose();
    this.marble.dispose();
    for (const x of this.extra) x.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) { m.geometry.dispose(); } });
    this.extra = [];
  }
}
