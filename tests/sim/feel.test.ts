// §4.4 feel targets, asserted with tolerances. Measured values are written to
// test-results/feel.json for the report and the debug overlay documentation.

import { describe, it, expect, afterAll } from 'vitest';
import { mkdirSync, writeFileSync } from 'node:fs';
import { GeomBuilder } from '../../src/level/geom';
import { PHYS, TICK_DT } from '../../src/physics/constants';
import { floorWorld, marbleOn, run, FWD, BACK, NONE, hspeed, setRolling, input, worldFrom } from '../helpers';
import { Marble } from '../../src/physics/marble';

const measured: Record<string, { value: number; target: string; pass?: boolean }> = {};
afterAll(() => {
  mkdirSync('test-results', { recursive: true });
  writeFileSync('test-results/feel.json', JSON.stringify(measured, null, 2));
});

describe('feel targets (§4.4)', () => {
  it('rest to 90% max roll speed in 0.6–0.9 s', () => {
    const m = marbleOn(floorWorld());
    run(m, 0.2, NONE);
    const ticks = run(m, 3, FWD, (mm) => hspeed(mm) >= 0.9 * PHYS.maxRollVelocity);
    const t = ticks * TICK_DT;
    measured.accelTo90 = { value: t, target: '0.6–0.9 s' };
    expect(t).toBeGreaterThanOrEqual(0.6);
    expect(t).toBeLessThanOrEqual(0.9);
    // and it settles at max speed
    run(m, 2, FWD);
    measured.topSpeed = { value: hspeed(m), target: '≈15 u/s' };
    expect(hspeed(m)).toBeGreaterThan(14.5);
    expect(hspeed(m)).toBeLessThan(15.5);
  });

  it('max speed to near-stop with opposite input ≈ 0.5 s', () => {
    const m = marbleOn(floorWorld());
    run(m, 0.1, NONE);
    setRolling(m, 0, 0, -15);
    const ticks = run(m, 3, BACK, (mm) => hspeed(mm) < 0.3);
    const t = ticks * TICK_DT;
    measured.brakeToStop = { value: t, target: '≈0.5 s' };
    expect(t).toBeGreaterThan(0.4);
    expect(t).toBeLessThan(0.6);
  });

  it('coast to a stop with no input in 3–5 s', () => {
    const m = marbleOn(floorWorld());
    run(m, 0.1, NONE);
    setRolling(m, 0, 0, -15);
    const ticks = run(m, 10, NONE, (mm) => hspeed(mm) < 0.05);
    const t = ticks * TICK_DT;
    measured.coastToStop = { value: t, target: '3–5 s' };
    expect(t).toBeGreaterThanOrEqual(3);
    expect(t).toBeLessThanOrEqual(5);
  });

  it('jump apex on flat ground ≈ jumpImpulse²/(2g) ±2%', () => {
    const m = marbleOn(floorWorld());
    run(m, 0.3, NONE);
    const y0 = m.p.y;
    let maxY = y0;
    m.step(input({ jumpPressed: true, jump: true }));
    run(m, 1.2, NONE, (mm) => { maxY = Math.max(maxY, mm.p.y); });
    const h = maxY - y0;
    const expected = (PHYS.jumpImpulse * PHYS.jumpImpulse) / (2 * PHYS.gravity);
    measured.jumpApex = { value: h, target: `${expected.toFixed(3)} ±2%` };
    expect(Math.abs(h - expected) / expected).toBeLessThan(0.02);
  });

  it('rolling down a 30° incline accelerates at 5/7·g·sinθ ±5%', () => {
    const g = new GeomBuilder();
    const th = (30 * Math.PI) / 180;
    const L = 200;
    // incline descending toward -z: y = z * tan(th) ... surface through origin
    const c = Math.cos(th), s = Math.sin(th);
    // plane spanned by x and the downhill direction d = (0, -s, -c)
    const p = (x: number, u: number) => [x, -u * s, -u * c];
    g.quad(p(-20, -L), p(20, -L), p(20, L), p(-20, L));
    // give the slab thickness so it's a closed solid
    const m = new Marble(worldFrom(g));
    // place on the surface: normal n = (0, c, -s)
    m.reset(0, 0.2 * c, -0.2 * s);
    run(m, 0.25, NONE);
    const v0 = m.v.length();
    run(m, 1, NONE);
    const a = m.v.length() - v0;
    const expected = (5 / 7) * PHYS.gravity * Math.sin(th);
    measured.inclineAccel = { value: a, target: `${expected.toFixed(3)} ±5%` };
    expect(Math.abs(a - expected) / expected).toBeLessThan(0.05);
    // rolling without slipping
    expect(m.slipSpeed).toBeLessThan(0.05);
  });

  it('wall hit at 15 u/s bounces back ≈7.5 u/s, tangential speed largely preserved', () => {
    const g = new GeomBuilder();
    g.box([-100, -1, -100], [100, 0, 100]);
    g.box([-100, 0, -10.5], [100, 4, -10]); // wall face at z = -10
    const m = new Marble(worldFrom(g));
    m.reset(0, 0.2, -9.4);
    run(m, 0.05, NONE);
    // 45° approach: vz = -15 cos45, vx = 15 sin45
    const a = Math.PI / 4;
    setRolling(m, 15 * Math.sin(a), 0, -15 * Math.cos(a));
    let vt0 = 0, nIn = 0;
    let hit = false;
    run(m, 1, NONE, (mm) => {
      if (mm.v.z > 0) { hit = true; return true; }
      vt0 = mm.v.x; nIn = -mm.v.z;
    });
    expect(hit).toBe(true);
    expect(nIn).toBeGreaterThan(10);
    run(m, 0.01, NONE);
    const normalOut = m.v.z;
    measured.wallBounceNormal = { value: normalOut / nIn, target: 'restitution ≈0.5 of normal speed' };
    measured.wallTangentialKept = { value: m.v.x / vt0, target: 'largely preserved (>0.7)' };
    expect(normalOut / nIn).toBeGreaterThan(0.4);
    expect(normalOut / nIn).toBeLessThan(0.6);
    expect(m.v.x / vt0).toBeGreaterThan(0.7);
    // and it keeps rolling away from the wall afterwards (spin doesn't drag it back)
    run(m, 0.3, NONE);
    expect(m.v.z).toBeGreaterThan(0.6 * normalOut);

    // head-on at 15 u/s: bounce back at ≈7.5
    const m2 = new Marble(m.world);
    m2.reset(0, 0.2, -9.6);
    run(m2, 0.05, NONE);
    setRolling(m2, 0, 0, -15);
    let vin = 0;
    run(m2, 1, NONE, (mm) => { if (mm.v.z > 0) return true; vin = -mm.v.z; });
    run(m2, 0.01, NONE);
    measured.wallBounceHeadOn = { value: m2.v.z, target: `≈7.5 u/s (impact at ${vin.toFixed(2)})` };
    expect(vin).toBeGreaterThan(14.5);
    expect(m2.v.z).toBeGreaterThan(6.4);
    expect(m2.v.z).toBeLessThan(8.6);
  });

  it('at rest on flat ground speed < 1e-5 after 1 s', () => {
    const m = marbleOn(floorWorld(), 0.37, 0.2, -1.3);
    run(m, 1, NONE);
    measured.restSpeed = { value: m.v.length(), target: '< 1e-5' };
    expect(m.v.length()).toBeLessThan(1e-5);
  });

  it('landing: spin matches ground speed within 2 frames', () => {
    const m = marbleOn(floorWorld());
    run(m, 0.2, NONE);
    setRolling(m, 0, 0, -10);
    m.step(input({ jumpPressed: true, jump: true }));
    // steer strongly in the air so v and spin disagree on landing
    let landed = -1;
    const steer = input({ moveX: 1, camZ: -1 });
    run(m, 2, () => (landed < 0 ? steer : NONE), (mm, i) => {
      if (i > 20 && mm.grounded && landed < 0) { landed = i; }
      if (landed >= 0 && i >= landed + 8) return true; // 8 ticks = 2 frames at 120 Hz / 1 at 60 Hz… (33 ms)
    });
    measured.landingSlip = { value: m.slipSpeed, target: '< 0.3 u/s within 2 frames' };
    expect(m.slipSpeed).toBeLessThan(0.3);
  });
});
