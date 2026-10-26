// Per-vertex ambient occlusion + one cheap bounce, baked at level load by ray casting against the
// level geometry with three-mesh-bvh. Results are cached per geometry hash in memory.

import * as THREE from 'three';
import { MeshBVH } from 'three-mesh-bvh';

const cache = new Map<string, Float32Array>();

function hashPositions(pos: ArrayLike<number>): string {
  let h = 2166136261 >>> 0;
  const step = Math.max(1, Math.floor(pos.length / 50000));
  for (let i = 0; i < pos.length; i += step) {
    h ^= Math.round(pos[i] * 1000) & 0xffff;
    h = Math.imul(h, 16777619) >>> 0;
  }
  return `${pos.length}:${h}`;
}

/** Fixed, well-distributed cosine-weighted hemisphere directions (z-up). */
function hemisphere(n: number): THREE.Vector3[] {
  const dirs: THREE.Vector3[] = [];
  const golden = Math.PI * (3 - Math.sqrt(5));
  for (let i = 0; i < n; i++) {
    const r = Math.sqrt((i + 0.5) / n);
    const a = i * golden;
    dirs.push(new THREE.Vector3(r * Math.cos(a), r * Math.sin(a), Math.sqrt(Math.max(0, 1 - r * r))));
  }
  return dirs;
}

/**
 * Returns per-vertex RGB multipliers (AO with a warm bounce tint) for the non-indexed soup.
 * `occluders` is the geometry rays are cast against.
 */
export function bakeVertexAO(
  positions: Float32Array, normals: Float32Array, occluders: THREE.BufferGeometry,
  opts: { rays?: number; dist?: number; bounce?: THREE.Color; strength?: number } = {},
): Float32Array {
  const key = hashPositions(positions) + `|${opts.rays ?? 12}`;
  const hit = cache.get(key);
  if (hit && hit.length === positions.length) return hit;
  const rays = opts.rays ?? 12;
  const maxD = opts.dist ?? 3.5;
  const bounce = opts.bounce ?? new THREE.Color(0.55, 0.42, 0.3);
  const strength = opts.strength ?? 0.9;
  const bvh = (occluders.boundsTree as MeshBVH | undefined) ?? new MeshBVH(occluders);
  const dirs = hemisphere(rays);
  const out = new Float32Array(positions.length);
  const weld = new Map<string, number>();
  const ray = new THREE.Ray();
  const n = new THREE.Vector3(), t = new THREE.Vector3(), b = new THREE.Vector3(), d = new THREE.Vector3();
  const vcount = positions.length / 3;
  for (let i = 0; i < vcount; i++) {
    const px = positions[i * 3], py = positions[i * 3 + 1], pz = positions[i * 3 + 2];
    n.set(normals[i * 3], normals[i * 3 + 1], normals[i * 3 + 2]).normalize();
    const k = `${Math.round(px * 200)},${Math.round(py * 200)},${Math.round(pz * 200)},${Math.round(n.x * 8)},${Math.round(n.y * 8)},${Math.round(n.z * 8)}`;
    let vis = weld.get(k);
    if (vis === undefined) {
      // tangent frame
      if (Math.abs(n.y) < 0.99) t.set(0, 1, 0).cross(n).normalize(); else t.set(1, 0, 0).cross(n).normalize();
      b.crossVectors(n, t);
      let occ = 0;
      for (const h of dirs) {
        d.set(0, 0, 0).addScaledVector(t, h.x).addScaledVector(b, h.y).addScaledVector(n, h.z);
        ray.origin.set(px + n.x * 0.01, py + n.y * 0.01, pz + n.z * 0.01);
        ray.direction.copy(d);
        const res = bvh.raycastFirst(ray, THREE.DoubleSide, 0, maxD);
        if (res) occ += 1 - (res.distance / maxD) * 0.6;
      }
      vis = 1 - (occ / rays) * strength;
      weld.set(k, vis);
    }
    const v = Math.max(0, Math.min(1, vis));
    // occluded areas get some warm bounce light instead of pure black
    out[i * 3] = v + (1 - v) * bounce.r * 0.45;
    out[i * 3 + 1] = v + (1 - v) * bounce.g * 0.45;
    out[i * 3 + 2] = v + (1 - v) * bounce.b * 0.45;
  }
  cache.set(key, out);
  return out;
}
