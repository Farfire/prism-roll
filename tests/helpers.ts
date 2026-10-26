import { GeomBuilder } from '../src/level/geom';
import { TriMesh } from '../src/physics/mesh';
import { World } from '../src/physics/world';
import { Marble, TickInput, emptyInput } from '../src/physics/marble';
import { TICK_DT } from '../src/physics/constants';

export function worldFrom(g: GeomBuilder): World {
  const d = g.collisionData();
  return new World(new TriMesh({ positions: d.positions, surfaces: d.surfaces, boostDirs: d.boostDirs }));
}

/** Large flat floor (box top at y=0). */
export function floorWorld(size = 400, surface = 0): World {
  const g = new GeomBuilder();
  g.box([-size / 2, -1, -size / 2], [size / 2, 0, size / 2], { surface });
  return worldFrom(g);
}

export function marbleOn(world: World, x = 0, y = 0.2, z = 0): Marble {
  const m = new Marble(world);
  m.reset(x, y, z);
  return m;
}

/** Set a rolling-without-slip state with velocity (vx, vy, vz) on a surface with normal up. */
export function setRolling(m: Marble, vx: number, vy: number, vz: number, up = [0, 1, 0]): void {
  m.v.set(vx, vy, vz);
  const r = m.r;
  m.w.set((up[1] * vz - up[2] * vy) / r, (up[2] * vx - up[0] * vz) / r, (up[0] * vy - up[1] * vx) / r);
}

export function input(over: Partial<TickInput> = {}): TickInput {
  return { ...emptyInput(), ...over };
}

export function run(m: Marble, seconds: number, inp: TickInput | ((tick: number) => TickInput), each?: (m: Marble, i: number) => boolean | void): number {
  const n = Math.round(seconds / TICK_DT);
  for (let i = 0; i < n; i++) {
    m.step(typeof inp === 'function' ? inp(i) : inp);
    if (each && each(m, i) === true) return i + 1;
  }
  return n;
}

export const FWD = input({ moveY: 1, camX: 0, camY: 0, camZ: -1 });
export const BACK = input({ moveY: -1, camX: 0, camY: 0, camZ: -1 });
export const NONE = input();

export function hspeed(m: Marble): number {
  return Math.hypot(m.v.x, m.v.z);
}

/** Deterministic PRNG (mulberry32). */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
