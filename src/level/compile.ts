// Compile a LevelDef into render geometry + a physics World. Pure TS: runs in Node for tests.

import { GeomBuilder } from './geom';
import { MaterialTable, BuildCtx, buildTrack, buildBlock, buildColumn, buildArch, buildStairs, buildSpire, buildCrystal, roundedBox } from './builders';
import type { LevelDef, MoverSpec, Vec3 } from './types';
import { TriMesh } from '../physics/mesh';
import { World, MoverDef, ForceVolume } from '../physics/world';
import { V3, Quat } from '../physics/vec';
import { surfaceId } from '../physics/constants';

export interface CompiledMover {
  spec: MoverSpec;
  geom: GeomBuilder | null; // local-space render geometry (null for boulders: sphere)
  def: MoverDef;
}

export interface CompiledLevel {
  def: LevelDef;
  mats: MaterialTable;
  geom: GeomBuilder;
  world: World;
  movers: CompiledMover[];
  /** Street-lamp bases (ground points), placed here so the posts are also colliders. */
  lamps: number[][];
  /** Track frames for decoration (render side). */
  trackFrames: { p: number[]; T: number[]; U: number[]; R: number[]; w: number }[][];
}

const smooth = (x: number) => x * x * (3 - 2 * x);

export function validateLevel(def: LevelDef): void {
  const errs: string[] = [];
  const v3 = (v: unknown, what: string) => {
    if (!Array.isArray(v) || v.length !== 3 || v.some((x) => typeof x !== 'number' || !Number.isFinite(x))) errs.push(`${what}: expected [x, y, z]`);
  };
  if (!def.id) errs.push('id missing');
  v3(def.start?.pos, 'start.pos');
  v3(def.finish?.pos, 'finish.pos');
  if (!def.gems?.length) errs.push('level needs at least one gem');
  def.gems?.forEach((g, i) => v3(g, `gems[${i}]`));
  def.checkpoints?.forEach((c, i) => v3(c.pos, `checkpoints[${i}].pos`));
  def.powerups?.forEach((p, i) => v3(p.pos, `powerups[${i}].pos`));
  def.pieces.forEach((p, i) => {
    if (p.kind === 'track') {
      if (p.points.length < 2) errs.push(`pieces[${i}] track needs >= 2 points`);
      p.points.forEach((q, j) => v3(q.p, `pieces[${i}].points[${j}]`));
    } else if (p.kind === 'block') { v3(p.pos, `pieces[${i}].pos`); v3(p.size, `pieces[${i}].size`); }
  });
  if (!(def.killY < def.start.pos[1])) errs.push('killY must be below the start');
  if (!def.par || !(def.par.diamond < def.par.gold && def.par.gold < def.par.silver)) errs.push('par times must satisfy diamond < gold < silver');
  if (!def.autopilot?.length) errs.push('autopilot waypoints missing');
  if (errs.length) throw new Error(`Level "${def.id}" is invalid:\n  - ${errs.join('\n  - ')}`);
}

export function compileLevel(def: LevelDef): CompiledLevel {
  validateLevel(def);
  const mats = new MaterialTable();
  mats.index('__collision');
  const g = new GeomBuilder();
  const ctx: BuildCtx = { g, mats };
  const trackFrames: CompiledLevel['trackFrames'] = [];
  for (const p of def.pieces) {
    switch (p.kind) {
      case 'track': trackFrames.push(buildTrack(ctx, p).frames); break;
      case 'block': buildBlock(ctx, p); break;
      case 'column': buildColumn(ctx, p); break;
      case 'arch': buildArch(ctx, p); break;
      case 'stairs': buildStairs(ctx, p); break;
      case 'spire': buildSpire(ctx, p); break;
      case 'crystal': buildCrystal(ctx, p); break;
      case 'prop': break; // render-side
    }
  }
  // Decoration you could otherwise roll through gets hidden colliders: tree trunks, rock props,
  // lamp posts. (Ferns and grass stay soft.)
  const post = (x: number, y: number, z: number, r: number, h: number) => {
    for (let k = 0; k < 4; k++) roundedBox(ctx, [x, y + h / 2, z], [r * 2 * 0.924, h, r * 2 * 0.383 * 2.4], [0, k * 45, 0], '__collision', 'default', 0.001, true);
  };
  const sc = def.theme.scenery;
  for (const t of sc?.trees ?? []) post(t.pos[0], t.pos[1], t.pos[2], 0.07 * t.height + 0.04, t.height * 0.7);
  for (const p of def.pieces) {
    if (p.kind !== 'prop' || p.model.startsWith('fern')) continue;
    const s = typeof p.scale === 'number' ? p.scale : (p.scale?.[0] ?? 1);
    post(p.pos[0], p.pos[1], p.pos[2], 0.42 * s, 0.55 * s);
  }
  const lamps = sc?.lamps ? placeLamps(def, g, sc.lamps) : [];
  for (const l of lamps) post(l[0], l[1], l[2], 0.09, 3.2);
  // bumpers: static cylinders (lathe-free: octagonal prism via rotated boxes) with bumper surface
  for (const b of def.bumpers ?? []) {
    for (let k = 0; k < 4; k++) {
      roundedBox(ctx, [b.pos[0], b.pos[1] + b.height / 2, b.pos[2]], [b.radius * 2 * 0.924, b.height, b.radius * 2 * 0.383 * 2.4], [0, k * 45, 0], 'bumper', 'bumper', b.radius * 0.35, true);
    }
  }
  const cd = g.collisionData();
  const world = new World(new TriMesh({ positions: cd.positions, surfaces: cd.surfaces, boostDirs: cd.boostDirs }));
  world.killY = def.killY;
  if (def.bounds) {
    world.boundsMin.set(...def.bounds.min);
    world.boundsMax.set(...def.bounds.max);
  }
  for (const f of def.fans ?? []) {
    const q = new Quat().setFromAxisAngle(new V3(0, 1, 0), ((f.rotY ?? 0) * Math.PI) / 180);
    const fv: ForceVolume = {
      center: new V3(...f.pos), half: new V3(f.size[0] / 2, f.size[1] / 2, f.size[2] / 2), quat: q,
      accel: new V3(...f.accel), period: f.period, duty: f.duty,
    };
    world.forces.push(fv);
  }
  const movers: CompiledMover[] = [];
  for (const spec of def.movers ?? []) {
    const cm = compileMover(spec, mats);
    world.addMover(cm.def);
    movers.push(cm);
  }
  return { def, mats, geom: g, world, movers, trackFrames, lamps };
}

function compileMover(spec: MoverSpec, mats: MaterialTable): CompiledMover {
  let geom: GeomBuilder | null = null;
  let mesh: TriMesh | undefined;
  let bound = 1;
  if (spec.type !== 'boulder') {
    geom = new GeomBuilder();
    const ctx: BuildCtx = { g: geom, mats };
    for (const b of spec.blocks ?? []) {
      roundedBox(ctx, b.pos as number[], b.size as number[], (b.rot ?? [0, 0, 0]) as number[], b.mat ?? spec.mat ?? 'brass', b.surface ?? spec.surface ?? 'default', b.bevel ?? 0.05, true, b.boost as number[] | undefined, b.topMat);
      bound = Math.max(bound, Math.hypot(Math.abs(b.pos[0]) + b.size[0] / 2, Math.abs(b.pos[1]) + b.size[1] / 2, Math.abs(b.pos[2]) + b.size[2] / 2));
    }
    const cd = geom.collisionData();
    mesh = new TriMesh({ positions: cd.positions, surfaces: cd.surfaces, boostDirs: cd.boostDirs });
  }
  const base = new V3(...spec.pos);
  const axis = new V3(...(spec.axis ?? [0, 1, 0])).normalize();
  const period = spec.period ?? 4;
  const phase = spec.phase ?? 0;
  let motion: MoverDef['motion'];
  let trigger: MoverDef['trigger'] = 'none';
  let canCrush = false;
  switch (spec.type) {
    case 'path': {
      const keys = (spec.path ?? [[0, 0, 0]]).map((p) => new V3(...p));
      const n = keys.length;
      motion = (t, _tr, pos, q) => {
        q.identity();
        if (n < 2) { pos.copy(base).add(keys[0]); return; }
        // ping-pong over keys with eased segments and a short hold at the ends
        const segs = n - 1;
        let f = (((t + phase) / period) % 1 + 1) % 1; // 0..1 there and back
        f = f < 0.5 ? f * 2 : 2 - f * 2;
        const hold = 0.08;
        f = Math.min(1, Math.max(0, (f - hold) / (1 - 2 * hold)));
        const x = f * segs;
        const i = Math.min(segs - 1, Math.floor(x));
        const s = smooth(x - i);
        pos.copy(keys[i]).lerp(keys[i + 1], s).add(base);
      };
      break;
    }
    case 'rotate': {
      const w = ((spec.speed ?? 45) * Math.PI) / 180;
      motion = (t, _tr, pos, q) => { pos.copy(base); q.setFromAxisAngle(axis, w * (t + phase)); };
      break;
    }
    case 'pendulum': {
      const A = ((spec.amplitude ?? 60) * Math.PI) / 180;
      motion = (t, _tr, pos, q) => { pos.copy(base); q.setFromAxisAngle(axis, A * Math.sin(((t + phase) / period) * Math.PI * 2)); };
      break;
    }
    case 'piston': {
      const travel = spec.travel ?? 3;
      canCrush = true;
      motion = (t, _tr, pos, q) => {
        q.identity();
        const f = (((t + phase) / period) % 1 + 1) % 1;
        // retracted 0–0.35, telegraph creep 0.35–0.5, slam 0.5–0.58, hold 0.58–0.75, retract 0.75–1
        let e: number;
        if (f < 0.35) e = 0;
        else if (f < 0.5) e = 0.06 * smooth((f - 0.35) / 0.15);
        else if (f < 0.58) { const k = (f - 0.5) / 0.08; e = 0.06 + 0.94 * k * k; }
        else if (f < 0.75) e = 1;
        else e = 1 - smooth((f - 0.75) / 0.25);
        pos.copy(base).addScaled(axis, travel * e);
      };
      break;
    }
    case 'trapdoor': {
      const hinge = axis;
      const touch = spec.trigger === 'touch';
      if (touch) trigger = 'touch';
      motion = (t, tr, pos, q) => {
        pos.copy(base);
        let open = 0;
        if (touch) {
          if (tr !== Infinity) {
            const dt = t - tr;
            // 0.45 s warning wobble, open, stay open 2.5 s, close
            if (dt < 0.45) open = 0.03 * Math.sin(dt * 60);
            else if (dt < 0.7) open = smooth((dt - 0.45) / 0.25);
            else if (dt < 3.2) open = 1;
            else if (dt < 3.8) open = 1 - smooth((dt - 3.2) / 0.6);
          }
        } else {
          const f = (((t + phase) / period) % 1 + 1) % 1;
          if (f < 0.5) open = 0;
          else if (f < 0.58) open = smooth((f - 0.5) / 0.08);
          else if (f < 0.85) open = 1;
          else open = 1 - smooth((f - 0.85) / 0.15);
        }
        q.setFromAxisAngle(hinge, open * (Math.PI / 2) * 0.95);
      };
      break;
    }
    case 'collapse': {
      trigger = 'touch';
      motion = (t, tr, pos, q) => {
        q.identity();
        pos.copy(base);
        if (tr === Infinity) return;
        const dt = t - tr;
        if (dt < 0.6) {
          // shake (visual + tiny physical) before falling
          pos.y += Math.sin(dt * 90) * 0.012 * (dt / 0.6);
        } else {
          const ft = dt - 0.6;
          pos.y -= 0.5 * 18 * ft * ft;
        }
      };
      break;
    }
    case 'boulder': {
      const R = spec.radius ?? 1;
      const pts = (spec.path ?? [spec.pos, spec.pos]).map((p) => new V3(...p));
      const segL: number[] = [];
      let total = 0;
      for (let i = 0; i < pts.length - 1; i++) { const l = pts[i].distanceTo(pts[i + 1]); segL.push(l); total += l; }
      const tmpAxis = new V3();
      const up = new V3(0, 1, 0);
      motion = (t, _tr, pos, q) => {
        let f = (((t + phase) / period) % 1 + 1) % 1;
        // accelerate down the chute: distance ∝ f^1.6, then vanish briefly at the bottom
        const vis = 0.92;
        if (f > vis) { pos.set(base.x, base.y - 500, base.z); q.identity(); return; }
        f = Math.pow(f / vis, 1.6);
        let d = f * total;
        let i = 0;
        while (i < segL.length - 1 && d > segL[i]) { d -= segL[i]; i++; }
        const a = pts[i], b = pts[i + 1];
        pos.copy(a).lerp(b, segL[i] > 0 ? d / segL[i] : 0);
        tmpAxis.subVectors(b, a).normalize();
        tmpAxis.crossVectors(up, tmpAxis).normalize();
        q.setFromAxisAngle(tmpAxis, (f * total) / R);
      };
      return {
        spec, geom: null,
        def: { sphereRadius: R, sphereSurface: surfaceId('default'), motion, boundRadius: R, trigger: 'none' },
      };
    }
  }
  return { spec, geom, def: { mesh, motion, boundRadius: bound + 0.5, trigger, canCrush } };
}

export function v3(a: Vec3): V3 {
  return new V3(a[0], a[1], a[2]);
}

/**
 * Lamp bases beside the autopilot line (alternating sides, `offset` out), dropped onto the course
 * by ray cast; spots with no ground, or within 2 u of the line, are skipped.
 */
function placeLamps(def: LevelDef, g: GeomBuilder, l: { offset: number; every?: number }): number[][] {
  const wps = def.autopilot ?? [];
  const every = l.every ?? 2;
  const out: number[][] = [];
  const segDist = (x: number, z: number) => {
    let best = Infinity;
    for (let k = 0; k + 1 < wps.length; k++) {
      const a = wps[k].p, b = wps[k + 1].p, dx = b[0] - a[0], dz = b[2] - a[2];
      const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[2]) * dz) / (dx * dx + dz * dz || 1)));
      best = Math.min(best, Math.hypot(a[0] + dx * t - x, a[2] + dz * t - z));
    }
    return best;
  };
  for (let i = 0; i + 1 < wps.length; i += every) {
    const a = wps[i].p, b = wps[i + 1].p;
    let dx = b[0] - a[0], dz = b[2] - a[2];
    const len = Math.hypot(dx, dz);
    if (len < 1e-3) continue;
    dx /= len; dz /= len;
    const sgn = (i / every) % 2 ? -1 : 1;
    const x = a[0] - dz * l.offset * sgn, z = a[2] + dx * l.offset * sgn;
    if (segDist(x, z) < 2) continue;
    // highest surface within 3 u below the waypoint height
    let best = -Infinity;
    for (let t = 0; t < g.triCount; t++) {
      if (!g.collide[t]) continue;
      const i9 = t * 9, P = g.pos;
      const y = rayDownTri(P[i9], P[i9 + 1], P[i9 + 2], P[i9 + 3], P[i9 + 4], P[i9 + 5], P[i9 + 6], P[i9 + 7], P[i9 + 8], x, z);
      if (y !== null && y <= a[1] + 1 && y >= a[1] - 3 && y > best) best = y;
    }
    if (best > -Infinity) out.push([x, best, z]);
  }
  return out;
}

/** Height of a triangle under (x, z), or null (vertical ray, barycentric test). */
function rayDownTri(ax: number, ay: number, az: number, bx: number, by: number, bz: number, cx: number, cy: number, cz: number, x: number, z: number): number | null {
  const d = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz);
  if (Math.abs(d) < 1e-9) return null;
  const u = ((bz - cz) * (x - cx) + (cx - bx) * (z - cz)) / d;
  const v = ((cz - az) * (x - cx) + (ax - cx) * (z - cz)) / d;
  const w = 1 - u - v;
  if (u < 0 || v < 0 || w < 0) return null;
  return u * ay + v * by + w * cy;
}
