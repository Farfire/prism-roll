// Level items: faceted gems (with glow pools that light the ground), the finish portal (vortex +
// beam, dormant until all gems), checkpoints, power-ups and engraved hint plaques.

import * as THREE from 'three';
import type { LevelDef, PowerUpType, Vec3 } from '../level/types';
import { shared } from './materials';

const GEM_COLORS = ['#ff2d55', '#2ee6a6', '#3d8bff', '#ffb02e', '#c36bff', '#ff6a3d', '#4ff0ff', '#ffe14d'];

function gemGeometry(): THREE.BufferGeometry {
  // brilliant-ish cut: table, crown, girdle, pavilion
  const n = 8;
  const pts: number[][] = [];
  const ring = (r: number, y: number, off: number) => { for (let i = 0; i < n; i++) { const a = (i / n) * Math.PI * 2 + off; pts.push([Math.cos(a) * r, y, Math.sin(a) * r]); } };
  ring(0.17, 0.16, 0); // table 0..7
  ring(0.3, 0.06, Math.PI / n); // crown 8..15
  ring(0.32, 0.0, 0); // girdle 16..23
  pts.push([0, -0.34, 0]); // culet 24
  pts.push([0, 0.16, 0]); // table centre 25
  const tris: number[][] = [];
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    tris.push([25, j, i]);
    tris.push([i, j, 8 + i]);
    tris.push([j, 8 + j, 8 + i]);
    tris.push([8 + i, 8 + j, 16 + j]);
    tris.push([8 + i, 16 + j, 16 + i]);
    tris.push([16 + i, 16 + j, 24]);
  }
  const pos: number[] = [];
  for (const t of tris) for (const k of t) pos.push(...pts[k]);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals(); // flat facets (non-indexed)
  return g;
}

function glowTexture(): THREE.CanvasTexture {
  const s = 128;
  const c = document.createElement('canvas');
  c.width = c.height = s;
  const g = c.getContext('2d')!;
  const grd = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
  grd.addColorStop(0, 'rgba(255,255,255,1)');
  grd.addColorStop(0.15, 'rgba(255,255,255,0.55)');
  grd.addColorStop(0.45, 'rgba(255,255,255,0.12)');
  grd.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, s, s);
  return new THREE.CanvasTexture(c);
}

const PORTAL_VERT = /* glsl */ `
varying vec2 vUv;
varying vec3 vPos;
void main() { vUv = uv; vPos = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;

const VORTEX_FRAG = /* glsl */ `
uniform float uTime; uniform vec3 uColor; uniform float uPower;
varying vec2 vUv;
void main() {
  vec2 p = vUv * 2.0 - 1.0;
  float r = length(p);
  if (r > 1.0) discard;
  float a = atan(p.y, p.x);
  float spiral = sin(a * 3.0 + log(r + 0.02) * 6.0 - uTime * 3.0);
  float s = smoothstep(0.2, 1.0, spiral) * (1.0 - r);
  float core = exp(-r * 4.0);
  float rim = smoothstep(0.75, 0.98, r) * (1.0 - smoothstep(0.98, 1.0, r));
  vec3 col = uColor * (s * 1.4 + core * 2.0 + rim * 2.5) * uPower;
  gl_FragColor = vec4(col, 1.0);
}`;

const BEAM_FRAG = /* glsl */ `
uniform float uTime; uniform vec3 uColor; uniform float uPower;
varying vec2 vUv;
void main() {
  float h = vUv.y;
  float edge = pow(sin(vUv.x * 3.14159), 2.0);
  float streak = 0.6 + 0.4 * sin(vUv.x * 40.0 + uTime * 2.0 + h * 8.0) * sin(vUv.x * 17.0 - uTime * 1.3);
  float fade = pow(1.0 - h, 1.6) * smoothstep(0.0, 0.03, h);
  vec3 col = uColor * edge * streak * fade * uPower;
  gl_FragColor = vec4(col, 1.0);
}`;

export interface ItemView {
  group: THREE.Group;
}

export class Items {
  readonly group = new THREE.Group();
  gems: THREE.Group[] = [];
  gemPools: THREE.Mesh[] = [];
  finish = new THREE.Group();
  checkpoints: { group: THREE.Group; ring: THREE.Mesh; crystal: THREE.Mesh; active: boolean }[] = [];
  powerups: { group: THREE.Group; type: PowerUpType }[] = [];
  private vortexMat: THREE.ShaderMaterial;
  private beamMat: THREE.ShaderMaterial;
  private glow = glowTexture();
  private disposables: { dispose(): void }[] = [];
  private gemGeo = gemGeometry();
  private finishUnlocked = false;
  private cpGrooves: THREE.MeshBasicMaterial[] = [];
  private unlockT = 0;
  readonly finishPos = new THREE.Vector3();

  constructor(def: LevelDef, brass: THREE.Material, stone: THREE.Material) {
    this.group.name = 'items';
    this.disposables.push(this.glow, this.gemGeo);
    // Gems
    def.gems.forEach((p, i) => {
      const col = new THREE.Color(GEM_COLORS[i % GEM_COLORS.length]);
      const g = new THREE.Group();
      g.position.set(...p);
      const mat = new THREE.MeshPhysicalMaterial({
        color: col.clone().lerp(new THREE.Color('#ffffff'), 0.25), metalness: 0, roughness: 0.05, transmission: 0.6, thickness: 0.4, ior: 2.0,
        dispersion: 3, emissive: col, emissiveIntensity: 2.6, clearcoat: 1, specularIntensity: 1,
      });
      const mesh = new THREE.Mesh(this.gemGeo, mat);
      mesh.scale.setScalar(1.5);
      mesh.castShadow = true;
      g.add(mesh);
      const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.glow, color: col.clone().multiplyScalar(1.1), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
      halo.scale.setScalar(1.5);
      halo.name = 'halo';
      g.add(halo);
      this.disposables.push(mat, halo.material);
      this.gems.push(g);
      this.group.add(g);
      // glow pool on the ground below (coloured light cast on nearby surfaces)
      const pool = new THREE.Mesh(
        new THREE.PlaneGeometry(3.2, 3.2),
        new THREE.MeshBasicMaterial({ map: this.glow, color: col.clone().multiplyScalar(0.8), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, polygonOffset: true, polygonOffsetFactor: -2 }),
      );
      pool.rotation.x = -Math.PI / 2;
      pool.position.set(p[0], p[1] - 0.95, p[2]);
      this.gemPools.push(pool);
      this.group.add(pool);
      this.disposables.push(pool.geometry, pool.material as THREE.Material);
    });

    // Finish portal: brass ring pad + vortex + beam
    this.finishPos.set(...def.finish.pos);
    this.finish.position.copy(this.finishPos);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(1.45, 0.11, 16, 96), brass);
    ring.rotation.x = Math.PI / 2;
    ring.position.y = 0.03;
    ring.castShadow = true;
    ring.receiveShadow = true;
    this.finish.add(ring);
    const ring2 = new THREE.Mesh(new THREE.TorusGeometry(1.75, 0.05, 12, 96), brass);
    ring2.rotation.x = Math.PI / 2;
    ring2.position.y = 0.02;
    this.finish.add(ring2);
    this.vortexMat = new THREE.ShaderMaterial({
      vertexShader: PORTAL_VERT, fragmentShader: VORTEX_FRAG, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false,
      uniforms: { uTime: shared.uTime, uColor: { value: new THREE.Color('#6f8fb8') }, uPower: { value: 0.5 } },
    });
    const vortex = new THREE.Mesh(new THREE.CircleGeometry(1.4, 64), this.vortexMat);
    vortex.rotation.x = -Math.PI / 2;
    vortex.position.y = 0.06;
    this.finish.add(vortex);
    this.beamMat = new THREE.ShaderMaterial({
      vertexShader: PORTAL_VERT, fragmentShader: BEAM_FRAG, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
      uniforms: { uTime: shared.uTime, uColor: { value: new THREE.Color('#6f8fb8') }, uPower: { value: 0.6 } },
    });
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 1.35, 140, 48, 1, true), this.beamMat);
    beam.geometry.translate(0, 70, 0);
    this.finish.add(beam);
    // four small brass obelisks around the portal
    for (let k = 0; k < 4; k++) {
      const a = (k / 4) * Math.PI * 2 + Math.PI / 4;
      const ob = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.16, 1.4, 4), stone);
      ob.position.set(Math.cos(a) * 2.2, 0.7, Math.sin(a) * 2.2);
      ob.rotation.y = a;
      ob.castShadow = true;
      this.finish.add(ob);
      const cap = new THREE.Mesh(new THREE.OctahedronGeometry(0.13), brass);
      cap.position.set(Math.cos(a) * 2.2, 1.5, Math.sin(a) * 2.2);
      this.finish.add(cap);
      this.disposables.push(ob.geometry, cap.geometry);
    }
    this.group.add(this.finish);
    this.disposables.push(ring.geometry, ring2.geometry, vortex.geometry, beam.geometry, this.vortexMat, this.beamMat);

    // Checkpoints
    const cpGrooves: THREE.MeshBasicMaterial[] = this.cpGrooves;
    for (const c of def.checkpoints ?? []) {
      const g = new THREE.Group();
      g.position.set(...c.pos);
      // inlaid brass ring (flat, slightly proud of the floor) with a glowing groove
      const r = new THREE.Mesh(new THREE.RingGeometry(1.02, 1.32, 96, 1), brass);
      r.rotation.x = -Math.PI / 2;
      r.position.y = 0.012;
      r.receiveShadow = true;
      g.add(r);
      const grooveMat = new THREE.MeshBasicMaterial({ color: new THREE.Color('#5aa0ff').multiplyScalar(2.2), polygonOffset: true, polygonOffsetFactor: -3 });
      const groove = new THREE.Mesh(new THREE.RingGeometry(1.15, 1.19, 96, 1), grooveMat);
      groove.rotation.x = -Math.PI / 2;
      groove.position.y = 0.016;
      g.add(groove);
      this.disposables.push(groove.geometry, grooveMat);
      cpGrooves.push(grooveMat);
      const crystalMat = new THREE.MeshStandardMaterial({ color: '#9cc8ff', emissive: new THREE.Color('#5aa0ff'), emissiveIntensity: 1.2, roughness: 0.15, metalness: 0.1 });
      const crystal = new THREE.Mesh(new THREE.OctahedronGeometry(0.22), crystalMat);
      crystal.scale.y = 1.8;
      crystal.position.y = 1.6;
      g.add(crystal);
      const ringMat = new THREE.MeshBasicMaterial({ map: this.glow, color: new THREE.Color('#5aa0ff').multiplyScalar(0.8), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, polygonOffset: true, polygonOffsetFactor: -2 });
      const glowDisc = new THREE.Mesh(new THREE.PlaneGeometry(3, 3), ringMat);
      glowDisc.rotation.x = -Math.PI / 2;
      glowDisc.position.y = 0.02;
      g.add(glowDisc);
      this.checkpoints.push({ group: g, ring: glowDisc, crystal, active: false });
      this.group.add(g);
      this.disposables.push(r.geometry, crystal.geometry, crystalMat, glowDisc.geometry, ringMat);
    }

    // Power-ups
    for (const pu of def.powerups ?? []) {
      const g = new THREE.Group();
      g.position.set(...pu.pos);
      const icon = powerupMesh(pu.type);
      icon.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) this.disposables.push(m.geometry, m.material as THREE.Material); });
      g.add(icon);
      const col = POWERUP_COLORS[pu.type];
      const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.glow, color: new THREE.Color(col).multiplyScalar(1.6), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
      halo.scale.setScalar(1.8);
      g.add(halo);
      this.disposables.push(halo.material);
      this.powerups.push({ group: g, type: pu.type });
      this.group.add(g);
    }
  }

  update(time: number, dt: number, gemsTaken: boolean[], powerupsTaken: boolean[], allGems: boolean, checkpointIdx: number, camPos: THREE.Vector3): void {
    for (let i = 0; i < this.gems.length; i++) {
      const g = this.gems[i];
      const vis = !gemsTaken[i];
      g.visible = vis;
      this.gemPools[i].visible = vis;
      if (!vis) continue;
      const mesh = g.children[0];
      mesh.rotation.y = time * 1.4 + i;
      mesh.position.y = Math.sin(time * 2 + i * 1.7) * 0.08;
      // keep the halo readable from far away
      const halo = g.children[1] as THREE.Sprite;
      const d = camPos.distanceTo(g.position);
      halo.scale.setScalar(2.0 + Math.max(0, d - 12) * 0.06);
      (halo.material as THREE.SpriteMaterial).opacity = 0.85 + Math.sin(time * 3 + i) * 0.15;
    }
    for (let i = 0; i < this.powerups.length; i++) {
      const p = this.powerups[i];
      p.group.visible = !powerupsTaken[i];
      p.group.children[0].rotation.y = time * 1.8;
      p.group.children[0].position.y = Math.sin(time * 2.4 + i) * 0.1;
    }
    if (allGems && !this.finishUnlocked) { this.finishUnlocked = true; this.unlockT = 0; }
    if (!allGems && this.finishUnlocked) this.finishUnlocked = false;
    this.unlockT += dt;
    const target = this.finishUnlocked ? 1 : 0;
    const k = this.finishUnlocked ? Math.min(1, this.unlockT / 1.2) : 0;
    const c = _c.copy(PORTAL_DORMANT).lerp(PORTAL_LIVE, k);
    this.vortexMat.uniforms.uColor.value.copy(c);
    this.beamMat.uniforms.uColor.value.copy(c);
    this.vortexMat.uniforms.uPower.value = 0.5 + 1.6 * k * target + (this.finishUnlocked ? Math.max(0, 1 - this.unlockT) * 3 : 0);
    this.beamMat.uniforms.uPower.value = 0.55 + 1.2 * k * target;
    this.checkpoints.forEach((cp, i) => {
      const act = i <= checkpointIdx;
      cp.crystal.rotation.y = time * (act ? 2.2 : 0.8);
      cp.crystal.position.y = 1.6 + Math.sin(time * 1.6 + i) * 0.08;
      const m = cp.crystal.material as THREE.MeshStandardMaterial;
      const want = act ? CP_ON : CP_OFF;
      const kk = Math.min(1, dt * 4);
      m.emissive.lerp(want, kk);
      _c.copy(want).multiplyScalar(act ? 1.1 : 0.7);
      (cp.ring.material as THREE.MeshBasicMaterial).color.lerp(_c, kk);
      _c.copy(want).multiplyScalar(2.2);
      this.cpGrooves[i]?.color.lerp(_c, kk);
    });
  }

  dispose(): void {
    for (const d of this.disposables) d.dispose();
    this.group.clear();
  }
}

const CP_ON = new THREE.Color('#7dffb0'), CP_OFF = new THREE.Color('#5aa0ff');
const _c = new THREE.Color();
const PORTAL_DORMANT = new THREE.Color('#6f8fb8'), PORTAL_LIVE = new THREE.Color('#ffd27a');

export const POWERUP_COLORS: Record<PowerUpType, string> = {
  superJump: '#7dff8a',
  superSpeed: '#ff9a3d',
  featherFall: '#bfe6ff',
  timeFreeze: '#b98cff',
};

function powerupMesh(type: PowerUpType): THREE.Object3D {
  const col = new THREE.Color(POWERUP_COLORS[type]);
  const mat = new THREE.MeshPhysicalMaterial({ color: col, emissive: col, emissiveIntensity: 0.8, metalness: 0.3, roughness: 0.25, clearcoat: 1 });
  const g = new THREE.Group();
  if (type === 'superJump') {
    const pts: THREE.Vector3[] = [];
    for (let i = 0; i <= 120; i++) { const t = i / 120; pts.push(new THREE.Vector3(Math.cos(t * Math.PI * 10) * 0.22, t * 0.6 - 0.3, Math.sin(t * Math.PI * 10) * 0.22)); }
    g.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 200, 0.035, 8), mat));
  } else if (type === 'superSpeed') {
    const shape = new THREE.Shape();
    shape.moveTo(-0.3, 0.25); shape.lineTo(0.0, 0.0); shape.lineTo(-0.3, -0.25); shape.lineTo(-0.18, -0.25); shape.lineTo(0.12, 0.0); shape.lineTo(-0.18, 0.25);
    const geo = new THREE.ExtrudeGeometry(shape, { depth: 0.08, bevelEnabled: true, bevelSize: 0.02, bevelThickness: 0.02, bevelSegments: 2 });
    geo.center();
    const a = new THREE.Mesh(geo, mat); a.position.x = -0.1;
    const b = new THREE.Mesh(geo, mat); b.position.x = 0.15;
    g.add(a, b);
  } else if (type === 'featherFall') {
    const shape = new THREE.Shape();
    shape.moveTo(0, -0.4);
    shape.bezierCurveTo(0.22, -0.15, 0.2, 0.25, 0, 0.42);
    shape.bezierCurveTo(-0.2, 0.25, -0.22, -0.15, 0, -0.4);
    const geo = new THREE.ExtrudeGeometry(shape, { depth: 0.02, bevelEnabled: true, bevelSize: 0.015, bevelThickness: 0.01, bevelSegments: 2 });
    geo.center();
    const f = new THREE.Mesh(geo, mat);
    f.rotation.z = 0.4;
    g.add(f);
  } else {
    const prof = [[0.02, -0.32], [0.2, -0.3], [0.2, -0.26], [0.16, -0.18], [0.04, 0], [0.16, 0.18], [0.2, 0.26], [0.2, 0.3], [0.02, 0.32]].map(([x, y]) => new THREE.Vector2(x, y));
    g.add(new THREE.Mesh(new THREE.LatheGeometry(prof, 32), mat));
  }
  g.traverse((o) => { if ((o as THREE.Mesh).isMesh) (o as THREE.Mesh).castShadow = true; });
  return g;
}

/** Engraved hint plaque (tutorial signs). */
export function makePlaque(title: string, text: string, frame: THREE.Material): THREE.Group {
  const W = 1024, H = 512;
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const g = c.getContext('2d')!;
  const grd = g.createLinearGradient(0, 0, 0, H);
  grd.addColorStop(0, '#3a332d'); grd.addColorStop(1, '#241f1b');
  g.fillStyle = grd;
  g.fillRect(0, 0, W, H);
  // subtle veins
  g.strokeStyle = 'rgba(255,240,220,0.06)';
  for (let i = 0; i < 9; i++) { g.lineWidth = 1 + i % 3; g.beginPath(); g.moveTo(0, i * 60 + 10); g.bezierCurveTo(300, i * 55 + 80, 700, i * 70 - 40, W, i * 62 + 30); g.stroke(); }
  g.strokeStyle = 'rgba(214,170,96,0.95)';
  g.lineWidth = 6;
  g.strokeRect(28, 28, W - 56, H - 56);
  g.textAlign = 'center';
  // engraved look: dark text with a light offset highlight
  const engrave = (s: string, y: number, font: string, color: string) => {
    g.font = font;
    g.fillStyle = 'rgba(0,0,0,0.6)';
    g.fillText(s, W / 2 + 3, y + 3);
    g.fillStyle = color;
    g.fillText(s, W / 2, y);
  };
  engrave(title.toUpperCase(), 180, '700 104px Cinzel, serif', '#f0c97e');
  const words = text.split(' ');
  let line = '', y = 300;
  g.font = '500 58px Inter, sans-serif';
  for (const w of words) {
    const test = line ? line + ' ' + w : w;
    if (g.measureText(test).width > W - 140) { engrave(line, y, '500 58px Inter, sans-serif', '#e9dccb'); line = w; y += 74; }
    else line = test;
  }
  if (line) engrave(line, y, '500 58px Inter, sans-serif', '#e9dccb');
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  const grp = new THREE.Group();
  const face = new THREE.Mesh(new THREE.PlaneGeometry(2.0, 1.0), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.72, metalness: 0, emissive: new THREE.Color('#ffffff'), emissiveMap: tex, emissiveIntensity: 0.22 }));
  face.position.z = 0.051;
  const slab = new THREE.Mesh(new THREE.BoxGeometry(2.12, 1.12, 0.1), frame);
  face.receiveShadow = true;
  slab.castShadow = true;
  grp.add(slab, face);
  const post = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.07, 0.9, 12), frame);
  post.position.set(0, -0.9, -0.05);
  post.castShadow = true;
  grp.add(post);
  return grp;
}

export function gemColor(i: number): string {
  return GEM_COLORS[i % GEM_COLORS.length];
}

export type { Vec3 };
