// Post-processing chain: N8AO (half-res) → height fog with sun in-scattering + god rays →
// bloom → AgX tone mapping → per-level 3D LUT grade → vignette → SMAA → edge CA + film grain.

import * as THREE from 'three';
import {
  EffectComposer, RenderPass, EffectPass, Effect, EffectAttribute, BlendFunction,
  BloomEffect, ToneMappingEffect, ToneMappingMode, LUT3DEffect, LookupTexture, VignetteEffect,
  SMAAEffect, SMAAPreset, NoiseEffect, ChromaticAberrationEffect, GodRaysEffect, DepthOfFieldEffect,
} from 'postprocessing';
import { N8AOPostPass } from 'n8ao';
import type { ThemeDef } from '../level/types';

const ATMOS_FRAG = /* glsl */ `
uniform mat4 uInvViewProj;
uniform vec3 uCamPos;
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform vec3 uFogColor;
uniform float uDensity;
uniform float uFogHeight;
uniform float uFalloff;
uniform float uExposure;
uniform float uInscatter;

void mainImage(const in vec4 inputColor, const in vec2 uv, const in float depth, out vec4 outputColor) {
  vec3 col = inputColor.rgb;
  if (depth < 0.999999) {
    vec4 p = uInvViewProj * vec4(uv * 2.0 - 1.0, depth * 2.0 - 1.0, 1.0);
    vec3 wp = p.xyz / p.w;
    vec3 rd = wp - uCamPos;
    float dist = length(rd);
    rd /= max(dist, 1e-4);
    // analytic exponential height fog integrated along the view ray
    float b = uFalloff;
    float base = uDensity * exp(-b * (uCamPos.y - uFogHeight));
    float k = b * rd.y * dist;
    float integ = abs(k) > 1e-4 ? base * (1.0 - exp(-k)) / (b * rd.y) : base * dist;
    float fog = 1.0 - exp(-max(integ, 0.0));
    float sunAmt = pow(max(dot(rd, uSunDir), 0.0), 8.0);
    vec3 fogCol = uFogColor + uSunColor * sunAmt * uInscatter;
    col = mix(col, fogCol, fog);
  }
  outputColor = vec4(col * uExposure, inputColor.a);
}`;

export class AtmosphereEffect extends Effect {
  constructor() {
    super('AtmosphereEffect', ATMOS_FRAG, {
      attributes: EffectAttribute.DEPTH,
      blendFunction: BlendFunction.NORMAL,
      uniforms: new Map<string, THREE.Uniform>([
        ['uInvViewProj', new THREE.Uniform(new THREE.Matrix4())],
        ['uCamPos', new THREE.Uniform(new THREE.Vector3())],
        ['uSunDir', new THREE.Uniform(new THREE.Vector3(0, 1, 0))],
        ['uSunColor', new THREE.Uniform(new THREE.Color(1, 1, 1))],
        ['uFogColor', new THREE.Uniform(new THREE.Color(0.6, 0.6, 0.7))],
        ['uDensity', new THREE.Uniform(0.002)],
        ['uFogHeight', new THREE.Uniform(0)],
        ['uFalloff', new THREE.Uniform(0.02)],
        ['uExposure', new THREE.Uniform(1)],
        ['uInscatter', new THREE.Uniform(0.35)],
      ]),
    });
  }
  u(name: string): THREE.Uniform {
    return this.uniforms.get(name)!;
  }
}

/** Build a 32³ grading LUT from simple lift/gamma/gain/saturation/contrast/temperature controls. */
export function makeGradeLUT(g: ThemeDef['grade']): LookupTexture {
  const size = 32;
  const data = new Float32Array(size * size * size * 4);
  const lift = g.lift ?? [0, 0, 0], gamma = g.gamma ?? [1, 1, 1], gain = g.gain ?? [1, 1, 1];
  const sat = g.saturation ?? 1, con = g.contrast ?? 1, temp = g.temperature ?? 0;
  // temperature: warm (+) pushes red up / blue down
  const tr = 1 + temp * 0.08, tb = 1 - temp * 0.08;
  const shTint = g.shadows ?? [0, 0, 0], hiTint = g.highlights ?? [0, 0, 0];
  const smooth = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  for (let b = 0; b < size; b++) for (let gg = 0; gg < size; gg++) for (let r = 0; r < size; r++) {
    let c = [r / (size - 1), gg / (size - 1), b / (size - 1)];
    c = [c[0] * tr, c[1], c[2] * tb];
    // lift / gamma / gain
    c = c.map((v, i) => {
      const x = Math.max(0, v * gain[i] + lift[i] * (1 - v));
      return Math.pow(x, 1 / gamma[i]);
    });
    // contrast around mid grey (in display space)
    c = c.map((v) => (v - 0.5) * con + 0.5);
    // split toning: cool shadows, warm highlights (warm/cool separation between light and shade)
    const l0 = 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
    const ws = 1 - smooth(0.05, 0.55, l0), wh = smooth(0.4, 0.95, l0);
    c = c.map((v, i) => v + ws * shTint[i] + wh * hiTint[i]);
    const l = 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
    c = c.map((v) => Math.min(1, Math.max(0, l + (v - l) * sat)));
    const o = (r + gg * size + b * size * size) * 4;
    data[o] = c[0]; data[o + 1] = c[1]; data[o + 2] = c[2]; data[o + 3] = 1;
  }
  const lut = new LookupTexture(data, size);
  lut.type = THREE.FloatType;
  lut.needsUpdate = true;
  return lut;
}

export interface PostQuality {
  ao: boolean;
  aoHalfRes: boolean;
  godrays: boolean;
  bloom: boolean;
  smaa: boolean;
  grain: boolean;
}

export class PostChain {
  composer: EffectComposer;
  renderPass: RenderPass;
  ao: N8AOPostPass | null = null;
  atmosphere = new AtmosphereEffect();
  godrays: GodRaysEffect | null = null;
  bloom: BloomEffect;
  tone: ToneMappingEffect;
  lut: LUT3DEffect;
  vignette: VignetteEffect;
  smaa: SMAAEffect;
  noise: NoiseEffect;
  ca: ChromaticAberrationEffect;
  dof: DepthOfFieldEffect;
  private dofPass: EffectPass;
  smaaPass: EffectPass | null = null;
  private blendDefaults = new Map<Effect, BlendFunction>();
  private invVP = new THREE.Matrix4();

  constructor(
    public renderer: THREE.WebGLRenderer,
    public scene: THREE.Scene,
    public camera: THREE.PerspectiveCamera,
    sunMesh: THREE.Mesh,
    q: PostQuality,
  ) {
    this.composer = new EffectComposer(renderer, { frameBufferType: THREE.HalfFloatType, multisampling: 0 });
    this.renderPass = new RenderPass(scene, camera);
    this.composer.addPass(this.renderPass);
    if (q.ao) {
      const size = renderer.getDrawingBufferSize(new THREE.Vector2());
      const ao = new N8AOPostPass(scene, camera, size.x, size.y);
      ao.configuration.aoRadius = 1.4;
      ao.configuration.distanceFalloff = 1.0;
      ao.configuration.intensity = 2.2;
      ao.configuration.color = new THREE.Color(0.12, 0.08, 0.06);
      ao.configuration.halfRes = q.aoHalfRes;
      // half-res High: fewer samples (the denoiser hides the difference); full quality on Ultra
      if (q.aoHalfRes) {
        ao.configuration.aoSamples = 8;
        ao.configuration.denoiseSamples = 4;
        ao.configuration.denoiseRadius = 8;
      }
      ao.configuration.depthAwareUpsampling = true;
      ao.configuration.gammaCorrection = false;
      ao.setQualityMode(q.aoHalfRes ? 'Low' : 'Medium');
      this.ao = ao;
      this.composer.addPass(ao);
    }
    const first: Effect[] = [this.atmosphere];
    if (q.godrays) {
      this.godrays = new GodRaysEffect(camera, sunMesh, {
        resolutionScale: 0.5, density: 0.94, decay: 0.92, weight: 0.24, exposure: 0.42, samples: 40, clampMax: 1.0, blur: true,
      });
      first.push(this.godrays);
    }
    this.composer.addPass(new EffectPass(camera, ...first));
    // Depth of field (menus, intro and finish only; disabled in gameplay)
    this.dof = new DepthOfFieldEffect(camera, { focusDistance: 0.02, focalLength: 0.05, bokehScale: 3, height: 540 });
    this.dofPass = new EffectPass(camera, this.dof);
    this.dofPass.enabled = false;
    this.composer.addPass(this.dofPass);

    this.bloom = new BloomEffect({ mipmapBlur: true, luminanceThreshold: 1.0, luminanceSmoothing: 0.35, intensity: 0.55, radius: 0.72 });
    this.tone = new ToneMappingEffect({ mode: ToneMappingMode.AGX });
    this.lut = new LUT3DEffect(LookupTexture.createNeutral(8));
    this.vignette = new VignetteEffect({ offset: 0.32, darkness: 0.42 });
    const tonePass: Effect[] = q.bloom ? [this.bloom, this.tone, this.lut, this.vignette] : [this.tone, this.lut, this.vignette];
    this.composer.addPass(new EffectPass(camera, ...tonePass));
    this.smaa = new SMAAEffect({ preset: SMAAPreset.HIGH });
    if (q.smaa) { this.smaaPass = new EffectPass(camera, this.smaa); this.composer.addPass(this.smaaPass); }
    this.noise = new NoiseEffect({ premultiply: true, blendFunction: BlendFunction.SCREEN });
    this.noise.blendMode.opacity.value = 0.035;
    this.ca = new ChromaticAberrationEffect({ offset: new THREE.Vector2(0.0009, 0.0006), radialModulation: true, modulationOffset: 0.55 });
    const last: Effect[] = [this.ca];
    if (q.grain) last.push(this.noise);
    this.composer.addPass(new EffectPass(camera, ...last));
  }

  setTheme(theme: ThemeDef, sunDir: THREE.Vector3, sunColor: THREE.Color): void {
    const a = this.atmosphere;
    a.u('uSunDir').value.copy(sunDir);
    a.u('uSunColor').value.copy(sunColor);
    a.u('uFogColor').value.set(theme.fogColor);
    a.u('uDensity').value = theme.fogDensity;
    a.u('uFogHeight').value = theme.fogHeight;
    a.u('uFalloff').value = theme.fogFalloff;
    a.u('uExposure').value = theme.exposure ?? 1;
    const old = this.lut.lut;
    this.lut.lut = makeGradeLUT(theme.grade);
    old?.dispose();
    this.bloom.intensity = theme.bloom ?? 0.55;
    if (this.godrays) (this.godrays as unknown as { blendMode: { opacity: { value: number } } }).blendMode.opacity.value = theme.godrays ?? 1;
  }

  /** Live on/off for an effect inside a merged pass (SKIP drops it from the compiled shader). */
  setEffect(e: Effect | null, on: boolean): void {
    if (!e) return;
    if (!this.blendDefaults.has(e)) this.blendDefaults.set(e, e.blendMode.blendFunction);
    e.blendMode.blendFunction = on ? this.blendDefaults.get(e)! : BlendFunction.SKIP;
  }

  setDof(on: boolean, focusDist = 10): void {
    this.dofPass.enabled = on;
    if (on) {
      this.dof.cocMaterial.focusDistance = this.dof.calculateFocusDistance(new THREE.Vector3(0, 0, -focusDist).applyMatrix4(this.camera.matrixWorld));
    }
  }

  setSize(w: number, h: number): void {
    this.composer.setSize(w, h);
  }

  render(dt: number): void {
    this.camera.updateMatrixWorld();
    this.invVP.multiplyMatrices(this.camera.matrixWorld, this.camera.projectionMatrixInverse);
    this.atmosphere.u('uInvViewProj').value.copy(this.invVP);
    this.atmosphere.u('uCamPos').value.copy(this.camera.position);
    this.composer.render(dt);
  }

  dispose(): void {
    this.composer.dispose();
  }
}
