// Collision world: one static triangle mesh, kinematic movers (mesh or sphere colliders whose
// transform is a pure function of simulation time + trigger state), and force volumes.

import { TriMesh, closestPointOnTri, rayTriangle, Region } from './mesh';
import { V3, Quat, rotateVec, rotateVecInv } from './vec';

export interface Contact {
  n: V3; // contact normal (points from surface to marble center)
  point: V3; // contact point on the surface
  gap: number; // distance from sphere surface to contact (negative = penetration)
  surf: number;
  vSurf: V3; // surface velocity at the contact point
  isFace: boolean;
  faceN: V3; // face normal of the source triangle
  mover: number; // -1 static
  tri: number;
  boostDir: V3;
  impulse: number; // accumulated normal impulse this substep
  target: number; // velocity target for normal solve
}

function makeContact(): Contact {
  return {
    n: new V3(), point: new V3(), gap: 0, surf: 0, vSurf: new V3(), isFace: false, faceN: new V3(),
    mover: -1, tri: -1, boostDir: new V3(), impulse: 0, target: 0,
  };
}

export type MoverMotion = (t: number, triggerTime: number, pos: V3, quat: Quat) => void;

export interface MoverDef {
  /** Local-space collision mesh (omit for sphere colliders). */
  mesh?: TriMesh;
  /** Sphere collider radius (rolling boulders). */
  sphereRadius?: number;
  sphereSurface?: number;
  motion: MoverMotion;
  /** Trigger kind: 'touch' starts the mover's clock when the marble touches it. */
  trigger?: 'touch' | 'none';
  /** Local bounding sphere radius around the mover origin (for broad-phase). */
  boundRadius: number;
  /** Crushing contacts against this mover respawn the marble (pistons). */
  canCrush?: boolean;
}

export class Mover {
  pos = new V3();
  quat = new Quat();
  prevPos = new V3();
  prevQuat = new Quat();
  /** Simulation time at which the trigger fired; Infinity if not triggered. */
  triggerTime = Infinity;
  constructor(public def: MoverDef, public index: number) {}

  update(t: number, prevT: number): void {
    this.def.motion(prevT, this.triggerTime, this.prevPos, this.prevQuat);
    this.def.motion(t, this.triggerTime, this.pos, this.quat);
  }

  /** Velocity of the surface point at world position p. */
  pointVelocity(p: V3, h: number, out: V3): V3 {
    // local coordinates in the current frame, then where that local point was in the previous frame
    out.subVectors(p, this.pos);
    rotateVecInv(this.quat, out, out);
    rotateVec(this.prevQuat, out, out);
    out.add(this.prevPos);
    out.subVectors(p, out).scale(1 / h);
    return out;
  }
}

export interface ForceVolume {
  /** Center and half extents of an oriented box. */
  center: V3;
  half: V3;
  quat: Quat;
  /** Acceleration (world space, u/s²) applied while the marble center is inside. */
  accel: V3;
  /** Optional on/off cycle in seconds (gusts). */
  period?: number;
  duty?: number;
  phase?: number;
}

const MAX_CANDIDATES = 4096;
export const MAX_CONTACTS = 64;

export class World {
  movers: Mover[] = [];
  forces: ForceVolume[] = [];
  killY = -50;
  /** Axis-aligned bounds; leaving them respawns the marble. */
  boundsMin = new V3(-1e4, -1e4, -1e4);
  boundsMax = new V3(1e4, 1e4, 1e4);

  private cand = new Int32Array(MAX_CANDIDATES);
  private q = new V3();
  private lc = new V3();
  private tmp = new V3();
  private tmp2 = new V3();
  readonly contacts: Contact[] = [];
  contactCount = 0;

  constructor(public staticMesh: TriMesh) {
    for (let i = 0; i < MAX_CONTACTS; i++) this.contacts.push(makeContact());
  }

  addMover(def: MoverDef): Mover {
    const m = new Mover(def, this.movers.length);
    def.motion(0, Infinity, m.pos, m.quat);
    m.prevPos.copy(m.pos); m.prevQuat.copy(m.quat);
    this.movers.push(m);
    return m;
  }

  updateMovers(t: number, prevT: number): void {
    for (let i = 0; i < this.movers.length; i++) this.movers[i].update(t, prevT);
  }

  /**
   * Gather contacts for a sphere at c with radius r, considering surfaces within r + range.
   * h is the substep length (used for surface velocity of movers).
   */
  collide(c: V3, r: number, range: number, h: number): number {
    this.contactCount = 0;
    this.collideMesh(this.staticMesh, -1, c, r, range, h);
    for (let i = 0; i < this.movers.length; i++) {
      const m = this.movers[i];
      const dx = c.x - m.pos.x, dy = c.y - m.pos.y, dz = c.z - m.pos.z;
      const reach = m.def.boundRadius + r + range;
      if (dx * dx + dy * dy + dz * dz > reach * reach) continue;
      if (m.def.mesh) this.collideMesh(m.def.mesh, i, c, r, range, h);
      else if (m.def.sphereRadius) this.collideSphere(m, c, r, range, h);
    }
    this.pruneInternal();
    return this.contactCount;
  }

  private push(): Contact | null {
    if (this.contactCount >= MAX_CONTACTS) return null;
    return this.contacts[this.contactCount++];
  }

  private collideSphere(m: Mover, c: V3, r: number, range: number, h: number): void {
    const R = m.def.sphereRadius!;
    const d = this.tmp.subVectors(c, m.pos);
    const dist = d.length();
    if (dist > R + r + range || dist < 1e-9) return;
    const ct = this.push();
    if (!ct) return;
    ct.n.copy(d).scale(1 / dist);
    ct.point.copy(m.pos).addScaled(ct.n, R);
    ct.gap = dist - R - r;
    ct.surf = m.def.sphereSurface ?? 0;
    ct.isFace = false;
    ct.faceN.copy(ct.n);
    ct.mover = m.index;
    ct.tri = -1;
    ct.boostDir.set(0, 0, 0);
    m.pointVelocity(ct.point, h, ct.vSurf);
  }

  private collideMesh(mesh: TriMesh, moverIdx: number, c: V3, r: number, range: number, h: number): void {
    const mover = moverIdx >= 0 ? this.movers[moverIdx] : null;
    const lc = this.lc;
    if (mover) {
      lc.subVectors(c, mover.pos);
      rotateVecInv(mover.quat, lc, lc);
    } else lc.copy(c);
    const reach = r + range;
    const nc = mesh.bvh.querySphere(lc.x, lc.y, lc.z, reach, this.cand);
    const verts = mesh.verts, nrm = mesh.normals;
    const q = this.q;
    for (let i = 0; i < nc; i++) {
      const t = this.cand[i];
      const region = closestPointOnTri(verts, t, lc.x, lc.y, lc.z, q);
      const dx = lc.x - q.x, dy = lc.y - q.y, dz = lc.z - q.z;
      const dist2 = dx * dx + dy * dy + dz * dz;
      if (dist2 > reach * reach) continue;
      const nx = nrm[t * 3], ny = nrm[t * 3 + 1], nz = nrm[t * 3 + 2];
      const o = t * 9;
      const planeDist = (lc.x - verts[o]) * nx + (lc.y - verts[o + 1]) * ny + (lc.z - verts[o + 2]) * nz;
      let isFace = region === Region.Face;
      if (!isFace) {
        const convex = region <= Region.EdgeCA
          ? (mesh.edgeFlags[t] & (1 << (region - 1))) !== 0
          : (mesh.vertFlags[t] & (1 << (region - 4))) !== 0;
        if (!convex) isFace = true;
      }
      let cnx: number, cny: number, cnz: number, dist: number;
      if (isFace) {
        if (planeDist < -0.5 * r) continue; // behind the surface: one-sided
        if (region !== Region.Face) {
          // Internal (coplanar/concave) edge or vertex: only valid as a face contact when the
          // center projects (almost) onto this triangle; otherwise a neighbouring face owns it.
          const ex = lc.x - nx * planeDist - q.x, ey = lc.y - ny * planeDist - q.y, ez = lc.z - nz * planeDist - q.z;
          if (ex * ex + ey * ey + ez * ez > 1e-6) continue;
        }
        cnx = nx; cny = ny; cnz = nz; dist = planeDist;
      } else {
        if (planeDist < 0) continue;
        dist = Math.sqrt(dist2);
        if (dist < 1e-9) { cnx = nx; cny = ny; cnz = nz; }
        else { cnx = dx / dist; cny = dy / dist; cnz = dz / dist; }
      }
      const gap = dist - r;
      if (gap > range) continue;
      const ct = this.push();
      if (!ct) return;
      ct.n.set(cnx, cny, cnz);
      ct.faceN.set(nx, ny, nz);
      // contact point: project center along the normal onto the surface
      ct.point.set(lc.x - cnx * dist, lc.y - cny * dist, lc.z - cnz * dist);
      ct.gap = gap;
      ct.isFace = isFace;
      ct.surf = mesh.surfaces[t];
      ct.mover = moverIdx;
      ct.tri = t;
      ct.boostDir.set(mesh.boostDirs[t * 3], mesh.boostDirs[t * 3 + 1], mesh.boostDirs[t * 3 + 2]);
      if (mover) {
        rotateVec(mover.quat, ct.n, ct.n);
        rotateVec(mover.quat, ct.faceN, ct.faceN);
        rotateVec(mover.quat, ct.boostDir, ct.boostDir);
        rotateVec(mover.quat, ct.point, ct.point).add(mover.pos);
        mover.pointVelocity(ct.point, h, ct.vSurf);
      } else {
        ct.vSurf.set(0, 0, 0);
      }
    }
  }

  /**
   * Remove edge/vertex contacts that are really internal: their contact point lies in the plane
   * of a face contact (tile seams, ramp-floor seams, unwelded neighbours), and merge duplicates.
   */
  private pruneInternal(): void {
    const cs = this.contacts;
    let n = this.contactCount;
    for (let i = 0; i < n; i++) {
      const a = cs[i];
      let drop = false;
      if (!a.isFace) {
        for (let j = 0; j < n; j++) {
          const f = cs[j];
          if (j === i || !f.isFace) continue;
          const d = (a.point.x - f.point.x) * f.n.x + (a.point.y - f.point.y) * f.n.y + (a.point.z - f.point.z) * f.n.z;
          if (Math.abs(d) < 2e-4 && a.n.dot(f.n) > 0) { drop = true; break; }
        }
      }
      if (!drop) {
        // merge with an earlier contact having (nearly) the same normal and mover
        for (let j = 0; j < i; j++) {
          const b = cs[j];
          if (b.mover === a.mover && b.n.dot(a.n) > 0.9999) {
            if (a.gap < b.gap) swapContacts(cs, i, j);
            drop = true;
            break;
          }
        }
      }
      if (drop) {
        swapContacts(cs, i, n - 1);
        n--;
        i--;
      }
    }
    this.contactCount = n;
  }

  /** Closest hit distance along a ray against the static mesh (and mesh movers); maxT if none. */
  raycast(o: V3, d: V3, maxT: number, includeMovers = true): number {
    const mesh = this.staticMesh;
    let best = mesh.bvh.queryRay(o.x, o.y, o.z, d.x, d.y, d.z, maxT, 0, (t) => rayTriangle(mesh.verts, t, o.x, o.y, o.z, d.x, d.y, d.z));
    if (includeMovers) {
      for (const m of this.movers) {
        if (!m.def.mesh) continue;
        const lo = this.tmp.subVectors(o, m.pos);
        rotateVecInv(m.quat, lo, lo);
        const ld = rotateVecInv(m.quat, d, this.tmp2);
        const mm = m.def.mesh;
        const lox = lo.x, loy = lo.y, loz = lo.z, ldx = ld.x, ldy = ld.y, ldz = ld.z;
        best = mm.bvh.queryRay(lox, loy, loz, ldx, ldy, ldz, best, 0, (t) => rayTriangle(mm.verts, t, lox, loy, loz, ldx, ldy, ldz));
      }
    }
    return best;
  }

  /** Sum of force-volume accelerations at point p at time t. */
  forceAt(p: V3, t: number, out: V3): V3 {
    out.set(0, 0, 0);
    for (const f of this.forces) {
      const l = this.tmp.subVectors(p, f.center);
      rotateVecInv(f.quat, l, l);
      if (Math.abs(l.x) > f.half.x || Math.abs(l.y) > f.half.y || Math.abs(l.z) > f.half.z) continue;
      if (f.period) {
        const ph = ((t + (f.phase ?? 0)) / f.period) % 1;
        if (ph > (f.duty ?? 0.5)) continue;
      }
      out.add(f.accel);
    }
    return out;
  }
}

function swapContacts(cs: Contact[], i: number, j: number): void {
  if (i === j) return;
  const t = cs[i];
  cs[i] = cs[j];
  cs[j] = t;
}
