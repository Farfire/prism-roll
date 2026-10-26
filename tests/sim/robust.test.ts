// §12.1 physics robustness: seams, tunneling, rest stability, bounce series, movers,
// gravity surfaces, determinism.

import { describe, it, expect } from 'vitest';
import { GeomBuilder } from '../../src/level/geom';
import { Marble } from '../../src/physics/marble';
import { V3, Quat } from '../../src/physics/vec';
import { TriMesh } from '../../src/physics/mesh';
import { surfaceId, TICK_DT } from '../../src/physics/constants';
import { worldFrom, run, NONE, FWD, setRolling, input, rng, floorWorld, marbleOn } from '../helpers';

describe('seams (no internal-edge ghost bumps)', () => {
  it('rolling at 15 u/s across a 40×40 grid of separate tiles is perfectly smooth', () => {
    const g = new GeomBuilder();
    for (let i = 0; i < 40; i++) for (let j = 0; j < 40; j++) g.box([i - 20, -0.5, j - 20], [i - 19, 0, j - 19]);
    const w = worldFrom(g);
    for (const angle of [0, 0.37, Math.PI / 4, 1.1]) {
      const m = new Marble(w);
      m.reset(-18 + 0.13, 0.2, -18 + 0.29);
      run(m, 0.1, NONE);
      setRolling(m, 15 * Math.sin(angle) + 15 * Math.cos(angle), 0, 15 * Math.cos(angle) - 0 * Math.sin(angle));
      const sp = Math.hypot(m.v.x, m.v.z);
      m.v.x *= 15 / sp; m.v.z *= 15 / sp;
      setRolling(m, m.v.x, 0, m.v.z);
      let maxVy = 0;
      let airborne = 0;
      run(m, 1.6, NONE, (mm) => {
        if (Math.abs(mm.p.x) > 19.5 || Math.abs(mm.p.z) > 19.5) return true;
        maxVy = Math.max(maxVy, Math.abs(mm.v.y));
        if (!mm.grounded) airborne++;
      });
      expect(maxVy).toBeLessThan(1e-3);
      expect(airborne).toBe(0);
    }
  });

  it('rolling across a randomly triangulated plane has no hops', () => {
    const g = new GeomBuilder();
    const rand = rng(99);
    const N = 30, S = 1.3;
    // jittered grid vertices on a plane, triangulated with random diagonals
    const pt = (i: number, j: number) => {
      const jit = i > 0 && i < N && j > 0 && j < N ? 0.35 : 0;
      const r1 = rng(i * 1000 + j)();
      const r2 = rng(i * 7777 + j * 13)();
      return [(i + (r1 - 0.5) * jit) * S - 20, 0, (j + (r2 - 0.5) * jit) * S - 20];
    };
    for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) {
      const a = pt(i, j), b = pt(i, j + 1), c = pt(i + 1, j + 1), d = pt(i + 1, j);
      if (rand() < 0.5) { g.tri(a, b, c); g.tri(a, c, d); } else { g.tri(a, b, d); g.tri(b, c, d); }
    }
    const w = worldFrom(g);
    const m = new Marble(w);
    m.reset(-18, 0.2, -18);
    run(m, 0.05, NONE);
    setRolling(m, 15 * 0.8, 0, 15 * 0.6);
    let maxVy = 0, airborne = 0;
    run(m, 2, NONE, (mm) => {
      if (mm.p.x > 17 || mm.p.z > 17) return true;
      maxVy = Math.max(maxVy, Math.abs(mm.v.y));
      if (!mm.grounded) airborne++;
    });
    expect(maxVy).toBeLessThan(1e-3);
    expect(airborne).toBe(0);
  });

  it('ramp-to-floor seam (concave) and crest (convex) are smooth', () => {
    const g = new GeomBuilder();
    g.box([-5, -1, -40], [5, 0, 0]);
    // ramp up 10° from z=-40 heading -z
    const th = (10 * Math.PI) / 180;
    const L = 10;
    const h = Math.sin(th) * L, dz = Math.cos(th) * L;
    g.quad([-5, 0, -40], [5, 0, -40], [5, h, -40 - dz], [-5, h, -40 - dz]);
    g.box([-5, h - 1, -40 - dz - 20], [5, h, -40 - dz]);
    const w = worldFrom(g);
    const m = new Marble(w);
    m.reset(0, 0.2, -30);
    run(m, 0.05, NONE);
    setRolling(m, 0, 0, -12);
    let maxJump = 0;
    let prevVy = m.v.y;
    let airborne = 0;
    run(m, 2.5, FWD, (mm) => {
      maxJump = Math.max(maxJump, Math.abs(mm.v.y - prevVy));
      prevVy = mm.v.y;
      if (!mm.grounded) airborne++;
      // at the crest a fast marble legitimately launches (it's moving upward); stop before it
      if (mm.p.z < -40 - dz + 0.3) return true;
    });
    // entering the ramp changes vy once (geometry); it must not bounce off the seam
    expect(airborne).toBe(0);
    expect(maxJump).toBeLessThan(3);

    // slow over the crest: stays in contact
    const m2 = new Marble(w);
    m2.reset(0, h + 0.2, -40 - dz - 5);
    run(m2, 0.05, NONE);
    setRolling(m2, 0, 0, 3);
    let air2 = 0;
    run(m2, 3, NONE, (mm) => {
      if (!mm.grounded) air2++;
      if (mm.p.z > -38) return true;
    });
    expect(air2).toBe(0);
  });
});

describe('tunneling', () => {
  for (const speed of [50, 100, 200]) {
    it(`does not pass through a 0.1-thick wall at ${speed} u/s`, () => {
      const g = new GeomBuilder();
      g.box([-50, -1, -50], [50, 0, 50]);
      g.box([-50, -5, -10.1], [50, 5, -10]);
      const w = worldFrom(g);
      for (const ang of [0, 0.3, 0.8, 1.3]) {
        const m = new Marble(w);
        m.reset(0, 1.5, 0);
        m.v.set(Math.sin(ang) * speed, 0, -Math.cos(ang) * speed);
        run(m, 0.5, NONE);
        expect(m.p.z).toBeGreaterThan(-10);
      }
    });
  }

  it('does not pass through a thin ramp at grazing angles', () => {
    const g = new GeomBuilder();
    // 0.1-thick slab tilted 5°
    const th = (5 * Math.PI) / 180;
    const slab = new GeomBuilder();
    slab.box([-20, -0.05, -20], [20, 0.05, 20]);
    const c = Math.cos(th), s = Math.sin(th);
    for (let i = 0; i < slab.pos.length; i += 3) {
      const y = slab.pos[i + 1], z = slab.pos[i + 2];
      slab.pos[i + 1] = y * c - z * s;
      slab.pos[i + 2] = y * s + z * c;
    }
    g.append(slab);
    const w = worldFrom(g);
    for (const speed of [50, 100, 200]) {
      for (const desc of [0.02, 0.1, 0.2]) {
        const m = new Marble(w);
        m.reset(0, 2, 15);
        m.v.set(0, -speed * desc, -speed);
        // surface plane: point is above if dot(p, n) > 0, n = (0, c, -s)·… for rotation about x
        run(m, 0.3, NONE, (mm) => {
          const above = mm.p.y * c + mm.p.z * s; // signed distance from the slab mid-plane, n = (0, c, s)
          if (Math.abs(mm.p.z) < 19 && Math.abs(mm.p.x) < 19) expect(above).toBeGreaterThan(0);
        });
      }
    }
  });
});

describe('rest stability', () => {
  function restCheck(build: (g: GeomBuilder) => void, start: number[], surface = 0, seconds = 10) {
    const g = new GeomBuilder();
    build(g);
    const w = worldFrom(g);
    if (surface) for (let i = 0; i < w.staticMesh.triCount; i++) w.staticMesh.surfaces[i] = surface;
    const m = new Marble(w);
    m.reset(start[0], start[1], start[2]);
    run(m, 2, NONE); // settle
    const p0 = m.p.clone();
    let maxSpeed = 0;
    run(m, seconds, NONE, (mm) => { maxSpeed = Math.max(maxSpeed, mm.v.length()); });
    return { drift: m.p.distanceTo(p0), maxSpeed };
  }

  it('flat floor', () => {
    const r = restCheck((g) => g.box([-5, -1, -5], [5, 0, 5]), [0.1, 0.2, 0.3]);
    expect(r.maxSpeed).toBeLessThan(1e-5);
    expect(r.drift).toBeLessThan(1e-5);
  });

  it('30° slope with grip', () => {
    const r = restCheck((g) => {
      const th = (30 * Math.PI) / 180;
      const c = Math.cos(th), s = Math.sin(th);
      const p = (x: number, u: number) => [x, -u * s, -u * c];
      g.quad(p(-5, -5), p(5, -5), p(5, 5), p(-5, 5));
    }, [0, 0.2 / Math.cos(Math.PI / 6) + 0.01, 0], surfaceId('grip'));
    // a grip slope holds the marble still... rolling down is physically expected unless grip
    // means "sticky": we assert that grip surfaces hold a marble at rest on a 30° incline.
    expect(r.maxSpeed).toBeLessThan(1e-3);
    expect(r.drift).toBeLessThan(1e-3);
  });

  it('V-groove', () => {
    const r = restCheck((g) => {
      const s = 45 * (Math.PI / 180);
      void s;
      // two planes meeting at x=0, y=0 with 45° walls
      g.quad([0, 0, 5], [0, 0, -5], [-5, 5, -5], [-5, 5, 5]);
      g.quad([0, 0, -5], [0, 0, 5], [5, 5, 5], [5, 5, -5]);
    }, [0.3, 1, 0.1]);
    expect(r.maxSpeed).toBeLessThan(1e-4);
    expect(r.drift).toBeLessThan(1e-4);
  });

  it('box corner', () => {
    const r = restCheck((g) => {
      g.box([-5, -1, -5], [5, 0, 5]);
      g.box([-5, 0, -5], [-4, 2, 5]);
      g.box([-5, 0, -5], [5, 2, -4]);
    }, [-3.82, 0.25, -3.82]);
    expect(r.maxSpeed).toBeLessThan(1e-4);
    expect(r.drift).toBeLessThan(1e-4);
  });

  it('seam between a ramp and the floor', () => {
    const r = restCheck((g) => {
      g.box([-5, -1, -5], [5, 0, 5]);
      const th = (20 * Math.PI) / 180;
      g.quad([-5, 0, -2], [5, 0, -2], [5, Math.tan(th) * 5, -7], [-5, Math.tan(th) * 5, -7]);
    }, [0, 0.3, -1.9]);
    expect(r.maxSpeed).toBeLessThan(1e-4);
    expect(r.drift).toBeLessThan(1e-4);
  });
});

describe('bounce series', () => {
  it('apex heights decay by restitution² and the marble comes to rest without jitter', () => {
    const m = marbleOn(floorWorld(), 0, 3.2, 0);
    const apexes: number[] = [];
    let prevVy = 0;
    run(m, 6, NONE, (mm) => {
      if (prevVy > 0 && mm.v.y <= 0) apexes.push(mm.p.y - 0.2);
      prevVy = mm.v.y;
    });
    expect(apexes.length).toBeGreaterThan(2);
    // first rebound apex ≈ 3 · 0.25
    const ratios = apexes.slice(0, 3).map((a, i) => a / (i === 0 ? 3 : apexes[i - 1]));
    for (const r of ratios.slice(0, 2)) expect(Math.abs(r - 0.25)).toBeLessThan(0.03);
    run(m, 2, NONE);
    expect(m.v.length()).toBeLessThan(1e-5);
    expect(Math.abs(m.p.y - 0.2)).toBeLessThan(1e-3);
  });
});

describe('moving platforms', () => {
  function platformWorld(speed: number) {
    const g = new GeomBuilder();
    g.box([-500, -50, -500], [500, -49, 500]); // far ground
    const w = worldFrom(g);
    const pg = new GeomBuilder();
    pg.box([-2, -0.5, -2], [2, 0, 2]);
    const mesh = new TriMesh({ positions: pg.collisionData().positions });
    w.addMover({
      mesh,
      boundRadius: 4,
      // eased start (max 5 u/s²), then constant speed
      motion: (t, _tr, pos, q) => { pos.set(speed * (t < 1 ? (t * t) / 2 : t - 0.5), 0, 0); q.identity(); },
    });
    return w;
  }

  it('the marble stays on a platform moving at 5 u/s for 10 s and inherits its velocity on jump-off', () => {
    const w = platformWorld(5);
    const m = new Marble(w);
    m.reset(0, 0.2, 0);
    run(m, 10, NONE);
    const plat = w.movers[0].pos;
    expect(Math.abs(m.p.x - plat.x)).toBeLessThan(0.3);
    expect(m.p.y).toBeGreaterThan(0.19);
    expect(Math.abs(m.v.x - 5)).toBeLessThan(0.05);
    m.step(input({ jumpPressed: true, jump: true }));
    run(m, 0.3, NONE);
    expect(m.v.x).toBeGreaterThan(4.9);
    expect(m.p.y).toBeGreaterThan(0.5);
  });

  it('a pushing wall never makes the marble tunnel', () => {
    const g = new GeomBuilder();
    g.box([-50, -1, -50], [50, 0, 50]);
    const w = worldFrom(g);
    const pg = new GeomBuilder();
    pg.box([-0.05, 0, -5], [0.05, 2, 5]);
    const mesh = new TriMesh({ positions: pg.collisionData().positions });
    for (const speed of [5, 20, 40]) {
      const ww = worldFrom(g);
      ww.addMover({ mesh, boundRadius: 6, motion: (t, _tr, pos, q) => { pos.set(-10 + speed * t, 0, 0); q.identity(); } });
      const m = new Marble(ww);
      m.reset(0, 0.2, 0.3);
      run(m, 40 / speed, NONE);
      const wallX = ww.movers[0].pos.x;
      expect(m.p.x).toBeGreaterThan(wallX);
    }
    void w;
  });

  it('a rotating sweeper pushes the marble without tunneling', () => {
    const g = new GeomBuilder();
    g.box([-20, -1, -20], [20, 0, 20]);
    const w = worldFrom(g);
    const pg = new GeomBuilder();
    pg.box([0.5, 0, -0.1], [8, 0.6, 0.1]);
    const mesh = new TriMesh({ positions: pg.collisionData().positions });
    const axis = new V3(0, 1, 0);
    w.addMover({ mesh, boundRadius: 9, motion: (t, _tr, pos, q) => { pos.set(0, 0, 0); q.setFromAxisAngle(axis, t * 2); } });
    const m = new Marble(w);
    m.reset(5, 0.2, -2);
    const l = new V3();
    let inside = 0;
    run(m, 3, NONE, (mm) => {
      const mv = w.movers[0];
      l.subVectors(mm.p, mv.pos);
      const q = new Quat().copy(mv.quat).invert();
      // rotate into the arm's local frame
      const x = l.x, z = l.z;
      const ang = 2 * Math.atan2(q.y, q.w);
      const lx = x * Math.cos(ang) - z * Math.sin(ang), lz = x * Math.sin(ang) + z * Math.cos(ang);
      if (lx > 0.5 && lx < 8 && Math.abs(lz) < 0.1 && mm.p.y < 0.6) inside++;
    });
    expect(inside).toBe(0);
    expect(m.v.isFinite()).toBe(true);
    // it was actually hit and pushed
    expect(Math.hypot(m.p.x - 5, m.p.z + 2)).toBeGreaterThan(1);
  });
});

describe('gravity surfaces', () => {
  it('stays attached through a loop at speed', () => {
    const g = new GeomBuilder();
    const gid = surfaceId('gravity');
    // straight run-in then a vertical loop of radius R in the y-z plane, inner surface
    g.box([-1.5, -1, 0], [1.5, 0, 30], { surface: gid });
    // 315° of a loop (a full circle would pass back over the run-in)
    const R = 5, seg = 56;
    for (let i = 0; i < seg; i++) {
      const a0 = (i / 64) * Math.PI * 2, a1 = ((i + 1) / 64) * Math.PI * 2;
      // loop centre at (0, R, 0); start at bottom (angle 0 => y=0) moving -z
      const p = (a: number, x: number) => [x, R - R * Math.cos(a), -R * Math.sin(a)];
      g.quad(p(a0, -1.5), p(a0, 1.5), p(a1, 1.5), p(a1, -1.5), { surface: gid });
    }
    const w = worldFrom(g);
    const m = new Marble(w);
    m.reset(0, 0.2, 20);
    run(m, 0.05, NONE);
    setRolling(m, 0, 0, -10);
    let detached = 0;
    let topReached = false;
    let done = false;
    // camera follows the direction of travel, as in the game
    const follow = input({ moveY: 1 });
    run(m, 4, () => { follow.camX = m.v.x; follow.camY = m.v.y; follow.camZ = m.v.z; return follow; }, (mm) => {
      if (done) return true;
      if (mm.p.y > 2 * R - 1) topReached = true;
      // angle around the loop centre (0, R, 0); 0 at the bottom entry
      let a = Math.atan2(-mm.p.z, R - mm.p.y);
      if (a < 0) a += Math.PI * 2;
      if (topReached && a > 5.3) { done = true; return true; }
      if (mm.p.z < 0 && (a > 0.1 || topReached) && !mm.grounded) detached++;
    });
    expect(topReached).toBe(true);
    expect(detached).toBeLessThan(4);
  });
});

describe('determinism', () => {
  function scenario(seed: number): string {
    const g = new GeomBuilder();
    g.box([-30, -1, -30], [30, 0, 30]);
    for (let i = 0; i < 8; i++) g.box([-20 + i * 5, 0, -10], [-18 + i * 5, 0.5 + i * 0.2, -8]);
    const w = worldFrom(g);
    const m = new Marble(w);
    m.reset(0, 0.2, 0);
    const rand = rng(seed);
    let inp = input();
    for (let i = 0; i < 240 * 20; i++) {
      if (i % 30 === 0) {
        inp = input({ moveX: rand() * 2 - 1, moveY: rand() * 2 - 1, camX: Math.sin(rand() * 6), camZ: -1, jumpPressed: rand() < 0.2, jump: false });
      } else inp.jumpPressed = false;
      m.step(inp);
    }
    return JSON.stringify(m.snapshot());
  }

  it('same inputs 3× give identical final state', () => {
    const a = scenario(5), b = scenario(5), c = scenario(5);
    expect(a).toBe(b);
    expect(b).toBe(c);
  });

  it('same inputs at simulated render rates of 30, 60, 144, 240 Hz give identical physics', async () => {
    const { FixedStepper } = await import('../../src/physics/step');
    const results: string[] = [];
    for (const hz of [30, 60, 144, 240]) {
      const g = new GeomBuilder();
      g.box([-30, -1, -30], [30, 0, 30]);
      const w = worldFrom(g);
      const m = new Marble(w);
      m.reset(0, 0.2, 0);
      const stepper = new FixedStepper();
      stepper.maxTicksPerFrame = 1000;
      const rand = rng(3);
      // the input stream is per tick, independent of frame rate
      const inputs = Array.from({ length: 240 * 10 }, (_, i) => input({ moveX: Math.sin(i / 50), moveY: Math.cos(i / 70), camZ: -1, jumpPressed: i % 400 === 0 }));
      let tick = 0;
      const frameDt = 1 / hz;
      while (tick < inputs.length) {
        const n = stepper.advance(frameDt);
        for (let k = 0; k < n && tick < inputs.length; k++) m.step(inputs[tick++]);
      }
      void rand;
      results.push(JSON.stringify(m.snapshot()));
    }
    expect(new Set(results).size).toBe(1);
  });
});

describe('fuzz (random inputs on obstacle geometry)', () => {
  it('no NaN, no escape through closed solids', () => {
    const seconds = process.env.PRISM_CI ? 600 : 3000;
    const g = new GeomBuilder();
    g.box([-20, -1, -20], [20, 0, 20]);
    const solids: number[][][] = [];
    const rand = rng(11);
    for (let i = 0; i < 30; i++) {
      const x = rand() * 34 - 17, z = rand() * 34 - 17;
      const sx = 0.1 + rand() * 2, sz = 0.1 + rand() * 2, sy = 0.1 + rand() * 2;
      const mn = [x, 0, z], mx = [x + sx, sy, z + sz];
      g.box(mn, mx);
      solids.push([mn, mx]);
    }
    // walls around
    g.box([-21, 0, -21], [-20, 13, 21]); g.box([20, 0, -21], [21, 13, 21]);
    g.box([-21, 0, -21], [21, 13, -20]); g.box([-21, 0, 20], [21, 13, 21]);
    g.box([-21, 12, -21], [21, 13, 21]); // ceiling
    const w = worldFrom(g);
    const m = new Marble(w);
    m.reset(0, 3, 0);
    let inp = input();
    const ticks = Math.round(seconds / TICK_DT);
    let inside = 0;
    for (let i = 0; i < ticks; i++) {
      if (i % 24 === 0) {
        inp = input({ moveX: rand() * 2 - 1, moveY: rand() * 2 - 1, camX: rand() * 2 - 1, camZ: rand() * 2 - 1, jumpPressed: rand() < 0.3 });
        if (rand() < 0.01) m.v.set(rand() * 80 - 40, rand() * 40, rand() * 80 - 40); // random kicks
      } else inp.jumpPressed = false;
      m.step(inp);
      if (!m.p.isFinite() || !m.v.isFinite()) throw new Error(`NaN at tick ${i}`);
      for (const [mn, mx] of solids) {
        if (m.p.x > mn[0] + 0.01 && m.p.x < mx[0] - 0.01 && m.p.y > mn[1] + 0.01 && m.p.y < mx[1] - 0.01 && m.p.z > mn[2] + 0.01 && m.p.z < mx[2] - 0.01) inside++;
      }
      if (m.p.y < -0.05 || Math.abs(m.p.x) > 20 || Math.abs(m.p.z) > 20) throw new Error(`escaped at tick ${i}: ${m.p.x},${m.p.y},${m.p.z}`);
    }
    expect(inside).toBe(0);
  });
});
