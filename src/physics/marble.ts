// The marble: a solid sphere driven by torque, coupled to the ground through Coulomb friction at
// the contact point (so it rolls rather than slides), with speculative contacts against the world.

import { PHYS, TICK_DT, SURFACES, SURFACE_IDS } from './constants';
import { V3, Quat, clamp } from './vec';
import { World, Contact } from './world';

export interface TickInput {
  /** Strafe (-1..1, right positive) */
  moveX: number;
  /** Forward (-1..1) */
  moveY: number;
  /** Camera forward vector (world space). Only its component in the gravity plane is used. */
  camX: number;
  camY: number;
  camZ: number;
  jump: boolean; // held
  jumpPressed: boolean; // edge
}

export function emptyInput(): TickInput {
  return { moveX: 0, moveY: 0, camX: 0, camY: 0, camZ: -1, jump: false, jumpPressed: false };
}

export type MarbleEventType = 'impact' | 'jump' | 'boost' | 'bumper' | 'gravity' | 'crush' | 'danger' | 'bounce';

export interface MarbleEvent {
  type: MarbleEventType;
  tick: number;
  speed: number;
  px: number; py: number; pz: number;
  nx: number; ny: number; nz: number;
  surf: number;
  mover: number;
  tri: number;
}

const MAX_EVENTS = 32;

export interface MarbleSnapshot {
  p: [number, number, number];
  v: [number, number, number];
  w: [number, number, number];
  q: [number, number, number, number];
  g: [number, number, number];
}

export class Marble {
  readonly r: number = PHYS.radius;
  readonly m: number = PHYS.mass;
  p = new V3();
  v = new V3();
  w = new V3(); // angular velocity
  q = new Quat();
  g = new V3(0, -1, 0); // unit gravity direction
  gravityScale = 1;
  airControlScale = 1;
  /** When false the marble ignores input (countdown). */
  controlEnabled = true;
  autoRepeatJump = false;

  /** Time-stamps in ticks. */
  tick = 0;
  lastContactTick = -1000;
  lastJumpTick = -1000;
  jumpBufferUntil = -1;
  lastNormal = new V3(0, 1, 0);
  grounded = false; // touching anything this tick
  onGround = false; // touching a floor-like surface (n·up > 0.6)
  groundSurf = 0;
  groundNormal = new V3(0, 1, 0);
  contactCount = 0;
  /** Last substep contacts (normals) for debug drawing. */
  debugNormals = new Float32Array(MAX_CONTACT_DEBUG * 3);
  debugCount = 0;
  slipSpeed = 0;
  crushed = false;
  touchedDanger = false;
  physicsSubsteps = 0;

  events: MarbleEvent[] = [];
  eventCount = 0;

  private tmp = new V3();
  private tmp2 = new V3();
  private tmp3 = new V3();
  private up = new V3();
  private dir = new V3();
  private axis = new V3();
  private force = new V3();
  private relV = new V3();
  private groundVel = new V3();
  private moverSpeed = 0;
  private prevV = new V3();
  private bounceShift = new V3();
  private lastImpactTick = -1000;
  private boostCooldown = new Map<number, number>();
  private crushTicks = 0;

  constructor(public world: World) {
    for (let i = 0; i < MAX_EVENTS; i++) {
      this.events.push({ type: 'impact', tick: 0, speed: 0, px: 0, py: 0, pz: 0, nx: 0, ny: 0, nz: 0, surf: 0, mover: -1, tri: -1 });
    }
  }

  reset(px: number, py: number, pz: number, gx = 0, gy = -1, gz = 0): void {
    this.p.set(px, py, pz);
    this.v.set(0, 0, 0);
    this.w.set(0, 0, 0);
    this.q.identity();
    this.g.set(gx, gy, gz).normalize();
    this.gravityScale = 1;
    this.airControlScale = 1;
    this.lastContactTick = -1000;
    this.lastJumpTick = -1000;
    this.jumpBufferUntil = -1;
    this.lastNormal.set(-gx, -gy, -gz);
    this.crushed = false;
    this.touchedDanger = false;
    this.crushTicks = 0;
    this.boostCooldown.clear();
  }

  snapshot(): MarbleSnapshot {
    return {
      p: [this.p.x, this.p.y, this.p.z],
      v: [this.v.x, this.v.y, this.v.z],
      w: [this.w.x, this.w.y, this.w.z],
      q: [this.q.x, this.q.y, this.q.z, this.q.w],
      g: [this.g.x, this.g.y, this.g.z],
    };
  }

  private emit(type: MarbleEventType, speed: number, ct: Contact | null): void {
    if (this.eventCount >= MAX_EVENTS) return;
    const e = this.events[this.eventCount++];
    e.type = type;
    e.tick = this.tick;
    e.speed = speed;
    if (ct) {
      e.px = ct.point.x; e.py = ct.point.y; e.pz = ct.point.z;
      e.nx = ct.n.x; e.ny = ct.n.y; e.nz = ct.n.z;
      e.surf = ct.surf; e.mover = ct.mover; e.tri = ct.tri;
    } else {
      e.px = this.p.x; e.py = this.p.y - this.r; e.pz = this.p.z;
      e.nx = -this.g.x; e.ny = -this.g.y; e.nz = -this.g.z;
      e.surf = 0; e.mover = -1; e.tri = -1;
    }
  }

  /** Advance one fixed 240 Hz tick. Events are cleared at the start of every tick. */
  step(input: TickInput): void {
    this.eventCount = 0;
    this.crushed = false;
    this.touchedDanger = false;
    const world = this.world;
    const tickT0 = this.tick * TICK_DT;

    // Jump buffering (edge-triggered unless auto-repeat).
    if (this.controlEnabled && (input.jumpPressed || (this.autoRepeatJump && input.jump))) {
      this.jumpBufferUntil = this.tick + Math.round(PHYS.jumpBuffer / TICK_DT);
    }

    // Substeps so the marble never travels more than maxSubstepTravel·r per substep relative to
    // anything it could touch (including fast movers sweeping toward it).
    this.moverSpeed = this.nearbyMoverSpeed(tickT0);
    const speed = this.v.length() + this.moverSpeed;
    let n = Math.ceil((speed * TICK_DT) / (PHYS.maxSubstepTravel * this.r));
    n = clamp(n, 1, PHYS.maxSubsteps);
    const h = TICK_DT / n;
    this.physicsSubsteps = n;
    this.grounded = false;
    this.onGround = false;

    for (let s = 0; s < n; s++) {
      const t0 = tickT0 + s * h;
      const t1 = tickT0 + (s + 1) * h;
      world.updateMovers(t1, t0);
      this.substep(input, h, t1);
    }

    if (this.grounded) this.lastContactTick = this.tick;

    // Jump: on contact or within coyote time, consuming the buffer.
    const coyoteTicks = Math.round(PHYS.coyoteTime / TICK_DT);
    if (this.controlEnabled && this.jumpBufferUntil >= this.tick && this.tick - this.lastJumpTick > coyoteTicks) {
      if (this.tick - this.lastContactTick <= coyoteTicks) {
        this.doJump();
      }
    }

    this.tick++;
  }

  /** Does the sphere's centre path over this substep come within r of the contact point? */
  private sweepHits(c: Contact, h: number): boolean {
    const rel = this.relV.subVectors(this.v, c.vSurf);
    const dx = this.p.x - c.point.x, dy = this.p.y - c.point.y, dz = this.p.z - c.point.z;
    const vv = rel.lengthSq() * h * h;
    let t = vv > 1e-18 ? -(dx * rel.x + dy * rel.y + dz * rel.z) * h / vv : 0;
    t = clamp(t, 0, 1);
    const ex = dx + rel.x * h * t, ey = dy + rel.y * h * t, ez = dz + rel.z * h * t;
    return ex * ex + ey * ey + ez * ez <= (this.r + 1e-4) * (this.r + 1e-4);
  }

  /** Max speed of mover surfaces near the marble over the coming tick (for substepping). */
  private nearbyMoverSpeed(t0: number): number {
    const world = this.world;
    if (!world.movers.length) return 0;
    world.updateMovers(t0 + TICK_DT, t0);
    let best = 0;
    for (const m of world.movers) {
      const reach = m.def.boundRadius + this.r + 2;
      if (m.pos.distanceToSq(this.p) > reach * reach && m.prevPos.distanceToSq(this.p) > reach * reach) continue;
      // velocity of the mover's material point at the marble, and at its far extent
      const v1 = m.pointVelocity(this.p, TICK_DT, this.tmp).length();
      const lin = this.tmp2.subVectors(m.pos, m.prevPos).length() / TICK_DT;
      // rotation: angle between prev and current orientation × bound radius
      const dq = Math.abs(m.quat.x * m.prevQuat.x + m.quat.y * m.prevQuat.y + m.quat.z * m.prevQuat.z + m.quat.w * m.prevQuat.w);
      const ang = 2 * Math.acos(Math.min(1, dq));
      const rot = (ang / TICK_DT) * m.def.boundRadius;
      best = Math.max(best, v1, lin + rot);
    }
    return Math.min(best, 400);
  }

  private doJump(): void {
    const n = this.lastNormal;
    // relative to the surface we're leaving (platforms keep their velocity)
    const vn = this.v.dot(n) - this.groundVel.dot(n);
    if (vn < PHYS.jumpImpulse) this.v.addScaled(n, PHYS.jumpImpulse - vn);
    this.lastJumpTick = this.tick;
    this.jumpBufferUntil = -1;
    this.emit('jump', PHYS.jumpImpulse, null);
    const e = this.events[this.eventCount - 1];
    if (e) {
      e.px = this.p.x - n.x * this.r; e.py = this.p.y - n.y * this.r; e.pz = this.p.z - n.z * this.r;
      e.nx = n.x; e.ny = n.y; e.nz = n.z;
    }
  }

  private substep(input: TickInput, h: number, t: number): void {
    const world = this.world;
    const r = this.r;
    const up = this.up.set(-this.g.x, -this.g.y, -this.g.z);

    // 1. Contacts at the current position (speculative: include surfaces we could reach this substep).
    const travel = (this.v.length() + this.moverSpeed) * h;
    const range = PHYS.contactMargin + travel * 1.5 + 0.002;
    const nc = world.collide(this.p, r, range, h);
    const cs = world.contacts;

    // 2. Depenetration (positional), iterated for multi-contact corners.
    for (let it = 0; it < 4; it++) {
      let any = false;
      for (let i = 0; i < nc; i++) {
        const c = cs[i];
        if (c.gap < -PHYS.slop) {
          const push = -c.gap - PHYS.slop * 0.5;
          this.p.addScaled(c.n, push);
          for (let j = 0; j < nc; j++) cs[j].gap += push * c.n.dot(cs[j].n);
          any = true;
        }
      }
      if (!any) break;
    }
    // Crush check: deep, opposing penetration that survived correction.
    let deep = 0;
    for (let i = 0; i < nc; i++) {
      const c = cs[i];
      if (c.gap < -PHYS.crushDepth) deep++;
      if (c.mover >= 0 && world.movers[c.mover].def.canCrush) {
        for (let j = 0; j < nc; j++) {
          if (j !== i && cs[j].n.dot(c.n) < -0.5 && c.gap < 0.01 && cs[j].gap < 0.01) {
            const vs = c.vSurf.dot(c.n) - cs[j].vSurf.dot(c.n);
            if (vs > 0.5) deep++;
          }
        }
      }
    }
    this.crushTicks = deep > 0 ? this.crushTicks + 1 : 0;
    if (this.crushTicks > 2) {
      this.crushed = true;
      this.emit('crush', 0, null);
    }

    // Touching contacts (for control, jumping and gravity surfaces).
    let touching = 0;
    let bestUp = -2;
    let bestIdx = -1;
    let gravIdx = -1;
    let gravBest = -2;
    const avgN = this.tmp3.set(0, 0, 0);
    this.groundVel.set(0, 0, 0);
    for (let i = 0; i < nc; i++) {
      const c = cs[i];
      if (c.gap > PHYS.contactMargin) continue;
      touching++;
      avgN.add(c.n);
      this.groundVel.add(c.vSurf);
      const d = c.n.dot(up);
      if (d > bestUp) { bestUp = d; bestIdx = i; }
      const kind = SURFACE_IDS[c.surf];
      if (kind === 'gravity') {
        // hysteresis: follow the gravity surface best aligned with the current up only
        if (d > gravBest) { gravBest = d; gravIdx = i; }
      } else if (kind === 'danger') {
        this.touchedDanger = true;
      }
      if (world.movers.length && c.mover >= 0) {
        const mv = world.movers[c.mover];
        if (mv.def.trigger === 'touch' && mv.triggerTime === Infinity) mv.triggerTime = t;
      }
    }
    if (gravIdx >= 0) {
      const c = cs[gravIdx];
      const ng = this.tmp.copy(c.n).scale(-1);
      if (ng.dot(this.g) < 0.9994) this.emit('gravity', 0, c);
      this.g.copy(ng);
      up.copy(c.n);
    }
    if (touching > 0) {
      this.groundVel.scale(1 / touching);
      this.grounded = true;
      this.lastNormal.copy(avgN.normalize());
      const gc = cs[bestIdx];
      this.groundSurf = gc.surf;
      this.groundNormal.copy(gc.n);
      if (bestUp > 0.6) this.onGround = true;
    }
    this.contactCount = touching;
    this.debugCount = 0;
    for (let i = 0; i < nc && this.debugCount < MAX_CONTACT_DEBUG; i++) {
      if (cs[i].gap > PHYS.contactMargin) continue;
      this.debugNormals[this.debugCount * 3] = cs[i].n.x;
      this.debugNormals[this.debugCount * 3 + 1] = cs[i].n.y;
      this.debugNormals[this.debugCount * 3 + 2] = cs[i].n.z;
      this.debugCount++;
    }

    // 3. External forces: gravity, force volumes, air control.
    const gmag = PHYS.gravity * this.gravityScale;
    this.v.addScaled(this.g, gmag * h);
    const fv = world.forceAt(this.p, t, this.force);
    if (fv.x !== 0 || fv.y !== 0 || fv.z !== 0) this.v.addScaled(fv, h);

    // Desired direction in the gravity plane, camera relative.
    const hasInput = this.controlEnabled && (input.moveX !== 0 || input.moveY !== 0);
    let inputMag = 0;
    const dir = this.dir.set(0, 0, 0);
    if (hasInput) {
      const fwd = this.tmp.set(input.camX, input.camY, input.camZ).projectOnPlane(up);
      if (fwd.lengthSq() < 1e-10) {
        // Camera looking straight along gravity: pick any perpendicular.
        fwd.set(1, 0, 0).projectOnPlane(up);
        if (fwd.lengthSq() < 1e-10) fwd.set(0, 0, 1).projectOnPlane(up);
      }
      fwd.normalize();
      const right = this.tmp2.crossVectors(fwd, up); // right-handed: fwd × up = right
      dir.addScaled(fwd, input.moveY).addScaled(right, input.moveX);
      inputMag = Math.min(1, dir.length());
      if (inputMag > 1e-6) dir.normalize();
    }

    if (touching > 0) {
      this.applyDrive(dir, inputMag, up, h, cs[bestIdx]);
    } else if (inputMag > 0) {
      this.v.addScaled(dir, PHYS.airAcceleration * this.airControlScale * inputMag * h);
    }

    // 4. Velocity solve (normal), sequential impulses with speculative targets.
    let impactSpeed = 0;
    let impactIdx = -1;
    for (let i = 0; i < nc; i++) {
      const c = cs[i];
      c.impulse = 0;
      const vn = this.relV.subVectors(this.v, c.vSurf).dot(c.n);
      const gap = Math.max(c.gap, 0);
      c.target = -gap / h;
      if (gap > 1e-6 && !c.isFace && !this.sweepHits(c, h)) {
        // the straight path clears this edge/vertex: no constraint (avoids ghost hits)
        c.target = -1e9;
        continue;
      }
      if (vn < 0 && vn * h <= -gap + 1e-9) {
        // Will reach the surface during this substep: resolve as impact.
        const mat = SURFACES[SURFACE_IDS[c.surf]];
        const approach = -vn;
        let out = 0;
        // Rolling into a gently angled surface (ramp foot, banked turn) is a transition, not a
        // collision: if we were just rolling on a surface with a similar normal, don't bounce.
        const rollingTransition = mat.kind !== 'bouncy' && approach < 8 &&
          this.tick - this.lastContactTick <= 1 && this.lastNormal.dot(c.n) > 0.7;
        if (approach > PHYS.minBounceVelocity && !rollingTransition) {
          out = approach * mat.restitution;
          if (mat.kind === 'bouncy' && approach > 2) out = Math.max(out, mat.minBounceSpeed ?? 0);
          // Keep resting/rolling contacts quiet: no restitution for tiny approach speeds.
          if (approach < 1.0 && mat.kind !== 'bouncy') out *= clamp((approach - PHYS.minBounceVelocity) / 0.9, 0, 1);
        }
        // Without a bounce, close the gap exactly (the marble lands on the surface this substep).
        c.target = out > 0 ? out : -gap / h;
        if (approach > impactSpeed) { impactSpeed = approach; impactIdx = i; }
        // The speculative contact bounces up to one substep early; shift the position back so
        // the reflection happens exactly at the surface (keeps bounce heights exact).
        if (out > 0 && gap > 0) this.bounceShift.addScaled(c.n, -gap * (1 + out / approach));
      }
    }
    // Gauss-Seidel converges slowly for nearly opposing normals (acute grooves): iterate more
    // when there are several contacts (cheap: contact counts are tiny).
    const iters = nc >= 2 ? 48 : 4;
    for (let it = 0; it < iters; it++) {
      for (let i = 0; i < nc; i++) {
        const c = cs[i];
        if (c.target < -1e8) continue;
        const vn = this.relV.subVectors(this.v, c.vSurf).dot(c.n);
        let lambda = this.m * (c.target - vn);
        const acc = Math.max(c.impulse + lambda, 0);
        lambda = acc - c.impulse;
        c.impulse = acc;
        if (lambda !== 0) this.v.addScaled(c.n, lambda / this.m);
      }
    }
    if (impactIdx >= 0 && impactSpeed > PHYS.impactEventSpeed && this.tick - this.lastImpactTick > 6) {
      this.lastImpactTick = this.tick;
      this.emit('impact', impactSpeed, cs[impactIdx]);
    }
    // Arcade touch: on a wall hit while rolling, reflect the rolling spin with the velocity, so
    // the marble rolls away from the wall instead of being dragged back by its own spin.
    if (impactIdx >= 0 && impactSpeed > 1.5 && touching > 0) {
      const c = cs[impactIdx];
      const nd = c.n.dot(up);
      if (nd < 0.6 && nd > -0.6) {
        const nh = this.tmp.copy(c.n).addScaled(up, -nd).normalize();
        // velocity implied by the spin for a ground contact below the center: ω × (up·r)
        const w = this.w;
        const vrx = (w.y * up.z - w.z * up.y) * r, vry = (w.z * up.x - w.x * up.z) * r, vrz = (w.x * up.y - w.y * up.x) * r;
        const vrn = vrx * nh.x + vry * nh.y + vrz * nh.z;
        if (vrn < 0) {
          const e = SURFACES[SURFACE_IDS[c.surf]].restitution;
          const k = (-(1 + Math.min(e, 1)) * vrn) / r;
          // Δω = up × (k·nh)
          w.x += (up.y * nh.z - up.z * nh.y) * k;
          w.y += (up.z * nh.x - up.x * nh.z) * k;
          w.z += (up.x * nh.y - up.y * nh.x) * k;
        }
      }
    }

    // 5. Special surfaces (bumpers, boost pads).
    for (let i = 0; i < nc; i++) {
      const c = cs[i];
      if (c.gap > PHYS.contactMargin) continue;
      const kind = SURFACE_IDS[c.surf];
      if (kind === 'bumper') {
        const mat = SURFACES.bumper;
        const vn = this.relV.subVectors(this.v, c.vSurf).dot(c.n);
        const want = mat.bumperSpeed ?? 12;
        if (vn < want) {
          this.v.addScaled(c.n, want - vn);
          this.emit('bumper', want, c);
        }
      } else if (kind === 'boost') {
        const key = (c.mover + 1) * 1000003 + c.tri;
        const until = this.boostCooldown.get(key) ?? -1;
        const bd = c.boostDir;
        if (bd.lengthSq() > 0.5) {
          const along = this.v.dot(bd);
          const want = SURFACES.boost.boostSpeed ?? 24;
          if (along < want) this.v.addScaled(bd, want - along);
          if (this.tick > until) {
            this.emit('boost', want, c);
          }
          this.boostCooldown.set(key, this.tick + 60);
        }
      }
    }

    // 6. Friction at each contact: couples spin and linear velocity (rolling).
    this.slipSpeed = 0;
    for (let i = 0; i < nc; i++) {
      const c = cs[i];
      if (c.impulse <= 0) continue;
      // Wall hits are resolved without friction (the spin is reflected above instead), so
      // tangential speed is preserved and there's no odd vertical kick off the wall.
      if (impactIdx === i && impactSpeed > 1.5 && Math.abs(c.n.dot(up)) < 0.6) continue;
      this.applyFriction(c);
    }

    // Multi-contact equilibrium (grooves, corners): if the net change over this substep is ~0
    // and the marble is nearly still, settle it exactly (no residual solver velocity).
    if (inputMag === 0 && touching >= 2 && avgN.dot(up) > 0.3) {
      const rel = this.relV.subVectors(this.v, this.groundVel);
      const dv = this.tmp2.subVectors(this.v, this.prevV).length();
      if (rel.length() < 0.05 && this.w.length() * r < 0.05 && dv < 1.0 * h + 1e-9) {
        this.v.copy(this.groundVel);
        this.w.set(0, 0, 0);
      }
    }
    this.prevV.copy(this.v);

    // Safety clamp (never reached in normal play).
    const sp = this.v.length();
    if (sp > 150) this.v.scale(150 / sp);

    // 7. Integrate.
    this.p.addScaled(this.v, h);
    if (this.bounceShift.x !== 0 || this.bounceShift.y !== 0 || this.bounceShift.z !== 0) {
      this.p.add(this.bounceShift);
      this.bounceShift.set(0, 0, 0);
    }
    this.q.integrate(this.w, h);
  }

  /** Torque-driven control, direct braking and rolling resistance. */
  private applyDrive(dir: V3, inputMag: number, up: V3, h: number, ground: Contact): void {
    const r = this.r;
    const w = this.w;
    // Angular velocity component in the plane perpendicular to up (rolling part).
    const wUp = w.dot(up);
    const wp = this.tmp.copy(w).addScaled(up, -wUp);
    const kind = SURFACE_IDS[ground.surf];
    const mat = SURFACES[kind];
    const rel = this.relV.subVectors(this.v, ground.vSurf).projectOnPlane(up);
    if (inputMag > 1e-6) {
      const axis = this.axis.crossVectors(up, dir).normalize(); // roll axis for direction dir
      const vAlong = rel.dot(dir);
      if (vAlong < -0.05) {
        // Braking: a rolling-consistent deceleration (changes v and ω together, so it never
        // causes slip). Real friction alone could not stop the marble this quickly.
        const dv = Math.min(PHYS.brakingAcceleration * Math.min(1, mat.friction) * inputMag * h, -vAlong);
        this.v.addScaled(dir, dv);
        w.addScaled(axis, dv / r);
        return;
      }
      const s = wp.dot(axis);
      const maxW = (PHYS.maxRollVelocity / r) * inputMag;
      const targetS = s > maxW ? s : maxW; // never brake when already faster in the wanted direction
      const dx = axis.x * targetS - wp.x, dy = axis.y * targetS - wp.y, dz = axis.z * targetS - wp.z;
      const dl = Math.sqrt(dx * dx + dy * dy + dz * dz);
      if (dl > 1e-9) {
        const step = Math.min(dl, PHYS.angularAcceleration * h);
        w.x += (dx / dl) * step; w.y += (dy / dl) * step; w.z += (dz / dl) * step;
      }
    } else if (kind !== 'ice') {
      // Rolling resistance (fades out on slopes so inclines roll freely; grip holds everywhere).
      const grip = kind === 'grip';
      const cosSlope = ground.n.dot(up);
      const c0 = Math.cos((PHYS.resistanceSlopeStart * Math.PI) / 180);
      const c1 = Math.cos((PHYS.resistanceSlopeEnd * Math.PI) / 180);
      const f = grip ? 1 : clamp((cosSlope - c1) / (c0 - c1), 0, 1);
      if (f <= 0) return;
      const spd = rel.length();
      const wl = wp.length();
      const settle = 0.03 + PHYS.gravity * this.gravityScale * h * 1.05;
      if (spd < settle && wl * r < settle && f >= 1) {
        // Settle completely at very low speed: no creeping. Remove the motion tangential to the
        // ground (relative to it) and the rolling spin.
        const relN = this.tmp2.subVectors(this.v, ground.vSurf).projectOnPlane(ground.n);
        this.v.sub(relN);
        w.sub(wp);
        return;
      }
      if (wl > 1e-9) {
        const decel = grip ? PHYS.gripResistance : (PHYS.rollingResistanceBase + PHYS.rollingResistanceLinear * spd) * f;
        // Torque that yields linear deceleration `decel` once friction couples it (Δω = 3.5·a/r).
        const step = Math.min(wl, ((3.5 * decel) / r) * h);
        w.addScaled(wp, -step / wl);
      }
    }
  }

  private applyFriction(c: Contact): void {
    const r = this.r;
    const n = c.n;
    // slip velocity at the contact point: v_rel + ω × (−n r)
    const rc = this.tmp.copy(n).scale(-r);
    const wx = this.w;
    const sx = wx.y * rc.z - wx.z * rc.y;
    const sy = wx.z * rc.x - wx.x * rc.z;
    const sz = wx.x * rc.y - wx.y * rc.x;
    const vc = this.relV.subVectors(this.v, c.vSurf);
    vc.x += sx; vc.y += sy; vc.z += sz;
    const vn = vc.dot(n);
    vc.addScaled(n, -vn); // tangential slip
    const slip = vc.length();
    if (slip < 1e-12) return;
    if (slip > this.slipSpeed) this.slipSpeed = slip;
    const mat = SURFACES[SURFACE_IDS[c.surf]];
    // impulse needed to stop slip: J = m·slip/3.5 for a solid sphere
    const need = (this.m * slip) / 3.5;
    const maxStatic = PHYS.staticFriction * mat.friction * c.impulse;
    let J: number;
    if (need <= maxStatic) J = need;
    else J = PHYS.kineticFriction * mat.friction * c.impulse;
    // apply along −slip direction
    const jx = (-vc.x / slip) * J, jy = (-vc.y / slip) * J, jz = (-vc.z / slip) * J;
    this.v.x += jx / this.m; this.v.y += jy / this.m; this.v.z += jz / this.m;
    // Δω = I⁻¹ (rc × J), I = 2/5 m r²
    const k = 5 / (2 * this.m * r * r);
    this.w.x += k * (rc.y * jz - rc.z * jy);
    this.w.y += k * (rc.z * jx - rc.x * jz);
    this.w.z += k * (rc.x * jy - rc.y * jx);
  }

  // ---- Power-up hooks (called by the game layer at tick boundaries) ----

  superJump(): void {
    const up = this.tmp.set(-this.g.x, -this.g.y, -this.g.z);
    const want = PHYS.jumpImpulse * 2.5;
    const vu = this.v.dot(up);
    if (vu < want) this.v.addScaled(up, want - vu);
    this.lastJumpTick = this.tick;
  }

  superSpeed(camX: number, camY: number, camZ: number): void {
    const up = this.up.set(-this.g.x, -this.g.y, -this.g.z);
    const f = this.tmp.set(camX, camY, camZ).projectOnPlane(up);
    if (f.lengthSq() < 1e-10) return;
    f.normalize();
    this.v.addScaled(f, 20);
  }
}

const MAX_CONTACT_DEBUG = 8;
