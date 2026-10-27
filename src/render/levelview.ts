// Turns a CompiledLevel into three.js meshes: merged course geometry per material (with baked AO),
// kinematic movers, rolling boulders, distant mountains and scattered rock props.

import * as THREE from 'three';
import type { LevelDef } from '../level/types';
import { MeshBVH } from 'three-mesh-bvh';
import type { CompiledLevel } from '../level/compile';
import type { GeomBuilder } from '../level/geom';
import { MaterialLibrary, MATERIALS, shared } from './materials';
import { bakeVertexAO } from './bake';
import type { AssetCache } from './assets';
import type { Quality } from './quality';
import type { SceneryDef } from '../level/types';

export interface MoverView {
  group: THREE.Group;
  index: number;
}

/** Groups triangles by material (+ shadow flag: key = mat * 2 + noShadow). */
function geomToBuffers(g: GeomBuilder, filter: (mat: number) => boolean): Map<number, THREE.BufferGeometry> {
  const byMat = new Map<number, number[]>();
  for (let t = 0; t < g.triCount; t++) {
    const m = g.mat[t] * 2 + (g.noShadow[t] ?? 0);
    if (!filter(g.mat[t])) continue;
    let l = byMat.get(m);
    if (!l) { l = []; byMat.set(m, l); }
    l.push(t);
  }
  const out = new Map<number, THREE.BufferGeometry>();
  for (const [m, tris] of byMat) {
    const n = tris.length;
    const pos = new Float32Array(n * 9), nrm = new Float32Array(n * 9), uv = new Float32Array(n * 6);
    for (let i = 0; i < n; i++) {
      const t = tris[i];
      for (let k = 0; k < 9; k++) { pos[i * 9 + k] = g.pos[t * 9 + k]; nrm[i * 9 + k] = g.nrm[t * 9 + k]; }
      for (let k = 0; k < 6; k++) uv[i * 6 + k] = g.uv[t * 6 + k];
    }
    const bg = new THREE.BufferGeometry();
    bg.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    bg.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
    bg.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    bg.computeBoundingSphere();
    bg.computeBoundingBox();
    out.set(m, bg);
  }
  return out;
}

export class LevelView {
  readonly group = new THREE.Group();
  readonly movers: MoverView[] = [];
  readonly boulders: { mesh: THREE.Mesh; index: number }[] = [];
  /** Combined static geometry (for the camera / AO). */
  occluder: THREE.BufferGeometry | null = null;
  occluderBVH: MeshBVH | null = null;
  private disposables: { dispose(): void }[] = [];

  constructor(public level: CompiledLevel, private mats: MaterialLibrary, private assets: AssetCache) {
    this.group.name = 'level';
  }

  async build(q: Quality, onProgress?: (f: number, label: string) => void): Promise<void> {
    const L = this.level;
    const names = L.mats.names;
    const hidden = names.indexOf('__collision');
    // Static course
    const buffers = geomToBuffers(L.geom, (m) => m !== hidden);
    // occluder geometry: all static course triangles
    let total = 0;
    for (const bg of buffers.values()) total += bg.getAttribute('position').array.length;
    const allPos = new Float32Array(total);
    let off = 0;
    for (const bg of buffers.values()) { const a = bg.getAttribute('position').array as Float32Array; allPos.set(a, off); off += a.length; }
    const occ = new THREE.BufferGeometry();
    occ.setAttribute('position', new THREE.BufferAttribute(allPos, 3));
    this.occluder = occ;
    this.occluderBVH = new MeshBVH(occ);
    occ.boundsTree = this.occluderBVH;
    this.disposables.push(occ);
    onProgress?.(0.2, 'Shaping stone');
    const bounce = new THREE.Color(L.def.theme.fogColor).lerp(new THREE.Color('#c8925a'), 0.5);
    let done = 0;
    for (const [key, bg] of buffers) {
      const mi = key >> 1;
      const name = names[mi];
      const p = bg.getAttribute('position').array as Float32Array;
      const n = bg.getAttribute('normal').array as Float32Array;
      const col = q.bakeAO ? bakeVertexAO(p, n, occ, { rays: q.aoRays, dist: 3.5, bounce }) : new Float32Array(p.length).fill(1);
      bg.setAttribute('color', new THREE.BufferAttribute(col, 3));
      const mat = await this.mats.get(name);
      const mesh = new THREE.Mesh(bg, mat);
      mesh.name = `course:${name}`;
      mesh.castShadow = !MATERIALS[name]?.noShadow && (key & 1) === 0;
      mesh.receiveShadow = true;
      mesh.matrixAutoUpdate = false;
      this.group.add(mesh);
      this.disposables.push(bg);
      done++;
      onProgress?.(0.2 + 0.5 * (done / buffers.size), 'Baking light');
    }
    // Movers
    for (let i = 0; i < L.movers.length; i++) {
      const cm = L.movers[i];
      const grp = new THREE.Group();
      grp.name = `mover:${i}`;
      if (cm.geom) {
        const bufs = geomToBuffers(cm.geom, (m) => m !== hidden);
        for (const [key, bg] of bufs) {
          const mi = key >> 1;
          const p = bg.getAttribute('position').array as Float32Array;
          bg.setAttribute('color', new THREE.BufferAttribute(new Float32Array(p.length).fill(1), 3));
          const mesh = new THREE.Mesh(bg, await this.mats.get(names[mi]));
          mesh.castShadow = true;
          mesh.receiveShadow = true;
          grp.add(mesh);
          this.disposables.push(bg);
        }
        if (cm.spec.bob) await this.addBob(grp, cm.spec.bob);
        this.movers.push({ group: grp, index: i });
      } else {
        // boulder
        const R = cm.spec.radius ?? 1;
        const geo = new THREE.IcosahedronGeometry(R, 4);
        const pa = geo.getAttribute('position');
        const v = new THREE.Vector3();
        for (let k = 0; k < pa.count; k++) {
          v.fromBufferAttribute(pa, k);
          const nn = v.clone().normalize();
          const bump = Math.sin(nn.x * 5.1) * Math.sin(nn.y * 4.3 + 1) * Math.sin(nn.z * 6.2 + 2) * 0.06 + Math.sin(nn.x * 13 + nn.z * 11) * 0.015;
          v.copy(nn).multiplyScalar(R * (0.97 + bump));
          pa.setXYZ(k, v.x, v.y, v.z);
        }
        geo.computeVertexNormals();
        geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(pa.count * 3).fill(1), 3));
        const mesh = new THREE.Mesh(geo, await this.mats.get(cm.spec.mat ?? 'rock'));
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        grp.add(mesh);
        this.disposables.push(geo);
        this.boulders.push({ mesh, index: i });
        this.movers.push({ group: grp, index: i });
      }
      this.group.add(grp);
    }
    onProgress?.(0.75, 'Raising mountains');
    await this.buildScenery(q);
    onProgress?.(0.9, 'Placing rocks');
    await this.buildProps();
    this.buildGrass(q);
  }

  /** Turned brass pendulum bob with a hot-orange danger band (render only). */
  private async addBob(grp: THREE.Group, b: { offset: [number, number, number]; radius: number; height: number }): Promise<void> {
    const R = b.radius, H = b.height;
    // lathe profile: neck → shoulder → belly → point
    const prof: THREE.Vector2[] = [];
    const pts: [number, number][] = [[0.0, 0.5], [0.12, 0.5], [0.14, 0.44], [0.3, 0.4], [0.62, 0.26], [0.86, 0.1], [1.0, -0.02], [0.96, -0.12], [0.7, -0.28], [0.38, -0.42], [0.1, -0.5], [0, -0.52]];
    for (const [r, y] of pts.reverse()) prof.push(new THREE.Vector2(r * R, y * H)); // bottom → top: outward normals
    const geo = new THREE.LatheGeometry(prof, 40);
    geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(geo.getAttribute('position').count * 3).fill(1), 3));
    const bob = new THREE.Mesh(geo, await this.mats.get('brass'));
    bob.position.set(...b.offset);
    bob.castShadow = true;
    bob.receiveShadow = true;
    grp.add(bob);
    const band = new THREE.Mesh(
      new THREE.TorusGeometry(R * 0.985, 0.035, 10, 64),
      new THREE.MeshStandardMaterial({ color: '#2a0f04', emissive: new THREE.Color('#ff5a12'), emissiveIntensity: 3.2, roughness: 0.4 }),
    );
    band.rotation.x = Math.PI / 2;
    band.position.set(b.offset[0], b.offset[1] - 0.02 * H, b.offset[2]);
    grp.add(band);
    this.disposables.push(geo, band.geometry, band.material as THREE.Material);
  }

  /** Instanced wind-swept grass on grass-topped blocks (render only; density scales with quality). */
  private buildGrass(q: Quality): void {
    const tops: { x0: number; x1: number; z0: number; z1: number; y: number }[] = [];
    for (const p of this.level.def.pieces) {
      if (p.kind !== 'block' || (p.mat !== 'grassGround' && p.topMat !== 'grassGround') || p.rot) continue;
      const m = 0.35; // keep off the bevelled rim
      tops.push({ x0: p.pos[0] - p.size[0] / 2 + m, x1: p.pos[0] + p.size[0] / 2 - m, z0: p.pos[2] - p.size[2] / 2 + m, z1: p.pos[2] + p.size[2] / 2 - m, y: p.pos[1] + p.size[1] / 2 });
    }
    if (!tops.length) return;
    // one blade: a tapered 3-segment strip, base at y=0, height 1 (scaled per instance)
    const pos: number[] = [], col: number[] = [], idx: number[] = [];
    const segs = 3;
    for (let i = 0; i <= segs; i++) {
      const t = i / segs, w = 0.035 * (1 - t * 0.92);
      pos.push(-w, t, 0, w, t, 0);
      const c = [0.16 + 0.5 * t, 0.3 + 0.45 * t, 0.08 + 0.12 * t];
      col.push(...c, ...c);
      if (i < segs) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    geo.setIndex(idx);
    geo.computeVertexNormals();
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: 0.85, metalness: 0 });
    mat.onBeforeCompile = (sh) => {
      sh.uniforms.uTime = shared.uTime;
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nuniform float uTime;')
        .replace('#include <begin_vertex>', `#include <begin_vertex>
  {
    vec3 ip = instanceMatrix[3].xyz;
    float k = position.y * position.y;
    float gust = sin(uTime * 1.6 + ip.x * 0.35 + ip.z * 0.22) * 0.6 + sin(uTime * 3.1 + ip.x * 1.7 - ip.z * 1.3) * 0.25;
    transformed.x += gust * 0.22 * k;
    transformed.z += cos(uTime * 1.3 + ip.z * 0.4) * 0.08 * k;
  }`);
    };
    mat.customProgramCacheKey = () => 'pr-grass';
    let area = 0;
    for (const t of tops) area += (t.x1 - t.x0) * (t.z1 - t.z0);
    const count = Math.min(40000, Math.round(area * 26 * q.foliage));
    const inst = new THREE.InstancedMesh(geo, mat, count);
    const m4 = new THREE.Matrix4(), qt = new THREE.Quaternion(), sc = new THREE.Vector3(), p3 = new THREE.Vector3(), e = new THREE.Euler();
    let seed = 12345;
    const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
    let n = 0;
    for (const t of tops) {
      const share = Math.round((count * (t.x1 - t.x0) * (t.z1 - t.z0)) / area);
      for (let i = 0; i < share && n < count; i++, n++) {
        p3.set(t.x0 + rnd() * (t.x1 - t.x0), t.y - 0.02, t.z0 + rnd() * (t.z1 - t.z0));
        e.set((rnd() - 0.5) * 0.35, rnd() * Math.PI * 2, (rnd() - 0.5) * 0.35);
        qt.setFromEuler(e);
        const h = 0.18 + rnd() * rnd() * 0.32;
        sc.set(0.8 + rnd() * 0.6, h, 1);
        inst.setMatrixAt(n, m4.compose(p3, qt, sc));
      }
    }
    inst.count = n;
    inst.receiveShadow = true;
    inst.castShadow = false;
    inst.frustumCulled = false;
    inst.name = 'grass';
    this.group.add(inst);
    this.disposables.push(geo, mat);
  }

  /** Interpolate mover transforms between the previous and current physics tick. */
  syncMovers(alpha: number): void {
    const w = this.level.world;
    for (const mv of this.movers) {
      const m = w.movers[mv.index];
      const g = mv.group;
      g.position.set(
        m.prevPos.x + (m.pos.x - m.prevPos.x) * alpha,
        m.prevPos.y + (m.pos.y - m.prevPos.y) * alpha,
        m.prevPos.z + (m.pos.z - m.prevPos.z) * alpha,
      );
      _qa.set(m.prevQuat.x, m.prevQuat.y, m.prevQuat.z, m.prevQuat.w);
      _qb.set(m.quat.x, m.quat.y, m.quat.z, m.quat.w);
      g.quaternion.slerpQuaternions(_qa, _qb, alpha);
    }
  }

  private async buildScenery(q: Quality): Promise<void> {
    const th = this.level.def.theme;
    const sc = th.scenery ?? defaultScenery(th.clouds.height);
    const mt = sc.mountains;
    if (!mt) { if (sc.canyon) await this.buildCanyon(sc.canyon); return; }
    // Two layers: the main far range, and a lower, nearer ridge line in front of it that reads
    // darker and less hazy, so the background has depth instead of one cut-out silhouette.
    await this.buildMountainRing(q, mt.distance, mt.depth, mt.base, mt.height, mt.rotation ?? 0, 0, mt);
    if (sc.canyon) await this.buildCanyon(sc.canyon);
    await this.buildMountainRing(q, mt.distance * 0.52, mt.depth * 0.32, mt.base, mt.height * 0.36, (mt.rotation ?? 0) + 1.9, 913, mt);
    // a third, far range that reads pale through the haze (aerial perspective depth)
    if (q.level >= 1 && mt.distance > 600) await this.buildMountainRing(q, mt.distance * 1.75, mt.depth * 0.8, mt.base, mt.height * 1.25, (mt.rotation ?? 0) + 4.1, 2711, mt);
  }

  private async buildMountainRing(
    q: Quality, R0: number, depth: number, base: number, hmax: number, rotation: number, seed: number,
    mt: NonNullable<NonNullable<LevelDef['theme']['scenery']>['mountains']>,
  ): Promise<void> {
    // Ring of ridged mountains standing out of the cloud sea (domain-warped ridged fBm).
    const near = seed === 913, far = seed === 2711;
    const segs = Math.round((q.level >= 3 ? 1200 : q.level >= 2 ? 960 : 480) / (near ? 2 : far ? 1.6 : 1));
    const rings = Math.round((q.level >= 3 ? 96 : q.level >= 2 ? 80 : 44) / (near ? 2 : far ? 1.6 : 1));
    // octaves finer than the vertex spacing alias into jagged facets: stop at about 3 vertices per wavelength
    const spacing = (2 * Math.PI * R0) / segs;
    const octaves = Math.max(3, Math.min(7, Math.floor(Math.log((900 / (spacing * 3))) / Math.log(2.07)) + 1));
    const pos: number[] = [], uv: number[] = [], col: number[] = [];
    const idx: number[] = [];
    const R1 = R0 + depth;
    const hgt = (x0: number, z0: number, e: number) => {
      // close rings sample the noise away from its origin lattice point (which is flat)
      const off = R0 < 800 ? 4000 : 0;
      const x = x0 + seed + off, z = z0 - seed * 0.7 + off;
      const wx = x + fbm2(x * 0.0011, z * 0.0011) * 420, wz = z + fbm2(x * 0.0011 + 7.3, z * 0.0011 - 2.1) * 420;
      let a = 0, amp = 1, f = 1 / 900, tot = 0;
      for (let o = 0; o < octaves; o++) {
        const n = 1 - Math.abs(noise2(wx * f, wz * f) * 2 - 1);
        a += n * n * amp * (o === 0 ? 1 : Math.min(1, a / tot * 1.4));
        tot += amp;
        amp *= 0.5; f *= 2.07;
      }
      return a / tot * e;
    };
    for (let j = 0; j <= rings; j++) {
      const t = j / rings;
      const r = R0 + (R1 - R0) * t;
      for (let i = 0; i <= segs; i++) {
        const a = (i / segs) * Math.PI * 2;
        const x = Math.cos(a) * r, z = Math.sin(a) * r;
        // envelope: rises from the front edge, peaks mid-band, with gaps around the ring
        const e = Math.pow(Math.sin(Math.PI * Math.min(1, t * 1.25)), 0.8);
        const gap = near
          ? 0.15 + 0.85 * smoothstep(0.1, 0.8, Math.sin(a * 3 + 0.7) * 0.6 + Math.sin(a * 7 + 2.4) * 0.4)
          : 0.35 + 0.65 * smoothstep(-0.2, 0.6, Math.sin(a * 2 + 1.3) * 0.6 + Math.sin(a * 5 + 0.4) * 0.4);
        const h = base + hmax * hgt(x, z, e * gap);
        pos.push(x, h, z);
        uv.push(x * 0.01, z * 0.01);
        col.push(1, 1, 1);
      }
    }
    for (let j = 0; j < rings; j++) for (let i = 0; i < segs; i++) {
      const a = j * (segs + 1) + i, b = a + 1, c = a + segs + 1, d = c + 1;
      idx.push(a, c, b, b, c, d);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    geo.setIndex(idx);
    geo.computeVertexNormals();
    {
      const P = geo.getAttribute('position'), N = geo.getAttribute('normal'), C = geo.getAttribute('color');
      const snowLine = base + hmax * 0.42;
      for (let k = 0; k < P.count; k++) {
        const y = P.getY(k), ny = N.getY(k);
        const snow = smoothstep(snowLine, snowLine + hmax * 0.15, y + (ny - 0.6) * hmax * 0.2) * smoothstep(0.45, 0.75, ny);
        // slope shading: steep faces and gullies darker, so the forms read through the haze
        const v = (0.62 + 0.38 * smoothstep(0.35, 0.9, ny)) * (1 + snow * 2.2);
        C.setXYZ(k, v * 0.98, v * 0.99, v * 1.03);
      }
    }
    const mat = (await this.mats.get(mt.mat)).clone();
    for (const k of ['map', 'normalMap', 'roughnessMap'] as const) {
      const src = mat[k];
      if (!src) continue;
      const t = src.clone();
      t.repeat.set(0.35, 0.35);
      t.needsUpdate = true;
      mat[k] = t;
      this.disposables.push(t);
    }
    mat.color.set(mt.tint);
    if (near) mat.color.multiplyScalar(0.72);
    if (far) mat.color.lerp(new THREE.Color(this.level.def.theme.fogColor), 0.55);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.name = near ? 'mountains-near' : 'mountains';
    mesh.layers.set(SCENERY_LAYER);
    mesh.rotation.y = rotation;
    mesh.receiveShadow = false;
    mesh.castShadow = false;
    this.group.add(mesh);
    this.disposables.push(geo, mat);
  }

  /** Stratified cliff walls swept along a path: lean-back, ledges every few metres, eroded faces. */
  private async buildCanyon(c: NonNullable<SceneryDef['canyon']>): Promise<void> {
    const pts = c.path.map(([x, z]) => new THREE.Vector3(x, 0, z));
    // run the walls well past both ends so the start and finish are framed too
    const ext = (a: THREE.Vector3, b: THREE.Vector3) => a.clone().add(a.clone().sub(b).normalize().multiplyScalar(70));
    pts.unshift(ext(pts[0], pts[1]));
    pts.push(ext(pts[pts.length - 1], pts[pts.length - 2]));
    const curve = new THREE.CatmullRomCurve3(pts, false, 'centripetal');
    const len = curve.getLength();
    const cols = Math.ceil(len / 2.2), rowH = 1.8;
    const rows = Math.ceil((c.top - c.base) / rowH) + 1;
    const seed = c.seed ?? 3;
    const P = new THREE.Vector3(), T = new THREE.Vector3();
    // path samples, to keep inner walls on tight turns from folding back across the path
    const samples: THREE.Vector3[] = [];
    for (let k = 0; k <= 200; k++) samples.push(curve.getPointAt(k / 200));
    const clearance = (x: number, z: number) => { let m = Infinity; for (const s of samples) m = Math.min(m, (s.x - x) ** 2 + (s.z - z) ** 2); return Math.sqrt(m); };
    for (let side = 0; side < 2; side++) {
      const sgn = side === 0 ? -1 : 1, off = c.offsets[side];
      const pos: number[] = [], uv: number[] = [], col: number[] = [], idx: number[] = [];
      const W = rows + 2; // + rim row + plateau row
      for (let i = 0; i <= cols; i++) {
        const u = i / cols, along = u * len;
        curve.getPointAt(u, P);
        curve.getTangentAt(u, T);
        const nx = -T.z * sgn, nz = T.x * sgn; // horizontal normal pointing away from the path
        for (let j = 0; j < W; j++) {
          const h = Math.min(c.top, c.base + j * rowH);
          const hr = h - c.base;
          // strata: shelves every ~5.5 m (the band steps back, then a steep face), plus erosion
          const band = hr / 5.5, fr = band - Math.floor(band);
          const shelf = Math.floor(band) * 0.9 + smoothstep(0.7, 1.0, fr) * 0.9;
          let d = hr * 0.12 + shelf + fbm2(along * 0.035 + seed, h * 0.05) * 9 + fbm2(along * 0.16 - seed, h * 0.22) * 2.2;
          let y = h;
          if (j === W - 2) { d += 1.5; y = c.top + 0.6; } // rounded rim
          if (j === W - 1) { d += 60; y = c.top + 2 + fbm2(along * 0.02, seed) * 6; } // plateau beyond
          let px = P.x + nx * (off + d), pz = P.z + nz * (off + d);
          for (let it = 0; it < 12 && clearance(px, pz) < off; it++) { px += nx * 1.5; pz += nz * 1.5; }
          pos.push(px, y, pz);
          uv.push(along / 8, y / 8);
          const v = 0.5 + 0.5 * smoothstep(c.base, c.top, y);
          col.push(v, v * 0.97, v * 0.95);
        }
      }
      for (let i = 0; i < cols; i++) for (let j = 0; j < W - 1; j++) {
        const a = i * W + j, b = a + 1, cc = a + W, dd = cc + 1;
        idx.push(a, cc, b, b, cc, dd); // the mirrored offset direction already flips side 0's orientation
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
      geo.setIndex(idx);
      geo.computeVertexNormals();
      geo.computeBoundingSphere();
      const mat = (await this.mats.get(c.mat)).clone();
      mat.color.set(c.tint);
      const mesh = new THREE.Mesh(geo, mat);
      mesh.name = 'canyon';
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      this.group.add(mesh);
      this.disposables.push(geo, mat);
    }
  }

  private async buildProps(): Promise<void> {
    const props = this.level.def.pieces.filter((p) => p.kind === 'prop');
    if (!props.length) return;
    const byModel = new Map<string, typeof props>();
    for (const p of props) {
      if (p.kind !== 'prop') continue;
      const l = byModel.get(p.model) ?? [];
      l.push(p);
      byModel.set(p.model, l);
    }
    for (const [model, list] of byModel) {
      let gltf;
      try { gltf = await this.assets.model(model); } catch { continue; }
      const meshes: THREE.Mesh[] = [];
      gltf.scene.updateMatrixWorld(true);
      gltf.scene.traverse((o) => { if ((o as THREE.Mesh).isMesh) meshes.push(o as THREE.Mesh); });
      for (const src of meshes) {
        const inst = new THREE.InstancedMesh(src.geometry, src.material, list.length);
        const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3();
        list.forEach((p, i) => {
          if (p.kind !== 'prop') return;
          const sc = typeof p.scale === 'number' ? [p.scale, p.scale, p.scale] : p.scale ?? [1, 1, 1];
          q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), ((p.rotY ?? 0) * Math.PI) / 180);
          s.set(sc[0], sc[1], sc[2]);
          m.compose(new THREE.Vector3(...p.pos), q, s).multiply(src.matrixWorld);
          inst.setMatrixAt(i, m);
        });
        inst.castShadow = true;
        inst.receiveShadow = true;
        inst.computeBoundingSphere();
        this.group.add(inst);
      }
    }
  }

  dispose(): void {
    for (const d of this.disposables) d.dispose();
    this.disposables.length = 0;
    // instance matrix/colour buffers belong to the InstancedMesh, not its geometry
    this.group.traverse((o) => { if ((o as THREE.InstancedMesh).isInstancedMesh) (o as THREE.InstancedMesh).dispose(); });
    this.group.clear();
  }
}

export function defaultScenery(cloudTop: number): SceneryDef {
  return { mountains: { distance: 1400, depth: 1600, base: cloudTop - 120, height: 900, mat: 'rock', tint: '#8f8f9a' } };
}

/** Far scenery: seen by the main camera, skipped by the marble's reflection camera. */
export const SCENERY_LAYER = 3;

const _qa = new THREE.Quaternion();
const _qb = new THREE.Quaternion();

function hash2(x: number, y: number): number {
  let h = (x * 374761393 + y * 668265263) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
function noise2(x: number, y: number): number {
  const ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx), uy = fy * fy * (3 - 2 * fy);
  const a = hash2(ix, iy), b = hash2(ix + 1, iy), c = hash2(ix, iy + 1), d = hash2(ix + 1, iy + 1);
  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
}
function fbm2(x: number, y: number): number {
  return noise2(x, y) * 0.55 + noise2(x * 2.1 + 3.3, y * 2.1 - 1.7) * 0.3 + noise2(x * 4.3 - 5.1, y * 4.3 + 2.9) * 0.15 - 0.5;
}
function smoothstep(a: number, b: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}
