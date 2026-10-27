// Render engine: renderer, scene, lighting (sun + cascaded shadows + IBL), sky, post chain and the
// per-level visual setup. Gameplay lives in game/; this file only draws.

import * as THREE from 'three';
import { CSM } from 'three/examples/jsm/csm/CSM.js';
import * as csmShaderModule from 'three/examples/jsm/csm/CSMShader.js';
const CSMShader = (csmShaderModule as unknown as { CSMShader: { lights_fragment_begin: string } }).CSMShader;
import { AssetCache, loadManifest, type HdriMeta } from './assets';
import { MaterialLibrary, shared } from './materials';
import { Sky } from './sky';
import { PostChain } from './post';
import { OrbitCamera } from './camera';
import { QUALITY, type Quality, type QualityName } from './quality';
import type { ThemeDef } from '../level/types';

export const TRANSMISSIVE_LAYER = 2;

// three's CSM addon replaces lights_fragment_begin with an outdated copy (it lacks r186's DFG
// lookup, which zeroes image-based specular on every material: metals render black). Build a
// patched chunk from three's current one, splicing in only the CSM directional-light block.
const ORIGINAL_LIGHTS_BEGIN = THREE.ShaderChunk.lights_fragment_begin;
function patchedCSMLightsChunk(): string {
  const csm = CSMShader.lights_fragment_begin;
  const startTag = '#if ( NUM_DIR_LIGHTS > 0 ) && defined( RE_Direct ) && defined( USE_CSM ) && defined( CSM_CASCADES )';
  const endTag = '#if ( NUM_DIR_LIGHTS > 0 ) && defined( RE_Direct ) && !defined( USE_CSM ) && !defined( CSM_CASCADES )';
  const block = csm.slice(csm.indexOf(startTag), csm.indexOf(endTag));
  const origTag = '#if ( NUM_DIR_LIGHTS > 0 ) && defined( RE_Direct )';
  if (!block || !ORIGINAL_LIGHTS_BEGIN.includes(origTag)) throw new Error('CSM chunk patch failed: three changed its lighting chunk');
  return ORIGINAL_LIGHTS_BEGIN.replace(origTag, block + '\n' + endTag);
}

/** Graphics features the player can switch off live. */
export type GfxToggle = 'shadows' | 'ao' | 'godrays' | 'bloom' | 'clouds' | 'grass' | 'foliage' | 'reflections' | 'smaa' | 'grain';

export interface EngineOptions {
  canvas: HTMLCanvasElement;
  quality: QualityName;
}

export class Engine {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly cam: OrbitCamera;
  readonly assets = new AssetCache();
  readonly mats: MaterialLibrary;
  quality: Quality;
  sky: Sky | null = null;
  post: PostChain | null = null;
  csm: CSM | null = null;
  sun: THREE.DirectionalLight | null = null;
  readonly sunDir = new THREE.Vector3(0.4, 0.5, -0.6).normalize();
  readonly sunColor = new THREE.Color(1, 0.9, 0.8);
  private sunMesh: THREE.Mesh;
  private pmrem: THREE.PMREMGenerator;
  private envRT: THREE.WebGLRenderTarget | null = null;
  theme: ThemeDef | null = null;
  width = 1;
  height = 1;
  resScale = 1;
  /** Dynamic resolution: a multiplier on the render scale, steered to hold the target frame time. */
  drs = 1;
  dynamicRes = false;
  /** Live graphics switches (the panel / settings); see setToggle. */
  readonly off = new Set<GfxToggle>();
  private drsWin: number[] = [];
  private drsNext = 0;
  time = 0;
  private csmMaterials = new WeakSet<THREE.Material>();

  constructor(opts: EngineOptions) {
    this.quality = { ...QUALITY[opts.quality] };
    // debug overrides: ?qo=csm:0,ao:1
    const qo = new URLSearchParams(location.search).get('qo');
    if (qo) for (const kv of qo.split(',')) {
      const [k, v] = kv.split(':');
      const q = this.quality as unknown as Record<string, unknown>;
      if (k in q) q[k] = typeof q[k] === 'boolean' ? v === '1' : Number(v);
    }
    this.renderer = new THREE.WebGLRenderer({
      canvas: opts.canvas, antialias: false, powerPreference: 'high-performance', stencil: false, depth: true, preserveDrawingBuffer: false,
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.NoToneMapping;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.info.autoReset = false;
    (this.renderer as unknown as { transmissionResolutionScale: number }).transmissionResolutionScale = 0.5;
    this.assets.maxAnisotropy = Math.min(8, this.renderer.capabilities.getMaxAnisotropy());
    if (new URLSearchParams(location.search).has('gldebug')) this.instrumentGL();
    this.mats = new MaterialLibrary(this.assets);
    this.cam = new OrbitCamera(1);
    this.pmrem = new THREE.PMREMGenerator(this.renderer);
    // god-ray source: a bright disc far away in the sun direction
    this.sunMesh = new THREE.Mesh(new THREE.SphereGeometry(55, 24, 12), new THREE.MeshBasicMaterial({ color: new THREE.Color(1, 0.95, 0.85), fog: false, transparent: true, depthWrite: false }));
    this.sunMesh.frustumCulled = false;
    this.sunMesh.name = 'sunDisc';
  }

  get dpr(): number {
    return Math.min(window.devicePixelRatio || 1, this.quality.dprCap) * this.quality.resScale * this.resScale * this.drs;
  }

  resize(w: number, h: number): void {
    this.width = w;
    this.height = h;
    this.renderer.setPixelRatio(this.dpr);
    this.renderer.setSize(w, h, false);
    this.cam.camera.aspect = w / h;
    this.cam.camera.updateProjectionMatrix();
    this.post?.setSize(w, h);
  }

  /** Configure lighting, sky, IBL and post for a level theme. */
  async setupTheme(theme: ThemeDef, onProgress?: (f: number, label: string) => void): Promise<void> {
    this.theme = theme;
    const manifest = await loadManifest();
    const meta: HdriMeta = manifest.hdris[theme.hdri];
    if (!meta) throw new Error(`HDRI ${theme.hdri} missing from manifest`);
    onProgress?.(0.05, 'Gathering light');
    // HDRI rotation so its sun lands at the requested azimuth
    const hs = new THREE.Vector3(...meta.sunDir);
    const hdriAz = Math.atan2(hs.x, -hs.z);
    const wantAz = (theme.sunAzimuth * Math.PI) / 180;
    const theta = wantAz - hdriAz;
    const elev = theme.sunElevation !== undefined ? (theme.sunElevation * Math.PI) / 180 : Math.asin(Math.min(1, Math.max(-1, hs.y)));
    this.sunDir.set(Math.sin(wantAz) * Math.cos(elev), Math.sin(elev), -Math.cos(wantAz) * Math.cos(elev)).normalize();
    if (theme.sunColor) this.sunColor.set(theme.sunColor);
    else this.sunColor.setRGB(...meta.sunColor);

    // (IBL is captured from our own sky below, so the HDRI's env.hdr is not loaded)
    const skyTex = await this.assets.texture(`hdri/${theme.hdri}/sky.jpg`, false, false);
    skyTex.wrapS = THREE.RepeatWrapping;
    skyTex.wrapT = THREE.ClampToEdgeWrapping;
    skyTex.anisotropy = 1;
    onProgress?.(0.1, 'Filtering the sky');
    const envScale = meta.skyScale * (theme.envIntensity ?? 1);

    // Sky
    if (this.sky) { this.scene.remove(this.sky.mesh); this.sky.dispose(); }
    const haze = new THREE.Color(theme.fogColor);
    const cl = theme.clouds;
    this.sky = new Sky({
      sky: skyTex, hdriRot: theta, skyK: meta.skyK, skyScale: meta.skyScale, latTop: meta.skyLatTop, latBottom: meta.skyLatBottom,
      intensity: envScale, sunDir: this.sunDir, sunColor: this.sunColor.clone().multiplyScalar(theme.sunIntensity ?? 4),
      haze, below: haze.clone().multiplyScalar(0.9), cloudTop: cl.height, cloudThickness: cl.thickness, coverage: cl.coverage,
      density: cl.density ?? 1, cloudColor: new THREE.Color(cl.color ?? '#ffffff'), ambient: haze.clone().multiplyScalar(0.9),
      night: theme.night, aurora: theme.aurora, limb: theme.limb, tint: theme.skyTint ? new THREE.Color(theme.skyTint) : undefined,
    });
    this.sky.cloudScale = this.quality.cloudScale;
    this.sky.cloudSteps = this.quality.cloudSteps;
    this.sky.cloudsEnabled = this.quality.clouds;
    this.scene.add(this.sky.mesh);
    // IBL from our own sky + cloud sea (matches what the player sees, including the bright cloud
    // layer below; the HDRI's own lower hemisphere is a dark ground plane).
    const cube = this.sky.captureCube(this.renderer, new THREE.Vector3(0, Math.max(5, cl.height + cl.thickness * 0.2 + 40), 0), 256);
    this.envRT?.dispose();
    this.envRT = this.pmrem.fromCubemap(cube.texture);
    cube.dispose();
    this.scene.environment = this.envRT.texture;
    // a stronger key light against a lighter fill: shadows read, forms model
    this.scene.environmentIntensity = 0.8;
    this.scene.environmentRotation.set(0, 0, 0);

    // Sun / shadows
    this.setupSun(theme);
    // (not added to the scene: the sky shader draws the sun; the god-ray effect renders this mesh)
    this.sunMesh.position.copy(this.sunDir).multiplyScalar(4500);
    this.sunMesh.updateMatrixWorld();

    // Post
    // built once and re-themed per level (its effects own lookup/noise textures that leak if rebuilt)
    const q = this.quality;
    this.post ??= new PostChain(this.renderer, this.scene, this.cam.camera, this.sunMesh, {
      ao: q.ao, aoHalfRes: q.aoHalfRes, godrays: q.godrays, bloom: q.bloom, smaa: q.smaa, grain: q.grain,
    });
    this.post.setTheme(theme, this.sunDir, this.sunColor.clone().multiplyScalar(0.9));
    this.post.setSize(this.width, this.height);
  }

  private setupSun(theme: ThemeDef): void {
    if (this.csm) {
      // the CSM addon's dispose() leaves each cascade's shadow map alive
      for (const l of this.csm.lights) { l.shadow.map?.dispose(); l.shadow.mapPass?.dispose(); l.dispose(); }
      this.csm.remove(); this.csm.dispose(); this.csm = null;
    }
    if (this.sun) { this.scene.remove(this.sun, this.sun.target); this.sun.dispose(); this.sun = null; }
    const intensity = (theme.sunIntensity ?? 4) * 1.15;
    const q = this.quality;
    if (q.csm) {
      this.csm = new CSM({
        maxFar: 260, cascades: q.cascades, mode: 'practical', parent: this.scene, shadowMapSize: q.shadowMapSize,
        lightDirection: this.sunDir.clone().multiplyScalar(-1), camera: this.cam.camera, lightIntensity: intensity,
        lightMargin: 120, shadowBias: -0.00025, lightNear: 1, lightFar: 600,
      });
      this.csm.fade = true;
      THREE.ShaderChunk.lights_fragment_begin = patchedCSMLightsChunk();
      for (const l of this.csm.lights) {
        l.color.copy(this.sunColor);
        l.shadow.normalBias = 0.03;
        l.shadow.radius = 2;
      }
    } else {
      const s = new THREE.DirectionalLight(this.sunColor, intensity);
      s.castShadow = true;
      s.shadow.mapSize.set(q.shadowMapSize, q.shadowMapSize);
      const c = s.shadow.camera;
      c.left = -40; c.right = 40; c.top = 40; c.bottom = -40; c.near = 1; c.far = 400;
      s.shadow.bias = -0.0003;
      s.shadow.normalBias = 0.03;
      this.scene.add(s, s.target);
      this.sun = s;
    }
  }

  /** Apply CSM shader setup to every lit material in the scene (call after adding objects). */
  prepareMaterials(root: THREE.Object3D = this.scene): void {
    // Transmissive objects live on layer 2: the main camera and shadow cameras see them, the
    // marble's reflection cube camera doesn't (rendering transmission inside a cube camera breaks
    // the frame in three r186).
    this.cam.camera.layers.enable(TRANSMISSIVE_LAYER);
    this.cam.camera.layers.enable(3); // far scenery
    for (const l of this.csm?.lights ?? (this.sun ? [this.sun] : [])) l.shadow.camera.layers.enable(TRANSMISSIVE_LAYER);
    root.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      const mat = m.material as THREE.MeshPhysicalMaterial;
      if (mat && !Array.isArray(mat) && mat.transmission > 0) o.layers.set(TRANSMISSIVE_LAYER);
    });
    if (!this.csm) return;
    root.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh && !(o as THREE.InstancedMesh).isInstancedMesh) return;
      const list = Array.isArray(m.material) ? m.material : [m.material];
      for (const mat of list) {
        if (!mat || this.csmMaterials.has(mat)) continue;
        if (!(mat as THREE.MeshStandardMaterial).isMeshStandardMaterial) continue;
        const prev = mat.onBeforeCompile;
        const prevKey = mat.customProgramCacheKey;
        this.csm!.setupMaterial(mat);
        const csmFn = mat.onBeforeCompile;
        mat.onBeforeCompile = (s, r) => { prev.call(mat, s, r); csmFn.call(mat, s, r); };
        mat.customProgramCacheKey = () => prevKey.call(mat) + '|csm';
        this.csmMaterials.add(mat);
      }
    });
  }

  /** Per-frame lighting updates (shadow cascades follow the camera / marble). */
  updateLighting(focus: THREE.Vector3): void {
    if (this.csm) {
      this.csm.update();
    } else if (this.sun) {
      // texel-snapped shadow box following the focus point
      const s = this.sun;
      const size = 80 / s.shadow.mapSize.x;
      const fx = Math.round(focus.x / size) * size, fy = Math.round(focus.y / size) * size, fz = Math.round(focus.z / size) * size;
      s.target.position.set(fx, fy, fz);
      s.position.set(fx + this.sunDir.x * 200, fy + this.sunDir.y * 200, fz + this.sunDir.z * 200);
      s.target.updateMatrixWorld();
    }
  }

  /**
   * Hold a frame-time target by scaling resolution: drop quickly when more than 1 frame in 8 misses
   * the target, climb slowly when frames are comfortably under it. Re-evaluated every 0.75 s;
   * each change reallocates the post targets, so it never happens more often than that.
   */
  updateDynamicRes(dtMs: number, targetMs: number, nowMs: number): void {
    if (!this.dynamicRes) {
      if (this.drs !== 1) { this.drs = 1; this.resize(this.width, this.height); }
      return;
    }
    if (dtMs > 0 && dtMs < 250) this.drsWin.push(dtMs);
    if (nowMs < this.drsNext) return;
    this.drsNext = nowMs + 750;
    const w = this.drsWin;
    this.drsWin = [];
    if (w.length < 10) return;
    const slow = w.filter((d) => d > targetMs * 1.1).length / w.length;
    const sorted = [...w].sort((a, b) => a - b);
    const p90 = sorted[Math.floor(sorted.length * 0.9)];
    let next = this.drs;
    if (slow > 0.12) next = Math.max(0.5, this.drs - (slow > 0.4 ? 0.12 : 0.06));
    else if (p90 < targetMs * 0.75) next = Math.min(1, this.drs + 0.04);
    if (Math.abs(next - this.drs) > 1e-3) { this.drs = next; this.resize(this.width, this.height); }
  }

  /** Switch one graphics feature on or off while the game runs. */
  setToggle(t: GfxToggle, on: boolean): void {
    if (on) this.off.delete(t); else this.off.add(t);
    this.applyToggles();
  }

  /** Re-apply the live switches (after a level or theme load rebuilt the objects they act on). */
  applyToggles(): void {
    const on = (t: GfxToggle) => !this.off.has(t);
    for (const l of this.csm?.lights ?? (this.sun ? [this.sun] : [])) l.castShadow = on('shadows');
    const p = this.post;
    if (p) {
      if (p.ao) p.ao.enabled = on('ao');
      p.setEffect(p.godrays, on('godrays'));
      p.setEffect(p.bloom, on('bloom'));
      p.setEffect(p.noise, on('grain'));
      p.setEffect(p.ca, on('grain'));
      if (p.smaaPass) p.smaaPass.enabled = on('smaa');
    }
    if (this.sky) this.sky.cloudsEnabled = this.quality.clouds && on('clouds');
    this.scene.traverse((o) => {
      if (o.name === 'grass') o.visible = on('grass');
      if (o.name === 'trees-blossom' || o.name === 'trees-bark' || o.name === 'waterfalls' || o.name === 'birds') o.visible = on('foliage');
    });
  }

  render(dt: number): void {
    this.time += dt;
    shared.uTime.value = this.time;
    this.renderer.info.reset();
    this.sky?.update(this.renderer, this.cam.camera, this.time, this.width * this.dpr, this.height * this.dpr);
    if (this.post) this.post.render(dt);
    else this.renderer.render(this.scene, this.cam.camera);
  }

  /** Debug aid: report which shader program / phase triggers a GL error. */
  private instrumentGL(): void {
    const gl = this.renderer.getContext() as WebGL2RenderingContext & Record<string, unknown>;
    const r = this.renderer;
    const seen = new Set<string>();
    let last = '';
    const rbd = r.renderBufferDirect.bind(r);
    r.renderBufferDirect = (camera, scene, geometry, material, object, group) => {
      last = `${material.type}:${material.name}:${object.name}:${object.type}:${(camera as THREE.Camera).type}:${(() => { const t = r.getRenderTarget() as (THREE.WebGLRenderTarget & { isWebGLCubeRenderTarget?: boolean }) | null; return t ? `rt ${t.width}x${t.height} cube=${!!t.isWebGLCubeRenderTarget} samples=${t.samples} depthTex=${!!t.depthTexture} type=${t.texture.type}` : 'screen'; })()}`;
      return rbd(camera, scene, geometry, material, object, group);
    };
    for (const fn of ['drawElements', 'drawArrays', 'drawArraysInstanced', 'drawElementsInstanced', 'clear', 'texImage2D', 'texImage3D', 'texSubImage2D', 'texSubImage3D', 'texStorage2D', 'texStorage3D', 'framebufferTexture2D', 'blitFramebuffer']) {
      const orig = (gl[fn] as (...a: unknown[]) => unknown).bind(gl);
      gl[fn] = (...a: unknown[]) => {
        const pre = gl.getError();
        const out = orig(...a);
        const e = gl.getError();
        if (e || pre) {
          const prog = gl.getParameter(gl.CURRENT_PROGRAM);
          const p = r.info.programs?.find((x) => (x as unknown as { program: WebGLProgram }).program === prog) as unknown as { name: string } | undefined;
          const key = `${fn} err=${e.toString(16)} pre=${pre.toString(16)} prog=${p?.name ?? '?'} last=${last}`;
          if (!seen.has(key)) { seen.add(key); console.error('[gldebug]', key, new Error().stack?.split('\n').slice(2, 7).join(' | ')); }
        }
        return out;
      };
    }
  }

  setQuality(name: QualityName): void {
    this.quality = QUALITY[name];
  }

  disposeLevelAssets(): void {
    this.mats.dispose();
    this.assets.dispose();
  }
}
