// GPU particles: instanced camera-facing quads whose motion is evaluated analytically in the vertex
// shader (position from spawn state, velocity, gravity and drag), so the CPU only writes newly
// spawned particles into a preallocated ring buffer. Nothing is allocated per frame.
//
// Two pools: "glow" (additive: sparks, glints, motes, magic) and "soft" (alpha: dust, smoke,
// confetti), the latter lit by the sun and ambient colour so it sits in the scene's light.

import * as THREE from 'three';

const VERT = /* glsl */ `
attribute vec3 aPos;      // spawn position
attribute vec3 aVel;      // initial velocity
attribute vec4 aTime;     // birth, life, drag, gravity scale
attribute vec4 aSize;     // size start, size end, stretch (0 = round), spin
attribute vec4 aColor;    // rgb (linear, may be > 1 for glow), alpha
uniform float uTime;
uniform vec3 uGravity;
varying vec4 vColor;
varying vec2 vUv;
varying float vAge;
varying float vStretch;
void main() {
  float age = uTime - aTime.x;
  float life = aTime.y;
  if (age < 0.0 || age > life) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  float k = aTime.z;
  float t = age;
  // drag: v(t) = v0 e^{-kt}; x(t) = v0 (1 - e^{-kt}) / k ; gravity integrated without drag
  float dragT = k > 1e-3 ? (1.0 - exp(-k * t)) / k : t;
  vec3 g = uGravity * aTime.w;
  vec3 p = aPos + aVel * dragT + 0.5 * g * t * t;
  vec3 v = aVel * exp(-k * t) + g * t;
  float f = age / life;
  float size = mix(aSize.x, aSize.y, f);
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  vec2 corner = position.xy; // -0.5..0.5
  vUv = corner + 0.5;
  vStretch = aSize.z;
  if (aSize.z > 0.0) {
    // velocity-stretched spark: long axis along the screen-space velocity
    vec3 vv = (modelViewMatrix * vec4(v, 0.0)).xyz;
    vec2 dir = vv.xy;
    float len = length(dir);
    dir = len > 1e-4 ? dir / len : vec2(1.0, 0.0);
    vec2 perp = vec2(-dir.y, dir.x);
    float stretch = 1.0 + aSize.z * len;
    mv.xy += dir * corner.x * size * stretch + perp * corner.y * size;
  } else {
    float a = aSize.w * age + aSize.w * 3.0;
    float c = cos(a), s = sin(a);
    mv.xy += vec2(c * corner.x - s * corner.y, s * corner.x + c * corner.y) * size;
  }
  gl_Position = projectionMatrix * mv;
  // fade in fast, out smoothly
  float alpha = aColor.a * smoothstep(0.0, 0.08, f) * (1.0 - smoothstep(0.55, 1.0, f));
  vColor = vec4(aColor.rgb, alpha);
  vAge = f;
}`;

const FRAG_GLOW = /* glsl */ `
varying vec4 vColor;
varying vec2 vUv;
varying float vStretch;
void main() {
  vec2 d = vUv - 0.5;
  float r = length(d) * 2.0;
  float core = exp(-r * r * 6.0);
  float halo = exp(-r * 3.2) * 0.35;
  float a = (core + halo) * (1.0 - smoothstep(0.85, 1.0, r));
  gl_FragColor = vec4(vColor.rgb * a * vColor.a, 1.0);
  #include <colorspace_fragment>
}`;

const FRAG_SOFT = /* glsl */ `
uniform vec3 uSun;
uniform vec3 uAmbient;
varying vec4 vColor;
varying vec2 vUv;
varying float vStretch;
varying float vAge;
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
void main() {
  vec2 d = vUv - 0.5;
  float r = length(d) * 2.0;
  float a;
  if (vStretch < 0.0) {
    // confetti / chips: a flat card
    a = step(abs(d.x), 0.42) * step(abs(d.y), 0.26);
  } else {
    // soft puff with a little breakup
    float n = hash(floor(vUv * 6.0) + floor(vAge * 3.0));
    a = (1.0 - smoothstep(0.35, 1.0, r)) * (0.85 + 0.15 * n);
  }
  // lit: half-lambert-ish wrap of the sun over an ambient term
  vec3 lit = vColor.rgb * (uAmbient + uSun * 0.55);
  gl_FragColor = vec4(lit, a * vColor.a);
  if (gl_FragColor.a < 0.004) discard;
  #include <colorspace_fragment>
}`;

export interface Spawn {
  x: number; y: number; z: number;
  vx: number; vy: number; vz: number;
  life: number;
  drag?: number;
  gravity?: number;
  size0: number; size1: number;
  stretch?: number; // >0 velocity stretch, <0 = flat card (soft pool)
  spin?: number;
  r: number; g: number; b: number; a: number;
  delay?: number;
}

class Pool {
  readonly mesh: THREE.Mesh;
  private head = 0;
  private dirtyFrom = Infinity;
  private dirtyTo = -1;
  private aPos: THREE.InstancedBufferAttribute;
  private aVel: THREE.InstancedBufferAttribute;
  private aTime: THREE.InstancedBufferAttribute;
  private aSize: THREE.InstancedBufferAttribute;
  private aColor: THREE.InstancedBufferAttribute;
  readonly material: THREE.ShaderMaterial;

  constructor(readonly capacity: number, frag: string, blending: THREE.Blending, uniforms: Record<string, THREE.IUniform>) {
    const geo = new THREE.InstancedBufferGeometry();
    const quad = new THREE.PlaneGeometry(1, 1);
    geo.index = quad.index;
    geo.setAttribute('position', quad.getAttribute('position'));
    const mk = (n: number) => {
      const a = new THREE.InstancedBufferAttribute(new Float32Array(capacity * n), n);
      a.setUsage(THREE.DynamicDrawUsage);
      return a;
    };
    this.aPos = mk(3); this.aVel = mk(3); this.aTime = mk(4); this.aSize = mk(4); this.aColor = mk(4);
    // birth far in the past: everything starts dead
    for (let i = 0; i < capacity; i++) { this.aTime.array[i * 4] = -1e6; this.aTime.array[i * 4 + 1] = 1; }
    geo.setAttribute('aPos', this.aPos);
    geo.setAttribute('aVel', this.aVel);
    geo.setAttribute('aTime', this.aTime);
    geo.setAttribute('aSize', this.aSize);
    geo.setAttribute('aColor', this.aColor);
    geo.instanceCount = capacity;
    this.material = new THREE.ShaderMaterial({
      vertexShader: VERT, fragmentShader: frag, uniforms, transparent: true, depthWrite: false, blending,
    });
    this.mesh = new THREE.Mesh(geo, this.material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 10;
  }

  emit(s: Spawn, now: number): void {
    const i = this.head;
    this.head = (this.head + 1) % this.capacity;
    const p = this.aPos.array as Float32Array, v = this.aVel.array as Float32Array;
    const t = this.aTime.array as Float32Array, z = this.aSize.array as Float32Array, c = this.aColor.array as Float32Array;
    p[i * 3] = s.x; p[i * 3 + 1] = s.y; p[i * 3 + 2] = s.z;
    v[i * 3] = s.vx; v[i * 3 + 1] = s.vy; v[i * 3 + 2] = s.vz;
    t[i * 4] = now + (s.delay ?? 0); t[i * 4 + 1] = s.life; t[i * 4 + 2] = s.drag ?? 0; t[i * 4 + 3] = s.gravity ?? 0;
    z[i * 4] = s.size0; z[i * 4 + 1] = s.size1; z[i * 4 + 2] = s.stretch ?? 0; z[i * 4 + 3] = s.spin ?? 0;
    c[i * 4] = s.r; c[i * 4 + 1] = s.g; c[i * 4 + 2] = s.b; c[i * 4 + 3] = s.a;
    if (i < this.dirtyFrom) this.dirtyFrom = i;
    if (i > this.dirtyTo) this.dirtyTo = i;
  }

  flush(): void {
    if (this.dirtyTo < 0) return;
    const from = this.dirtyFrom, count = this.dirtyTo - from + 1;
    for (const [a, n] of [[this.aPos, 3], [this.aVel, 3], [this.aTime, 4], [this.aSize, 4], [this.aColor, 4]] as [THREE.InstancedBufferAttribute, number][]) {
      a.clearUpdateRanges();
      a.addUpdateRange(from * n, count * n);
      a.needsUpdate = true;
    }
    this.dirtyFrom = Infinity;
    this.dirtyTo = -1;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.material.dispose();
  }
}

export class Particles {
  readonly group = new THREE.Group();
  readonly uniforms = {
    uTime: { value: 0 },
    uGravity: { value: new THREE.Vector3(0, -20, 0) },
    uSun: { value: new THREE.Color(1, 0.9, 0.75) },
    uAmbient: { value: new THREE.Color(0.45, 0.45, 0.5) },
  };
  readonly glow: Pool;
  readonly soft: Pool;
  time = 0;

  constructor(budget: number) {
    // budget scales with quality (≈20k live on High)
    const n = Math.max(2048, Math.round(12000 * budget));
    this.glow = new Pool(n, FRAG_GLOW, THREE.AdditiveBlending, this.uniforms);
    this.soft = new Pool(Math.round(n * 0.65), FRAG_SOFT, THREE.NormalBlending, this.uniforms);
    this.group.add(this.soft.mesh, this.glow.mesh);
    this.group.name = 'particles';
  }

  setLight(sun: THREE.Color, ambient: THREE.Color): void {
    this.uniforms.uSun.value.copy(sun);
    this.uniforms.uAmbient.value.copy(ambient);
  }

  update(dt: number): void {
    this.time += dt;
    this.uniforms.uTime.value = this.time;
    this.glow.flush();
    this.soft.flush();
  }

  emitGlow(s: Spawn): void {
    this.glow.emit(s, this.time);
  }

  emitSoft(s: Spawn): void {
    this.soft.emit(s, this.time);
  }

  dispose(): void {
    this.glow.dispose();
    this.soft.dispose();
  }
}
