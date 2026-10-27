// Asset loading with caching and explicit disposal (assets are loaded per level).

import * as THREE from 'three';
import { HDRLoader } from 'three/examples/jsm/loaders/HDRLoader.js';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';

export const ASSET_BASE = './assets/';

export interface HdriMeta {
  sunDir: [number, number, number];
  sunColor: [number, number, number];
  sunPeak: number;
  skyScale: number;
  skyK: number;
  skyLatTop: number;
  skyLatBottom: number;
}

export interface Manifest {
  hdris: Record<string, HdriMeta & { source: string }>;
  textures: Record<string, { source: string }>;
  models: Record<string, { source: string }>;
}

let manifestPromise: Promise<Manifest> | null = null;
export function loadManifest(): Promise<Manifest> {
  if (!manifestPromise) manifestPromise = fetch(ASSET_BASE + 'manifest.json').then((r) => r.json());
  return manifestPromise;
}

export class AssetCache {
  private tex = new Map<string, Promise<THREE.Texture>>();
  private gltf = new Map<string, Promise<GLTF>>();
  private texLoader = new THREE.TextureLoader();
  private hdrLoader = new HDRLoader();
  private gltfLoader = new GLTFLoader();
  readonly owned: { dispose(): void }[] = [];
  maxAnisotropy = 8;

  texture(path: string, srgb: boolean, repeat = true): Promise<THREE.Texture> {
    const key = `${path}|${srgb}`;
    let p = this.tex.get(key);
    if (!p) {
      p = this.texLoader.loadAsync(ASSET_BASE + path).then((t) => {
        t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
        if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
        t.anisotropy = this.maxAnisotropy;
        t.generateMipmaps = true;
        t.minFilter = THREE.LinearMipmapLinearFilter;
        this.owned.push(t);
        return t;
      });
      this.tex.set(key, p);
    }
    return p;
  }

  hdr(path: string): Promise<THREE.DataTexture> {
    return this.hdrLoader.loadAsync(ASSET_BASE + path).then((t) => {
      t.mapping = THREE.EquirectangularReflectionMapping;
      this.owned.push(t);
      return t;
    });
  }

  model(id: string): Promise<GLTF> {
    let p = this.gltf.get(id);
    if (!p) {
      p = this.gltfLoader.loadAsync(`${ASSET_BASE}models/${id}/${id}.gltf`).then((g) => {
        g.scene.traverse((o) => {
          const m = o as THREE.Mesh;
          if (m.isMesh) {
            this.owned.push(m.geometry);
            const mats = Array.isArray(m.material) ? m.material : [m.material];
            for (const mat of mats) {
              this.owned.push(mat);
              for (const k of ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap'] as const) {
                const t = (mat as THREE.MeshStandardMaterial)[k];
                if (t) { t.anisotropy = this.maxAnisotropy; this.owned.push(t); }
              }
            }
          }
        });
        return g;
      });
      this.gltf.set(id, p);
    }
    return p;
  }

  dispose(): void {
    for (const o of this.owned) o.dispose();
    for (const p of this.gltf.values()) {
      void p.then((g) => g.scene.traverse((o) => {
        const m = o as THREE.Mesh;
        if (!m.isMesh) return;
        m.geometry.dispose();
        for (const mat of (Array.isArray(m.material) ? m.material : [m.material]) as THREE.MeshStandardMaterial[]) {
          for (const k of ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap'] as const) mat[k]?.dispose();
          mat.dispose();
        }
      })).catch(() => undefined);
    }
    this.owned.length = 0;
    this.tex.clear();
    this.gltf.clear();
  }
}
