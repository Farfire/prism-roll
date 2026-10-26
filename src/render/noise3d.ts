// Tileable 3D Perlin-Worley noise volume for the volumetric cloud sea (generated once at startup).

import * as THREE from 'three';

function hash3(x: number, y: number, z: number, seed: number): number {
  let h = (x * 374761393 + y * 668265263 + z * 2147483647 + seed * 144269504) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

function worley(x: number, y: number, z: number, cells: number, seed: number): number {
  const px = x * cells, py = y * cells, pz = z * cells;
  const cx = Math.floor(px), cy = Math.floor(py), cz = Math.floor(pz);
  let best = 9;
  for (let dz = -1; dz <= 1; dz++) for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
    const ix = cx + dx, iy = cy + dy, iz = cz + dz;
    const wx = ((ix % cells) + cells) % cells, wy = ((iy % cells) + cells) % cells, wz = ((iz % cells) + cells) % cells;
    const fx = ix + hash3(wx, wy, wz, seed), fy = iy + hash3(wx, wy, wz, seed + 1), fz = iz + hash3(wx, wy, wz, seed + 2);
    const d = (fx - px) ** 2 + (fy - py) ** 2 + (fz - pz) ** 2;
    if (d < best) best = d;
  }
  return Math.sqrt(best);
}

function grad(ix: number, iy: number, iz: number, period: number, seed: number, dx: number, dy: number, dz: number): number {
  const h = Math.floor(hash3(((ix % period) + period) % period, ((iy % period) + period) % period, ((iz % period) + period) % period, seed) * 12);
  const g = [[1, 1, 0], [-1, 1, 0], [1, -1, 0], [-1, -1, 0], [1, 0, 1], [-1, 0, 1], [1, 0, -1], [-1, 0, -1], [0, 1, 1], [0, -1, 1], [0, 1, -1], [0, -1, -1]][h];
  return g[0] * dx + g[1] * dy + g[2] * dz;
}

function perlin(x: number, y: number, z: number, period: number, seed: number): number {
  const px = x * period, py = y * period, pz = z * period;
  const ix = Math.floor(px), iy = Math.floor(py), iz = Math.floor(pz);
  const fx = px - ix, fy = py - iy, fz = pz - iz;
  const u = fx * fx * fx * (fx * (fx * 6 - 15) + 10), v = fy * fy * fy * (fy * (fy * 6 - 15) + 10), w = fz * fz * fz * (fz * (fz * 6 - 15) + 10);
  const l = (a: number, b: number, t: number) => a + (b - a) * t;
  const n000 = grad(ix, iy, iz, period, seed, fx, fy, fz), n100 = grad(ix + 1, iy, iz, period, seed, fx - 1, fy, fz);
  const n010 = grad(ix, iy + 1, iz, period, seed, fx, fy - 1, fz), n110 = grad(ix + 1, iy + 1, iz, period, seed, fx - 1, fy - 1, fz);
  const n001 = grad(ix, iy, iz + 1, period, seed, fx, fy, fz - 1), n101 = grad(ix + 1, iy, iz + 1, period, seed, fx - 1, fy, fz - 1);
  const n011 = grad(ix, iy + 1, iz + 1, period, seed, fx, fy - 1, fz - 1), n111 = grad(ix + 1, iy + 1, iz + 1, period, seed, fx - 1, fy - 1, fz - 1);
  return l(l(l(n000, n100, u), l(n010, n110, u), v), l(l(n001, n101, u), l(n011, n111, u), v), w);
}

let cached: THREE.Data3DTexture | null = null;

export function cloudNoiseTexture(size = 64): THREE.Data3DTexture {
  if (cached) return cached;
  const data = new Uint8Array(size * size * size * 4);
  for (let z = 0; z < size; z++) for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const u = x / size, v = y / size, w = z / size;
    let p = 0, amp = 1, tot = 0;
    for (let o = 0; o < 3; o++) { p += perlin(u, v, w, 4 << o, 7 + o) * amp; tot += amp; amp *= 0.5; }
    p = p / tot * 0.5 + 0.5;
    const w1 = 1 - worley(u, v, w, 4, 11), w2 = 1 - worley(u, v, w, 8, 23), w3 = 1 - worley(u, v, w, 16, 37);
    const wf = w1 * 0.625 + w2 * 0.25 + w3 * 0.125;
    // Perlin-Worley: remap perlin by worley
    const pw = Math.min(1, Math.max(0, (p - (1 - wf)) / (1 - (1 - wf)) * 0.5 + wf * 0.5));
    const hi = w2 * 0.6 + w3 * 0.4;
    const o = (x + y * size + z * size * size) * 4;
    data[o] = Math.round(pw * 255);
    data[o + 1] = Math.round(hi * 255);
    data[o + 2] = Math.round(wf * 255);
    data[o + 3] = 255;
  }
  const t = new THREE.Data3DTexture(data, size, size, size);
  t.format = THREE.RGBAFormat;
  t.type = THREE.UnsignedByteType;
  t.wrapS = t.wrapT = t.wrapR = THREE.RepeatWrapping;
  t.minFilter = t.magFilter = THREE.LinearFilter;
  t.unpackAlignment = 1;
  t.needsUpdate = true;
  cached = t;
  return t;
}
