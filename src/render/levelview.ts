// Turns a CompiledLevel into three.js meshes: merged course geometry per material (with baked AO),
// kinematic movers, rolling boulders, distant mountains and scattered rock props.

import * as THREE from 'three';
import type { LevelDef } from '../level/types';
import { MeshBVH } from 'three-mesh-bvh';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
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
      const col = q.bakeAO ? await bakeVertexAO(p, n, occ, { rays: q.aoRays, dist: 3.5, bounce }) : new Float32Array(p.length).fill(1);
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
    // one clump: 6 curved, tapered blades of varied height around the clump centre (uv.y = height
    // fraction along the blade). Clumps instead of single blades: 6× the density per instance.
    const pos: number[] = [], col: number[] = [], uvs: number[] = [], idx: number[] = [];
    let cs = 99;
    const crnd = () => { cs = (cs * 16807) % 2147483647; return cs / 2147483647; };
    const segs = 3;
    for (let b = 0; b < 6; b++) {
      const ox = (crnd() - 0.5) * 0.2, oz = (crnd() - 0.5) * 0.2, yaw = crnd() * Math.PI * 2;
      const hb = 0.55 + crnd() * 0.45, bend = 0.15 + crnd() * 0.25;
      const cx = Math.cos(yaw), cz = Math.sin(yaw), base = pos.length / 3;
      for (let i = 0; i <= segs; i++) {
        const t = i / segs, w = 0.026 * (1 - t * 0.9), fwd = bend * t * t * hb;
        for (const sd of [-1, 1]) {
          pos.push(ox + cx * w * sd - cz * fwd, t * hb, oz + cz * w * sd + cx * fwd);
          uvs.push(sd < 0 ? 0 : 1, t);
          // dark, AO'd roots to a sunlit tip
          col.push(0.07 + 0.42 * t, 0.15 + 0.5 * t, 0.04 + 0.12 * t);
        }
        if (i < segs) { const a = base + i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(idx);
    geo.computeVertexNormals();
    // Lambert: grass is matte, and full PBR on this much overdraw cost ~1 ms at High
    const mat = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
    mat.onBeforeCompile = (sh) => {
      sh.uniforms.uTime = shared.uTime;
      sh.uniforms.uMarble = shared.uMarble;
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nuniform float uTime;\nuniform vec4 uMarble;')
        .replace('#include <begin_vertex>', `#include <begin_vertex>
  {
    mat4 im = modelMatrix * instanceMatrix;
    vec3 root = im[3].xyz;
    float t = uv.y, k = t * t;
    // wind: gusts rolling across the field
    float gust = sin(uTime * 1.6 + root.x * 0.35 + root.z * 0.22) * 0.6 + sin(uTime * 3.1 + root.x * 1.7 - root.z * 1.3) * 0.25;
    vec3 offW = vec3(gust * 0.07, 0.0, cos(uTime * 1.3 + root.z * 0.4) * 0.03) * k;
    // the marble parts the grass: blades near it bend away and flatten, wider at speed
    vec3 d = root - uMarble.xyz;
    float dist = length(d.xz);
    float reach = 0.42 + min(uMarble.w, 15.0) * 0.025;
    float push = (1.0 - smoothstep(0.08, reach, dist)) * (1.0 - smoothstep(0.35, 0.9, abs(d.y)));
    vec2 away = dist > 1e-3 ? d.xz / dist : vec2(1.0, 0.0);
    float hgt = length(im[1].xyz);
    offW += vec3(away.x, 0.0, away.y) * push * hgt * 0.9 * t - vec3(0.0, push * hgt * 0.55 * k, 0.0);
    // far clumps shrink away (no sub-pixel shimmer, less fill)
    float fade = 1.0 - smoothstep(24.0, 40.0, distance(root, cameraPosition));
    transformed = transformed * vec3(1.0, fade, 1.0) + inverse(mat3(im)) * offW;
  }`);
    };
    mat.customProgramCacheKey = () => 'pr-grass2';
    let area = 0;
    for (const t of tops) area += (t.x1 - t.x0) * (t.z1 - t.z0);
    const count = Math.min(60000, Math.round(area * 24 * q.foliage));
    const inst = new THREE.InstancedMesh(geo, mat, count);
    const m4 = new THREE.Matrix4(), qt = new THREE.Quaternion(), sc = new THREE.Vector3(), p3 = new THREE.Vector3(), e = new THREE.Euler();
    const tint = new THREE.Color(), lush = new THREE.Color('#9fd06a'), dry = new THREE.Color('#d8c97a'), deep = new THREE.Color('#5e9a52');
    let seed = 12345;
    const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
    let n = 0;
    for (const t of tops) {
      const share = Math.round((count * (t.x1 - t.x0) * (t.z1 - t.z0)) / area);
      for (let i = 0; i < share && n < count; i++, n++) {
        p3.set(t.x0 + rnd() * (t.x1 - t.x0), t.y - 0.02, t.z0 + rnd() * (t.z1 - t.z0));
        e.set((rnd() - 0.5) * 0.25, rnd() * Math.PI * 2, (rnd() - 0.5) * 0.25);
        qt.setFromEuler(e);
        // patchy heights: a low-frequency field so the lawn has tufts and hollows, not noise
        const patch = 0.5 + 0.5 * Math.sin(p3.x * 0.9 + Math.sin(p3.z * 0.7) * 2) * Math.sin(p3.z * 0.8 + 1.3);
        const h = 0.12 + patch * 0.14 + rnd() * 0.08;
        sc.set(0.9 + rnd() * 0.5, h, 0.9 + rnd() * 0.5);
        inst.setMatrixAt(n, m4.compose(p3, qt, sc));
        const r = rnd();
        tint.copy(deep).lerp(lush, patch).lerp(dry, r < 0.15 ? 0.6 : 0).multiplyScalar(1.6 + rnd() * 0.5);
        inst.setColorAt(n, tint);
      }
    }
    inst.count = n;
    inst.receiveShadow = true;
    inst.castShadow = false;
    inst.frustumCulled = false;
    inst.name = 'grass';
    // main camera only: the marble's reflection cube (layer 0) would redraw every blade
    inst.layers.set(SCENERY_LAYER);
    // ...so the reflection gets a stand-in instead: a patchy green lawn surface just above the
    // ground, visible only to the reflection camera (REFLECT_ONLY_LAYER)
    {
      const P: number[] = [], C: number[] = [], I: number[] = [];
      const N = 6;
      for (const t of tops) {
        const base = P.length / 3;
        for (let j = 0; j <= N; j++) for (let i = 0; i <= N; i++) {
          const x = t.x0 + ((t.x1 - t.x0) * i) / N, z = t.z0 + ((t.z1 - t.z0) * j) / N;
          P.push(x, t.y + 0.03, z); // below the reflection camera's near plane (0.12) from a resting marble
          const patch = 0.5 + 0.5 * Math.sin(x * 0.9 + Math.sin(z * 0.7) * 2) * Math.sin(z * 0.8 + 1.3);
          C.push(0.16 + 0.12 * patch, 0.32 + 0.18 * patch, 0.08 + 0.04 * patch);
        }
        for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
          const a = base + j * (N + 1) + i;
          I.push(a, a + N + 1, a + 1, a + 1, a + N + 1, a + N + 2);
        }
      }
      const pg = new THREE.BufferGeometry();
      pg.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
      pg.setAttribute('color', new THREE.Float32BufferAttribute(C, 3));
      pg.setIndex(I);
      pg.computeVertexNormals();
      const pm = new THREE.MeshLambertMaterial({ vertexColors: true });
      const proxy = new THREE.Mesh(pg, pm);
      proxy.name = 'grass-reflection';
      proxy.layers.set(REFLECT_ONLY_LAYER);
      this.group.add(proxy);
      this.disposables.push(pg, pm);
    }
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
    if (!mt) { if (sc.canyon) await this.buildCanyon(sc.canyon); this.buildLife(sc); return; }
    // Two layers: the main far range, and a lower, nearer ridge line in front of it that reads
    // darker and less hazy, so the background has depth instead of one cut-out silhouette.
    await this.buildMountainRing(q, mt.distance, mt.depth, mt.base, mt.height, mt.rotation ?? 0, 0, mt);
    if (sc.canyon) await this.buildCanyon(sc.canyon);
    this.buildLife(sc);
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
    const segs = Math.round((q.level >= 3 ? 1200 : q.level >= 2 ? 760 : 480) / (near ? 2 : far ? 1.6 : 1));
    const rings = Math.round((q.level >= 3 ? 96 : q.level >= 2 ? 64 : 44) / (near ? 2 : far ? 1.6 : 1));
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
        // rounded ridges: a soft |x| (sqrt(x²+k)) instead of a hard crease, softer on fine octaves
        const u = noise2(wx * f, wz * f) * 2 - 1, k = 0.025 + o * 0.02;
        const n = 1 - (Math.sqrt(u * u + k) - Math.sqrt(k)) / (Math.sqrt(1 + k) - Math.sqrt(k));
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

  /** Trees, waterfalls and birds: render-only life for garden-like levels. */
  private buildLife(sc: SceneryDef): void {
    if (sc.trees?.length) this.buildTrees(sc.trees);
    if (sc.waterfalls?.length) this.buildWaterfalls(sc.waterfalls);
    if (sc.birds) this.buildBirds(sc.birds);
    if (sc.lamps) this.buildLamps(sc.lamps);
    if (sc.skyline) this.buildSkyline(sc.skyline);
  }

  /**
   * Distant towers with lit windows. One merged mesh; windows are drawn in the shader from a
   * per-face metre UV at a coarse scale (distant floors), so they hold up far away without shimmer.
   */
  private buildSkyline(k: NonNullable<SceneryDef['skyline']>): void {
    let seed = k.seed ?? 4242;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    const pos: number[] = [], uv: number[] = [], col: number[] = [];
    const quad = (a: number[], b: number[], c: number[], d: number[], w: number, h: number, shade: number, id: number) => {
      // a, b bottom; c, d top (counter-clockwise from outside); uv in metres, colour.b = tower id
      for (const [p, u] of [[a, [0, 0]], [b, [w, 0]], [c, [w, h]], [a, [0, 0]], [c, [w, h]], [d, [0, h]]] as [number[], number[]][]) {
        pos.push(p[0], p[1], p[2]); uv.push(u[0], u[1]); col.push(shade, shade, id);
      }
    };
    for (let i = 0; i < k.count; i++) {
      const ang = rnd() * Math.PI * 2, r = k.inner + (k.outer - k.inner) * Math.pow(rnd(), 0.8);
      const cx = k.center[0] + Math.cos(ang) * r, cz = k.center[2] + Math.sin(ang) * r;
      const top = k.minTop + (k.maxTop - k.minTop) * Math.pow(rnd(), 1.6);
      const w = 14 + rnd() * 26, dpt = 14 + rnd() * 26, rot = rnd() * Math.PI;
      const cs = Math.cos(rot), sn = Math.sin(rot);
      const P = (x: number, y: number, z: number) => [cx + x * cs - z * sn, y, cz + x * sn + z * cs];
      const hx = w / 2, hz = dpt / 2, h = top - k.base, id = rnd();
      const c = [P(-hx, k.base, hz), P(hx, k.base, hz), P(hx, k.base, -hz), P(-hx, k.base, -hz)];
      const t = c.map((p) => [p[0], top, p[2]]);
      quad(c[0], c[1], t[1], t[0], w, h, 1, id);
      quad(c[1], c[2], t[2], t[1], dpt, h, 0.8, id);
      quad(c[2], c[3], t[3], t[2], w, h, 0.7, id);
      quad(c[3], c[0], t[0], t[3], dpt, h, 0.85, id);
      // roof
      for (const p of [t[0], t[1], t[2], t[0], t[2], t[3]]) { pos.push(p[0], p[1], p[2]); uv.push(0, -1); col.push(0.5, 0.5, id); }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    geo.computeBoundingSphere();
    const mat = new THREE.MeshBasicMaterial({ color: '#15161c', vertexColors: true });
    mat.onBeforeCompile = (sh) => {
      sh.uniforms.uTime = shared.uTime;
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec2 vSkyUv;\nvarying vec2 vSkyId;\nvarying float vSkyDist;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvSkyUv = uv;\nvSkyId = color.gb;\nvSkyDist = distance((modelMatrix * vec4(transformed, 1.0)).xyz, cameraPosition);');
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform float uTime;\nvarying vec2 vSkyUv;\nvarying vec2 vSkyId;\nvarying float vSkyDist;\nfloat sk_h(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }')
        .replace('#include <color_fragment>', `
  {
    // facade shade (vertex colour r), then a coarse window lattice: 3 m bays, 3.2 m floors
    diffuseColor.rgb *= vColor.r;
    if (vSkyUv.y >= 0.0) {
      vec2 q = vSkyUv / vec2(3.0, 3.2);
      vec2 cell = floor(q), f = fract(q);
      float pane = step(0.2, f.x) * step(f.x, 0.8) * step(0.3, f.y) * step(f.y, 0.75);
      float h = sk_h(cell + vSkyId.y * 91.0);
      float lit = step(0.68, h) * (0.3 + 0.7 * sk_h(cell * 1.7 + 3.0));
      vec3 warm = mix(vec3(1.0, 0.68, 0.36), vec3(0.6, 0.78, 1.0), step(0.9, h));
      // lights sink into the rain haze with distance; the lowest floors fade into the murk below
      float haze = exp(-vSkyDist * 0.0035) * smoothstep(40.0, 110.0, vSkyUv.y);
      diffuseColor.rgb += warm * pane * lit * 0.9 * haze;
    }
  }`);
    };
    mat.customProgramCacheKey = () => 'pr-skyline';
    const mesh = new THREE.Mesh(geo, mat);
    mesh.name = 'skyline';
    mesh.layers.set(SCENERY_LAYER);
    this.group.add(mesh);
    this.disposables.push(geo, mat);
  }

  private buildTrees(trees: NonNullable<SceneryDef['trees']>): void {
    const bark: THREE.BufferGeometry[] = [], leaves: THREE.BufferGeometry[] = [];
    const col = (g: THREE.BufferGeometry, c: THREE.Color, jitter: () => number) => {
      const n = g.getAttribute('position').count, a = new Float32Array(n * 3);
      for (let k = 0; k < n; k++) { const j = jitter(); a[k * 3] = c.r * j; a[k * 3 + 1] = c.g * j; a[k * 3 + 2] = c.b * j; }
      g.setAttribute('color', new THREE.BufferAttribute(a, 3));
      return g;
    };
    const barkC = new THREE.Color('#5b4434'), blossom = [new THREE.Color('#f6c0cf'), new THREE.Color('#f9d8e0'), new THREE.Color('#eaa2b8')];
    for (const t of trees) {
      let seed = t.seed ?? Math.round(t.pos[0] * 13 + t.pos[2] * 7) + 999;
      const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
      const lean = ((t.lean ?? rnd() * 360) * Math.PI) / 180, lx = Math.cos(lean), lz = Math.sin(lean);
      const H = t.height;
      // trunk: tapered, curving toward the lean direction
      const trunk = new THREE.CylinderGeometry(0.09 * H / 3, 0.2 * H / 3, H, 10, 8, true).translate(0, H / 2, 0);
      const p = trunk.getAttribute('position');
      for (let k = 0; k < p.count; k++) { const y = p.getY(k), b = (y / H) ** 2 * H * 0.28; p.setXYZ(k, p.getX(k) + lx * b, y, p.getZ(k) + lz * b); }
      trunk.translate(t.pos[0], t.pos[1], t.pos[2]);
      bark.push(col(trunk.toNonIndexed(), barkC, () => 0.85 + rnd() * 0.3));
      const top = new THREE.Vector3(t.pos[0] + lx * H * 0.28, t.pos[1] + H, t.pos[2] + lz * H * 0.28);
      // branches fanning out from the upper trunk
      for (let b = 0; b < 4; b++) {
        const a = rnd() * Math.PI * 2, L = H * (0.35 + rnd() * 0.25);
        const br = new THREE.CylinderGeometry(0.03, 0.07, L, 6, 1, true).translate(0, L / 2, 0);
        br.rotateZ(0.7 + rnd() * 0.4).rotateY(a);
        br.translate(top.x - lx * H * 0.12, top.y - H * 0.25, top.z - lz * H * 0.12);
        bark.push(col(br.toNonIndexed(), barkC, () => 0.9));
      }
      // canopy: clusters of alpha-tested blossom cards; normals bent outward from each cluster
      // centre so the crown shades like a soft volume rather than a set of flat quads
      const clusters = 6 + Math.floor(rnd() * 3);
      for (let c = 0; c < clusters; c++) {
        const a = rnd() * Math.PI * 2, d = rnd() * H * 0.38;
        const cc = new THREE.Vector3(top.x + Math.cos(a) * d, top.y + (rnd() - 0.35) * H * 0.22, top.z + Math.sin(a) * d);
        const cr = H * (0.22 + rnd() * 0.12);
        const cards = 46;
        const P3: number[] = [], N3: number[] = [], U2: number[] = [], C3: number[] = [];
        const bc = blossom[Math.floor(rnd() * blossom.length)];
        for (let k = 0; k < cards; k++) {
          // point in a squashed ellipsoid, biased to the surface
          const u = rnd() * 2 - 1, th = rnd() * Math.PI * 2, rr = cr * Math.pow(rnd(), 0.35);
          const sxy = Math.sqrt(1 - u * u);
          const o = new THREE.Vector3(Math.cos(th) * sxy * rr, u * rr * 0.7, Math.sin(th) * sxy * rr);
          const cpos = cc.clone().add(o);
          const nrm = o.clone().normalize();
          const sz = H * (0.13 + rnd() * 0.08);
          const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(rnd() * Math.PI, rnd() * Math.PI, rnd() * Math.PI));
          const ax = new THREE.Vector3(sz, 0, 0).applyQuaternion(q), ay = new THREE.Vector3(0, sz, 0).applyQuaternion(q);
          const corners = [[-1, -1], [1, -1], [1, 1], [-1, -1], [1, 1], [-1, 1]];
          const tile = Math.floor(rnd() * 4); // 2×2 atlas of blossom sprays
          const j = 0.85 + rnd() * 0.25;
          for (const [cx, cy] of corners) {
            P3.push(cpos.x + ax.x * cx + ay.x * cy, cpos.y + ax.y * cx + ay.y * cy, cpos.z + ax.z * cx + ay.z * cy);
            N3.push(nrm.x, nrm.y, nrm.z);
            U2.push(((tile % 2) + (cx + 1) / 2) / 2, (Math.floor(tile / 2) + (cy + 1) / 2) / 2);
            C3.push(bc.r * j, bc.g * j, bc.b * j);
          }
        }
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.Float32BufferAttribute(P3, 3));
        g.setAttribute('normal', new THREE.Float32BufferAttribute(N3, 3));
        g.setAttribute('uv', new THREE.Float32BufferAttribute(U2, 2));
        g.setAttribute('color', new THREE.Float32BufferAttribute(C3, 3));
        leaves.push(g);
      }
    }
    const barkGeo = mergeGeometries(bark)!, leafGeo = mergeGeometries(leaves)!;
    barkGeo.computeVertexNormals();
    const barkMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 });
    const blossomTex = blossomAtlas();
    this.disposables.push(blossomTex);
    const leafMat = new THREE.MeshStandardMaterial({
      vertexColors: true, map: blossomTex, alphaTest: 0.45, side: THREE.DoubleSide, roughness: 0.7,
      emissive: new THREE.Color('#6a2c3c'), emissiveIntensity: 0.22, emissiveMap: blossomTex,
    });
    leafMat.onBeforeCompile = (sh) => {
      sh.uniforms.uTime = shared.uTime;
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nuniform float uTime;')
        .replace('#include <begin_vertex>', `#include <begin_vertex>
  transformed.x += sin(uTime * 1.3 + position.x * 0.4 + position.z * 0.3) * 0.06;
  transformed.z += cos(uTime * 1.1 + position.z * 0.5) * 0.04;`);
    };
    leafMat.customProgramCacheKey = () => 'pr-blossom';
    for (const [geo, mat, name] of [[barkGeo, barkMat, 'trees-bark'], [leafGeo, leafMat, 'trees-blossom']] as const) {
      const m = new THREE.Mesh(geo, mat);
      if (name === 'trees-blossom') {
        // shadows follow the blossom cutouts, not the card quads
        m.customDepthMaterial = new THREE.MeshDepthMaterial({ map: (mat as THREE.MeshStandardMaterial).map, alphaTest: 0.45, depthPacking: THREE.RGBADepthPacking });
        this.disposables.push(m.customDepthMaterial);
      }
      m.name = name;
      m.castShadow = true;
      m.receiveShadow = true;
      this.group.add(m);
      this.disposables.push(geo, mat);
    }
    for (const g of [...bark, ...leaves]) g.dispose();
  }

  private buildWaterfalls(falls: NonNullable<SceneryDef['waterfalls']>): void {
    const pos: number[] = [], uv: number[] = [], idx: number[] = [];
    for (const f of falls) {
      const yaw = (f.yaw * Math.PI) / 180, dx = Math.cos(yaw), dz = Math.sin(yaw), sx = -dz, sz = dx;
      const N = 40, base = pos.length / 3;
      for (let i = 0; i <= N; i++) {
        const t = i / N;
        // a ballistic sheet: pours out over the lip, then falls nearly straight, widening a little
        const out = 0.6 + Math.sqrt(t) * 3.2, y = -t * t * f.drop * 0.35 - t * f.drop * 0.65;
        const w = f.width * (0.5 + t * 0.35);
        for (const s of [-1, 1]) {
          pos.push(f.pos[0] + dx * out + sx * w * s, f.pos[1] + y, f.pos[2] + dz * out + sz * w * s);
          uv.push(s < 0 ? 0 : 1, t * f.drop / 4);
        }
        if (i < N) { const a = base + i * 2; idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geo.setIndex(idx);
    const fogC = new THREE.Color(this.level.def.theme.fogColor);
    const mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide,
      uniforms: { uTime: shared.uTime, uTint: { value: new THREE.Color('#eaf6ff') }, uFog: { value: fogC } },
      vertexShader: `varying vec2 vUv; varying float vDepth;
void main() { vUv = uv; vec4 mv = modelViewMatrix * vec4(position, 1.0); vDepth = -mv.z; gl_Position = projectionMatrix * mv; }`,
      fragmentShader: `uniform float uTime; uniform vec3 uTint; uniform vec3 uFog; varying vec2 vUv; varying float vDepth;
float h(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float n(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + vec2(1, 1)), f.x), f.y); }
void main() {
  float x = vUv.x, y = vUv.y;
  float streak = n(vec2(x * 18.0, y * 0.6 - uTime * 2.6)) * 0.6 + n(vec2(x * 41.0, y * 1.7 - uTime * 4.1)) * 0.4;
  float edge = smoothstep(0.0, 0.18, x) * smoothstep(1.0, 0.82, x);
  float a = (0.25 + 0.75 * smoothstep(0.35, 0.75, streak)) * edge;
  a *= smoothstep(0.0, 0.4, y) * 0.5 + 0.5;
  a *= 1.0 - smoothstep(6.0, 11.0, y); // dissolves into mist / clouds below
  vec3 c = mix(uTint * 0.75, uTint * 1.25, streak);
  c = mix(c, uFog, clamp(vDepth / 260.0, 0.0, 0.7));
  gl_FragColor = vec4(c, a * 0.85);
}`,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.name = 'waterfalls';
    mesh.renderOrder = 4;
    this.group.add(mesh);
    this.disposables.push(geo, mat);
  }

  /**
   * Sodium street lamps: a post, an emissive head and an additive light pool on the ground (a decal,
   * not a real light, so a street full of them costs a few draw calls).
   */
  private buildLamps(l: NonNullable<SceneryDef['lamps']>): void {
    const col = new THREE.Color(l.color ?? '#ffb060');
    const posts: THREE.Matrix4[] = [], heads: THREE.Matrix4[] = [], pools: THREE.Matrix4[] = [];
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3();
    const down = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -Math.PI / 2);
    // positions come from the compiler, which also made the posts colliders
    for (const [x, y, z] of this.level.lamps) {
      posts.push(m.compose(p.set(x, y + 1.6, z), q.identity(), s.set(1, 1, 1)).clone());
      heads.push(m.compose(p.set(x, y + 3.25, z), q.identity(), s.set(1, 1, 1)).clone());
      pools.push(m.compose(p.set(x, y + 0.02, z), down, s.set(1, 1, 1)).clone());
    }
    if (!posts.length) return;
    const postGeo = new THREE.CylinderGeometry(0.05, 0.08, 3.2, 8);
    const headGeo = new THREE.SphereGeometry(0.16, 16, 10);
    const poolGeo = new THREE.CircleGeometry(2.6, 32);
    const postMat = new THREE.MeshStandardMaterial({ color: '#1c1d22', metalness: 0.8, roughness: 0.35 });
    const headMat = new THREE.MeshBasicMaterial({ color: col.clone().multiplyScalar(9) });
    const c = document.createElement('canvas');
    c.width = c.height = 128;
    const g2 = c.getContext('2d')!;
    const grd = g2.createRadialGradient(64, 64, 0, 64, 64, 64);
    grd.addColorStop(0, 'rgba(255,255,255,1)'); grd.addColorStop(0.35, 'rgba(255,255,255,0.45)'); grd.addColorStop(1, 'rgba(255,255,255,0)');
    g2.fillStyle = grd; g2.fillRect(0, 0, 128, 128);
    const poolTex = new THREE.CanvasTexture(c);
    const poolMat = new THREE.MeshBasicMaterial({ map: poolTex, color: col.clone().multiplyScalar(0.32), blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3 });
    for (const [geo, mat, list, name, shadow] of [[postGeo, postMat, posts, 'lamp-posts', true], [headGeo, headMat, heads, 'lamp-heads', false], [poolGeo, poolMat, pools, 'lamp-pools', false]] as const) {
      const inst = new THREE.InstancedMesh(geo, mat, list.length);
      list.forEach((mm, k) => inst.setMatrixAt(k, mm));
      inst.name = name;
      inst.castShadow = shadow;
      if (name === 'lamp-pools') inst.renderOrder = 3;
      this.group.add(inst);
      this.disposables.push(geo, mat);
    }
    this.disposables.push(poolTex);
  }

  private buildBirds(b: NonNullable<SceneryDef['birds']>): void {
    // one bird: a small body and two swept wings (x = span, z = forward)
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute([
      0, 0, 0.35, -0.05, 0, -0.3, 0.05, 0, -0.3, // body
      0, 0, 0.12, -0.75, 0.05, -0.2, 0, 0, -0.12, // left wing
      0, 0, 0.12, 0, 0, -0.12, 0.75, 0.05, -0.2, // right wing
    ], 3));
    geo.computeVertexNormals();
    const params = new Float32Array(b.count * 4);
    let seed = 77;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < b.count; i++) {
      params[i * 4] = b.radius * (0.6 + rnd() * 0.6);
      params[i * 4 + 1] = (0.12 + rnd() * 0.08) * (rnd() < 0.2 ? -1 : 1);
      params[i * 4 + 2] = rnd() * Math.PI * 2;
      params[i * 4 + 3] = (rnd() - 0.5) * 14;
    }
    geo.setAttribute('aBird', new THREE.InstancedBufferAttribute(params, 4));
    const mat = new THREE.MeshBasicMaterial({ color: '#2b2a30', side: THREE.DoubleSide });
    const center = new THREE.Vector3(...b.center);
    mat.onBeforeCompile = (sh) => {
      sh.uniforms.uTime = shared.uTime;
      sh.uniforms.uCenter = { value: center };
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nuniform float uTime;\nuniform vec3 uCenter;\nattribute vec4 aBird;')
        .replace('#include <begin_vertex>', `#include <begin_vertex>
  {
    float ang = aBird.z + uTime * aBird.y;
    float dir = sign(aBird.y);
    vec3 c = uCenter + vec3(cos(ang) * aBird.x, aBird.w + sin(uTime * 0.4 + aBird.z) * 2.5, sin(ang) * aBird.x);
    vec3 fwd = normalize(vec3(-sin(ang), 0.0, cos(ang))) * dir;
    vec3 right = normalize(cross(fwd, vec3(0.0, 1.0, 0.0)));
    float flap = sin(uTime * 7.0 + aBird.z * 5.0) * 0.5 + 0.15;
    vec3 lp = transformed;
    lp.y += flap * abs(lp.x) * 0.9;
    // a bird flying through the camera would fill the screen as a flat dark shape: shrink it away
    lp *= 1.4 * smoothstep(8.0, 20.0, distance(c, cameraPosition));
    transformed = c + right * lp.x + vec3(0.0, 1.0, 0.0) * lp.y + fwd * lp.z;
  }`);
    };
    mat.customProgramCacheKey = () => 'pr-birds';
    const inst = new THREE.InstancedMesh(geo, mat, b.count);
    inst.frustumCulled = false;
    inst.name = 'birds';
    this.group.add(inst);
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
    if (c.floor) await this.buildCanyonFloor(c, curve, len);
  }

  /** The canyon bed: a rippled strip between the wall feet, darker along a dry riverbed. */
  private async buildCanyonFloor(c: NonNullable<SceneryDef['canyon']>, curve: THREE.CatmullRomCurve3, len: number): Promise<void> {
    const f = c.floor!;
    const seed = c.seed ?? 3;
    const cols = Math.ceil(len / 2.5), across = 24;
    const lo = -c.offsets[0] - 6, hi = c.offsets[1] + 6;
    const P = new THREE.Vector3(), T = new THREE.Vector3();
    const pos: number[] = [], uv: number[] = [], col: number[] = [], idx: number[] = [];
    for (let i = 0; i <= cols; i++) {
      const u = i / cols, along = u * len;
      curve.getPointAt(u, P);
      curve.getTangentAt(u, T);
      const nx = -T.z, nz = T.x;
      // the riverbed meanders a little around the canyon's centre line
      const mid = (c.offsets[1] - c.offsets[0]) * 0.5 + Math.sin(along * 0.045 + seed) * 6;
      for (let j = 0; j <= across; j++) {
        const o = lo + ((hi - lo) * j) / across;
        const dr = Math.abs(o - mid);
        const bed = 1 - smoothstep(2.5, 7, dr);
        // talus rising toward the walls, sand ripples, a shallow cut for the riverbed
        const wall = Math.min(o - lo, hi - o);
        const y = f.y + Math.max(0, 9 - wall) * 0.9 + fbm2(along * 0.05 + seed, o * 0.08) * 2.4 - bed * 0.8;
        pos.push(P.x + nx * o, y, P.z + nz * o);
        uv.push(along / 6, o / 6);
        const v = 0.85 - bed * 0.4 + fbm2(along * 0.2, o * 0.2 - seed) * 0.15;
        col.push(v, v * 0.95, v * 0.92);
      }
    }
    const W = across + 1;
    for (let i = 0; i < cols; i++) for (let j = 0; j < across; j++) {
      const a = i * W + j, b = a + 1, cc = a + W, dd = cc + 1;
      idx.push(a, b, cc, b, dd, cc);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    geo.setIndex(idx);
    geo.computeVertexNormals();
    geo.computeBoundingSphere();
    const mat = (await this.mats.get(f.mat)).clone();
    mat.color.set(f.tint);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.name = 'canyon-floor';
    mesh.receiveShadow = true;
    this.group.add(mesh);
    this.disposables.push(geo, mat);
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
/** Seen only by the marble's reflection camera (cheap stand-ins for heavy main-view detail). */
export const REFLECT_ONLY_LAYER = 4;

const _qa = new THREE.Quaternion();
const _qb = new THREE.Quaternion();

/** 2×2 atlas of blossom sprays: clusters of five-petal flowers on a transparent ground. */
function blossomAtlas(): THREE.CanvasTexture {
  const S = 512, c = document.createElement('canvas');
  c.width = c.height = S;
  const g = c.getContext('2d')!;
  let seed = 4242;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let t = 0; t < 4; t++) {
    const ox = (t % 2) * S / 2, oy = Math.floor(t / 2) * S / 2, R = S / 4;
    // twig
    g.strokeStyle = 'rgba(70,50,40,1)'; g.lineWidth = 3;
    g.beginPath(); g.moveTo(ox + R * 0.2, oy + R * 1.8); g.quadraticCurveTo(ox + R, oy + R, ox + R * 1.7, oy + R * 0.3); g.stroke();
    for (let f = 0; f < 22; f++) {
      const a = rnd() * Math.PI * 2, d = Math.sqrt(rnd()) * R * 0.78;
      const x = ox + R + Math.cos(a) * d, y = oy + R + Math.sin(a) * d, pr = 9 + rnd() * 9;
      const shade = 225 + Math.floor(rnd() * 30);
      for (let k = 0; k < 5; k++) {
        const pa = (k / 5) * Math.PI * 2 + rnd();
        g.fillStyle = `rgb(${shade},${shade - 10 - Math.floor(rnd() * 20)},${shade - 5})`;
        g.beginPath(); g.ellipse(x + Math.cos(pa) * pr * 0.55, y + Math.sin(pa) * pr * 0.55, pr * 0.55, pr * 0.36, pa, 0, Math.PI * 2); g.fill();
      }
      g.fillStyle = 'rgb(255,214,120)'; g.beginPath(); g.arc(x, y, pr * 0.18, 0, Math.PI * 2); g.fill();
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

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
