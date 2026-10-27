// Content audit: level-design mistakes a player notices but physics tests don't catch.
//  - gems sunk into (or brushing) geometry
//  - render-only geometry on or right beside the racing line (you'd roll "through" it)
//  - boost pads whose push direction disagrees with the way the course continues
import { describe, it, expect } from 'vitest';
import { LEVELS } from '../../src/levels';
import { compileLevel } from '../../src/level/compile';
import { closestPointOnTriangle } from '../../src/physics/mesh';
import { V3 } from '../../src/physics/vec';

const GEM_CLEAR = 0.32; // the gem mesh is about 0.3 across: nothing closer than this to its centre

function nearestDist(pos: number[], tris: number[], px: number, py: number, pz: number, out = new V3()): number {
  let best = Infinity;
  for (const t of tris) {
    const i = t * 9;
    closestPointOnTriangle(pos[i], pos[i + 1], pos[i + 2], pos[i + 3], pos[i + 4], pos[i + 5], pos[i + 6], pos[i + 7], pos[i + 8], px, py, pz, out);
    const d = Math.hypot(out.x - px, out.y - py, out.z - pz);
    if (d < best) best = d;
  }
  return best;
}

function segT(px: number, pz: number, a: number[], b: number[]): number {
  const dx = b[0] - a[0], dz = b[2] - a[2];
  const l2 = dx * dx + dz * dz || 1;
  return Math.max(0, Math.min(1, ((px - a[0]) * dx + (pz - a[2]) * dz) / l2));
}
function segDist(px: number, pz: number, a: number[], b: number[]): number {
  const t = segT(px, pz, a, b);
  return Math.hypot(a[0] + (b[0] - a[0]) * t - px, a[2] + (b[2] - a[2]) * t - pz);
}

describe('content audit', () => {
  for (const def of LEVELS) {
    const L = compileLevel(def);
    const g = L.geom;
    const all = Array.from({ length: g.triCount }, (_, i) => i);

    it(`${def.id}: every gem floats clear of geometry`, () => {
      const bad: string[] = [];
      for (const [x, y, z] of def.gems) {
        const d = nearestDist(g.pos, all, x, y, z);
        if (d < GEM_CLEAR) bad.push(`gem [${x}, ${y}, ${z}] is ${d.toFixed(2)} from a surface`);
      }
      expect(bad).toEqual([]);
    });

    it(`${def.id}: no render-only geometry on the racing line`, () => {
      const wps = def.autopilot ?? [];
      const ghost = all.filter((t) => g.collide[t] === 0 && g.noShadow[t] === 0);
      const bad = new Set<string>();
      for (const t of ghost) {
        const i = t * 9;
        const cx = (g.pos[i] + g.pos[i + 3] + g.pos[i + 6]) / 3, cy = (g.pos[i + 1] + g.pos[i + 4] + g.pos[i + 7]) / 3, cz = (g.pos[i + 2] + g.pos[i + 5] + g.pos[i + 8]) / 3;
        for (let k = 0; k + 1 < wps.length; k++) {
          const a = wps[k].p, b = wps[k + 1].p;
          // waypoints sit on the rolling surface: only geometry above it (where the marble is) counts
          const sy = a[1] + (b[1] - a[1]) * segT(cx, cz, a, b);
          if (cy > sy + 0.05 && cy < sy + 1.2 && segDist(cx, cz, a, b) < 0.6) { bad.add(`render-only triangle at [${cx.toFixed(1)}, ${cy.toFixed(1)}, ${cz.toFixed(1)}] (${L.mats.names[g.mat[t]]})`); break; }
        }
      }
      expect([...bad].slice(0, 10)).toEqual([]);
    });

    it(`${def.id}: solid-looking decoration (trees, rocks, lamps) is solid`, () => {
      const solid = all.filter((t) => g.collide[t] === 1);
      const spots: [string, number, number, number][] = [];
      for (const t of def.theme.scenery?.trees ?? []) spots.push(['tree', t.pos[0], t.pos[1] + 0.5, t.pos[2]]);
      for (const p of def.pieces) if (p.kind === 'prop' && !p.model.startsWith('fern')) spots.push([p.model, p.pos[0], p.pos[1] + 0.2, p.pos[2]]);
      for (const l of L.lamps) spots.push(['lamp', l[0], l[1] + 1, l[2]]);
      const bad = spots.filter(([, x, y, z]) => nearestDist(g.pos, solid, x, y, z) > 0.5).map(([n, x, y, z]) => `${n} at [${x}, ${y}, ${z}] has no collider`);
      expect(bad).toEqual([]);
    });

    it(`${def.id}: boost pads push the way the course goes`, () => {
      const wps = def.autopilot ?? [];
      const bad: string[] = [];
      for (const p of def.pieces) {
        if (p.kind !== 'block' || p.surface !== 'boost' || !p.boost) continue;
        // nearest autopilot segment: its direction is the way the player travels over the pad
        let best = Infinity, dir = [0, 0, 0];
        for (let k = 0; k + 1 < wps.length; k++) {
          const d = segDist(p.pos[0], p.pos[2], wps[k].p, wps[k + 1].p);
          if (d < best) { best = d; dir = [wps[k + 1].p[0] - wps[k].p[0], 0, wps[k + 1].p[2] - wps[k].p[2]]; }
        }
        const dot = (dir[0] * p.boost[0] + dir[2] * p.boost[2]) / (Math.hypot(dir[0], dir[2]) || 1);
        if (best < 4 && dot < 0.5) bad.push(`boost at [${p.pos.join(', ')}] pushes [${p.boost.join(', ')}] against travel`);
      }
      expect(bad).toEqual([]);
    });
  }
});
