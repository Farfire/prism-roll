import { describe, it, expect } from 'vitest';
import { closestPointOnTriangle, Region, TriMesh, rayTriangle } from '../../src/physics/mesh';
import { V3 } from '../../src/physics/vec';
import { GeomBuilder } from '../../src/level/geom';
import { World } from '../../src/physics/world';
import { rng } from '../helpers';

const A = [0, 0, 0], B = [2, 0, 0], C = [0, 0, 2];
function cp(p: number[]): { q: V3; r: Region } {
  const q = new V3();
  const r = closestPointOnTriangle(A[0], A[1], A[2], B[0], B[1], B[2], C[0], C[1], C[2], p[0], p[1], p[2], q);
  return { q, r };
}

function bruteClosest(p: number[], tri: number[][]): number[] {
  // dense barycentric sampling for verification
  let best = Infinity, bp = tri[0];
  const N = 200;
  for (let i = 0; i <= N; i++) for (let j = 0; i + j <= N; j++) {
    const u = i / N, v = j / N, w = 1 - u - v;
    const x = tri[0][0] * w + tri[1][0] * u + tri[2][0] * v;
    const y = tri[0][1] * w + tri[1][1] * u + tri[2][1] * v;
    const z = tri[0][2] * w + tri[1][2] * u + tri[2][2] * v;
    const d = (x - p[0]) ** 2 + (y - p[1]) ** 2 + (z - p[2]) ** 2;
    if (d < best) { best = d; bp = [x, y, z]; }
  }
  return bp;
}

describe('closest point on triangle', () => {
  it('face region', () => {
    const { q, r } = cp([0.5, 1, 0.5]);
    expect(r).toBe(Region.Face);
    expect([q.x, q.y, q.z]).toEqual([0.5, 0, 0.5]);
  });
  it('vertex regions', () => {
    expect(cp([-1, 1, -1]).r).toBe(Region.VertA);
    expect(cp([3, 0, -1]).r).toBe(Region.VertB);
    expect(cp([-1, 0, 3]).r).toBe(Region.VertC);
  });
  it('edge regions', () => {
    const ab = cp([1, 1, -1]);
    expect(ab.r).toBe(Region.EdgeAB);
    expect(ab.q.z).toBeCloseTo(0);
    expect(ab.q.x).toBeCloseTo(1);
    const ca = cp([-1, 1, 1]);
    expect(ca.r).toBe(Region.EdgeCA);
    expect(ca.q.x).toBeCloseTo(0);
    const bc = cp([2, 0, 2]);
    expect(bc.r).toBe(Region.EdgeBC);
    expect(bc.q.x).toBeCloseTo(1);
    expect(bc.q.z).toBeCloseTo(1);
  });
  it('degenerate triangles do not produce NaN', () => {
    const q = new V3();
    // collinear
    closestPointOnTriangle(0, 0, 0, 1, 0, 0, 2, 0, 0, 0.5, 1, 0, q);
    expect(q.isFinite()).toBe(true);
    // all same point
    closestPointOnTriangle(1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 0, 0, q);
    expect([q.x, q.y, q.z]).toEqual([1, 1, 1]);
  });
  it('matches brute force on random triangles and points', () => {
    const rand = rng(42);
    const q = new V3();
    for (let k = 0; k < 300; k++) {
      const tri = [0, 1, 2].map(() => [rand() * 4 - 2, rand() * 4 - 2, rand() * 4 - 2]);
      const p = [rand() * 6 - 3, rand() * 6 - 3, rand() * 6 - 3];
      closestPointOnTriangle(tri[0][0], tri[0][1], tri[0][2], tri[1][0], tri[1][1], tri[1][2], tri[2][0], tri[2][1], tri[2][2], p[0], p[1], p[2], q);
      const bp = bruteClosest(p, tri);
      const dExact = Math.hypot(q.x - p[0], q.y - p[1], q.z - p[2]);
      const dBrute = Math.hypot(bp[0] - p[0], bp[1] - p[1], bp[2] - p[2]);
      expect(dExact).toBeLessThanOrEqual(dBrute + 1e-9);
      expect(dBrute - dExact).toBeLessThan(0.05);
    }
  });
});

describe('ray triangle', () => {
  it('hits and misses', () => {
    const v = new Float64Array([0, 0, 0, 2, 0, 0, 0, 0, 2]);
    expect(rayTriangle(v, 0, 0.5, 1, 0.5, 0, -1, 0)).toBeCloseTo(1);
    expect(rayTriangle(v, 0, 3, 1, 3, 0, -1, 0)).toBe(-1);
    expect(rayTriangle(v, 0, 0.5, 1, 0.5, 0, 1, 0)).toBe(-1);
  });
});

describe('edge convexity', () => {
  it('coplanar tile seams are internal, box edges are convex', () => {
    const g = new GeomBuilder();
    g.quad([0, 0, 0], [0, 0, 1], [1, 0, 1], [1, 0, 0]);
    g.quad([1, 0, 0], [1, 0, 1], [2, 0, 1], [2, 0, 0]);
    const d = g.collisionData();
    const mesh = new TriMesh({ positions: d.positions });
    // tri 1 = (a, c, d) of first quad: edge c->d = (1,0,1)->(1,0,0) is the shared seam => internal
    const flags = mesh.edgeFlags[1];
    expect(flags & 0b010).toBe(0);
    const box = new GeomBuilder();
    box.box([0, 0, 0], [1, 1, 1]);
    const bm = new TriMesh({ positions: box.collisionData().positions });
    // top quad (index 8, 9) outer edges are convex
    let convexCount = 0;
    for (let t = 0; t < bm.triCount; t++) for (let k = 0; k < 3; k++) if (bm.edgeFlags[t] & (1 << k)) convexCount++;
    // 12 box edges × 2 sides each = 24 convex half-edges; diagonals are internal
    expect(convexCount).toBe(24);
  });

  it('world contact against a tiled floor yields a single upward normal everywhere', () => {
    const g = new GeomBuilder();
    for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) g.box([i, -1, j], [i + 1, 0, j + 1]);
    const d = g.collisionData();
    const w = new World(new TriMesh({ positions: d.positions }));
    const rand = rng(7);
    for (let k = 0; k < 500; k++) {
      const c = new V3(0.3 + rand() * 3.4, 0.2 - rand() * 0.01, 0.3 + rand() * 3.4);
      const n = w.collide(c, 0.2, 0.01, 1 / 240);
      for (let i = 0; i < n; i++) {
        expect(w.contacts[i].n.y).toBeGreaterThan(0.99999);
      }
    }
  });
});
