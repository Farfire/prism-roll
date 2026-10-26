// Adversarial physics tests: each one encodes behaviour the game needs and tries to break the
// engine at seams, tunneling, corners, moving platforms, gravity surfaces and invariants.

import { describe, it, expect } from 'vitest';
import { GeomBuilder, faceNormal } from '../../src/level/geom';
import { Marble } from '../../src/physics/marble';
import { V3, Quat, rotateVec, rotateVecInv } from '../../src/physics/vec';
import { TriMesh } from '../../src/physics/mesh';
import { surfaceId, TICK_DT, PHYS } from '../../src/physics/constants';
import { worldFrom, run, NONE, FWD, setRolling, input, rng, marbleOn, floorWorld } from '../helpers';

type P3 = number[];
const R = PHYS.radius;

/** Quad whose front face points toward `toward`. */
function quadToward(g: GeomBuilder, a: P3, b: P3, c: P3, d: P3, toward: P3, o = {}): void {
  const n = faceNormal(a, b, c);
  const dot = n[0] * (toward[0] - a[0]) + n[1] * (toward[1] - a[1]) + n[2] * (toward[2] - a[2]);
  if (dot >= 0) g.quad(a, b, c, d, o);
  else g.quad(d, c, b, a, o);
}

function triToward(g: GeomBuilder, a: P3, b: P3, c: P3, toward: P3, o = {}): void {
  const n = faceNormal(a, b, c);
  const dot = n[0] * (toward[0] - a[0]) + n[1] * (toward[1] - a[1]) + n[2] * (toward[2] - a[2]);
  if (dot >= 0) g.tri(a, b, c, o);
  else g.tri(a, c, b, o);
}

/** Closed convex prism over a convex xz polygon, y0..y1, outward-facing. */
function prism(g: GeomBuilder, pts: [number, number][], y0: number, y1: number): void {
  const cx = pts.reduce((s, p) => s + p[0], 0) / pts.length;
  const cz = pts.reduce((s, p) => s + p[1], 0) / pts.length;
  const cy = (y0 + y1) / 2;
  const away = (p: P3) => [2 * p[0] - cx, 2 * p[1] - cy, 2 * p[2] - cz];
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i], b = pts[(i + 1) % pts.length];
    const m = [(a[0] + b[0]) / 2, cy, (a[1] + b[1]) / 2];
    quadToward(g, [a[0], y0, a[1]], [b[0], y0, b[1]], [b[0], y1, b[1]], [a[0], y1, a[1]], away(m));
  }
  for (let i = 1; i < pts.length - 1; i++) {
    const a = pts[0], b = pts[i], c = pts[i + 1];
    triToward(g, [a[0], y1, a[1]], [b[0], y1, b[1]], [c[0], y1, c[1]], [cx, y1 + 1, cz]);
    triToward(g, [a[0], y0, a[1]], [b[0], y0, b[1]], [c[0], y0, c[1]], [cx, y0 - 1, cz]);
  }
}

interface Plate { c: V3; q: Quat; half: [number, number, number] }
function addPlate(g: GeomBuilder, pl: Plate, o = {}): void {
  const b = new GeomBuilder();
  const [hx, hy, hz] = pl.half;
  b.box([-hx, -hy, -hz], [hx, hy, hz], o);
  const v = new V3();
  for (let i = 0; i < b.pos.length; i += 3) {
    v.set(b.pos[i], b.pos[i + 1], b.pos[i + 2]);
    rotateVec(pl.q, v, v).add(pl.c);
    b.pos[i] = v.x; b.pos[i + 1] = v.y; b.pos[i + 2] = v.z;
  }
  g.append(b);
}
function toLocal(pl: Plate, p: V3, out: V3): V3 {
  out.subVectors(p, pl.c);
  return rotateVecInv(pl.q, out, out);
}
const Y = new V3(0, 1, 0);
function rotY(deg: number): Quat { return new Quat().setFromAxisAngle(Y, (deg * Math.PI) / 180); }

function meshOf(g: GeomBuilder): TriMesh {
  const d = g.collisionData();
  return new TriMesh({ positions: d.positions, surfaces: d.surfaces });
}

/** Ground far below so a marble that falls through has somewhere to go. */
function farGround(): GeomBuilder {
  const g = new GeomBuilder();
  g.box([-500, -101, -500], [500, -100, 500]);
  return g;
}

/** Camera follows travel direction (as in the game). */
function followInput(m: Marble) {
  const inp = input({ moveY: 1 });
  return () => { inp.camX = m.v.x; inp.camY = m.v.y; inp.camZ = m.v.z; return inp; };
}

function events(m: Marble, type: string): number {
  let n = 0;
  for (let i = 0; i < m.eventCount; i++) if (m.events[i].type === type) n++;
  return n;
}

// ---------------------------------------------------------------------------------------------
describe('adversary: seams', () => {
  it('unwelded slope tiles with 1e-5 gaps and ±1e-5 height offsets roll without hops', () => {
    // Need: float noise at tile borders (exported levels) must be invisible: no hop, no airtime.
    const th = (10 * Math.PI) / 180, c = Math.cos(th), s = Math.sin(th);
    const P = (u: number, v: number, n: number) => [u, -v * s + n * c, -v * c - n * s];
    const N = new V3(0, c, -s);
    const rand = rng(7);
    const g = new GeomBuilder();
    const gap = 1e-5;
    for (let i = -6; i < 6; i++) for (let j = 0; j < 70; j++) {
      const dh = (rand() * 2 - 1) * 1e-5;
      const u0 = i + 0.00003 + gap / 2, u1 = i + 1 + 0.00003 - gap / 2;
      const v0 = j + gap / 2, v1 = j + 1 - gap / 2;
      g.quad(P(u0, v0, dh), P(u1, v0, dh), P(u1, v1, dh), P(u0, v1, dh));
    }
    const w = worldFrom(g);
    const report: string[] = [];
    for (const a of [0, 0.4, -0.7, 1.0]) {
      const m = new Marble(w);
      const p0 = P(0.37, 2.2, R + 0.0001);
      m.reset(p0[0], p0[1], p0[2]);
      run(m, 0.05, NONE);
      const dir = [Math.sin(a), -s * Math.cos(a), -c * Math.cos(a)];
      setRolling(m, 12 * dir[0], 12 * dir[1], 12 * dir[2], [0, c, -s]);
      let maxVn = 0, air = 0;
      run(m, 3, NONE, (mm) => {
        const v = -(mm.p.y * s + mm.p.z * c); // along-slope coordinate
        if (Math.abs(mm.p.x) > 5.5 || v > 68) return true;
        maxVn = Math.max(maxVn, Math.abs(mm.v.dot(N)));
        if (!mm.grounded) air++;
      });
      report.push(`a=${a}: maxVn=${maxVn.toExponential(2)} air=${air}`);
      expect(maxVn, report.join('; ')).toBeLessThan(0.01);
      expect(air, report.join('; ')).toBe(0);
    }
  });

  it('brick-pattern floor (T-junctions everywhere) rolls without hops', () => {
    // Need: T-junctions (vertex on the middle of a neighbour edge) are common in authored levels.
    const g = new GeomBuilder();
    for (let row = -20; row < 20; row++) {
      const off = row & 1 ? 0.5 : 0;
      const w = row % 3 === 0 ? 0.25 : 1; // some rows of narrow bricks
      for (let x = -20 - off; x < 20; x += w) {
        const x0 = Math.max(-20, x), x1 = Math.min(20, x + w);
        if (x1 <= x0) continue;
        g.quad([x0, 0, row + 1], [x1, 0, row + 1], [x1, 0, row], [x0, 0, row]);
      }
    }
    const w = worldFrom(g);
    for (const ang of [0.05, 0.5, 0.9, 1.3, 2.2]) {
      const m = marbleOn(w, -15 * Math.cos(ang) + 0.11, R, 15 * Math.sin(ang) + 0.07);
      run(m, 0.05, NONE);
      setRolling(m, 15 * Math.cos(ang), 0, -15 * Math.sin(ang));
      let maxVy = 0, air = 0;
      run(m, 2, NONE, (mm) => {
        if (Math.abs(mm.p.x) > 19 || Math.abs(mm.p.z) > 19) return true;
        maxVy = Math.max(maxVy, Math.abs(mm.v.y));
        if (!mm.grounded) air++;
      });
      expect(maxVy, `ang=${ang}`).toBeLessThan(1e-3);
      expect(air, `ang=${ang}`).toBe(0);
    }
  });

  it('a round platform capped by a 1024-segment fan (long thin slivers) holds and rolls the marble', () => {
    // Need: cylinder caps / discs are fan-triangulated by every DCC tool. A marble must be able to
    // rest on and roll across one, including over the fan centre where all slivers meet.
    const g = farGround();
    const seg = 1024, Rd = 10;
    for (let k = 0; k < seg; k++) {
      const a0 = (k / seg) * Math.PI * 2, a1 = ((k + 1) / seg) * Math.PI * 2;
      triToward(g, [0, 0, 0], [Rd * Math.cos(a0), 0, Rd * Math.sin(a0)], [Rd * Math.cos(a1), 0, Rd * Math.sin(a1)], [0, 1, 0]);
    }
    const w = worldFrom(g);
    // rest at the centre and slightly off it
    for (const [x, z] of [[0, 0], [0.3, -0.2], [3, 4]]) {
      const m = marbleOn(w, x, R, z);
      run(m, 3, NONE);
      expect(Math.abs(m.p.y - R), `rest at ${x},${z}: y=${m.p.y}`).toBeLessThan(1e-3);
    }
    // roll straight across through the centre
    for (const ang of [0, 0.7, 2.1]) {
      const m = marbleOn(w, -8 * Math.cos(ang), R, -8 * Math.sin(ang) + 0.01);
      run(m, 0.02, NONE);
      setRolling(m, 12 * Math.cos(ang), 0, 12 * Math.sin(ang));
      let maxVy = 0, minY = Infinity;
      run(m, 1.2, NONE, (mm) => {
        if (Math.hypot(mm.p.x, mm.p.z) > 9) return true;
        maxVy = Math.max(maxVy, Math.abs(mm.v.y));
        minY = Math.min(minY, mm.p.y);
      });
      expect(minY, `ang=${ang}`).toBeGreaterThan(R - 0.01);
      expect(maxVy, `ang=${ang}`).toBeLessThan(1e-2);
    }
  });
});

// ---------------------------------------------------------------------------------------------
describe('adversary: tunneling', () => {
  it('falling at 150 u/s onto 0.05-thick plates (centre, edge, corner, tilted) never passes through', () => {
    // Need: thin glass platforms must hold even at the speed cap.
    const g = farGround();
    const flat: Plate = { c: new V3(0, 0, 0), q: new Quat(), half: [2, 0.025, 2] };
    const tilt: Plate = { c: new V3(20, 0, 0), q: new Quat().setFromAxisAngle(new V3(1, 0, 0), 0.5), half: [2, 0.025, 2] };
    addPlate(g, flat); addPlate(g, tilt);
    const w = worldFrom(g);
    const l = new V3();
    let through = 0;
    const log: string[] = [];
    for (const pl of [flat, tilt]) {
      for (const [ox, oz, vx] of [[0, 0, 0], [1.9, 0.3, 0], [2.1, 0, 0], [2.12, 2.12, 0], [-1.95, -1.95, 0], [0.5, 0.5, 40], [-1.5, 1.0, -30]]) {
        const m = marbleOn(w, pl.c.x + ox, 8, pl.c.z + oz);
        m.v.set(vx, -Math.sqrt(150 * 150 - vx * vx), 0);
        let prevSide = 1;
        run(m, 0.4, NONE, (mm) => {
          toLocal(pl, mm.p, l);
          const side = Math.sign(l.y);
          if (side < 0 && prevSide > 0 && Math.abs(l.x) < pl.half[0] - 0.01 && Math.abs(l.z) < pl.half[2] - 0.01) {
            through++; log.push(`${ox},${oz},${vx}`);
          }
          prevSide = side || prevSide;
        });
      }
    }
    expect(through, log.join(' | ')).toBe(0);
  });

  it('high-speed shots into an acute 20° concave corner of thin walls, and at a 10° knife-edge prism, never cross into the solid', () => {
    // Need: funnels/wedges are common; slamming into the apex at 60-150 u/s must not tunnel.
    const g = new GeomBuilder();
    g.box([-20, -1, -20], [20, 0, 20]);
    const L = 10, half: [number, number, number] = [L / 2, 1, 0.025];
    const d1 = new V3(Math.sin(Math.PI / 18), 0, Math.cos(Math.PI / 18));
    const d2 = new V3(-Math.sin(Math.PI / 18), 0, Math.cos(Math.PI / 18));
    const w1: Plate = { c: d1.clone().scale(L / 2).add(new V3(0, 1, 0)), q: rotY(-80), half };
    const w2: Plate = { c: d2.clone().scale(L / 2).add(new V3(0, 1, 0)), q: rotY(-100), half };
    addPlate(g, w1); addPlate(g, w2);
    const w = worldFrom(g);
    const l = new V3();
    let crossed = 0;
    const log: string[] = [];
    for (const speed of [60, 100, 150]) for (const a of [0, 0.05, -0.08, 0.15]) {
      const m = marbleOn(w, 0, R, 8);
      m.v.set(speed * Math.sin(a), 0, -speed * Math.cos(a));
      run(m, 1, NONE, (mm) => {
        for (const [pl, sgn] of [[w1, 1], [w2, -1]] as [Plate, number][]) {
          toLocal(pl, mm.p, l);
          if (Math.abs(l.x) < L / 2 - 0.05 && Math.abs(l.y) < 1 && sgn * l.z < 0) { crossed++; log.push(`v=${speed} a=${a}`); return true; }
        }
      });
    }
    expect(crossed, log.join(' | ')).toBe(0);
    {
    // Need: sharp decorative wedges / spikes are solid from every direction.
    const g = new GeomBuilder();
    g.box([-20, -1, -20], [20, 0, 20]);
    const L = 4, hw = L * Math.tan((5 * Math.PI) / 180);
    const tri: [number, number][] = [[0, 0], [hw, -L], [-hw, -L]];
    prism(g, tri, 0, 2);
    const w = worldFrom(g);
    const inside = (x: number, z: number) => {
      // point in triangle (xz)
      const s = (p: [number, number], q: [number, number]) => (q[0] - p[0]) * (z - p[1]) - (q[1] - p[1]) * (x - p[0]);
      const a = s(tri[0], tri[1]), b = s(tri[1], tri[2]), c = s(tri[2], tri[0]);
      return (a > 0 && b > 0 && c > 0) || (a < 0 && b < 0 && c < 0);
    };
    let bad = 0;
    const log: string[] = [];
    for (const [x0, ang] of [[0, 0], [0.03, 0], [0.1, 0], [-0.15, 0], [0.2, 0], [3, -0.6], [-3, 0.6], [2, -1.2]]) {
      const m = marbleOn(w, x0, R, 6);
      if (Math.abs(x0) > 1) m.p.set(x0, R, 1.5);
      m.v.set(120 * Math.sin(ang), 0, -120 * Math.cos(ang));
      run(m, 0.6, NONE, (mm) => {
        if (mm.p.y < 2 && inside(mm.p.x, mm.p.z)) { bad++; log.push(`x0=${x0} ang=${ang} p=${mm.p.x.toFixed(3)},${mm.p.z.toFixed(3)}`); return true; }
      });
    }
    expect(bad, log.join(' | ')).toBe(0);
      }
  });

  it('a fast piston paddle (45-100 u/s) hitting a resting marble never passes through it', () => {
    // Need: hammers / pistons / fast sweepers must hit the marble, never phase through it.
    const g = new GeomBuilder();
    g.box([-200, -1, -20], [200, 0, 20]);
    const pg = new GeomBuilder();
    pg.box([-0.15, 0, -2], [0.15, 1, 2]);
    const mesh = meshOf(pg);
    const log: string[] = [];
    for (const speed of [45, 70, 100]) for (let k = 0; k < 8; k++) {
      const w = worldFrom(g);
      const mv = w.addMover({ mesh, boundRadius: 3, motion: (t, _tr, pos, q) => { pos.set(-3 + speed * t, 0, 0); q.identity(); } });
      const x0 = (k / 8) * speed * TICK_DT; // sample the paddle's phase within a tick
      const m = marbleOn(w, x0, R, 0.3);
      let behind = false;
      run(m, 6 / speed + 0.1, NONE, (mm) => {
        if (mm.p.x < mv.pos.x && Math.abs(mm.p.z) < 2 && mm.p.y < 1.2) { behind = true; return true; }
      });
      if (behind) log.push(`v=${speed} x0=${x0.toFixed(4)}`);
    }
    expect(log, log.join(' | ')).toEqual([]);
  });
});

describe('adversary: speculative ghost hits', () => {
  it('passing a wall corner / ledge edge with 1 cm clearance at 25-60 u/s causes no deflection', () => {
    // Need: speculative contacts must not "hit" a corner the swept path clears (boost lanes along
    // walls, doorways, jumping just over a ledge). Real path never touches -> velocity unchanged.
    const g = new GeomBuilder();
    g.box([-100, -1, -20], [100, 0, 20]);
    g.box([0, 0, -5], [10, 2, 0]); // wall block starting at x=0, its +z face at z=0
    g.box([-30, 0, 5], [-20, 1, 10]); // ledge: top at y=1, near edge at x=-20 (flying -x over it)
    const w = worldFrom(g);
    const log: string[] = [];
    for (const speed of [25, 40, 60]) {
      // rolling along +x, centre 1 cm clear of the wall's +z face plane, passing its corner edge
      const m = marbleOn(w, -3, R, R + 0.01);
      const ctl = marbleOn(w, -3, R, 15); // control: same roll, nowhere near the wall
      setRolling(m, speed, 0, 0);
      setRolling(ctl, speed, 0, 0);
      let maxVz = 0;
      run(m, 4 / speed, NONE, (mm) => { maxVz = Math.max(maxVz, Math.abs(mm.v.z)); });
      run(ctl, 4 / speed, NONE);
      if (maxVz > 0.05 || m.v.x < ctl.v.x * 0.99) log.push(`wall v=${speed}: maxVz=${maxVz.toFixed(3)} vx=${m.v.x.toFixed(2)} (control ${ctl.v.x.toFixed(2)})`);
      // flying horizontally along -x, 1 cm above the ledge's top-face plane, over its near edge
      const f = marbleOn(w, -17, 1 + R + 0.01, 7.5);
      f.gravityScale = 0; // isolate the effect: straight-line flight
      f.v.set(-speed, 0, 0);
      let maxVy = 0;
      run(f, 4 / speed, NONE, (mm) => { maxVy = Math.max(maxVy, Math.abs(mm.v.y)); });
      if (maxVy > 0.05 || -f.v.x < speed * 0.98) log.push(`ledge v=${speed}: maxVy=${maxVy.toFixed(3)} vx=${f.v.x.toFixed(2)}`);
    }
    expect(log, log.join(' | ')).toEqual([]);
  });
});

// ---------------------------------------------------------------------------------------------
describe('adversary: corners', () => {
  it('walls closing to a gap 1% narrower than the marble squeeze it calmly (no launch, no NaN)', () => {
    // Need: sliding doors that close to a hair under 2r must not explode or launch the marble.
    const g = new GeomBuilder();
    g.box([-20, -1, -20], [20, 0, 20]);
    const w = worldFrom(g);
    const lg = new GeomBuilder(); lg.box([-0.4, 0, -2], [0, 1, 2]);
    const rg = new GeomBuilder(); rg.box([0, 0, -2], [0.4, 1, 2]);
    const stop = R - 0.001;
    const close = (t: number) => Math.max(stop, 1 - 2 * t);
    w.addMover({ mesh: meshOf(lg), boundRadius: 3, motion: (t, _tr, pos, q) => { pos.set(-close(t), 0, 0); q.identity(); } });
    w.addMover({ mesh: meshOf(rg), boundRadius: 3, motion: (t, _tr, pos, q) => { pos.set(close(t), 0, 0); q.identity(); } });
    const m = marbleOn(w, 0.05, R, 0.3);
    let maxSpeed = 0, maxY = 0;
    run(m, 2.5, NONE, (mm) => {
      if (!mm.p.isFinite() || !mm.v.isFinite()) throw new Error('NaN');
      maxSpeed = Math.max(maxSpeed, mm.v.length());
      maxY = Math.max(maxY, mm.p.y);
    });
    const info = `p=${m.p.x.toFixed(4)},${m.p.y.toFixed(4)} maxSpeed=${maxSpeed.toFixed(3)} maxY=${maxY.toFixed(3)} endSpeed=${m.v.length().toFixed(4)}`;
    expect(Math.abs(m.p.x), info).toBeLessThan(0.01);
    expect(maxY, info).toBeLessThan(0.3);
    expect(maxSpeed, info).toBeLessThan(5);
    expect(m.v.length(), info).toBeLessThan(0.5);
  });

  it('rolling through a slot exactly 2r wide is as fast as open floor and stays centred', () => {
    // Need: a 1-marble-wide channel is a classic precision section; it must not grab the marble.
    const open = marbleOn(floorWorld(), 0, R, 0);
    run(open, 2, FWD);
    const g = new GeomBuilder();
    g.box([-5, -1, -40], [5, 0, 5]);
    g.box([-1.2, 0, -40], [-R, 1, 5]);
    g.box([R, 0, -40], [1.2, 1, 5]);
    const m = marbleOn(worldFrom(g), 0, R, 0);
    let maxVy = 0, maxX = 0;
    run(m, 2, FWD, (mm) => { maxVy = Math.max(maxVy, Math.abs(mm.v.y)); maxX = Math.max(maxX, Math.abs(mm.p.x)); });
    const info = `slot speed=${(-m.v.z).toFixed(3)} open=${(-open.v.z).toFixed(3)} maxVy=${maxVy} maxX=${maxX}`;
    expect(-m.v.z, info).toBeGreaterThan(-open.v.z * 0.95);
    expect(maxX, info).toBeLessThan(1e-3);
    expect(maxVy, info).toBeLessThan(0.01);
  });

  it('a marble dropped into an acute 20° V-groove settles at the analytic height and stays still', () => {
    // Need: narrow gutters must hold the marble still (no jitter, no climbing out).
    const g = new GeomBuilder();
    const H = 3, a = H * Math.tan((10 * Math.PI) / 180);
    g.quad([0, 0, 5], [0, 0, -5], [-a, H, -5], [-a, H, 5]);
    g.quad([0, 0, -5], [0, 0, 5], [a, H, 5], [a, H, -5]);
    const w = worldFrom(g);
    const m = marbleOn(w, 0.03, 2.5, 0.1);
    run(m, 3, NONE);
    const yRest = R / Math.sin((10 * Math.PI) / 180);
    const p0 = m.p.clone();
    let maxSpeed = 0;
    run(m, 5, NONE, (mm) => { maxSpeed = Math.max(maxSpeed, mm.v.length()); });
    const info = `y=${m.p.y.toFixed(4)} expected=${yRest.toFixed(4)} x=${m.p.x.toExponential(2)} maxSpeed=${maxSpeed.toExponential(2)} drift=${m.p.distanceTo(p0).toExponential(2)}`;
    expect(Math.abs(m.p.y - yRest), info).toBeLessThan(0.01);
    expect(maxSpeed, info).toBeLessThan(1e-3);
    expect(m.p.distanceTo(p0), info).toBeLessThan(1e-3);
  });
});

// ---------------------------------------------------------------------------------------------
describe('adversary: moving platforms', () => {
  it('a marble at rest on a rotating platform (1.5 rad/s) is carried around for 10 s', () => {
    // Need: carousels/turntables carry a resting marble like Marble Blast's rotating platforms.
    const w = worldFrom(farGround());
    const pg = new GeomBuilder(); pg.box([-4, -0.5, -4], [4, 0, 4]);
    const Om = 1.5;
    const mv = w.addMover({ mesh: meshOf(pg), boundRadius: 6, motion: (t, _tr, pos, q) => { pos.set(0, 0, 0); q.setFromAxisAngle(Y, Om * t); } });
    const m = marbleOn(w, 2.5, R, 0);
    m.v.set(0, 0, -Om * 2.5); // co-moving
    m.w.set(0, Om, 0);
    const l = new V3();
    let maxDev = 0;
    run(m, 10, NONE, (mm) => {
      l.subVectors(mm.p, mv.pos); rotateVecInv(mv.quat, l, l);
      maxDev = Math.max(maxDev, Math.hypot(l.x - 2.5, l.z));
    });
    expect(maxDev, `max deviation in platform frame ${maxDev.toFixed(3)}, y=${m.p.y.toFixed(3)}`).toBeLessThan(0.5);
    expect(m.p.y).toBeGreaterThan(0.15);
  });

  it('platforms reversing abruptly (elevator ±8 u/s vertical, slider ±6 u/s horizontal) never sink into or launch the marble', () => {
    // Need: no tunneling through elevators whatever their reversals do; a horizontal jerk changes
    // horizontal motion only (no vertical kick, no airtime).
    const tri = (t: number, v: number) => { const ph = t % 2; return ph < 1 ? v * ph : v * (2 - ph); };
    {
      const w = worldFrom(farGround());
      const pg = new GeomBuilder(); pg.box([-2, -0.5, -2], [2, 0, 2]);
      const mv = w.addMover({ mesh: meshOf(pg), boundRadius: 3, motion: (t, _tr, pos, q) => { pos.set(0, tri(t, 8), 0); q.identity(); } });
      const m = marbleOn(w, 0.1, R, 0.1);
      let worst = 0;
      run(m, 6, NONE, (mm) => {
        if (Math.abs(mm.p.x) < 1.95 && Math.abs(mm.p.z) < 1.95) worst = Math.min(worst, mm.p.y - (mv.pos.y + R));
      });
      expect(worst, `elevator: deepest sink below platform top: ${worst}`).toBeGreaterThan(-0.02);
      expect(Math.abs(m.p.x)).toBeLessThan(2);
      expect(Math.abs(m.p.z)).toBeLessThan(2);
    }
    {
      const w = worldFrom(farGround());
      const pg = new GeomBuilder(); pg.box([-20, -0.5, -20], [20, 0, 20]);
      w.addMover({ mesh: meshOf(pg), boundRadius: 30, motion: (t, _tr, pos, q) => { pos.set(tri(t, 6), 0, 0); q.identity(); } });
      const m = marbleOn(w, 0, R, 0);
      m.v.set(6, 0, 0);
      let maxVy = 0, air = 0;
      run(m, 6, NONE, (mm) => { maxVy = Math.max(maxVy, Math.abs(mm.v.y)); if (!mm.grounded) air++; });
      expect(maxVy, `slider: maxVy=${maxVy} air=${air}`).toBeLessThan(0.5);
      expect(air, `slider: maxVy=${maxVy} air=${air}`).toBeLessThan(3);
    }
  });

  it('jumping off a rising (8 u/s) or sinking (6 u/s) platform gives the normal jump relative to it', () => {
    // Need: the jump is relative to the platform. Rising: vy ≈ 8 + 7.5. Sinking: vy ≈ -6 + 7.5.
    const results: string[] = [];
    for (const vp of [8, -6]) {
      const w = worldFrom(farGround());
      const pg = new GeomBuilder(); pg.box([-2, -0.5, -2], [2, 0, 2]);
      const a = Math.abs(vp) * 2; // eased start, |accel| < g
      const sgn = Math.sign(vp);
      w.addMover({ mesh: meshOf(pg), boundRadius: 3, motion: (t, _tr, pos, q) => { pos.set(0, sgn * (t < 0.5 ? (a * t * t) / 2 : Math.abs(vp) * (t - 0.25)), 0); q.identity(); } });
      const m = marbleOn(w, 0, R, 0);
      run(m, 1.5, NONE);
      const before = m.v.y;
      m.step(input({ jumpPressed: true, jump: true }));
      results.push(`platform ${vp}: vy before=${before.toFixed(3)} after jump=${m.v.y.toFixed(3)} (want ${(vp + PHYS.jumpImpulse).toFixed(1)})`);
    }
    const msg = results.join('; ');
    const after = results.map((r) => Number(/after jump=(-?[\d.]+)/.exec(r)![1]));
    expect(Math.abs(after[0] - (8 + PHYS.jumpImpulse)), msg).toBeLessThan(0.75);
    expect(Math.abs(after[1] - (-6 + PHYS.jumpImpulse)), msg).toBeLessThan(0.75);
  });
});

// ---------------------------------------------------------------------------------------------
describe('adversary: gravity surfaces', () => {
  it('rolls floor → quarter pipe → wall → quarter pipe → ceiling at 12 u/s and stays attached', () => {
    // Need: a gravity half-pipe that leads from the floor up a wall onto the ceiling.
    const gid = surfaceId('gravity');
    const prof: [number, number][] = [[0, 25], [0, 0]]; // (y, z)
    const S = 12;
    for (let i = 1; i <= S; i++) { const al = (i / S) * (Math.PI / 2); prof.push([3 - 3 * Math.cos(al), -3 * Math.sin(al)]); }
    prof.push([13, -3]);
    for (let i = 1; i <= S; i++) { const be = (i / S) * (Math.PI / 2); prof.push([13 + 3 * Math.sin(be), -3 * Math.cos(be)]); }
    prof.push([16, 25]);
    const g = new GeomBuilder();
    for (let i = 0; i < prof.length - 1; i++) {
      const [y0, z0] = prof[i], [y1, z1] = prof[i + 1];
      const dy = y1 - y0, dz = z1 - z0, l = Math.hypot(dy, dz);
      const inward = [0, (y0 + y1) / 2 + (-dz / l), (z0 + z1) / 2 + dy / l];
      quadToward(g, [-1.5, y0, z0], [1.5, y0, z0], [1.5, y1, z1], [-1.5, y1, z1], inward, { surface: gid });
    }
    const w = worldFrom(g);
    const m = marbleOn(w, 0, R, 20);
    run(m, 0.05, NONE);
    setRolling(m, 0, 0, -12);
    let detached = 0, ceiling = false;
    run(m, 6, followInput(m), (mm) => {
      if (mm.p.z < 0 && !mm.grounded) detached++;
      if (mm.p.y > 15 && mm.g.y > 0.99 && mm.p.z > 5) { ceiling = true; return true; }
    });
    const info = `ceiling=${ceiling} detached=${detached} p=${m.p.x.toFixed(2)},${m.p.y.toFixed(2)},${m.p.z.toFixed(2)} g=${m.g.y.toFixed(3)}`;
    expect(ceiling, info).toBe(true);
    expect(detached, info).toBeLessThan(5);
  });

  it('a jump into a gravity ceiling flips gravity once and the marble then rests on the ceiling', () => {
    // Need: mid-air gravity flip by touching a gravity ceiling; then a stable rest up there.
    const g = new GeomBuilder();
    g.box([-5, -1, -5], [5, 0, 5]);
    g.box([-5, 1.6, -5], [5, 2.6, 5], { surface: surfaceId('gravity') });
    const m = marbleOn(worldFrom(g), 0, R, 0);
    run(m, 0.5, NONE);
    let flips = 0;
    m.step(input({ jumpPressed: true, jump: true }));
    run(m, 3, NONE, (mm) => { flips += events(mm, 'gravity'); });
    const p0 = m.p.clone();
    let maxSpeed = 0;
    run(m, 2, NONE, (mm) => { flips += events(mm, 'gravity'); maxSpeed = Math.max(maxSpeed, mm.v.length()); });
    const info = `g=${m.g.y} y=${m.p.y} flips=${flips} maxSpeed=${maxSpeed}`;
    expect(m.g.y, info).toBeGreaterThan(0.999);
    expect(Math.abs(m.p.y - (1.6 - R)), info).toBeLessThan(0.01);
    expect(flips, info).toBe(1);
    expect(maxSpeed, info).toBeLessThan(1e-3);
    expect(m.p.distanceTo(p0), info).toBeLessThan(1e-3);
  });

  it('rolls around the inside of a 24-gon gravity tube without detaching', () => {
    // Need: gravity tubes — the marble circles the inner wall when steered sideways.
    const gid = surfaceId('gravity');
    const g = new GeomBuilder();
    const K = 24, Rt = 2;
    const V = (k: number, z: number) => { const t = ((k + 0.5) / K) * Math.PI * 2; return [Rt * Math.sin(t), -Rt * Math.cos(t), z]; };
    for (let k = 0; k < K; k++) quadToward(g, V(k, -20), V(k + 1, -20), V(k + 1, 20), V(k, 20), [0, 0, 0], { surface: gid });
    const apo = Rt * Math.cos(Math.PI / K);
    const m = marbleOn(worldFrom(g), 0, -apo + R, 0);
    run(m, 0.05, NONE);
    setRolling(m, 7, 0, 0);
    let total = 0, prev = Math.atan2(m.p.x, -m.p.y), detached = 0, maxRadErr = 0;
    run(m, 4, followInput(m), (mm) => {
      const a = Math.atan2(mm.p.x, -mm.p.y);
      let d = a - prev; if (d > Math.PI) d -= 2 * Math.PI; if (d < -Math.PI) d += 2 * Math.PI;
      total += d; prev = a;
      if (!mm.grounded) detached++;
      maxRadErr = Math.max(maxRadErr, Math.abs(Math.hypot(mm.p.x, mm.p.y) - (apo - R)));
      if (Math.abs(total) > 2.2 * Math.PI) return true;
    });
    const info = `turned=${(total / (2 * Math.PI)).toFixed(2)} rev detached=${detached} maxRadErr=${maxRadErr.toFixed(3)}`;
    expect(Math.abs(total), info).toBeGreaterThan(2 * Math.PI);
    expect(detached, info).toBeLessThan(5);
    expect(maxRadErr, info).toBeLessThan(0.05);
  });

  it('resting in a concave corner of two gravity surfaces does not flip-flop gravity', () => {
    // Need: gravity must be stable while touching two gravity faces (no per-substep flipping:
    // that spams 'gravity' events/sfx and makes the camera's up vector ambiguous).
    const gid = surfaceId('gravity');
    const g = new GeomBuilder();
    g.box([-5, -1, -5], [5, 0, 5], { surface: gid });
    g.box([-5, 0, -5], [5, 5, -4], { surface: gid });
    const m = marbleOn(worldFrom(g), 0, R, -4 + R);
    let flips = 0;
    const gs: string[] = [];
    run(m, 3, NONE, (mm, i) => { flips += events(mm, 'gravity'); if (i % 240 === 0) gs.push(`${mm.g.x.toFixed(2)},${mm.g.y.toFixed(2)},${mm.g.z.toFixed(2)}`); });
    expect(flips, `gravity events in 3 s: ${flips}; g samples ${gs.join(' ')}`).toBeLessThan(3);
  });
});

// ---------------------------------------------------------------------------------------------
describe('adversary: invariants', () => {
  it('total mechanical energy never grows on a flat floor with no input (coasting and bouncing)', () => {
    // Need: no free energy. KE (linear + spin) + PE must be non-increasing; with a rolling start
    // the horizontal speed must never increase.
    const w = floorWorld();
    const rand = rng(1234);
    const I = 0.4 * R * R;
    const fails: string[] = [];
    for (let k = 0; k < 24; k++) {
      const m = new Marble(w);
      const h = k < 8 ? R : R + rand() * 3;
      m.reset(rand() * 10 - 5, h, rand() * 10 - 5);
      const ang = rand() * Math.PI * 2, sp = rand() * 15;
      if (k < 8) setRolling(m, sp * Math.cos(ang), 0, sp * Math.sin(ang));
      else {
        m.v.set(sp * Math.cos(ang), rand() * 10 - 5, sp * Math.sin(ang));
        m.w.set(rand() * 120 - 60, rand() * 120 - 60, rand() * 120 - 60);
      }
      const E = (mm: Marble) => 0.5 * mm.v.lengthSq() + 0.5 * I * mm.w.lengthSq() + PHYS.gravity * (mm.p.y - R);
      let prevE = E(m), prevH = Math.hypot(m.v.x, m.v.z), worstDE = 0, worstDH = 0;
      run(m, 10, NONE, (mm) => {
        const e = E(mm), hs = Math.hypot(mm.v.x, mm.v.z);
        worstDE = Math.max(worstDE, e - prevE);
        if (k < 8) worstDH = Math.max(worstDH, hs - prevH);
        prevE = e; prevH = hs;
      });
      if (worstDE > 1e-3 || worstDH > 1e-6) fails.push(`#${k}: max ΔE/tick=${worstDE.toExponential(2)} max Δspeed/tick=${worstDH.toExponential(2)}`);
    }
    expect(fails, fails.join(' | ')).toEqual([]);
  });

  it('no creep at rest (or after a small nudge) on gentle 3° and 5° slopes', () => {
    // Need: below the 6° resistance threshold a stopped marble stays stopped; a 0.5 u/s nudge
    // dies out within ~0.2 u (decel ≥ 2 − g·sinθ·5/7).
    const fails: string[] = [];
    for (const deg of [3, 5]) {
      const th = (deg * Math.PI) / 180, c = Math.cos(th), s = Math.sin(th);
      const P = (u: number, v: number, n: number) => [u, -v * s + n * c, -v * c - n * s];
      const g = new GeomBuilder();
      g.quad(P(-10, -10, 0), P(10, -10, 0), P(10, 10, 0), P(-10, 10, 0));
      const w = worldFrom(g);
      for (const nudge of [0, 0.5, -0.5]) {
        const p = P(0.2, 0, R + 1e-4);
        const m = marbleOn(w, p[0], p[1], p[2]);
        run(m, 0.02, NONE);
        if (nudge) setRolling(m, 0, -nudge * s, -nudge * c, [0, c, -s]);
        const start = m.p.clone();
        run(m, 2, NONE);
        const p0 = m.p.clone();
        let maxSpeed = 0;
        run(m, 10, NONE, (mm) => { maxSpeed = Math.max(maxSpeed, mm.v.length()); });
        const travel = p0.distanceTo(start), drift = m.p.distanceTo(p0);
        if (maxSpeed > 1e-3 || drift > 1e-3 || travel > 0.2) fails.push(`${deg}° nudge=${nudge}: travel=${travel.toFixed(4)} drift=${drift.toExponential(2)} maxSpeed=${maxSpeed.toExponential(2)}`);
      }
    }
    expect(fails, fails.join(' | ')).toEqual([]);
  });

  it('fuzz: random kicks up to 150 u/s in a room of randomly rotated 0.06-thick plates never tunnel', () => {
    // Need: thin rotated geometry (glass panes, signs) is solid at any speed and angle.
    const seconds = process.env.PRISM_CI ? 30 : 90;
    const rand = rng(4242);
    const g = new GeomBuilder();
    g.box([-16, -1, -16], [16, 0, 16]);
    g.box([-17, 0, -17], [-16, 13, 17]); g.box([16, 0, -17], [17, 13, 17]);
    g.box([-17, 0, -17], [17, 13, -16]); g.box([-17, 0, 16], [17, 13, 17]);
    g.box([-17, 12, -17], [17, 13, 17]);
    const plates: Plate[] = [];
    for (let i = 0; i < 16; i++) {
      const ax = new V3(rand() - 0.5, rand() - 0.5, rand() - 0.5).normalize();
      const pl: Plate = { c: new V3(rand() * 22 - 11, 1.5 + rand() * 8, rand() * 22 - 11), q: new Quat().setFromAxisAngle(ax, rand() * Math.PI), half: [1.5, 0.03, 1.5] };
      plates.push(pl); addPlate(g, pl);
    }
    const w = worldFrom(g);
    const m = marbleOn(w, 0, 0.5, 0);
    const prev = m.p.clone(), la = new V3(), lb = new V3();
    let tunnels = 0;
    const log: string[] = [];
    const ticks = Math.round(seconds / TICK_DT);
    let inp = input();
    for (let i = 0; i < ticks; i++) {
      if (i % 24 === 0) {
        inp = input({ moveX: rand() * 2 - 1, moveY: rand() * 2 - 1, camX: rand() * 2 - 1, camZ: rand() * 2 - 1, jumpPressed: rand() < 0.2 });
        if (rand() < 0.15) {
          const d = new V3(rand() - 0.5, rand() - 0.5, rand() - 0.5).normalize();
          m.v.copy(d.scale(30 + rand() * 120));
        }
      } else inp.jumpPressed = false;
      prev.copy(m.p);
      m.step(inp);
      if (!m.p.isFinite() || !m.v.isFinite()) throw new Error(`NaN at tick ${i}`);
      if (Math.abs(m.p.x) > 16 || Math.abs(m.p.z) > 16 || m.p.y < 0 || m.p.y > 12) throw new Error(`escaped room at tick ${i}`);
      for (let j = 0; j < plates.length; j++) {
        const pl = plates[j];
        toLocal(pl, prev, la); toLocal(pl, m.p, lb);
        if (la.y * lb.y < 0) {
          const t = la.y / (la.y - lb.y);
          const x = la.x + (lb.x - la.x) * t, z = la.z + (lb.z - la.z) * t;
          if (Math.abs(x) < pl.half[0] - 0.01 && Math.abs(z) < pl.half[2] - 0.01) {
            tunnels++;
            if (log.length < 5) log.push(`tick ${i} plate ${j} speed ${m.v.length().toFixed(1)}`);
          }
        }
      }
    }
    expect(tunnels, log.join(' | ')).toBe(0);
  }, 120_000);
});
