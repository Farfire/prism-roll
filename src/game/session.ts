// Deterministic game rules on top of the physics: countdown, timer, gems, checkpoints, power-ups,
// finish, respawn. Pure TS (runs headless for replays and tests). One step() = one 240 Hz tick.

import { Marble, TickInput, emptyInput } from '../physics/marble';
import { TICK_DT, TICK_RATE, PHYS } from '../physics/constants';
import { V3 } from '../physics/vec';
import type { CompiledLevel } from '../level/compile';
import type { PowerUpType, Vec3 } from '../level/types';

export interface GameInput extends TickInput {
  usePressed: boolean;
}

export function emptyGameInput(): GameInput {
  return { ...emptyInput(), usePressed: false };
}

/** Quantise an input in place exactly as it is stored in replays (live == replay, bit for bit). */
export function quantizeInput(i: GameInput): GameInput {
  i.moveX = Math.round(Math.max(-1, Math.min(1, i.moveX)) * 127) / 127;
  i.moveY = Math.round(Math.max(-1, Math.min(1, i.moveY)) * 127) / 127;
  i.camX = Math.fround(i.camX);
  i.camY = Math.fround(i.camY);
  i.camZ = Math.fround(i.camZ);
  return i;
}

export type GameState = 'intro' | 'countdown' | 'playing' | 'finished';

export type GameEventType =
  | 'countdown' | 'go' | 'gem' | 'allGems' | 'powerup' | 'usePowerup' | 'checkpoint' | 'respawn' | 'finish' | 'outOfBounds' | 'powerupEnd';

export interface GameEvent {
  type: GameEventType;
  tick: number;
  index: number; // gem index / checkpoint index / countdown number
  pos: Vec3;
  power?: PowerUpType;
}

export const COUNTDOWN_TICKS = Math.round(2.4 * TICK_RATE); // Ready (0) – Set (1.2 s) – GO (2.4 s)
const GEM_RADIUS = 0.8;
const POWERUP_RADIUS = 0.85;
const FINISH_RADIUS = 1.3;
const CHECKPOINT_RADIUS = 1.8;
export const FEATHER_TICKS = 5 * TICK_RATE;
export const FREEZE_TICKS = 5 * TICK_RATE;

interface CheckpointState {
  index: number;
  pos: V3;
  yaw: number;
  gravity: V3;
  gems: boolean[];
  powerup: PowerUpType | null;
}

export class GameSession {
  readonly marble: Marble;
  state: GameState = 'countdown';
  /** Ticks since the session started (countdown included). */
  tick = 0;
  /** Elapsed timer ticks (stops during time freeze, starts at GO). */
  timerTicks = 0;
  gems: boolean[];
  gemCount = 0;
  powerups: boolean[]; // collected (respawn after a while)
  powerupRespawnAt: number[];
  slot: PowerUpType | null = null;
  featherUntil = -1;
  freezeUntil = -1;
  checkpoint: CheckpointState;
  checkpointsReached: boolean[];
  respawns = 0;
  finishTick = -1;
  events: GameEvent[] = [];
  /** Camera yaw requested on respawn (degrees). */
  respawnYaw: number;
  private tmp = new V3();

  constructor(public level: CompiledLevel, opts: { skipCountdown?: boolean } = {}) {
    const d = level.def;
    this.marble = new Marble(level.world);
    this.gems = d.gems.map(() => false);
    this.powerups = (d.powerups ?? []).map(() => false);
    this.powerupRespawnAt = (d.powerups ?? []).map(() => -1);
    this.checkpointsReached = (d.checkpoints ?? []).map(() => false);
    this.checkpoint = {
      index: -1, pos: new V3(...d.start.pos), yaw: d.start.yaw, gravity: new V3(0, -1, 0), gems: [...this.gems], powerup: null,
    };
    this.respawnYaw = d.start.yaw;
    this.placeAt(this.checkpoint);
    if (opts.skipCountdown) {
      this.tick = COUNTDOWN_TICKS;
      this.state = 'playing';
    }
    this.marble.controlEnabled = this.state === 'playing';
  }

  get finished(): boolean {
    return this.state === 'finished';
  }

  /** Timer in seconds. */
  get time(): number {
    return this.timerTicks * TICK_DT;
  }

  get allGems(): boolean {
    return this.gemCount === this.gems.length;
  }

  private emit(type: GameEventType, index: number, pos: Vec3 | V3, power?: PowerUpType): void {
    const p: Vec3 = pos instanceof V3 ? [pos.x, pos.y, pos.z] : [pos[0], pos[1], pos[2]];
    this.events.push({ type, tick: this.tick, index, pos: p, power });
  }

  private placeAt(cp: CheckpointState): void {
    const up = this.tmp.copy(cp.gravity).scale(-1);
    this.marble.reset(cp.pos.x + up.x * PHYS.radius, cp.pos.y + up.y * PHYS.radius + 0.05, cp.pos.z + up.z * PHYS.radius, cp.gravity.x, cp.gravity.y, cp.gravity.z);
    // movers with touch triggers reset on respawn so collapsing paths come back
    for (const m of this.level.world.movers) if (m.def.trigger === 'touch') m.triggerTime = Infinity;
  }

  respawn(): void {
    const cp = this.checkpoint;
    // restore gem state as it was at the checkpoint
    for (let i = 0; i < this.gems.length; i++) this.gems[i] = cp.gems[i];
    this.gemCount = this.gems.filter(Boolean).length;
    this.slot = cp.powerup;
    this.featherUntil = -1;
    this.marble.gravityScale = 1;
    this.marble.airControlScale = 1;
    this.placeAt(cp);
    this.respawnYaw = cp.yaw;
    this.respawns++;
    this.emit('respawn', cp.index, cp.pos);
  }

  step(input: GameInput): void {
    this.events.length = 0;
    const m = this.marble;
    const d = this.level.def;
    if (this.state === 'countdown') {
      const t = this.tick;
      if (t === 0) this.emit('countdown', 3, d.start.pos);
      if (t === Math.round(COUNTDOWN_TICKS / 2)) this.emit('countdown', 2, d.start.pos);
      if (t >= COUNTDOWN_TICKS) {
        this.state = 'playing';
        m.controlEnabled = true;
        this.emit('go', 0, d.start.pos);
      }
    }
    // Power-up use (edge)
    if (this.state === 'playing' && input.usePressed && this.slot) {
      const p = this.slot;
      this.slot = null;
      if (p === 'superJump') m.superJump();
      else if (p === 'superSpeed') m.superSpeed(input.camX, input.camY, input.camZ);
      else if (p === 'featherFall') this.featherUntil = this.tick + FEATHER_TICKS;
      else if (p === 'timeFreeze') this.freezeUntil = this.tick + FREEZE_TICKS;
      this.emit('usePowerup', 0, m.p, p);
    }
    const feather = this.tick < this.featherUntil;
    m.gravityScale = feather ? 0.35 : 1;
    m.airControlScale = feather ? 2.2 : 1;
    if (this.featherUntil >= 0 && this.tick === this.featherUntil) this.emit('powerupEnd', 0, m.p, 'featherFall');

    m.step(input);
    this.tick++;
    if (this.state === 'playing') {
      if (this.tick > this.freezeUntil) this.timerTicks++;
      else if (this.tick === this.freezeUntil) this.emit('powerupEnd', 0, m.p, 'timeFreeze');
    }
    if (this.state !== 'playing') {
      if (this.state === 'finished') return;
      return;
    }

    const p = m.p;
    // Gems
    for (let i = 0; i < d.gems.length; i++) {
      if (this.gems[i]) continue;
      const g = d.gems[i];
      const dx = p.x - g[0], dy = p.y - g[1], dz = p.z - g[2];
      if (dx * dx + dy * dy + dz * dz < GEM_RADIUS * GEM_RADIUS) {
        this.gems[i] = true;
        this.gemCount++;
        this.emit('gem', i, g);
        if (this.allGems) this.emit('allGems', i, d.finish.pos);
      }
    }
    // Power-ups (respawn 8 s after pickup so they're always available after a fall)
    const pus = d.powerups ?? [];
    for (let i = 0; i < pus.length; i++) {
      if (this.powerups[i]) {
        if (this.tick >= this.powerupRespawnAt[i]) this.powerups[i] = false;
        continue;
      }
      const q = pus[i].pos;
      const dx = p.x - q[0], dy = p.y - q[1], dz = p.z - q[2];
      if (dx * dx + dy * dy + dz * dz < POWERUP_RADIUS * POWERUP_RADIUS) {
        this.powerups[i] = true;
        this.powerupRespawnAt[i] = this.tick + 8 * TICK_RATE;
        this.slot = pus[i].type;
        this.emit('powerup', i, q, pus[i].type);
      }
    }
    // Checkpoints
    const cps = d.checkpoints ?? [];
    for (let i = 0; i < cps.length; i++) {
      if (i <= this.checkpoint.index) continue;
      const c = cps[i].pos;
      const dx = p.x - c[0], dy = p.y - c[1], dz = p.z - c[2];
      if (dx * dx + dz * dz < CHECKPOINT_RADIUS * CHECKPOINT_RADIUS && Math.abs(dy) < 2.2) {
        const gv = cps[i].gravity ?? [0, -1, 0];
        this.checkpoint = { index: i, pos: new V3(...c), yaw: cps[i].yaw, gravity: new V3(...gv), gems: [...this.gems], powerup: this.slot };
        this.checkpointsReached[i] = true;
        this.emit('checkpoint', i, c);
      }
    }
    // Finish
    if (this.allGems) {
      const f = d.finish.pos;
      const dx = p.x - f[0], dy = p.y - f[1], dz = p.z - f[2];
      if (dx * dx + dz * dz < FINISH_RADIUS * FINISH_RADIUS && dy > -0.6 && dy < 2.5) {
        this.state = 'finished';
        this.finishTick = this.tick;
        m.controlEnabled = false;
        this.emit('finish', 0, f);
        return;
      }
    }
    // Out of bounds / crushed / hazards
    const w = this.level.world;
    const out = p.y < w.killY || p.x < w.boundsMin.x || p.x > w.boundsMax.x || p.y > w.boundsMax.y || p.z < w.boundsMin.z || p.z > w.boundsMax.z;
    if (out || m.crushed || m.touchedDanger) {
      this.emit('outOfBounds', 0, p);
      this.respawn();
    }
  }
}
