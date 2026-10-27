// Sky: a full-resolution background that samples the level's HDRI (compressed equirect crop),
// adds an analytic sun disk, and composites a raymarched volumetric cloud sea rendered at reduced
// resolution (Beer–Powder lit, aerial-perspective faded into the horizon).

import * as THREE from 'three';
import { cloudNoiseTexture } from './noise3d';

const FULLSCREEN_VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = position.xy * 0.5 + 0.5;
  gl_Position = vec4(position.xy, 1.0, 1.0);
}`;

const COMMON = /* glsl */ `
uniform mat4 uInvViewProj;
uniform vec3 uCamPos;
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform vec3 uHaze;
uniform float uTime;
vec3 viewDir(vec2 uv) {
  vec4 p = uInvViewProj * vec4(uv * 2.0 - 1.0, 1.0, 1.0);
  return normalize(p.xyz / p.w - uCamPos);
}
`;

const CLOUD_FRAG = /* glsl */ `
precision highp float;
precision highp sampler3D;
varying vec2 vUv;
${COMMON}
uniform sampler3D uNoise;
uniform float uTop;
uniform float uBottom;
uniform float uCoverage;
uniform float uDensity;
uniform vec3 uCloudColor;
uniform vec3 uAmbient;
uniform int uSteps;
uniform float uFar;

float hg(float c, float g) { float g2 = g * g; return (1.0 - g2) / (4.0 * 3.14159 * pow(1.0 + g2 - 2.0 * g * c, 1.5)); }

// Coarse shape only (2 fetches): used for empty-space skipping; the light march uses a 1-fetch
// version of it. Full density adds the erosion detail fetch only where there is cloud.
float shapeAt(vec3 q, float h) {
  // large masses + a mid-frequency billow octave (the cauliflower lumps on each cloud)
  float shape = texture(uNoise, q).r * 0.7 + texture(uNoise, q * 0.31 + 0.37).b * 0.45 + texture(uNoise, q * 2.3 + 0.61).r * 0.28 - 0.1;
  float cov = mix(uCoverage + 0.18, uCoverage - 0.22, h);
  return clamp((shape - (1.0 - cov)) * 8.0, 0.0, 1.0); // steep ramp: crisp silhouettes
}
vec3 cloudQ(vec3 p) { return p * 0.0021 + vec3(uTime * 0.0035, 0.0, uTime * 0.0021); }
float heightFrac(vec3 p) { return clamp((p.y - uBottom) / (uTop - uBottom), 0.0, 1.0); }
float heightFade(float h) { return smoothstep(0.0, 0.18, h) * smoothstep(1.0, 0.55, h); }

float density(vec3 p, float coarse) {
  float h = heightFrac(p);
  float d = coarse;
  // erode edges with high frequency detail: wispy (detail) at the base, billowy (1 - detail)
  // toward the tops, so the sea reads as heaped cumulus rather than noise
  float detail = texture(uNoise, cloudQ(p) * 5.3 + vec3(0.0, uTime * 0.004, 0.0)).g;
  detail = mix(detail, 1.0 - detail, smoothstep(0.15, 0.7, h));
  d = clamp(d - detail * 0.55 * (1.0 - d * 0.6), 0.0, 1.0);
  return d * heightFade(h) * uDensity;
}

// optical depth toward the sun: 3 single-fetch samples (shape's main octave only)
float lightMarch(vec3 p) {
  float acc = 0.0;
  float stepL = (uTop - uBottom) * 0.28;
  for (int i = 1; i <= 3; i++) {
    vec3 s = p + uSunDir * stepL * float(i) * float(i) * 0.5;
    float h = heightFrac(s);
    float cov = mix(uCoverage + 0.18, uCoverage - 0.22, h);
    float sh = clamp((texture(uNoise, cloudQ(s)).r * 1.15 - (1.0 - cov)) * 5.0, 0.0, 1.0);
    acc += sh * heightFade(h);
  }
  return acc * stepL * 0.9 * uDensity * 1.25;
}

void main() {
  vec3 d = viewDir(vUv);
  vec4 result = vec4(0.0, 0.0, 0.0, 1.0); // rgb = in-scattered light, a = transmittance
  if (d.y < -0.0005 || uCamPos.y < uTop) {
    float t0, t1;
    if (uCamPos.y > uTop) {
      t0 = (uCamPos.y - uTop) / -d.y;
      t1 = (uCamPos.y - uBottom) / -d.y;
    } else {
      t0 = 0.0;
      t1 = d.y < 0.0 ? (uCamPos.y - uBottom) / -d.y : (uTop - uCamPos.y) / max(d.y, 1e-3);
    }
    t1 = min(t1, uFar);
    if (t0 < uFar) {
      int N = uSteps;
      float len = t1 - t0;
      float dt = len / float(N);
      // jitter start to hide banding
      float jitter = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453);
      float t = t0 + dt * jitter;
      float cosT = dot(d, uSunDir);
      float phase = mix(hg(cosT, 0.45), hg(cosT, -0.2), 0.35) * 4.0 * 3.14159 * 0.65;
      vec3 lum = vec3(0.0);
      float T = 1.0;
      for (int i = 0; i < 96; i++) {
        if (i >= N || T < 0.02) break;
        vec3 p = uCamPos + d * t;
        float h0 = heightFrac(p);
        float shape = shapeAt(cloudQ(p), h0);
        if (shape * heightFade(h0) <= 0.0) { t += dt * 1.6; continue; } // empty air: stride ahead, no detail fetch
        float den = density(p, shape);
        if (den > 0.002) {
          float ld = lightMarch(p);
          // multiple scattering (Hillaire's octave approximation): light that bounced around inside
          // the cloud reaches deeper, so thick cores glow softly instead of going black
          // (extinction toward the sun is strong so sunlit tops and shaded flanks separate)
          float beer = exp(-ld * 0.11) + 0.45 * exp(-ld * 0.11 * 0.25) + 0.2 * exp(-ld * 0.11 * 0.0625);
          beer *= 0.68;
          float powder = 1.0 - exp(-den * 0.11 * dt * 2.0);
          float h = clamp((p.y - uBottom) / (uTop - uBottom), 0.0, 1.0);
          vec3 sunL = uSunColor * beer * mix(1.0, powder * 2.0, 0.35) * phase;
          vec3 amb = uAmbient * mix(0.42, 1.15, h * h * (3.0 - 2.0 * h));
          vec3 S = (sunL + amb) * uCloudColor;
          float sigma = den * 0.055;
          float Tr = exp(-sigma * dt);
          lum += T * (S - S * Tr);
          T *= Tr;
        }
        t += dt;
      }
      // aerial perspective: distant clouds fade into the horizon haze
      float fog = 1.0 - exp(-t0 * 0.0008);
      vec3 hazeCol = uHaze + uSunColor * pow(max(cosT, 0.0), 6.0) * 0.6;
      lum = mix(lum, hazeCol * (1.0 - T), fog);
      result = vec4(lum, T);
    }
  }
  gl_FragColor = result;
}`;

const SKY_FRAG = /* glsl */ `
precision highp float;
varying vec2 vUv;
${COMMON}
uniform sampler2D uSky;
uniform sampler2D uClouds;
uniform float uHdriRot;
uniform float uSkyK;
uniform float uSkyScale;
uniform float uLatTop;
uniform float uLatBottom;
uniform float uIntensity;
uniform float uSunDisk;
uniform vec3 uBelow;
uniform float uCloudsOn;
uniform float uNight;
uniform float uAurora;
uniform float uLimb;
uniform vec3 uTint;

float sk_hash(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }

vec3 decode(vec3 e) {
  e = pow(e, vec3(2.2));
  return uSkyK * e / max(vec3(1.0) - e, vec3(0.015)) / uSkyScale;
}

void main() {
  vec3 d = viewDir(vUv);
  float c = cos(uHdriRot), s = sin(uHdriRot);
  vec3 r = vec3(c * d.x + s * d.z, d.y, -s * d.x + c * d.z);
  float lat = degrees(asin(clamp(r.y, -1.0, 1.0)));
  float u = atan(r.z, r.x) * 0.15915494 + 0.5;
  float v = (lat - uLatBottom) / (uLatTop - uLatBottom);
  vec3 col;
  // Seam-free longitude derivative for mip selection
  vec2 uv = vec2(u, clamp(v, 0.002, 0.998));
  vec2 duvx = dFdx(uv), duvy = dFdy(uv);
  duvx.x -= floor(duvx.x + 0.5); duvy.x -= floor(duvy.x + 0.5);
  col = decode(textureGrad(uSky, uv, duvx, duvy).rgb);
  // below the captured range: fade to the haze colour
  col = mix(col, uBelow, smoothstep(uLatBottom + 6.0, uLatBottom, lat));
  col *= uIntensity;
  // optional backdrop grade (a hazy HDRI made bluer, a cavern's sky made night-dark), haze below included
  col *= uTint;
  // analytic sun disk + glow (the HDRI's sun is clipped by the encoding)
  float cs = dot(d, uSunDir);
  float disk = smoothstep(0.99996, 0.99999, cs);
  col += uSunColor * (disk * uSunDisk + pow(max(cs, 0.0), 900.0) * 6.0 + pow(max(cs, 0.0), 60.0) * 0.35);
  // night: a star field (twinkling, fading toward the horizon)
  if (uNight > 0.0) {
    vec3 sp = d * 380.0;
    vec3 cell = floor(sp);
    float h = sk_hash(cell);
    vec3 off = vec3(sk_hash(cell + 1.3), sk_hash(cell + 2.7), sk_hash(cell + 5.1)) - 0.5;
    float dist = length(fract(sp) - 0.5 - off * 0.6);
    float star = step(0.985, h) * smoothstep(0.16, 0.0, dist) * (0.4 + 0.6 * sk_hash(cell + 9.9));
    star *= 0.75 + 0.25 * sin(uTime * (1.0 + h * 4.0) + h * 60.0);
    float milky = pow(max(0.0, 1.0 - abs(dot(d, normalize(vec3(0.4, 0.55, -0.73))))), 6.0) * 0.06;
    col += (vec3(star) * vec3(0.9, 0.95, 1.1) * 2.2 + vec3(0.55, 0.6, 0.9) * milky) * uNight * smoothstep(0.02, 0.25, d.y);
  }
  // aurora: slow green-violet curtains high in the sky
  if (uAurora > 0.0 && d.y > 0.05) {
    float a = atan(d.z, d.x);
    float centre = 0.34 + 0.07 * sin(a * 2.0 + uTime * 0.05) + 0.03 * sin(a * 5.3 - uTime * 0.08);
    float band = exp(-pow(d.y - centre, 2.0) / 0.006);
    float rays = 0.45 + 0.55 * pow(0.5 + 0.5 * sin(a * 46.0 + sin(a * 9.0 + uTime * 0.2) * 3.0 + uTime * 0.15), 3.0);
    float top = smoothstep(centre - 0.02, centre + 0.09, d.y);
    vec3 ac = mix(vec3(0.15, 1.0, 0.55), vec3(0.65, 0.3, 1.0), top);
    col += ac * band * rays * uAurora * (0.6 + 0.4 * sin(a * 1.3 + uTime * 0.03));
  }
  // planet limb: the curved edge of the world below, with a thin airglow and a warm rim near the sun
  if (uLimb > 0.0) {
    // centre tilted ~6° so the limb rides 0–6° above the horizon and visibly curves
    vec3 pc = normalize(vec3(0.1, -1.0, 0.04));
    float x = acos(clamp(dot(d, pc), -1.0, 1.0)) - 1.62;
    float vis = smoothstep(-0.04, 0.0, d.y) * uLimb;
    // a soft luminous arc (no hard planet edge: the cloud sea already hides the world below)
    col += vec3(0.30, 0.52, 1.1) * exp(-abs(x) / 0.018) * 0.45 * vis;
    col += vec3(1.0, 0.5, 0.22) * exp(-abs(x) / 0.008) * pow(max(dot(d, uSunDir), 0.0), 2.0) * 1.2 * vis;
  }
  // volumetric cloud sea
  if (uCloudsOn > 0.5) {
    vec4 cl = texture2D(uClouds, vUv);
    col = col * cl.a + cl.rgb;
  }
  gl_FragColor = vec4(col, 1.0);
}`;

export interface SkyParams {
  night?: number;
  aurora?: number;
  limb?: number;
  tint?: THREE.Color;
  sky: THREE.Texture;
  hdriRot: number;
  skyK: number;
  skyScale: number;
  latTop: number;
  latBottom: number;
  intensity: number;
  sunDir: THREE.Vector3;
  sunColor: THREE.Color;
  haze: THREE.Color;
  below: THREE.Color;
  cloudTop: number;
  cloudThickness: number;
  coverage: number;
  density: number;
  cloudColor: THREE.Color;
  ambient: THREE.Color;
}

export class Sky {
  readonly mesh: THREE.Mesh;
  private cloudScene = new THREE.Scene();
  private cloudCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private cloudMat: THREE.ShaderMaterial;
  readonly skyMat: THREE.ShaderMaterial;
  private rt: THREE.WebGLRenderTarget;
  private invVP = new THREE.Matrix4();
  cloudScale = 0.25;
  cloudSteps = 40;
  cloudsEnabled = true;

  constructor(p: SkyParams) {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
    this.rt = new THREE.WebGLRenderTarget(16, 16, { type: THREE.HalfFloatType, depthBuffer: false });
    const common = {
      uInvViewProj: { value: this.invVP },
      uCamPos: { value: new THREE.Vector3() },
      uSunDir: { value: p.sunDir.clone() },
      uSunColor: { value: p.sunColor.clone() },
      uHaze: { value: p.haze.clone() },
      uTime: { value: 0 },
    };
    this.cloudMat = new THREE.ShaderMaterial({
      vertexShader: FULLSCREEN_VERT,
      fragmentShader: CLOUD_FRAG,
      uniforms: {
        ...common,
        uNoise: { value: cloudNoiseTexture() },
        uTop: { value: p.cloudTop },
        uBottom: { value: p.cloudTop - p.cloudThickness },
        uCoverage: { value: p.coverage },
        uDensity: { value: p.density },
        uCloudColor: { value: p.cloudColor.clone() },
        uAmbient: { value: p.ambient.clone() },
        uSteps: { value: this.cloudSteps },
        uFar: { value: 9000 },
      },
      depthTest: false,
      depthWrite: false,
    });
    const quad = new THREE.Mesh(geo, this.cloudMat);
    quad.frustumCulled = false;
    this.cloudScene.add(quad);
    this.skyMat = new THREE.ShaderMaterial({
      vertexShader: FULLSCREEN_VERT,
      fragmentShader: SKY_FRAG,
      uniforms: {
        ...common,
        uSky: { value: p.sky },
        uClouds: { value: this.rt.texture },
        uHdriRot: { value: p.hdriRot },
        uSkyK: { value: p.skyK },
        uSkyScale: { value: p.skyScale },
        uLatTop: { value: p.latTop },
        uLatBottom: { value: p.latBottom },
        uIntensity: { value: p.intensity },
        uSunDisk: { value: 400 },
        uBelow: { value: p.below.clone() },
        uCloudsOn: { value: 1 },
        uNight: { value: p.night ?? 0 },
        uAurora: { value: p.aurora ?? 0 },
        uLimb: { value: p.limb ?? 0 },
        uTint: { value: p.tint?.clone() ?? new THREE.Color(1, 1, 1) },
      },
      depthTest: false,
      depthWrite: false,
    });
    this.mesh = new THREE.Mesh(geo, this.skyMat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = -1000;
    this.mesh.name = 'sky';
  }

  /** Render the cloud layer for this camera; call once per frame before the main render. */
  update(renderer: THREE.WebGLRenderer, camera: THREE.PerspectiveCamera, time: number, width: number, height: number): void {
    camera.updateMatrixWorld();
    this.invVP.multiplyMatrices(camera.matrixWorld, camera.projectionMatrixInverse);
    const u = this.cloudMat.uniforms;
    u.uCamPos.value.copy(camera.position);
    u.uTime.value = time;
    this.skyMat.uniforms.uCamPos.value.copy(camera.position);
    this.skyMat.uniforms.uTime.value = time;
    u.uSteps.value = this.cloudSteps;
    this.skyMat.uniforms.uCloudsOn.value = this.cloudsEnabled ? 1 : 0;
    if (!this.cloudsEnabled) return;
    const w = Math.max(16, Math.round(width * this.cloudScale)), h = Math.max(16, Math.round(height * this.cloudScale));
    if (this.rt.width !== w || this.rt.height !== h) this.rt.setSize(w, h);
    const prev = renderer.getRenderTarget();
    renderer.setRenderTarget(this.rt);
    renderer.render(this.cloudScene, this.cloudCam);
    renderer.setRenderTarget(prev);
  }

  /**
   * Render the sky (HDRI + cloud sea, without the sun disk) into a cube map seen from `pos`, for
   * image-based lighting that matches what the player sees (bright cloud sea below, not the HDRI's
   * ground).
   */
  captureCube(renderer: THREE.WebGLRenderer, pos: THREE.Vector3, size = 256): THREE.WebGLCubeRenderTarget {
    const rt = new THREE.WebGLCubeRenderTarget(size, { type: THREE.HalfFloatType });
    const cc = new THREE.CubeCamera(1, 10, rt);
    // faces are rendered one by one below, so orient the face cameras (CubeCamera.update would)
    cc.coordinateSystem = renderer.coordinateSystem;
    cc.updateCoordinateSystem();
    cc.position.copy(pos);
    cc.updateMatrixWorld(true);
    const scene = new THREE.Scene();
    const mesh = new THREE.Mesh(this.mesh.geometry, this.skyMat);
    mesh.frustumCulled = false;
    scene.add(mesh);
    const disk = this.skyMat.uniforms.uSunDisk.value;
    this.skyMat.uniforms.uSunDisk.value = 0;
    // the sky grade is a backdrop look only: the light the sky gives keeps the HDRI's own level
    const tint = (this.skyMat.uniforms.uTint.value as THREE.Color).clone();
    (this.skyMat.uniforms.uTint.value as THREE.Color).setRGB(1, 1, 1);
    const prevScale = this.cloudScale;
    this.cloudScale = 1;
    const prevRT = renderer.getRenderTarget();
    const cams = cc.children as THREE.PerspectiveCamera[];
    for (let i = 0; i < 6; i++) {
      const cam = cams[i];
      cam.updateMatrixWorld(true);
      this.update(renderer, cam, 0, size, size);
      renderer.setRenderTarget(rt, i);
      renderer.render(scene, cam);
    }
    renderer.setRenderTarget(prevRT);
    this.cloudScale = prevScale;
    this.skyMat.uniforms.uSunDisk.value = disk;
    (this.skyMat.uniforms.uTint.value as THREE.Color).copy(tint);
    return rt;
  }

  dispose(): void {
    this.rt.dispose();
    // the HDRI backdrop is freed with the level's assets, but a frame drawn in between re-uploads it
    (this.skyMat.uniforms.uSky.value as THREE.Texture).dispose();
    (this.cloudMat.uniforms.uNoise.value as THREE.Texture | null)?.dispose();
    this.cloudScene.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) m.geometry.dispose(); });
    this.cloudMat.dispose();
    this.skyMat.dispose();
    this.mesh.geometry.dispose();
  }
}
