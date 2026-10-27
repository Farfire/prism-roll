// Autopilot bot: drives a GameSession through the level's dev-only waypoints using only the real
// input interface (camera heading + stick + jump/use), no physics cheats. Used to record golden
// replays that prove every level can be finished, and to set par times.

import type { AutoWaypoint } from '../level/types';
import type { GameSession, GameInput } from './session';
import { emptyGameInput, quantizeInput } from './session';
import { PHYS } from '../physics/constants';

export class Autopilot {
  idx = 0;
  private waitUntil = -1;
  private jumpHold = 0;
  private lastRespawns = 0;
  /** After a flagged (precision) jump: bleed off speed in the air so the landing sticks. */
  private airBrake = false;
  private airTicks = 0;
  private arrived = -1;
  private readonly gi: GameInput = emptyGameInput();
  /** Proportional gain on the velocity error (higher = tighter lines, more braking). */
  gain = 1.4;

  constructor(private wps: AutoWaypoint[]) {}

  get done(): boolean {
    return this.idx >= this.wps.length;
  }

  /** Input for the next tick. */
  next(s: GameSession): GameInput {
    const gi = this.gi;
    Object.assign(gi, emptyGameInput());
    const m = s.marble;
    // gravity frame
    const gx = m.g.x, gy = m.g.y, gz = m.g.z;
    if (s.respawns !== this.lastRespawns) {
      this.lastRespawns = s.respawns;
      this.idx = this.nearest(s);
    }
    if (this.jumpHold > 0) { this.jumpHold--; gi.jump = true; }
    if (s.state !== 'playing' || this.done) {
      gi.camX = 0; gi.camY = 0; gi.camZ = -1;
      return quantizeInput(gi);
    }
    let wp = this.wps[this.idx];
    const px = m.p.x, py = m.p.y, pz = m.p.z;
    // horizontal offset to the waypoint (remove the gravity component)
    const offset = (w: AutoWaypoint) => {
      let dx = w.p[0] - px, dy = w.p[1] + PHYS.radius - py, dz = w.p[2] - pz;
      const d = dx * gx + dy * gy + dz * gz;
      dx -= gx * d; dy -= gy * d; dz -= gz * d;
      return [dx, dy, dz, Math.abs(d)] as const;
    };
    let [dx, dy, dz, vert] = offset(wp);
    let dist = Math.hypot(dx, dy, dz);
    // passed the waypoint along the path from the previous one?
    const prev = this.idx > 0 ? this.wps[this.idx - 1] : null;
    let passed = false;
    if (prev) {
      const sx = wp.p[0] - prev.p[0], sy = wp.p[1] - prev.p[1], sz = wp.p[2] - prev.p[2];
      const L2 = sx * sx + sy * sy + sz * sz;
      const t = ((px - prev.p[0]) * sx + (py - prev.p[1]) * sy + (pz - prev.p[2]) * sz) / Math.max(1e-6, L2);
      passed = t > 1 && !wp.jump && !wp.wait && wp.at === undefined && wp.r === undefined; // explicit radius = must reach (gems)
    }
    const r = wp.r ?? 1.0;
    if ((dist < r && vert < 2.2) || passed || this.arrived === this.idx) {
      this.arrived = this.idx; // stays arrived while waiting (a ride carries it away)
      if (wp.wait && this.waitUntil < 0) this.waitUntil = s.tick + Math.round(wp.wait * 240);
      if (wp.at !== undefined && s.time < wp.at) this.waitUntil = Math.max(this.waitUntil, s.tick + 1);
      if (this.waitUntil >= 0 && s.tick < this.waitUntil) {
        // hold position
      } else {
        this.waitUntil = -1;
        if (wp.jump && m.grounded) { gi.jumpPressed = true; gi.jump = true; this.jumpHold = 20; this.airBrake = true; this.airTicks = 0; }
        if (wp.use) gi.usePressed = true;
        if (!wp.jump || gi.jumpPressed) this.idx++;
        if (this.done) return quantizeInput(gi);
        wp = this.wps[this.idx];
        [dx, dy, dz, vert] = offset(wp);
        dist = Math.hypot(dx, dy, dz);
      }
    }
    // desired horizontal velocity toward the waypoint, slowing into tight arrivals
    const speedFrac = wp.speed ?? 1;
    const vmax = PHYS.maxRollVelocity * speedFrac;
    const arrive = !!wp.wait || wp.at !== undefined || this.idx === this.wps.length - 1;
    const vT = arrive ? Math.min(vmax, 2 + dist * 2.2) : vmax;
    const inv = dist > 1e-6 ? 1 / dist : 0;
    let vx = m.v.x, vy = m.v.y, vz = m.v.z;
    const vd = vx * gx + vy * gy + vz * gz;
    vx -= gx * vd; vy -= gy * vd; vz -= gz * vd;
    if (this.airBrake) {
      this.airTicks++;
      if (m.grounded && this.airTicks > 30) this.airBrake = false;
    }
    if (this.airBrake && !m.grounded && this.airTicks > 90) {
      const sp = Math.hypot(vx, vy, vz);
      if (sp > 1e-3) { gi.camX = -vx / sp; gi.camY = -vy / sp; gi.camZ = -vz / sp; gi.moveY = 1; }
      return quantizeInput(gi);
    }
    const holding = this.waitUntil >= 0;
    if (holding && wp.ride) return quantizeInput(gi);
    const ex = (holding ? 0 : dx * inv * vT) - vx, ey = (holding ? 0 : dy * inv * vT) - vy, ez = (holding ? 0 : dz * inv * vT) - vz;
    const e = Math.hypot(ex, ey, ez) * this.gain;
    if (e > 1e-4) {
      const k = 1 / Math.hypot(ex, ey, ez);
      gi.camX = ex * k; gi.camY = ey * k; gi.camZ = ez * k;
      gi.moveY = Math.min(1, e / 1.5);
    } else {
      gi.camX = dx * inv || 0; gi.camY = dy * inv || 0; gi.camZ = dz * inv || -1;
    }
    return quantizeInput(gi);
  }

  private nearest(s: GameSession): number {
    const p = s.marble.p;
    let best = 0, bd = Infinity;
    for (let i = 0; i < this.wps.length; i++) {
      const w = this.wps[i].p;
      const d = (w[0] - p.x) ** 2 + (w[1] - p.y) ** 2 + (w[2] - p.z) ** 2;
      if (d < bd) { bd = d; best = i; }
    }
    return best;
  }
}
