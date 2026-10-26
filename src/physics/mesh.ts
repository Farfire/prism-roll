// Triangle mesh for collision: triangle soup + per-triangle surface data + edge convexity
// (for internal-edge removal) + a static AABB BVH for sphere / ray queries.

import { V3 } from './vec';

export interface TriMeshInput {
  /** xyz per vertex, 3 vertices per triangle (non-indexed triangle soup). */
  positions: ArrayLike<number>;
  /** Surface id per triangle (see SURFACE_IDS). Defaults to 0. */
  surfaces?: ArrayLike<number>;
  /** Optional boost direction per triangle (xyz), only read for boost surfaces. */
  boostDirs?: ArrayLike<number>;
}

const EDGE_EPS = 1e-4;
const WELD_Q = 1e4; // vertex weld quantization (0.1 mm)

export class TriMesh {
  readonly triCount: number;
  /** 9 numbers per triangle. */
  readonly verts: Float64Array;
  /** Unit face normal per triangle. */
  readonly normals: Float64Array;
  readonly surfaces: Uint8Array;
  readonly boostDirs: Float32Array;
  /** bit k set => edge k (v_k -> v_{k+1}) is a true convex/open edge. */
  readonly edgeFlags: Uint8Array;
  /** bit k set => vertex k may produce a vertex-normal contact. */
  readonly vertFlags: Uint8Array;
  readonly bvh: BVH;

  constructor(input: TriMeshInput) {
    const pos = input.positions;
    const n = Math.floor(pos.length / 9);
    this.triCount = n;
    this.verts = new Float64Array(n * 9);
    for (let i = 0; i < n * 9; i++) this.verts[i] = pos[i];
    this.normals = new Float64Array(n * 3);
    this.surfaces = new Uint8Array(n);
    this.boostDirs = new Float32Array(n * 3);
    if (input.surfaces) for (let i = 0; i < n; i++) this.surfaces[i] = input.surfaces[i];
    if (input.boostDirs) for (let i = 0; i < n * 3; i++) this.boostDirs[i] = input.boostDirs[i];
    const v = this.verts;
    for (let t = 0; t < n; t++) {
      const o = t * 9;
      const e1x = v[o + 3] - v[o], e1y = v[o + 4] - v[o + 1], e1z = v[o + 5] - v[o + 2];
      const e2x = v[o + 6] - v[o], e2y = v[o + 7] - v[o + 1], e2z = v[o + 8] - v[o + 2];
      let nx = e1y * e2z - e1z * e2y, ny = e1z * e2x - e1x * e2z, nz = e1x * e2y - e1y * e2x;
      const l = Math.sqrt(nx * nx + ny * ny + nz * nz);
      if (l > 1e-14) { nx /= l; ny /= l; nz /= l; } else { nx = 0; ny = 1; nz = 0; }
      this.normals[t * 3] = nx; this.normals[t * 3 + 1] = ny; this.normals[t * 3 + 2] = nz;
    }
    this.edgeFlags = new Uint8Array(n);
    this.vertFlags = new Uint8Array(n);
    this.computeAdjacency();
    this.bvh = new BVH(this.verts, n);
  }

  private computeAdjacency(): void {
    const n = this.triCount;
    const v = this.verts;
    const vid = new Int32Array(n * 3);
    const map = new Map<string, number>();
    for (let i = 0; i < n * 3; i++) {
      const key = `${Math.round(v[i * 3] * WELD_Q)},${Math.round(v[i * 3 + 1] * WELD_Q)},${Math.round(v[i * 3 + 2] * WELD_Q)}`;
      let id = map.get(key);
      if (id === undefined) { id = map.size; map.set(key, id); }
      vid[i] = id;
    }
    const edges = new Map<string, number[]>();
    for (let t = 0; t < n; t++) {
      for (let k = 0; k < 3; k++) {
        const a = vid[t * 3 + k], b = vid[t * 3 + ((k + 1) % 3)];
        if (a === b) continue;
        const key = a < b ? `${a}_${b}` : `${b}_${a}`;
        let list = edges.get(key);
        if (!list) { list = []; edges.set(key, list); }
        list.push(t * 3 + k);
      }
    }
    const nm = this.normals;
    for (let t = 0; t < n; t++) {
      let flags = 0;
      for (let k = 0; k < 3; k++) {
        const a = vid[t * 3 + k], b = vid[t * 3 + ((k + 1) % 3)];
        const key = a < b ? `${a}_${b}` : `${b}_${a}`;
        const list = edges.get(key);
        let convex = true;
        if (list) {
          const ex = v[t * 9 + k * 3], ey = v[t * 9 + k * 3 + 1], ez = v[t * 9 + k * 3 + 2];
          const nax = nm[t * 3], nay = nm[t * 3 + 1], naz = nm[t * 3 + 2];
          for (const code of list) {
            const u = Math.floor(code / 3);
            if (u === t) continue;
            const ke = code % 3;
            const opp = (ke + 2) % 3; // vertex of u not on the shared edge
            const ox = v[u * 9 + opp * 3] - ex, oy = v[u * 9 + opp * 3 + 1] - ey, oz = v[u * 9 + opp * 3 + 2] - ez;
            const ol = Math.sqrt(ox * ox + oy * oy + oz * oz) || 1;
            const d = (ox * nax + oy * nay + oz * naz) / ol;
            const nd = nax * nm[u * 3] + nay * nm[u * 3 + 1] + naz * nm[u * 3 + 2];
            if (d > EDGE_EPS) convex = false; // concave
            else if (d >= -EDGE_EPS && nd > 0) convex = false; // coplanar continuation
          }
        }
        if (convex) flags |= 1 << k;
      }
      this.edgeFlags[t] = flags;
      // A vertex may yield a vertex-normal contact only if one of its two edges is convex.
      let vf = 0;
      for (let k = 0; k < 3; k++) {
        const prevEdge = (k + 2) % 3;
        if ((flags & (1 << k)) || (flags & (1 << prevEdge))) vf |= 1 << k;
      }
      this.vertFlags[t] = vf;
    }
  }
}

// ---------------------------------------------------------------------------------------------
// BVH

const LEAF_SIZE = 4;

export class BVH {
  /** min xyz, max xyz per node. */
  bounds: Float64Array;
  /** For leaves: offset into tri index list (>=0) ; children index otherwise. */
  left: Int32Array;
  right: Int32Array; // leaf: count (negative => leaf marker stored in isLeaf)
  isLeaf: Uint8Array;
  triIndex: Int32Array;
  nodeCount = 0;
  private stack = new Int32Array(128);

  constructor(verts: Float64Array, triCount: number) {
    const maxNodes = Math.max(1, triCount * 2);
    this.bounds = new Float64Array(maxNodes * 6);
    this.left = new Int32Array(maxNodes);
    this.right = new Int32Array(maxNodes);
    this.isLeaf = new Uint8Array(maxNodes);
    this.triIndex = new Int32Array(triCount);
    const cent = new Float64Array(triCount * 3);
    const tb = new Float64Array(triCount * 6);
    for (let t = 0; t < triCount; t++) {
      this.triIndex[t] = t;
      const o = t * 9;
      for (let a = 0; a < 3; a++) {
        const x0 = verts[o + a], x1 = verts[o + 3 + a], x2 = verts[o + 6 + a];
        tb[t * 6 + a] = Math.min(x0, x1, x2);
        tb[t * 6 + 3 + a] = Math.max(x0, x1, x2);
        cent[t * 3 + a] = (x0 + x1 + x2) / 3;
      }
    }
    if (triCount === 0) {
      this.nodeCount = 1;
      this.isLeaf[0] = 1;
      this.left[0] = 0; this.right[0] = 0;
      this.bounds.fill(0, 0, 6);
      return;
    }
    this.build(0, triCount, cent, tb);
  }

  private build(start: number, end: number, cent: Float64Array, tb: Float64Array): number {
    const node = this.nodeCount++;
    const b = this.bounds;
    let mnx = Infinity, mny = Infinity, mnz = Infinity, mxx = -Infinity, mxy = -Infinity, mxz = -Infinity;
    let cmnx = Infinity, cmny = Infinity, cmnz = Infinity, cmxx = -Infinity, cmxy = -Infinity, cmxz = -Infinity;
    const ti = this.triIndex;
    for (let i = start; i < end; i++) {
      const t = ti[i];
      mnx = Math.min(mnx, tb[t * 6]); mny = Math.min(mny, tb[t * 6 + 1]); mnz = Math.min(mnz, tb[t * 6 + 2]);
      mxx = Math.max(mxx, tb[t * 6 + 3]); mxy = Math.max(mxy, tb[t * 6 + 4]); mxz = Math.max(mxz, tb[t * 6 + 5]);
      cmnx = Math.min(cmnx, cent[t * 3]); cmny = Math.min(cmny, cent[t * 3 + 1]); cmnz = Math.min(cmnz, cent[t * 3 + 2]);
      cmxx = Math.max(cmxx, cent[t * 3]); cmxy = Math.max(cmxy, cent[t * 3 + 1]); cmxz = Math.max(cmxz, cent[t * 3 + 2]);
    }
    b[node * 6] = mnx; b[node * 6 + 1] = mny; b[node * 6 + 2] = mnz;
    b[node * 6 + 3] = mxx; b[node * 6 + 4] = mxy; b[node * 6 + 5] = mxz;
    const count = end - start;
    if (count <= LEAF_SIZE) {
      this.isLeaf[node] = 1;
      this.left[node] = start;
      this.right[node] = count;
      return node;
    }
    const ex = cmxx - cmnx, ey = cmxy - cmny, ez = cmxz - cmnz;
    const axis = ex >= ey && ex >= ez ? 0 : ey >= ez ? 1 : 2;
    const mid = (start + end) >> 1;
    // nth_element style partial sort by centroid on axis (simple full sort of the range)
    const sub = Array.from(ti.subarray(start, end));
    sub.sort((p, q) => cent[p * 3 + axis] - cent[q * 3 + axis] || p - q);
    for (let i = 0; i < sub.length; i++) ti[start + i] = sub[i];
    this.isLeaf[node] = 0;
    this.left[node] = this.build(start, mid, cent, tb);
    this.right[node] = this.build(mid, end, cent, tb);
    return node;
  }

  /** Collect triangle indices whose AABB overlaps the sphere's AABB. Returns count. */
  querySphere(cx: number, cy: number, cz: number, r: number, out: Int32Array): number {
    let count = 0;
    const st = this.stack;
    let sp = 0;
    st[sp++] = 0;
    const b = this.bounds;
    while (sp > 0) {
      const node = st[--sp];
      const o = node * 6;
      if (cx + r < b[o] || cx - r > b[o + 3] || cy + r < b[o + 1] || cy - r > b[o + 4] || cz + r < b[o + 2] || cz - r > b[o + 5]) continue;
      if (this.isLeaf[node]) {
        const s = this.left[node], c = this.right[node];
        for (let i = 0; i < c; i++) {
          if (count < out.length) out[count++] = this.triIndex[s + i];
        }
      } else {
        st[sp++] = this.left[node];
        st[sp++] = this.right[node];
      }
    }
    return count;
  }

  /** Ray traversal; calls test(tri) for leaf triangles whose node the ray hits within maxT. */
  queryRay(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, maxT: number, inflate: number, test: (tri: number) => number): number {
    let best = maxT;
    const st = this.stack;
    let sp = 0;
    st[sp++] = 0;
    const b = this.bounds;
    const ix = 1 / (dx || 1e-30), iy = 1 / (dy || 1e-30), iz = 1 / (dz || 1e-30);
    while (sp > 0) {
      const node = st[--sp];
      const o = node * 6;
      let t1 = (b[o] - inflate - ox) * ix, t2 = (b[o + 3] + inflate - ox) * ix;
      let tmin = Math.min(t1, t2), tmax = Math.max(t1, t2);
      t1 = (b[o + 1] - inflate - oy) * iy; t2 = (b[o + 4] + inflate - oy) * iy;
      tmin = Math.max(tmin, Math.min(t1, t2)); tmax = Math.min(tmax, Math.max(t1, t2));
      t1 = (b[o + 2] - inflate - oz) * iz; t2 = (b[o + 5] + inflate - oz) * iz;
      tmin = Math.max(tmin, Math.min(t1, t2)); tmax = Math.min(tmax, Math.max(t1, t2));
      if (tmax < Math.max(tmin, 0) || tmin > best) continue;
      if (this.isLeaf[node]) {
        const s = this.left[node], c = this.right[node];
        for (let i = 0; i < c; i++) {
          const t = test(this.triIndex[s + i]);
          if (t >= 0 && t < best) best = t;
        }
      } else {
        st[sp++] = this.left[node];
        st[sp++] = this.right[node];
      }
    }
    return best;
  }
}

// ---------------------------------------------------------------------------------------------
// Closest point on triangle (Ericson, Real-Time Collision Detection §5.1.5) with feature region.

export const enum Region { Face = 0, EdgeAB = 1, EdgeBC = 2, EdgeCA = 3, VertA = 4, VertB = 5, VertC = 6 }

/**
 * Writes the closest point on triangle t of `verts` to point p into out, returns the region.
 */
export function closestPointOnTri(verts: Float64Array, t: number, px: number, py: number, pz: number, out: V3): Region {
  const o = t * 9;
  const ax = verts[o], ay = verts[o + 1], az = verts[o + 2];
  const bx = verts[o + 3], by = verts[o + 4], bz = verts[o + 5];
  const cx = verts[o + 6], cy = verts[o + 7], cz = verts[o + 8];
  return closestPointOnTriangle(ax, ay, az, bx, by, bz, cx, cy, cz, px, py, pz, out);
}

export function closestPointOnTriangle(
  ax: number, ay: number, az: number,
  bx: number, by: number, bz: number,
  cx: number, cy: number, cz: number,
  px: number, py: number, pz: number,
  out: V3,
): Region {
  const abx = bx - ax, aby = by - ay, abz = bz - az;
  const acx = cx - ax, acy = cy - ay, acz = cz - az;
  const apx = px - ax, apy = py - ay, apz = pz - az;
  const d1 = abx * apx + aby * apy + abz * apz;
  const d2 = acx * apx + acy * apy + acz * apz;
  if (d1 <= 0 && d2 <= 0) { out.set(ax, ay, az); return Region.VertA; }
  const bpx = px - bx, bpy = py - by, bpz = pz - bz;
  const d3 = abx * bpx + aby * bpy + abz * bpz;
  const d4 = acx * bpx + acy * bpy + acz * bpz;
  if (d3 >= 0 && d4 <= d3) { out.set(bx, by, bz); return Region.VertB; }
  const vc = d1 * d4 - d3 * d2;
  if (vc <= 0 && d1 >= 0 && d3 <= 0) {
    const den = d1 - d3;
    const v = den !== 0 ? d1 / den : 0;
    out.set(ax + abx * v, ay + aby * v, az + abz * v);
    return Region.EdgeAB;
  }
  const cpx = px - cx, cpy = py - cy, cpz = pz - cz;
  const d5 = abx * cpx + aby * cpy + abz * cpz;
  const d6 = acx * cpx + acy * cpy + acz * cpz;
  if (d6 >= 0 && d5 <= d6) { out.set(cx, cy, cz); return Region.VertC; }
  const vb = d5 * d2 - d1 * d6;
  if (vb <= 0 && d2 >= 0 && d6 <= 0) {
    const den = d2 - d6;
    const w = den !== 0 ? d2 / den : 0;
    out.set(ax + acx * w, ay + acy * w, az + acz * w);
    return Region.EdgeCA;
  }
  const va = d3 * d6 - d5 * d4;
  if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) {
    const den = (d4 - d3) + (d5 - d6);
    const w = den !== 0 ? (d4 - d3) / den : 0;
    out.set(bx + (cx - bx) * w, by + (cy - by) * w, bz + (cz - bz) * w);
    return Region.EdgeBC;
  }
  const sum = va + vb + vc;
  if (sum === 0) {
    // Degenerate triangle: fall back to vertex A.
    out.set(ax, ay, az);
    return Region.VertA;
  }
  const denom = 1 / sum;
  const v = vb * denom, w = vc * denom;
  out.set(ax + abx * v + acx * w, ay + aby * v + acy * w, az + abz * v + acz * w);
  return Region.Face;
}

/** Ray vs triangle (Möller–Trumbore), two-sided. Returns t or -1. */
export function rayTriangle(verts: Float64Array, t: number, ox: number, oy: number, oz: number, dx: number, dy: number, dz: number): number {
  const o = t * 9;
  const ax = verts[o], ay = verts[o + 1], az = verts[o + 2];
  const e1x = verts[o + 3] - ax, e1y = verts[o + 4] - ay, e1z = verts[o + 5] - az;
  const e2x = verts[o + 6] - ax, e2y = verts[o + 7] - ay, e2z = verts[o + 8] - az;
  const px = dy * e2z - dz * e2y, py = dz * e2x - dx * e2z, pz = dx * e2y - dy * e2x;
  const det = e1x * px + e1y * py + e1z * pz;
  if (Math.abs(det) < 1e-12) return -1;
  const inv = 1 / det;
  const tx = ox - ax, ty = oy - ay, tz = oz - az;
  const u = (tx * px + ty * py + tz * pz) * inv;
  if (u < 0 || u > 1) return -1;
  const qx = ty * e1z - tz * e1y, qy = tz * e1x - tx * e1z, qz = tx * e1y - ty * e1x;
  const v = (dx * qx + dy * qy + dz * qz) * inv;
  if (v < 0 || u + v > 1) return -1;
  const tt = (e2x * qx + e2y * qy + e2z * qz) * inv;
  return tt >= 0 ? tt : -1;
}
