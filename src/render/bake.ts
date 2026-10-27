// Per-vertex ambient occlusion + one cheap bounce, baked at level load by ray casting against the
// level geometry with three-mesh-bvh. Results are cached per geometry hash in memory and in
// IndexedDB (so a level's bake runs once per install), and the bake yields to the browser every
// few milliseconds so the loading screen keeps animating.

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

const DB = 'prism-bake', STORE = 'ao', VERSION = 1;
function openDB(): Promise<IDBDatabase | null> {
  return new Promise((res) => {
    try {
      const r = indexedDB.open(DB, VERSION);
      r.onupgradeneeded = () => r.result.createObjectStore(STORE);
      r.onsuccess = () => res(r.result);
      r.onerror = () => res(null);
    } catch { res(null); }
  });
}
let dbp: Promise<IDBDatabase | null> | null = null;
async function dbGet(key: string): Promise<Float32Array | null> {
  const db = await (dbp ??= openDB());
  if (!db) return null;
  return new Promise((res) => {
    try {
      const r = db.transaction(STORE, 'readonly').objectStore(STORE).get(key);
      r.onsuccess = () => res(r.result instanceof Float32Array ? r.result : null);
      r.onerror = () => res(null);
    } catch { res(null); }
  });
}
async function dbPut(key: string, v: Float32Array): Promise<void> {
  const db = await (dbp ??= openDB());
  if (!db) return;
  try { db.transaction(STORE, 'readwrite').objectStore(STORE).put(v, key); } catch { /* cache is optional */ }
}

// yield to the event loop without setTimeout's 4 ms nesting clamp
const chan = new MessageChannel();
const waiters: (() => void)[] = [];
chan.port1.onmessage = () => waiters.shift()?.();
const yieldFrame = () => new Promise<void>((r) => { waiters.push(r); chan.port2.postMessage(0); });

/**
 * Returns per-vertex RGB multipliers (AO with a warm bounce tint) for the non-indexed soup.
 * `occluders` is the geometry rays are cast against.
 */
export async function bakeVertexAO(
  positions: Float32Array, normals: Float32Array, occluders: THREE.BufferGeometry,
  opts: { rays?: number; dist?: number; bounce?: THREE.Color; strength?: number } = {},
): Promise<Float32Array> {
  const bounce = opts.bounce ?? new THREE.Color(0.55, 0.42, 0.3);
  const key = hashPositions(positions) + `|${hashPositions(normals)}|${opts.rays ?? 12}|${opts.dist ?? 3.5}|${bounce.getHexString()}|v1`;
  const hit = cache.get(key) ?? (await dbGet(key));
  if (hit && hit.length === positions.length) { cache.set(key, hit); return hit; }
  const rays = opts.rays ?? 12;
  const maxD = opts.dist ?? 3.5;
  const strength = opts.strength ?? 0.9;
  const bvh = (occluders.boundsTree as MeshBVH | undefined) ?? new MeshBVH(occluders);
  const dirs = hemisphere(rays);
  const out = new Float32Array(positions.length);
  // weld identical vertices (same position and normal) with exact numeric keys (x,y | z,normal):
  // string keys on millions of vertices cost seconds
  const weld = new Map<number, Map<number, number>>();
  const ray = new THREE.Ray();
  const n = new THREE.Vector3(), t = new THREE.Vector3(), b = new THREE.Vector3(), d = new THREE.Vector3();
  const vcount = positions.length / 3;
  let sliceStart = performance.now();
  for (let i = 0; i < vcount; i++) {
    if ((i & 255) === 0 && performance.now() - sliceStart > 12) { await yieldFrame(); sliceStart = performance.now(); }
    const px = positions[i * 3], py = positions[i * 3 + 1], pz = positions[i * 3 + 2];
    n.set(normals[i * 3], normals[i * 3 + 1], normals[i * 3 + 2]).normalize();
    const qx = Math.round(px * 200), qy = Math.round(py * 200), qz = Math.round(pz * 200);
    const qn = (Math.round(n.x * 8) + 8) * 289 + (Math.round(n.y * 8) + 8) * 17 + (Math.round(n.z * 8) + 8);
    // ±1.3 km in 5 mm steps is 2^19 per axis: both keys stay well inside a double's exact range
    const k1 = (qx + 262144) * 524288 + (qy + 262144), k2 = (qz + 262144) * 4913 + qn;
    let inner = weld.get(k1);
    if (!inner) { inner = new Map(); weld.set(k1, inner); }
    let vis = inner.get(k2);
    if (vis === undefined) {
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
      inner.set(k2, vis);
    }
    const v = Math.max(0, Math.min(1, vis));
    // occluded areas get some warm bounce light instead of pure black
    out[i * 3] = v + (1 - v) * bounce.r * 0.45;
    out[i * 3 + 1] = v + (1 - v) * bounce.g * 0.45;
    out[i * 3 + 2] = v + (1 - v) * bounce.b * 0.45;
  }
  cache.set(key, out);
  void dbPut(key, out);
  return out;
}
