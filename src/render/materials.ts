// Course material library: photoscanned CC0 PBR sets + shader patches (macro variation to kill
// tiling, baked vertex AO, animated emissive patterns for boost / gravity / danger surfaces).

import * as THREE from 'three';
import type { AssetCache } from './assets';

export interface MatDef {
  tex?: string;
  /** World units per texture repeat. */
  tile: number;
  color?: string;
  roughness?: number;
  /** Added to the (scaled) roughness map value: polished scans become honed stone. */
  roughMin?: number;
  metalness?: number;
  normalScale?: number;
  clearcoat?: number;
  clearcoatRoughness?: number;
  envIntensity?: number;
  /** Strength of large-scale albedo variation. */
  macro?: number;
  special?: 'boost' | 'gravity' | 'danger' | 'ice' | 'rubber' | 'glow' | 'water' | 'windows' | 'crystal';
  emissive?: string;
  emissiveIntensity?: number;
  transmission?: number;
  /** Slab size (world units) for grout joints with per-slab tint on upward faces. */
  slabs?: number;
  /** World-space triplanar colour mapping (no UV seams on sculpted rock); scale = uvScale / tile. */
  triplanar?: number;
  /** Albedo multiplier on vertical / downward faces (slab sides read darker than the walking surface). */
  sideDark?: number;
  /** Render-only, no shadows cast (e.g. distant scenery). */
  noShadow?: boolean;
}

export const MATERIALS: Record<string, MatDef> = {
  travertine: { tex: 'Travertine009', tile: 2.0, color: '#fff3df', roughness: 4, roughMin: 0.48, normalScale: 1.2, macro: 0.16, slabs: 1.6, sideDark: 0.78 },
  travertineAged: { tex: 'Travertine009', tile: 3.0, color: '#d9c09a', roughness: 4, roughMin: 0.62, normalScale: 1.5, macro: 0.25 },
  sandstoneBlocks: { tex: 'white_sandstone_blocks_02', tile: 4, color: '#f2dcc0', roughness: 1, macro: 0.2 },
  brass: { tex: 'Metal048B', tile: 1.6, color: '#e2b46a', metalness: 1, roughness: 1.6, roughMin: 0.14, normalScale: 0.6, macro: 0.08, envIntensity: 1.25 },
  gold: { tex: 'Metal034', tile: 2, color: '#ffe2a8', metalness: 1, roughness: 1.5, roughMin: 0.1, macro: 0.05, envIntensity: 1.3 },
  marble: { tex: 'Marble012', tile: 3.2, color: '#fbf8f2', roughness: 3, roughMin: 0.32, clearcoat: 0.35, clearcoatRoughness: 0.2, macro: 0.08, slabs: 1.5, sideDark: 0.82 },
  marbleGrey: { tex: 'Marble012', tile: 3, color: '#e6e2de', roughness: 3, roughMin: 0.36, clearcoat: 0.25, macro: 0.1, sideDark: 0.85 },
  darkMarble: { tex: 'Marble016', tile: 4, color: '#9a9a9a', roughness: 2, roughMin: 0.12, clearcoat: 0.6, clearcoatRoughness: 0.08, macro: 0.05 },
  gravity: { tex: 'Marble012', tile: 3, color: '#545866', roughness: 2, roughMin: 0.08, clearcoat: 1, clearcoatRoughness: 0.04, envIntensity: 2.4, special: 'gravity', emissive: '#7fd6ff', emissiveIntensity: 1.4 },
  redSandstone: { tex: 'red_sandstone_wall', tile: 4, color: '#ffd2b3', roughness: 1, macro: 0.2 },
  sandstone: { tex: 'sandstone_cracks', tile: 5, color: '#ffd9b8', roughness: 1, macro: 0.25 },
  canyonRock: { tex: 'cliff_side', tile: 9, color: '#ffffff', roughness: 1, normalScale: 1.6, macro: 0.3 },
  rock: { tex: 'rock_face_03', tile: 7, color: '#e8d2bc', roughness: 1, normalScale: 0.5, macro: 0.3, triplanar: 0.25 },
  mossRock: { tex: 'mossy_rock', tile: 6, color: '#ffffff', roughness: 1, normalScale: 0.5, macro: 0.25, triplanar: 0.25 },
  soil: { tex: 'forest_ground_04', tile: 5, color: '#ffffff', roughness: 1, macro: 0.25 },
  grassGround: { tex: 'grass_path_2', tile: 5, color: '#e6f0c8', roughness: 1, macro: 0.3 },
  basalt: { tex: 'volcanic_rock_tiles', tile: 3, color: '#b8b8c0', roughness: 0.55, macro: 0.15, special: 'water' },
  slate: { tex: 'slate_floor', tile: 3.5, color: '#c8c0c0', roughness: 0.8, macro: 0.15 },
  walnut: { tex: 'walnut_veneer', tile: 1.8, color: '#d49a66', roughness: 0.45, clearcoat: 0.5, clearcoatRoughness: 0.25, macro: 0.12 },
  ice: { tex: 'Ice002', tile: 4, color: '#d6f2ff', roughness: 0.6, roughMin: 0.02, normalScale: 0.6, special: 'ice', transmission: 0.55, clearcoat: 1, clearcoatRoughness: 0.05 },
  rubber: { tex: 'rubber_tiles', tile: 1.5, color: '#c85a3c', roughness: 0.75, normalScale: 0.4, special: 'rubber', macro: 0.05 },
  bumper: { tex: 'rubber_tiles', tile: 1.2, color: '#2c6f7a', roughness: 0.6, normalScale: 0.3, special: 'rubber' },
  boost: { tex: 'Metal048B', tile: 1.6, color: '#c79a52', metalness: 1, roughness: 1.4, roughMin: 0.12, special: 'boost', emissive: '#ffb347', emissiveIntensity: 7 },
  danger: { tex: 'Marble016', tile: 3, color: '#2a2422', roughness: 2, roughMin: 0.22, special: 'danger', emissive: '#ff6a1a', emissiveIntensity: 5 },
  amethyst: { tex: 'Ice002', tile: 2.5, color: '#9a6cff', roughness: 0.14, roughMin: 0.02, normalScale: 0.12, clearcoat: 1, clearcoatRoughness: 0.02, envIntensity: 0.7, special: 'crystal', emissive: '#7a48ff', emissiveIntensity: 1.1, macro: 0.1 },
  quartz: { tex: 'Ice002', tile: 2.5, color: '#cfe8ff', roughness: 0.14, roughMin: 0.02, normalScale: 0.12, clearcoat: 1, clearcoatRoughness: 0.02, envIntensity: 0.7, special: 'crystal', emissive: '#5ad2ff', emissiveIntensity: 0.8, macro: 0.08 },
  windows: { tex: 'slate_floor', tile: 6, color: '#55565c', roughness: 0.9, macro: 0.2, special: 'windows', emissive: '#ffb36a', emissiveIntensity: 2.0, noShadow: true },
  wetSteel: { tex: 'Metal048A', tile: 2, color: '#3e434c', metalness: 1, roughness: 0.6, roughMin: 0.02, normalScale: 0.5, macro: 0.1, envIntensity: 1.2 },
  roseGlass: { tile: 1, color: '#ffb48a', emissive: '#ff9a5c', emissiveIntensity: 2.6, roughness: 0.3, special: 'glow', noShadow: true },
  gearBrass: { tex: 'Metal048B', tile: 2.4, color: '#c99a58', metalness: 1, roughness: 0.75, roughMin: 0.05, normalScale: 0.8, macro: 0.1, envIntensity: 1.9 },
  cathedralStone: { tex: 'Marble012', tile: 5, color: '#e9dcc8', roughness: 3, roughMin: 0.5, normalScale: 1.2, macro: 0.2 },
  glowGold: { tile: 1, color: '#ffd28a', emissive: '#ffc370', emissiveIntensity: 12, roughness: 0.4, special: 'glow' },
};

/** Shared animated uniforms for special materials. */
export const shared = {
  uTime: { value: 0 },
  uBoostFlash: { value: 0 },
  uImpact: { value: new THREE.Vector4(0, -1000, 0, -10) }, // xyz, time of last bouncy impact
  uMarble: { value: new THREE.Vector4(0, -1000, 0, 0) }, // marble xyz, speed (grass interaction)
};

const MACRO_NOISE = /* glsl */ `
float pr_hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123); }
float pr_noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(pr_hash(i), pr_hash(i + vec2(1, 0)), u.x), mix(pr_hash(i + vec2(0, 1)), pr_hash(i + vec2(1, 1)), u.x), u.y);
}
float pr_fbm(vec2 p) { return pr_noise(p) * 0.6 + pr_noise(p * 2.7 + 13.1) * 0.3 + pr_noise(p * 7.1 + 3.7) * 0.1; }
`;

function patch(mat: THREE.MeshStandardMaterial, def: MatDef, name: string): void {
  const macro = def.macro ?? 0.12;
  const special = def.special ?? '';
  mat.customProgramCacheKey = () => `pr-${name}-${special}`;
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = shared.uTime;
    shader.uniforms.uBoostFlash = shared.uBoostFlash;
    shader.uniforms.uImpact = shared.uImpact;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vPrWorld;\nvarying vec2 vPrUv;\nuniform float uTime;\nuniform vec4 uImpact;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
${special === 'rubber' ? `
  {
    vec3 wp0 = (modelMatrix * vec4(transformed, 1.0)).xyz;
    float age = uTime - uImpact.w;
    float d = distance(wp0, uImpact.xyz);
    float squash = exp(-age * 9.0) * smoothstep(1.4, 0.0, d) * step(0.0, age);
    transformed -= normal * squash * 0.12;
  }` : ''}`)
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvPrWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;\nvPrUv = uv;');
    let frag = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vPrWorld;\nvarying vec2 vPrUv;\nuniform float uTime;\nuniform float uBoostFlash;\n${MACRO_NOISE}`)
      .replace('#include <map_fragment>', `#include <map_fragment>
  {
    // large-scale variation so repeats never read as tiles
    float m = pr_fbm(vPrWorld.xz * 0.045 + vPrWorld.y * 0.03);
    float m2 = pr_noise(vPrWorld.xz * 0.21 + vPrWorld.yy * 0.17);
    diffuseColor.rgb *= 1.0 + (m - 0.5) * ${macro.toFixed(3)} * 2.0 + (m2 - 0.5) * ${(macro * 0.5).toFixed(3)};
  }${def.slabs || def.sideDark ? `
  {
    vec3 prN = normalize(cross(dFdx(vPrWorld), dFdy(vPrWorld)));
    float prUp = smoothstep(0.6, 0.85, abs(prN.y));
    diffuseColor.rgb *= mix(${(def.sideDark ?? 1).toFixed(3)}, 1.0, prUp);${def.slabs ? `
    // staggered slab joints: dark grout + per-slab tint variation, anti-aliased with fwidth
    vec2 q = vPrWorld.xz / ${def.slabs.toFixed(3)};
    q.x += step(1.0, mod(floor(q.y), 2.0)) * 0.5;
    vec2 sid = floor(q), sf = fract(q);
    float e = min(min(sf.x, 1.0 - sf.x), min(sf.y, 1.0 - sf.y)) * ${def.slabs.toFixed(3)};
    float w = max(fwidth(e), 1e-4);
    float grout = (1.0 - smoothstep(0.012 - w, 0.012 + w, e)) * prUp * clamp(0.02 / w, 0.0, 1.0);
    float bevel = (1.0 - smoothstep(0.012, 0.05, e)) * prUp;
    diffuseColor.rgb *= mix(1.0, 0.9 + 0.2 * pr_hash(sid + 7.3), prUp);
    diffuseColor.rgb *= 1.0 - grout * 0.38 - bevel * 0.08;` : ''}
  }` : ''}`);
    if (special !== 'glow' && special !== 'windows') {
      // lit chamfer: bevels are smooth-normal strips of radius 0.05–0.1, so their curvature (normal
      // change per unit length) is far above any track profile's; brighten and polish them so edges
      // catch the light. Fades once the strip is smaller than a pixel.
      frag = frag.replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
#ifndef FLAT_SHADED
  {
    float prPix = length(fwidth(vViewPosition));
    float prK = length(fwidth(vNormal)) / max(prPix, 1e-5);
    float prEdge = smoothstep(3.0, 7.0, prK) * (1.0 - smoothstep(0.03, 0.12, prPix));
    diffuseColor.rgb *= 1.0 + prEdge * 0.22;
    roughnessFactor = mix(roughnessFactor, roughnessFactor * 0.55, prEdge);
  }
#endif`);
    }
    if (def.triplanar) {
      // replace the UV lookup: blend three world-axis projections by the (smooth) world normal
      frag = frag.replace('#include <map_fragment>', `#ifdef USE_MAP
  {
    vec3 tpn = abs(inverseTransformDirection(normalize(vNormal), viewMatrix));
    tpn = pow(tpn, vec3(4.0)); tpn /= dot(tpn, vec3(1.0));
    vec3 tp = vPrWorld * ${(def.triplanar / def.tile).toFixed(5)};
    vec4 tpc = texture2D(map, tp.zy) * tpn.x + texture2D(map, tp.xz) * tpn.y + texture2D(map, tp.xy) * tpn.z;
    diffuseColor *= tpc;
  }
#endif`);
    }
    if (def.roughMin) {
      frag = frag.replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
  roughnessFactor = clamp(roughnessFactor + ${def.roughMin.toFixed(3)}, 0.0, 1.0);`);
    }
    if (special === 'boost') {
      frag = frag.replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
  {
    // inlaid chevrons flowing along the track (uv.y = distance along the track, uv.x = lateral)
    float chev = fract((vPrUv.y + abs(vPrUv.x) * 0.9) * 0.7 - uTime * 1.6);
    float inlay = smoothstep(0.0, 0.04, chev) * (1.0 - smoothstep(0.26, 0.32, chev));
    float edge = smoothstep(1.35, 1.25, abs(vPrUv.x));
    float glow = inlay * edge;
    diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * 0.35, glow);
    totalEmissiveRadiance *= glow * (0.55 + 0.45 * sin(uTime * 6.0 + vPrUv.y)) * (1.0 + uBoostFlash * 2.5);
  }`);
    } else if (special === 'gravity') {
      frag = frag.replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
  {
    // engraved luminous lines flowing along the surface
    // sparse, thin engraved channels running with the surface, lit by pulses flowing along them
    float lines = abs(fract(vPrUv.x * 0.45 + 0.5) - 0.5);
    float w = max(fwidth(vPrUv.x * 0.45), 1e-4);
    float line = 1.0 - smoothstep(0.012, 0.012 + w * 1.5, lines);
    float flow = pow(0.5 + 0.5 * sin(vPrUv.y * 0.9 - uTime * 2.4 + floor(vPrUv.x * 0.45) * 1.7), 8.0);
    totalEmissiveRadiance *= line * (0.18 + flow * 1.8);
    diffuseColor.rgb *= 1.0 - line * 0.5;
    // faint cold light caught in the stone's veins, so shaded walls still read as polished stone
    totalEmissiveRadiance += diffuseColor.rgb * vec3(0.35, 0.5, 0.75) * 0.4;
  }`);
    } else if (special === 'danger') {
      frag = frag.replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
  {
    float stripe = smoothstep(0.45, 0.5, abs(fract((vPrWorld.x + vPrWorld.z) * 0.6 + uTime * 0.3) - 0.5));
    totalEmissiveRadiance *= (0.012 + 0.988 * stripe) * (0.8 + 0.2 * sin(uTime * 4.0));
  }`);
    } else if (special === 'crystal') {
      // fake translucency: a dark body whose inner light shows through at grazing angles and in
      // the depths of the facets (no transmission pass; dozens of crystals stay cheap)
      frag = frag.replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
  {
    float fr = pow(1.0 - clamp(abs(dot(normalize(vNormal), normalize(vViewPosition))), 0.0, 1.0), 2.2);
    float core = 0.5 + 0.5 * sin(vPrWorld.y * 3.1 + vPrWorld.x * 1.7 + uTime * 0.6);
    // per-facet variation: flat facets each hold a different depth of light, like cut glass
    vec3 fn = normalize(cross(dFdx(vPrWorld), dFdy(vPrWorld)));
    float facet = pr_hash(floor(fn.xz * 4.0 + fn.y * 2.0) + 1.7);
    diffuseColor.rgb *= 0.05;
    totalEmissiveRadiance *= 0.05 + facet * facet * facet * 1.6 + fr * fr * fr * 1.0 + core * 0.08;
  }`);
    } else if (special === 'windows') {
      frag = frag.replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
  {
    // lit office windows on vertical facades: a world-space lattice, some cells lit warm or cool
    vec3 wn = normalize(cross(dFdx(vPrWorld), dFdy(vPrWorld)));
    float vertical = 1.0 - smoothstep(0.3, 0.6, abs(wn.y));
    vec2 q = vec2(vPrWorld.x + vPrWorld.z, vPrWorld.y) / vec2(1.1, 1.7);
    vec2 cell = floor(q), f = fract(q);
    float pane = step(0.3, f.x) * step(f.x, 0.7) * step(0.32, f.y) * step(f.y, 0.78);
    float h = pr_hash(cell + 3.1);
    float lit = step(0.62, h) * (0.25 + 0.75 * pr_hash(cell + 9.7) * pr_hash(cell + 4.2));
    float flick = 0.9 + 0.1 * sin(uTime * (0.5 + h * 2.0) + h * 40.0);
    vec3 tint = mix(vec3(1.0), vec3(0.55, 0.75, 1.25), step(0.9, h));
    diffuseColor.rgb *= mix(1.0, 0.35, pane * vertical);
    totalEmissiveRadiance *= pane * vertical * lit * flick * tint;
  }`);
    } else if (special === 'water') {
      // wet stone: puddle mask lowers roughness and darkens albedo
      frag = frag.replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
  {
    float puddle = smoothstep(0.44, 0.56, pr_fbm(vPrWorld.xz * 0.18));
    roughnessFactor = mix(roughnessFactor * 0.6, 0.03, puddle);
    diffuseColor.rgb *= mix(0.8, 0.45, puddle);
  }`);
      // puddles mirror the lit city at grazing angles: warm window light and a few cool signs,
      // broken into vertical streaks the way wet ground smears reflections
      frag = frag.replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
  {
    float puddle = smoothstep(0.44, 0.56, pr_fbm(vPrWorld.xz * 0.18));
    float fres = pow(1.0 - clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0), 4.0);
    float streak = pr_noise(vec2(vPrWorld.x * 0.9 + vPrWorld.z * 0.6, vPrWorld.y * 0.05 + 0.3) * 1.7);
    vec3 city = mix(vec3(1.0, 0.55, 0.22), vec3(0.35, 0.6, 1.0), step(0.78, pr_hash(floor(vPrWorld.xz * 0.25))));
    totalEmissiveRadiance += city * puddle * fres * (0.25 + 0.75 * streak * streak) * 0.9;
  }`);
    }
    shader.fragmentShader = frag;
  };
}

export class MaterialLibrary {
  private cache = new Map<string, THREE.MeshStandardMaterial>();
  constructor(private assets: AssetCache) {}

  async get(name: string): Promise<THREE.MeshStandardMaterial> {
    const hit = this.cache.get(name);
    if (hit) return hit;
    const def = MATERIALS[name] ?? MATERIALS.travertine;
    const physical = !!(def.clearcoat || def.transmission);
    const params: THREE.MeshPhysicalMaterialParameters = {
      color: new THREE.Color(def.color ?? '#ffffff'),
      roughness: def.roughness ?? 1,
      metalness: def.metalness ?? 0,
      envMapIntensity: def.envIntensity ?? 1,
      vertexColors: true,
    };
    const mat = physical ? new THREE.MeshPhysicalMaterial(params) : new THREE.MeshStandardMaterial(params);
    if (def.tex) {
      const [map, nrm, orm] = await Promise.all([
        this.assets.texture(`textures/${def.tex}/color.jpg`, true),
        this.assets.texture(`textures/${def.tex}/normal.jpg`, false),
        this.assets.texture(`textures/${def.tex}/orm.jpg`, false),
      ]);
      // Textures are shared between materials with different tiling, so clone the wrapper.
      const rep = 1 / def.tile;
      const cl = (t: THREE.Texture) => { const c = t.clone(); c.repeat.set(rep, rep); c.needsUpdate = true; return c; };
      mat.map = cl(map);
      mat.normalMap = cl(nrm);
      mat.normalScale.set(def.normalScale ?? 1, def.normalScale ?? 1);
      mat.roughnessMap = cl(orm);
      mat.aoMap = null;
      if ((def.metalness ?? 0) > 0) mat.metalnessMap = mat.roughnessMap;
    }
    if (def.emissive) {
      mat.emissive = new THREE.Color(def.emissive);
      mat.emissiveIntensity = def.emissiveIntensity ?? 1;
    }
    if (physical) {
      const pm = mat as THREE.MeshPhysicalMaterial;
      pm.clearcoat = def.clearcoat ?? 0;
      pm.clearcoatRoughness = def.clearcoatRoughness ?? 0.1;
      if (def.transmission) {
        pm.transmission = def.transmission;
        pm.thickness = 0.6;
        pm.ior = 1.31;
        pm.attenuationColor = new THREE.Color('#9fd8ff');
        pm.attenuationDistance = 2.5;
      }
    }
    patch(mat, def, name);
    this.cache.set(name, mat);
    return mat;
  }

  dispose(): void {
    for (const m of this.cache.values()) {
      for (const k of ['map', 'normalMap', 'roughnessMap'] as const) m[k]?.dispose();
      m.dispose();
    }
    this.cache.clear();
  }
}
