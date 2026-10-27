// Procedural course geometry. Everything here is pure TS (no three.js) so the same triangles feed
// both the renderer and the collision world.

import { GeomBuilder, faceNormal } from './geom';
import type { TrackPiece, BlockPiece, ColumnPiece, ArchPiece, StairsPiece, SpirePiece, CrystalPiece, Vec3 } from './types';
import { surfaceId, type SurfaceKind } from '../physics/constants';

type V = number[];
const add = (a: V, b: V): V => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub = (a: V, b: V): V => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const mul = (a: V, s: number): V => [a[0] * s, a[1] * s, a[2] * s];
const dot = (a: V, b: V): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: V, b: V): V => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const len = (a: V): number => Math.hypot(a[0], a[1], a[2]);
const norm = (a: V): V => { const l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };

export class MaterialTable {
  names: string[] = [];
  index(name: string): number {
    let i = this.names.indexOf(name);
    if (i < 0) { i = this.names.length; this.names.push(name); }
    return i;
  }
}

export interface BuildCtx {
  g: GeomBuilder;
  mats: MaterialTable;
}

// ---------------------------------------------------------------------------------------------
// Splines

/** Centripetal Catmull-Rom point between p1 and p2. */
function catmull(p0: V, p1: V, p2: V, p3: V, t: number): V {
  const alpha = 0.5;
  const tj = (ti: number, a: V, b: V) => ti + Math.pow(Math.max(len(sub(b, a)), 1e-6), alpha);
  const t0 = 0, t1 = tj(t0, p0, p1), t2 = tj(t1, p1, p2), t3 = tj(t2, p2, p3);
  const tt = t1 + (t2 - t1) * t;
  const A1 = add(mul(p0, (t1 - tt) / (t1 - t0)), mul(p1, (tt - t0) / (t1 - t0)));
  const A2 = add(mul(p1, (t2 - tt) / (t2 - t1)), mul(p2, (tt - t1) / (t2 - t1)));
  const A3 = add(mul(p2, (t3 - tt) / (t3 - t2)), mul(p3, (tt - t2) / (t3 - t2)));
  const B1 = add(mul(A1, (t2 - tt) / (t2 - t0)), mul(A2, (tt - t0) / (t2 - t0)));
  const B2 = add(mul(A2, (t3 - tt) / (t3 - t1)), mul(A3, (tt - t1) / (t3 - t1)));
  return add(mul(B1, (t2 - tt) / (t2 - t1)), mul(B2, (tt - t1) / (t2 - t1)));
}

export interface SplineSample { p: V; s: number; u: number /* global param: segment index + t */ }

/** Dense, arc-length uniform samples along a Catmull-Rom curve through pts. */
export function sampleSpline(pts: V[], step: number): SplineSample[] {
  const n = pts.length;
  if (n < 2) throw new Error('track needs at least 2 points');
  const ext = (a: V, b: V): V => add(b, sub(b, a));
  const P = [ext(pts[1], pts[0]), ...pts, ext(pts[n - 2], pts[n - 1])];
  const dense: SplineSample[] = [];
  let s = 0;
  let prev: V | null = null;
  for (let i = 0; i < n - 1; i++) {
    const segLen = len(sub(pts[i + 1], pts[i]));
    const k = Math.max(8, Math.ceil(segLen / (step * 0.25)));
    for (let j = 0; j <= k; j++) {
      if (i > 0 && j === 0) continue;
      const t = j / k;
      const p = catmull(P[i], P[i + 1], P[i + 2], P[i + 3], t);
      if (prev) s += len(sub(p, prev));
      dense.push({ p, s, u: i + t });
      prev = p;
    }
  }
  // resample uniformly
  const total = s;
  const count = Math.max(1, Math.round(total / step));
  const out: SplineSample[] = [];
  let di = 0;
  for (let k = 0; k <= count; k++) {
    const target = (k / count) * total;
    while (di < dense.length - 2 && dense[di + 1].s < target) di++;
    const a = dense[di], b = dense[di + 1];
    const f = b.s > a.s ? (target - a.s) / (b.s - a.s) : 0;
    out.push({ p: add(a.p, mul(sub(b.p, a.p), f)), s: target, u: a.u + (b.u - a.u) * f });
  }
  // snap exact endpoints
  out[0].p = [...pts[0]];
  out[out.length - 1].p = [...pts[n - 1]];
  return out;
}

// ---------------------------------------------------------------------------------------------
// Sweeps

interface ProfilePt {
  x: number;
  y: number;
  /** Material of the edge from this point to the next. */
  mat: string;
  surface?: SurfaceKind;
  /** Smooth the normal at this vertex between adjacent edges. */
  smooth?: boolean;
  /** Edge is part of the drivable top (uses lateral UVs). */
  top?: boolean;
}

function flatProfile(w: number, th: number, lip: string | false, lh: number, lw: number, mat: string, surf: SurfaceKind, sides: 'both' | 'left' | 'right', segs: number): ProfilePt[] {
  const b = Math.min(0.06, lh * 0.4, lw * 0.3);
  const hw = w / 2;
  const P: ProfilePt[] = [];
  const left = lip && sides !== 'right';
  const right = lip && sides !== 'left';
  const floorSegs = segs;
  const fb = 0.05; // floor edge bevel when there's no lip
  // CW: bottom-left, up left side, across the top, down the right side
  if (left) {
    const ox = -hw - lw;
    P.push({ x: ox, y: -th, mat });
    P.push({ x: ox, y: -Math.min(0.3, th * 0.4), mat: lip as string });
    P.push({ x: ox, y: lh - b, mat: lip as string, smooth: true });
    P.push({ x: ox + b, y: lh, mat: lip as string, smooth: true });
    P.push({ x: -hw - b, y: lh, mat: lip as string, smooth: true });
    P.push({ x: -hw, y: lh - b, mat: lip as string, smooth: true });
  } else {
    P.push({ x: -hw, y: -th, mat });
    P.push({ x: -hw, y: -fb, mat, smooth: true });
    P.push({ x: -hw + fb, y: 0, mat, surface: surf, top: true, smooth: true });
  }
  const x0 = left ? -hw : -hw + fb, x1 = right ? hw : hw - fb;
  for (let i = left ? 0 : 1; i <= floorSegs; i++) {
    const x = x0 + ((x1 - x0) * i) / floorSegs;
    if (i === floorSegs) {
      if (right) P.push({ x: hw, y: 0, mat: lip as string });
      else P.push({ x: x1, y: 0, mat, smooth: true });
    } else {
      P.push({ x, y: 0, mat, surface: surf, top: true });
    }
  }
  if (right) {
    const ox = hw + lw;
    P.push({ x: hw, y: lh - b, mat: lip as string, smooth: true });
    P.push({ x: hw + b, y: lh, mat: lip as string, smooth: true });
    P.push({ x: ox - b, y: lh, mat: lip as string, smooth: true });
    P.push({ x: ox, y: lh - b, mat: lip as string, smooth: true });
    P.push({ x: ox, y: -Math.min(0.3, th * 0.4), mat });
    P.push({ x: ox, y: -th, mat });
  } else {
    P.push({ x: hw, y: -fb, mat });
    P.push({ x: hw, y: -th, mat });
  }
  return P;
}

function pipeProfile(w: number, th: number, lip: string | false, lh: number, lw: number, mat: string, surf: SurfaceKind, kind: 'halfpipe' | 'quarterL' | 'quarterR'): ProfilePt[] {
  const R = w / 2;
  const segs = 16;
  const lipMat = (lip || mat) as string;
  const outer = R + lw;
  const P: ProfilePt[] = [];
  const arc = (a0: number, a1: number) => {
    // circle centred at (0, R); angle 0 = bottom, -90 = left wall top, +90 = right wall top
    for (let i = 0; i <= segs; i++) {
      const a = ((a0 + ((a1 - a0) * i) / segs) * Math.PI) / 180;
      P.push({ x: R * Math.sin(a), y: R - R * Math.cos(a), mat, surface: surf, smooth: true, top: true });
    }
  };
  // CW: up the left side, across the top (left to right), down the right side, back along the bottom
  if (kind === 'quarterR') {
    P.push({ x: -R, y: -th, mat });
    P.push({ x: -R, y: -0.05, mat, smooth: true });
    P.push({ x: -R + 0.05, y: 0, mat, surface: surf, top: true, smooth: true });
    arc(0, 90);
  } else {
    P.push({ x: -outer, y: -th, mat });
    P.push({ x: -outer, y: R + lh, mat: lipMat, smooth: true });
    P.push({ x: -R, y: R + lh, mat: lipMat, smooth: true });
    arc(-90, kind === 'quarterL' ? 0 : 90);
  }
  if (kind === 'quarterL') {
    P.push({ x: R - 0.05, y: 0, mat, smooth: true });
    P.push({ x: R, y: -0.05, mat, smooth: true });
    P.push({ x: R, y: -th, mat });
  } else {
    P[P.length - 1].mat = lipMat;
    P.push({ x: R, y: R + lh, mat: lipMat, smooth: true });
    P.push({ x: outer, y: R + lh, mat: lipMat, smooth: true });
    P.push({ x: outer, y: -th, mat });
  }
  return P;
}

/** Sweep a closed profile along samples; returns the frames for further decoration. */
export function buildTrack(ctx: BuildCtx, t: TrackPiece): { samples: SplineSample[]; frames: { p: V; T: V; U: V; R: V; w: number }[] } {
  const step = t.step ?? 0.5;
  const pts = t.points.map((q) => q.p as V);
  const samples = sampleSpline(pts, step);
  const width = t.width ?? 4;
  const th = t.thickness ?? 0.6;
  const lip = t.lip === undefined ? 'brass' : t.lip;
  const lh = t.lipHeight ?? 0.18;
  const lw = t.lipWidth ?? 0.22;
  const mat = t.mat ?? 'stone';
  const surf = t.surface ?? 'default';
  const profileKind = t.profile ?? 'flat';

  // per-sample width/bank by interpolating control point values on the global param u
  const ctrlW = t.points.map((q) => q.w ?? width);
  const ctrlB = t.points.map((q) => q.bank ?? 0);
  const interp = (arr: number[], u: number) => {
    const i = Math.min(arr.length - 2, Math.floor(u));
    const f = u - i;
    const s = f * f * (3 - 2 * f);
    return arr[i] + (arr[i + 1] - arr[i]) * s;
  };

  const frames: { p: V; T: V; U: V; R: V; w: number }[] = [];
  let prevU: V = [0, 1, 0];
  for (let i = 0; i < samples.length; i++) {
    const a = samples[Math.max(0, i - 1)].p, b = samples[Math.min(samples.length - 1, i + 1)].p;
    const T = norm(sub(b, a));
    let U = sub([0, 1, 0], mul(T, T[1]));
    if (len(U) < 1e-3) U = sub(prevU, mul(T, dot(prevU, T)));
    U = norm(U);
    prevU = U;
    let R = norm(cross(T, U));
    const bank = (interp(ctrlB, samples[i].u) * Math.PI) / 180;
    const cb = Math.cos(bank), sb = Math.sin(bank);
    const R2 = sub(mul(R, cb), mul(U, sb));
    const U2 = add(mul(U, cb), mul(R, sb));
    R = R2;
    frames.push({ p: samples[i].p, T, U: U2, R, w: interp(ctrlW, samples[i].u) });
  }

  // Build profile per sample (width may vary) — same point count everywhere.
  // same vertex count at every section (width may vary along the track)
  const floorSegs = Math.max(1, Math.round(Math.max(...frames.map((f) => f.w)) / 1.5));
  const profileAt = (w: number): ProfilePt[] =>
    profileKind === 'flat'
      ? flatProfile(w, th, lip, lh, lw, mat, surf, t.lipSides ?? 'both', floorSegs)
      : pipeProfile(w, th, lip, lh, lw, mat, surf, profileKind);

  const profiles = frames.map((f) => profileAt(f.w));
  const np = profiles[0].length;
  const world = (f: (typeof frames)[0], q: ProfilePt): V => add(f.p, add(mul(f.R, q.x), mul(f.U, q.y)));

  // 2D edge normals (outward for CW order: (-dy, dx))
  const edgeN = (P: ProfilePt[], k: number): [number, number] => {
    const a = P[k], b = P[(k + 1) % P.length];
    const dx = b.x - a.x, dy = b.y - a.y;
    const l = Math.hypot(dx, dy) || 1;
    return [-dy / l, dx / l];
  };
  // perimeter distances for UVs
  const perim = (P: ProfilePt[]) => {
    const d = [0];
    for (let k = 1; k <= P.length; k++) d.push(d[k - 1] + Math.hypot(P[k % P.length].x - P[k - 1].x, P[k % P.length].y - P[k - 1].y));
    return d;
  };
  const g = ctx.g;
  const boostDir = (f: (typeof frames)[0]): [number, number, number] => [f.T[0], f.T[1], f.T[2]];

  for (let k = 0; k < np; k++) {
    const k2 = (k + 1) % np;
    const q = profiles[0][k];
    const matIdx = ctx.mats.index(q.mat);
    const sid = surfaceId(q.surface ?? 'default');
    for (let i = 0; i < frames.length - 1; i++) {
      const fa = frames[i], fb = frames[i + 1];
      const Pa = profiles[i], Pb = profiles[i + 1];
      const a0 = world(fa, Pa[k]), a1 = world(fa, Pa[k2]);
      const b0 = world(fb, Pb[k]), b1 = world(fb, Pb[k2]);
      // normals: flat per edge unless the vertex is smooth (average with neighbouring edge)
      const nAt = (f: (typeof frames)[0], P: ProfilePt[], vk: number, edgeK: number): V => {
        let [nx, ny] = edgeN(P, edgeK);
        if (P[vk].smooth) {
          const other = vk === edgeK ? (edgeK - 1 + np) % np : (edgeK + 1) % np;
          const [ox, oy] = edgeN(P, other);
          nx += ox; ny += oy;
          const l = Math.hypot(nx, ny) || 1;
          nx /= l; ny /= l;
        }
        return norm(add(mul(f.R, nx), mul(f.U, ny)));
      };
      const na0 = nAt(fa, Pa, k, k), na1 = nAt(fa, Pa, k2, k);
      const nb0 = nAt(fb, Pb, k, k), nb1 = nAt(fb, Pb, k2, k);
      let ua0: V, ua1: V, ub0: V, ub1: V;
      if (q.top) {
        ua0 = [Pa[k].x, samples[i].s]; ua1 = [Pa[k2].x, samples[i].s];
        ub0 = [Pb[k].x, samples[i + 1].s]; ub1 = [Pb[k2].x, samples[i + 1].s];
      } else {
        const da = perim(Pa), db = perim(Pb);
        ua0 = [samples[i].s, da[k]]; ua1 = [samples[i].s, da[k + 1]];
        ub0 = [samples[i + 1].s, db[k]]; ub1 = [samples[i + 1].s, db[k + 1]];
      }
      const opts = { mat: matIdx, surface: sid, boostDir: q.surface === 'boost' ? boostDir(fa) : undefined };
      // orientation: CW profile + forward sweep -> (a0, b0, b1) faces outward? verify with normal
      const fn = faceNormal(a0, b0, b1);
      const expected = add(na0, nb1);
      if (dot(fn, expected) >= 0) {
        g.tri(a0, b0, b1, opts, na0, nb0, nb1, ua0, ub0, ub1);
        g.tri(a0, b1, a1, opts, na0, nb1, na1, ua0, ub1, ua1);
      } else {
        g.tri(a0, b1, b0, opts, na0, nb1, nb0, ua0, ub1, ub0);
        g.tri(a0, a1, b1, opts, na0, na1, nb1, ua0, ua1, ub1);
      }
    }
  }
  // End caps
  const capMat = ctx.mats.index(mat);
  for (const end of [0, frames.length - 1]) {
    const f = frames[end];
    const P = profiles[end];
    const poly2 = P.map((q) => [q.x, q.y]);
    const tris = earClip(poly2);
    const nrm = end === 0 ? mul(f.T, -1) : f.T;
    for (const [a, b, c] of tris) {
      const A = world(f, P[a]), B = world(f, P[b]), C = world(f, P[c]);
      const uv = (q: ProfilePt) => [q.x, q.y];
      if (dot(faceNormal(A, B, C), nrm) >= 0) g.tri(A, B, C, { mat: capMat }, nrm, nrm, nrm, uv(P[a]), uv(P[b]), uv(P[c]));
      else g.tri(A, C, B, { mat: capMat }, nrm, nrm, nrm, uv(P[a]), uv(P[c]), uv(P[b]));
    }
  }

  // Underside decoration
  if (t.underside) {
    const us = t.underside;
    const spacing = us.spacing ?? 8;
    const depth = us.depth ?? 30;
    const umat = us.mat ?? mat;
    const total = samples[samples.length - 1].s;
    const count = Math.max(1, Math.floor(total / spacing));
    const piers: { p: V; f: (typeof frames)[0] }[] = [];
    for (let c = 0; c <= count; c++) {
      const target = Math.min(total - 0.5, Math.max(0.5, (c / count) * total));
      let idx = 0;
      while (idx < samples.length - 1 && samples[idx].s < target) idx++;
      const f = frames[idx];
      piers.push({ p: add(f.p, mul(f.U, -th)), f });
    }
    if (us.kind === 'piers' || us.kind === 'arches') {
      for (const pr of piers) {
        const w = Math.min(1.6, pr.f.w * 0.35);
        const top = pr.p[1];
        const yaw = Math.atan2(-pr.f.T[0], -pr.f.T[2]);
        roundedBox(ctx, [pr.p[0], top - depth / 2 + 0.01, pr.p[2]], [w, depth, w * 0.9], [0, (yaw * 180) / Math.PI, 0], umat, 'default', 0.08, false);
        // capital block under the deck
        roundedBox(ctx, [pr.p[0], top - 0.35, pr.p[2]], [w * 1.35, 0.5, w * 1.25], [0, (yaw * 180) / Math.PI, 0], umat, 'default', 0.06, false);
      }
    }
    if (us.kind === 'arches') {
      for (let c = 0; c < piers.length - 1; c++) {
        const a = piers[c].p, b = piers[c + 1].p;
        const mid = mul(add(a, b), 0.5);
        const d = sub(b, a);
        const spanTotal = Math.hypot(d[0], d[2]);
        const pierW = Math.min(1.6, piers[c].f.w * 0.35);
        const span = spanTotal - pierW;
        if (span < 1) continue;
        const h = span * 0.75;
        const yaw = (Math.atan2(d[0], d[2]) * 180) / Math.PI + 90;
        buildArch(ctx, { kind: 'arch', pos: [mid[0], Math.max(a[1], b[1]) - h, mid[2]], rotY: yaw, span, height: h, thickness: Math.min(pierW * 0.8, 1.0), pier: 0.01, mat: umat, collide: false });
      }
    }
  }
  return { samples, frames };
}

// ---------------------------------------------------------------------------------------------
// Ear clipping for simple polygons (any winding)

export function earClip(poly: number[][]): [number, number, number][] {
  const n = poly.length;
  let area = 0;
  for (let i = 0; i < n; i++) {
    const a = poly[i], b = poly[(i + 1) % n];
    area += a[0] * b[1] - b[0] * a[1];
  }
  const ccw = area > 0;
  const idx = Array.from({ length: n }, (_, i) => i);
  const out: [number, number, number][] = [];
  const isConvex = (a: number[], b: number[], c: number[]) => {
    const cr = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
    return ccw ? cr > 1e-12 : cr < -1e-12;
  };
  const inside = (p: number[], a: number[], b: number[], c: number[]) => {
    const s1 = (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]);
    const s2 = (c[0] - b[0]) * (p[1] - b[1]) - (c[1] - b[1]) * (p[0] - b[0]);
    const s3 = (a[0] - c[0]) * (p[1] - c[1]) - (a[1] - c[1]) * (p[0] - c[0]);
    return ccw ? s1 >= 0 && s2 >= 0 && s3 >= 0 : s1 <= 0 && s2 <= 0 && s3 <= 0;
  };
  let guard = 0;
  while (idx.length > 3 && guard++ < 10000) {
    let clipped = false;
    for (let i = 0; i < idx.length; i++) {
      const ia = idx[(i - 1 + idx.length) % idx.length], ib = idx[i], ic = idx[(i + 1) % idx.length];
      const a = poly[ia], b = poly[ib], c = poly[ic];
      if (!isConvex(a, b, c)) continue;
      let ok = true;
      for (const j of idx) {
        if (j === ia || j === ib || j === ic) continue;
        const p = poly[j];
        if ((p[0] === a[0] && p[1] === a[1]) || (p[0] === b[0] && p[1] === b[1]) || (p[0] === c[0] && p[1] === c[1])) continue;
        if (inside(p, a, b, c)) { ok = false; break; }
      }
      if (!ok) continue;
      out.push([ia, ib, ic]);
      idx.splice(i, 1);
      clipped = true;
      break;
    }
    if (!clipped) break;
  }
  if (idx.length === 3) out.push([idx[0], idx[1], idx[2]]);
  return out;
}

// ---------------------------------------------------------------------------------------------
// Rounded boxes

function eulerMatrix(rot: V): number[] {
  const [rx, ry, rz] = rot.map((d) => (d * Math.PI) / 180);
  const cx = Math.cos(rx), sx = Math.sin(rx), cy = Math.cos(ry), sy = Math.sin(ry), cz = Math.cos(rz), sz = Math.sin(rz);
  // R = Ry * Rx * Rz
  const Ry = [cy, 0, sy, 0, 1, 0, -sy, 0, cy];
  const Rx = [1, 0, 0, 0, cx, -sx, 0, sx, cx];
  const Rz = [cz, -sz, 0, sz, cz, 0, 0, 0, 1];
  const m = (A: number[], B: number[]) => {
    const C = new Array(9).fill(0);
    for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) for (let k = 0; k < 3; k++) C[i * 3 + j] += A[i * 3 + k] * B[k * 3 + j];
    return C;
  };
  return m(m(Ry, Rx), Rz);
}
const mv = (M: number[], v: V): V => [M[0] * v[0] + M[1] * v[1] + M[2] * v[2], M[3] * v[0] + M[4] * v[1] + M[5] * v[2], M[6] * v[0] + M[7] * v[1] + M[8] * v[2]];

/**
 * Box with rounded edges (radius `bevel`, 3 segments). World-space planar UVs so textures never
 * stretch and neighbouring blocks line up.
 */
export function roundedBox(ctx: BuildCtx, center: V, size: V, rot: V, mat: string, surface: SurfaceKind = 'default', bevel = 0.06, collide = true, boost?: V, topMat?: string): void {
  const h = [size[0] / 2, size[1] / 2, size[2] / 2];
  const r = Math.max(0.001, Math.min(bevel, h[0] * 0.45, h[1] * 0.45, h[2] * 0.45));
  const segs = 3;
  const M = eulerMatrix(rot);
  const matIdx = ctx.mats.index(mat);
  const topIdx = topMat ? ctx.mats.index(topMat) : matIdx;
  const sid = surfaceId(surface);
  // per axis coordinate list in "param" space
  const coords = (hh: number) => {
    const c = [-hh];
    for (let k = 1; k < segs; k++) c.push(-(hh - r) - r * Math.cos((k / segs) * (Math.PI / 2)));
    c.push(-(hh - r), hh - r);
    for (let k = segs - 1; k >= 1; k--) c.push(hh - r + r * Math.cos((k / segs) * (Math.PI / 2)));
    c.push(hh);
    return c;
  };
  const C = [coords(h[0]), coords(h[1]), coords(h[2])];
  const g = ctx.g;
  const vert = (p: V): { p: V; n: V } => {
    const inner = [Math.max(-(h[0] - r), Math.min(h[0] - r, p[0])), Math.max(-(h[1] - r), Math.min(h[1] - r, p[1])), Math.max(-(h[2] - r), Math.min(h[2] - r, p[2]))];
    const d = norm(sub(p, inner));
    return { p: add(inner, mul(d, r)), n: d };
  };
  // boost pads: top-face UVs run (lateral, along the push) from the pad centre, which is what the
  // chevron shader expects (on tracks the same frame comes from the sweep)
  const bd = boost ? norm([boost[0], 0, boost[2]] as V) : null;
  const uvOf = (wp: V, n: V): V => {
    if (bd && n[1] > 0.7) {
      const dx = wp[0] - center[0], dz = wp[2] - center[2];
      return [dx * -bd[2] + dz * bd[0], dx * bd[0] + dz * bd[2]];
    }
    const ax = Math.abs(n[0]), ay = Math.abs(n[1]), az = Math.abs(n[2]);
    if (ay >= ax && ay >= az) return [wp[0], wp[2]];
    if (ax >= az) return [wp[2], wp[1]];
    return [wp[0], wp[1]];
  };
  // six faces: axis a fixed at ±h, iterate the other two
  for (let a = 0; a < 3; a++) {
    for (const sgn of [-1, 1]) {
      const b = (a + 1) % 3, c = (a + 2) % 3;
      const cb = C[b], cc = C[c];
      for (let i = 0; i < cb.length - 1; i++) {
        for (let j = 0; j < cc.length - 1; j++) {
          const corner = (ii: number, jj: number) => {
            const p = [0, 0, 0];
            p[a] = sgn * h[a]; p[b] = cb[ii]; p[c] = cc[jj];
            const v = vert(p);
            const wp = add(center, mv(M, v.p));
            const wn = mv(M, v.n);
            return { wp, wn, uv: uvOf(wp, wn) };
          };
          const v00 = corner(i, j), v10 = corner(i + 1, j), v11 = corner(i + 1, j + 1), v01 = corner(i, j + 1);
          const fn = faceNormal(v00.wp, v10.wp, v11.wp);
          const avgN = add(add(v00.wn, v11.wn), add(v10.wn, v01.wn));
          const isTop = a === 1 && sgn > 0 && Math.abs(cb[i]) <= h[b] - r + 1e-9 && Math.abs(cc[j]) <= h[c] - r + 1e-9;
          const opts = { mat: isTop ? topIdx : matIdx, surface: sid, collide, boostDir: boost as [number, number, number] | undefined };
          // skip degenerate quads (zero-area bevel corners)
          if (len(sub(v00.wp, v11.wp)) < 1e-7 && len(sub(v10.wp, v01.wp)) < 1e-7) continue;
          if (dot(fn, avgN) >= 0 || len(cross(sub(v10.wp, v00.wp), sub(v11.wp, v00.wp))) < 1e-12) {
            g.tri(v00.wp, v10.wp, v11.wp, opts, v00.wn, v10.wn, v11.wn, v00.uv, v10.uv, v11.uv);
            g.tri(v00.wp, v11.wp, v01.wp, opts, v00.wn, v11.wn, v01.wn, v00.uv, v11.uv, v01.uv);
          } else {
            g.tri(v00.wp, v11.wp, v10.wp, opts, v00.wn, v11.wn, v10.wn, v00.uv, v11.uv, v10.uv);
            g.tri(v00.wp, v01.wp, v11.wp, opts, v00.wn, v01.wn, v11.wn, v00.uv, v01.uv, v11.uv);
          }
        }
      }
    }
  }
}

export function buildBlock(ctx: BuildCtx, b: BlockPiece): void {
  roundedBox(ctx, b.pos as V, b.size as V, (b.rot ?? [0, 0, 0]) as V, b.mat ?? 'stone', b.surface ?? 'default', b.bevel ?? 0.06, true, b.boost as V | undefined, b.topMat);
}

/**
 * Natural crystal: a slightly irregular hexagonal prism (the cross-section tapers a little toward
 * the top) capped by a six-faced point, flat-shaded so every facet catches light on its own.
 */
export function buildCrystal(ctx: BuildCtx, c: CrystalPiece): void {
  const M = eulerMatrix((c.rot ?? [0, 0, 0]) as V);
  const mi = ctx.mats.index(c.mat ?? 'amethyst');
  const seed = c.seed ?? 1;
  const rnd = (k: number) => { const x = Math.sin(seed * 91.7 + k * 47.3) * 43758.5453; return x - Math.floor(x); };
  const R = c.radius, H = c.height;
  const body = H * (0.62 + rnd(9) * 0.12); // where the point starts
  const ring = (y: number, s: number): V[] => {
    const out: V[] = [];
    for (let k = 0; k < 6; k++) {
      const a = (k / 6) * Math.PI * 2 + seed;
      const r = R * s * (0.82 + rnd(k) * 0.36); // irregular facet widths, like grown crystal
      out.push(add(c.pos as V, mv(M, [Math.cos(a) * r, y, Math.sin(a) * r])));
    }
    return out;
  };
  const b0 = ring(-0.2, 1), b1 = ring(body, 0.86);
  const tip = add(c.pos as V, mv(M, [R * (rnd(7) - 0.5) * 0.25, H, R * (rnd(8) - 0.5) * 0.25]));
  const g = ctx.g;
  const opts = { mat: mi, collide: true };
  const uvq = (p: V, q: V): V[] => { const w = len(sub(p, q)); return [[0, 0], [w, 0]]; };
  for (let k = 0; k < 6; k++) {
    const k2 = (k + 1) % 6;
    const [u0, u1] = uvq(b0[k], b0[k2]);
    // side facet (outward winding: ring runs counter-clockwise seen from above)
    g.tri(b0[k], b1[k2], b0[k2], opts, undefined, undefined, undefined, u0, [u1[0], body], u1);
    g.tri(b0[k], b1[k], b1[k2], opts, undefined, undefined, undefined, u0, [0, body], [u1[0], body]);
    // termination facet
    g.tri(b1[k], tip, b1[k2], opts, undefined, undefined, undefined, [0, body], [u1[0] * 0.5, H], [u1[0], body]);
  }
}

// ---------------------------------------------------------------------------------------------
// Lathe (columns)

export function lathe(ctx: BuildCtx, base: V, profile: [number, number][], mat: string, segs = 24, collide = false): void {
  const g = ctx.g;
  const mi = ctx.mats.index(mat);
  // profile: [radius, height] from bottom to top
  const pn: [number, number][] = profile.map((_, i) => {
    const a = profile[Math.max(0, i - 1)], b = profile[Math.min(profile.length - 1, i + 1)];
    const dr = b[0] - a[0], dh = b[1] - a[1];
    const l = Math.hypot(dr, dh) || 1;
    return [dh / l, -dr / l];
  });
  let vacc = 0;
  const vs = [0];
  for (let i = 1; i < profile.length; i++) { vacc += Math.hypot(profile[i][0] - profile[i - 1][0], profile[i][1] - profile[i - 1][1]); vs.push(vacc); }
  for (let i = 0; i < profile.length - 1; i++) {
    for (let s = 0; s < segs; s++) {
      const a0 = (s / segs) * Math.PI * 2, a1 = ((s + 1) / segs) * Math.PI * 2;
      const P = (k: number, a: number): V => [base[0] + Math.cos(a) * profile[k][0], base[1] + profile[k][1], base[2] + Math.sin(a) * profile[k][0]];
      const N = (k: number, a: number): V => norm([Math.cos(a) * pn[k][0], pn[k][1], Math.sin(a) * pn[k][0]]);
      const U = (k: number, a: number): V => [(a / (Math.PI * 2)) * Math.PI * 2 * Math.max(0.3, profile[k][0]), vs[k]];
      const p00 = P(i, a0), p10 = P(i, a1), p11 = P(i + 1, a1), p01 = P(i + 1, a0);
      const opts = { mat: mi, collide };
      if (len(sub(p00, p10)) < 1e-7 && len(sub(p01, p11)) < 1e-7) continue;
      g.tri(p00, p11, p10, opts, N(i, a0), N(i + 1, a1), N(i, a1), U(i, a0), U(i + 1, a1), U(i, a1));
      g.tri(p00, p01, p11, opts, N(i, a0), N(i + 1, a0), N(i + 1, a1), U(i, a0), U(i + 1, a0), U(i + 1, a1));
    }
  }
}

export function buildColumn(ctx: BuildCtx, c: ColumnPiece): void {
  const R = c.radius, H = c.height;
  const mat = c.mat ?? 'stone';
  const base = c.pos as V;
  // plinth (square) + torus base + shaft with entasis + capital + abacus
  roundedBox(ctx, [base[0], base[1] + R * 0.25, base[2]], [R * 2.8, R * 0.5, R * 2.8], [0, 0, 0], mat, 'default', 0.04, c.collide ?? true);
  const shaftH = H - R * 1.6;
  const prof: [number, number][] = [
    [R * 1.25, R * 0.5], [R * 1.3, R * 0.6], [R * 1.25, R * 0.72], [R * 1.08, R * 0.8], [R * 1.12, R * 0.88], [R * 1.02, R * 0.95],
  ];
  const n = 8;
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const rr = R * (1 - 0.12 * t * t);
    prof.push([rr, R * 0.95 + shaftH * t]);
  }
  const topY = R * 0.95 + shaftH;
  if (c.capital ?? true) {
    prof.push([R * 0.98, topY + R * 0.06], [R * 1.1, topY + R * 0.12], [R * 1.25, topY + R * 0.3], [R * 1.32, topY + R * 0.42], [0.0001, topY + R * 0.42]);
  } else prof.push([0.0001, topY]);
  lathe(ctx, base, prof, mat, 28, false);
  if (c.capital ?? true) roundedBox(ctx, [base[0], base[1] + topY + R * 0.42 + R * 0.15, base[2]], [R * 2.9, R * 0.3, R * 2.9], [0, 0, 0], mat, 'default', 0.03, c.collide ?? true);
  // simple collision proxy for the shaft
  if (c.collide ?? true) {
    const g = new GeomBuilder();
    const sub2: BuildCtx = { g, mats: ctx.mats };
    roundedBox(sub2, [base[0], base[1] + R * 0.5 + (topY - R * 0.5) / 2, base[2]], [R * 1.8, topY - R * 0.5, R * 1.8], [0, 22.5, 0], mat, 'default', R * 0.5, true);
    // collision-only: mark as non-rendered by moving into the ctx with a hidden material
    const hidden = ctx.mats.index('__collision');
    for (let i = 0; i < g.triCount; i++) g.mat[i] = hidden;
    ctx.g.append(g);
  }
}

// ---------------------------------------------------------------------------------------------
// Arch wall: rectangular wall with a semicircular-headed opening.

export function buildArch(ctx: BuildCtx, a: ArchPiece): void {
  const g = ctx.g;
  const mi = ctx.mats.index(a.mat ?? 'stone');
  const yaw = ((a.rotY ?? 0) * Math.PI) / 180;
  const cy = Math.cos(yaw), sy = Math.sin(yaw);
  const tr = (x: number, y: number, z: number): V => [a.pos[0] + x * cy + z * sy, a.pos[1] + y, a.pos[2] - x * sy + z * cy];
  const rotN = (n: V): V => [n[0] * cy + n[2] * sy, n[1], -n[0] * sy + n[2] * cy];
  const halfW = a.span / 2 + a.pier;
  const r = a.span / 2;
  const spring = Math.max(0, a.height - r - Math.max(0.6, a.height * 0.15));
  const N = 20;
  const opts = { mat: mi, collide: a.collide ?? false };
  const d = a.thickness / 2;
  // opening curve points from left spring base (bottom) up around the arch to the right base
  const inner: [number, number][] = [];
  inner.push([-r, 0]);
  for (let i = 0; i <= N; i++) {
    const t = Math.PI - (i / N) * Math.PI;
    inner.push([Math.cos(t) * r, spring + Math.sin(t) * r]);
  }
  inner.push([r, 0]);
  // matching outer boundary points: left edge -> top -> right edge
  const outerPt = (x: number, y: number): [number, number] => {
    // project radially from the arch centre onto the outer rectangle
    const cx = 0, cyy = spring;
    const dx = x - cx, dy = Math.max(0, y - cyy);
    if (y <= spring + 1e-6) return [x < 0 ? -halfW : halfW, y];
    const tx = dx !== 0 ? (dx < 0 ? -halfW : halfW) / dx : Infinity;
    const ty = dy !== 0 ? (a.height - cyy) / dy : Infinity;
    const tt = Math.min(Math.abs(tx), Math.abs(ty));
    return [cx + dx * tt, cyy + dy * tt];
  };
  const outer = inner.map(([x, y]) => outerPt(x, y));
  for (const side of [-1, 1]) {
    const nrm = rotN([0, 0, side]);
    for (let i = 0; i < inner.length - 1; i++) {
      const A = tr(inner[i][0], inner[i][1], d * side), B = tr(inner[i + 1][0], inner[i + 1][1], d * side);
      const C = tr(outer[i + 1][0], outer[i + 1][1], d * side), D = tr(outer[i][0], outer[i][1], d * side);
      const uv = (p: [number, number]): V => [p[0], p[1]];
      const fn = faceNormal(A, B, C);
      if (dot(fn, nrm) >= 0) {
        g.tri(A, B, C, opts, nrm, nrm, nrm, uv(inner[i]), uv(inner[i + 1]), uv(outer[i + 1]));
        g.tri(A, C, D, opts, nrm, nrm, nrm, uv(inner[i]), uv(outer[i + 1]), uv(outer[i]));
      } else {
        g.tri(A, C, B, opts, nrm, nrm, nrm, uv(inner[i]), uv(outer[i + 1]), uv(inner[i + 1]));
        g.tri(A, D, C, opts, nrm, nrm, nrm, uv(inner[i]), uv(outer[i]), uv(outer[i + 1]));
      }
    }
    // the outer corner between the last radial projections on the top edge is covered; the
    // top-left/top-right corners need filling where the projection jumps from side to top
  }
  // intrados (inside of the opening)
  for (let i = 0; i < inner.length - 1; i++) {
    const [x0, y0] = inner[i], [x1, y1] = inner[i + 1];
    const A = tr(x0, y0, -d), B = tr(x1, y1, -d), C = tr(x1, y1, d), D = tr(x0, y0, d);
    // inward normal toward the opening centre
    const mx = (x0 + x1) / 2, my = (y0 + y1) / 2;
    let n: V = i === 0 ? [1, 0, 0] : i === inner.length - 2 ? [-1, 0, 0] : norm([-mx, spring - my, 0]);
    n = rotN(n);
    const uv0: V = [i * 0.3, -d], uv1: V = [(i + 1) * 0.3, -d];
    if (dot(faceNormal(A, B, C), n) >= 0) {
      g.tri(A, B, C, opts, n, n, n, uv0, uv1, [uv1[0], d]);
      g.tri(A, C, D, opts, n, n, n, uv0, [uv1[0], d], [uv0[0], d]);
    } else {
      g.tri(A, C, B, opts, n, n, n, uv0, [uv1[0], d], uv1);
      g.tri(A, D, C, opts, n, n, n, uv0, [uv0[0], d], [uv1[0], d]);
    }
  }
  // outer sides + top as a box shell (left, right, top faces)
  const quadN = (p: V[], n: V, uvs: V[]) => {
    if (dot(faceNormal(p[0], p[1], p[2]), n) >= 0) {
      g.tri(p[0], p[1], p[2], opts, n, n, n, uvs[0], uvs[1], uvs[2]);
      g.tri(p[0], p[2], p[3], opts, n, n, n, uvs[0], uvs[2], uvs[3]);
    } else {
      g.tri(p[0], p[2], p[1], opts, n, n, n, uvs[0], uvs[2], uvs[1]);
      g.tri(p[0], p[3], p[2], opts, n, n, n, uvs[0], uvs[3], uvs[2]);
    }
  };
  const H = a.height;
  quadN([tr(-halfW, 0, -d), tr(-halfW, H, -d), tr(-halfW, H, d), tr(-halfW, 0, d)], rotN([-1, 0, 0]), [[0, 0], [0, H], [2 * d, H], [2 * d, 0]]);
  quadN([tr(halfW, 0, -d), tr(halfW, 0, d), tr(halfW, H, d), tr(halfW, H, -d)], rotN([1, 0, 0]), [[0, 0], [2 * d, 0], [2 * d, H], [0, H]]);
  quadN([tr(-halfW, H, -d), tr(halfW, H, -d), tr(halfW, H, d), tr(-halfW, H, d)], [0, 1, 0], [[0, 0], [2 * halfW, 0], [2 * halfW, 2 * d], [0, 2 * d]]);
  // pier bottoms
  quadN([tr(-halfW, 0, -d), tr(-r, 0, -d), tr(-r, 0, d), tr(-halfW, 0, d)], [0, -1, 0], [[0, 0], [1, 0], [1, 1], [0, 1]]);
  quadN([tr(r, 0, -d), tr(halfW, 0, -d), tr(halfW, 0, d), tr(r, 0, d)], [0, -1, 0], [[0, 0], [1, 0], [1, 1], [0, 1]]);
  // Classical detail: voussoirs around the opening (slightly proud of both faces, with a bigger
  // keystone), impost bands at the springing line, and a cornice on top.
  const vm = a.mat ?? 'stone';
  const vCount = Math.max(7, Math.round((Math.PI * r) / 0.75) | 1);
  const band = Math.min(0.55, r * 0.22 + 0.15);
  for (let i = 0; i < vCount; i++) {
    const t = Math.PI - ((i + 0.5) / vCount) * Math.PI;
    const key = i === (vCount - 1) / 2;
    const rr = r + band / 2;
    const cx = Math.cos(t) * rr, cyv = spring + Math.sin(t) * rr;
    const len = ((Math.PI * rr) / vCount) * 0.9;
    const deg = ((t - Math.PI / 2) * 180) / Math.PI; // rotate about the wall normal
    const p = tr(cx, cyv, 0);
    const size = [len, band * (key ? 1.35 : 1), a.thickness + (key ? 0.2 : 0.1)];
    // local box rotated about Z (wall normal) then about Y (wall yaw)
    roundedBox(ctx, p, [size[1], size[0], size[2]], [0, a.rotY ?? 0, deg + 90], vm, 'default', 0.025, false);
  }
  for (const side of [-1, 1]) {
    const x = side * (r + a.pier / 2);
    roundedBox(ctx, tr(x, spring - 0.12, 0), [a.pier + 0.16, 0.24, a.thickness + 0.14], [0, a.rotY ?? 0, 0], vm, 'default', 0.03, false);
    roundedBox(ctx, tr(x, 0.18, 0), [a.pier + 0.2, 0.36, a.thickness + 0.18], [0, a.rotY ?? 0, 0], vm, 'default', 0.04, a.collide ?? false);
  }
  roundedBox(ctx, tr(0, a.height + 0.16, 0), [halfW * 2 + 0.4, 0.32, a.thickness + 0.36], [0, a.rotY ?? 0, 0], vm, 'default', 0.05, a.collide ?? false);
  roundedBox(ctx, tr(0, a.height - 0.12, 0), [halfW * 2 + 0.16, 0.24, a.thickness + 0.16], [0, a.rotY ?? 0, 0], vm, 'default', 0.04, false);
}

export function buildStairs(ctx: BuildCtx, s: StairsPiece): void {
  const yaw = (s.yaw * Math.PI) / 180;
  const fwd: V = [-Math.sin(yaw), 0, -Math.cos(yaw)];
  for (let i = 0; i < s.steps; i++) {
    const h = s.rise * (i + 1);
    const c = add(s.from as V, mul(fwd, s.run * (i + 0.5)));
    // each step is a full-height block so there are no gaps underneath
    roundedBox(ctx, [c[0], s.from[1] + h / 2, c[2]], [s.width, h, s.run], [0, s.yaw, 0], s.mat ?? 'stone', 'default', 0.04, true);
  }
}

export type { Vec3 };

// ---------------------------------------------------------------------------------------------
// Floating rock spire: an inverted, noise-displaced cone with strata, hanging under a platform.

function hashN(x: number, y: number, z: number, seed: number): number {
  let h = (x * 374761393 + y * 668265263 + z * 1442695041 + seed * 2654435761) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
function vnoise3(x: number, y: number, z: number, seed: number): number {
  const ix = Math.floor(x), iy = Math.floor(y), iz = Math.floor(z);
  const fx = x - ix, fy = y - iy, fz = z - iz;
  const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy), w = fz * fz * (3 - 2 * fz);
  const l = (a: number, b: number, t: number) => a + (b - a) * t;
  const c = (dx: number, dy: number, dz: number) => hashN(ix + dx, iy + dy, iz + dz, seed);
  return l(l(l(c(0, 0, 0), c(1, 0, 0), u), l(c(0, 1, 0), c(1, 1, 0), u), v), l(l(c(0, 0, 1), c(1, 0, 1), u), l(c(0, 1, 1), c(1, 1, 1), u), v), w);
}

export function buildSpire(ctx: BuildCtx, sp: SpirePiece): void {
  const seg = 28, rings = Math.max(10, Math.round(sp.depth / 1.2));
  const seed = sp.seed ?? 1;
  const asp = sp.aspect ?? 1;
  const yaw = ((sp.rotY ?? 0) * Math.PI) / 180;
  const cy = Math.cos(yaw), sy = Math.sin(yaw);
  const mi = ctx.mats.index(sp.mat ?? 'rock');
  const P: V[][] = [];
  for (let j = 0; j <= rings; j++) {
    const t = j / rings; // 0 top .. 1 tip
    const row: V[] = [];
    // rock collar: the top rings flare out and rise so the rock wraps the slab's lower edge
    const collar = j === 0 ? 1.12 : j === 1 ? 1.08 : 1;
    const prof = (Math.pow(1 - t, 0.85) * (1 - 0.12 * Math.sin(t * 9 + seed)) + 0.02) * collar;
    for (let i = 0; i < seg; i++) {
      const a = (i / seg) * Math.PI * 2;
      let x = Math.cos(a) * sp.radius * prof, z = Math.sin(a) * sp.radius * asp * prof;
      const y = -t * sp.depth;
      // displacement: big lumps + strata ridges
      const n = vnoise3(x * 0.35, y * 0.25, z * 0.35, seed) * 0.6 + vnoise3(x * 1.1, y * 0.9, z * 1.1, seed + 7) * 0.3;
      const strata = 0.08 * Math.sin(y * 2.3 + vnoise3(x * 0.2, 0, z * 0.2, seed) * 4);
      const k = 1 + (n - 0.45) * 0.55 * (j === 0 ? 0.25 : 1) + strata;
      x *= k; z *= k;
      row.push([sp.pos[0] + x * cy + z * sy, sp.pos[1] + y + (j === 0 ? 0.5 : 0), sp.pos[2] - x * sy + z * cy]);
    }
    P.push(row);
  }
  const g = ctx.g;
  const uvOf = (p: V, n: V): V => (Math.abs(n[1]) > 0.7 ? [p[0] * 0.25, p[2] * 0.25] : Math.abs(n[0]) > Math.abs(n[2]) ? [p[2] * 0.25, p[1] * 0.25] : [p[0] * 0.25, p[1] * 0.25]);
  // smooth normals via accumulated face normals
  const N: V[][] = P.map((r) => r.map(() => [0, 0, 0]));
  const faces: [number, number, number, number][] = [];
  for (let j = 0; j < rings; j++) for (let i = 0; i < seg; i++) faces.push([j, i, j + 1, (i + 1) % seg]);
  for (const [j, i, j1, i1] of faces) {
    const a = P[j][i], b = P[j1][i], c = P[j1][i1], d = P[j][i1];
    const fn = faceNormal(a, b, c);
    for (const [jj, ii] of [[j, i], [j1, i], [j1, i1], [j, i1]]) { N[jj][ii] = add(N[jj][ii], fn); }
    void d;
  }
  for (const r of N) for (let i = 0; i < r.length; i++) r[i] = norm(r[i]);
  for (const [j, i, j1, i1] of faces) {
    const a = P[j][i], b = P[j1][i], c = P[j1][i1], d = P[j][i1];
    const na = N[j][i], nb = N[j1][i], nc = N[j1][i1], nd = N[j][i1];
    const o = { mat: mi, collide: false, noShadow: true };
    const fn = faceNormal(a, b, c);
    if (dot(fn, add(na, nc)) >= 0) {
      g.tri(a, b, c, o, na, nb, nc, uvOf(a, na), uvOf(b, nb), uvOf(c, nc));
      g.tri(a, c, d, o, na, nc, nd, uvOf(a, na), uvOf(c, nc), uvOf(d, nd));
    } else {
      g.tri(a, c, b, o, na, nc, nb, uvOf(a, na), uvOf(c, nc), uvOf(b, nb));
      g.tri(a, d, c, o, na, nd, nc, uvOf(a, na), uvOf(d, nd), uvOf(c, nc));
    }
  }
}
