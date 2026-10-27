// VFX director: turns game and marble events into particle emissions and decals (rolling dust,
// landing rings and sparks, jump puffs, wall scrapes, gem bursts, checkpoint pillars, finish
// confetti, respawn materialise, boost sprays, speed trail and per-level ambient particles).

import * as THREE from 'three';
import { Particles, type Spawn } from './particles';
import type { ThemeDef } from '../level/types';

const R = Math.random;
const _c = new THREE.Color();

/** Ground colour of each surface's dust (stone dust by default, tinted by the level). */
const SURF_ICE = 1, SURF_BOUNCY = 2, SURF_BOOST = 4, SURF_GRAVITY = 5;

interface Ring { mesh: THREE.Mesh; t: number; life: number; size: number }

export class Vfx {
  readonly particles: Particles;
  readonly group = new THREE.Group();
  private s: Spawn = { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, life: 1, size0: 0.1, size1: 0.1, r: 1, g: 1, b: 1, a: 1 };
  private dustAcc = 0;
  private trailAcc = 0;
  private ambientAcc = 0;
  private portalAcc = 0;
  private rings: Ring[] = [];
  private ringIdx = 0;
  private dust = new THREE.Color('#d8c3a5');
  private ambientKind: ThemeDef['ambient'] = 'motes';
  private ambientColor = new THREE.Color('#ffe2b0');
  private tmp = new THREE.Vector3();
  private tmp2 = new THREE.Vector3();
  quality = 1;

  constructor(budget: number) {
    this.quality = budget;
    this.particles = new Particles(budget);
    this.group.add(this.particles.group);
    const ringGeo = new THREE.RingGeometry(0.82, 1, 64, 1);
    for (let i = 0; i < 6; i++) {
      const m = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({
        color: '#ffffff', transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4,
      }));
      m.visible = false;
      m.renderOrder = 9;
      this.group.add(m);
      this.rings.push({ mesh: m, t: 1, life: 0.5, size: 1 });
    }
  }

  setTheme(theme: ThemeDef, sun: THREE.Color, ambient: THREE.Color): void {
    this.particles.setLight(sun.clone().multiplyScalar(0.6), ambient);
    this.dust.set(theme.fogColor).lerp(new THREE.Color('#d8c7ad'), 0.6);
    this.ambientKind = theme.ambient;
    this.ambientColor.set(theme.accent);
  }

  private glow(): Spawn {
    const s = this.s;
    s.drag = 0; s.gravity = 0; s.stretch = 0; s.spin = 0; s.delay = 0;
    return s;
  }

  // -------------------------------------------------------------------------------------------
  // continuous

  /** Called every frame with the marble state. */
  update(dt: number, p: THREE.Vector3, v: THREE.Vector3, up: THREE.Vector3, grounded: boolean, surf: number, trailColor: THREE.Color, boosting: boolean, camPos: THREE.Vector3): void {
    const sp = v.length();
    // rolling dust: rate scales with speed
    if (grounded && sp > 3) {
      this.dustAcc += dt * Math.min(70, (sp - 3) * 5) * this.quality;
      while (this.dustAcc >= 1) {
        this.dustAcc -= 1;
        const s = this.glow();
        const cx = p.x - up.x * 0.19, cy = p.y - up.y * 0.19, cz = p.z - up.z * 0.19;
        s.x = cx + (R() - 0.5) * 0.12; s.y = cy + (R() - 0.5) * 0.04; s.z = cz + (R() - 0.5) * 0.12;
        const k = 0.12 + R() * 0.15;
        s.vx = -v.x * k + (R() - 0.5) * 0.8 + up.x * (0.3 + R() * 0.5);
        s.vy = -v.y * k + (R() - 0.5) * 0.8 + up.y * (0.3 + R() * 0.5);
        s.vz = -v.z * k + (R() - 0.5) * 0.8 + up.z * (0.3 + R() * 0.5);
        if (surf === SURF_ICE) {
          // ice crystals: tiny glints
          s.life = 0.5 + R() * 0.4; s.drag = 2.5; s.gravity = 0.3;
          s.size0 = 0.025; s.size1 = 0.01;
          s.r = 1.2; s.g = 1.5; s.b = 1.9; s.a = 0.8;
          this.particles.emitGlow(s);
        } else if (surf === SURF_BOOST || surf === SURF_GRAVITY) {
          s.life = 0.35 + R() * 0.25; s.drag = 3; s.size0 = 0.03; s.size1 = 0.005;
          if (surf === SURF_BOOST) { s.r = 3; s.g = 1.7; s.b = 0.5; } else { s.r = 0.7; s.g = 1.8; s.b = 2.6; }
          s.a = 0.8;
          this.particles.emitGlow(s);
        } else {
          s.life = 0.7 + R() * 0.7; s.drag = 2.2; s.gravity = 0.05;
          s.size0 = 0.08 + R() * 0.06; s.size1 = 0.3 + R() * 0.25; s.spin = (R() - 0.5) * 2;
          s.r = this.dust.r; s.g = this.dust.g; s.b = this.dust.b; s.a = 0.26 + Math.min(0.24, sp * 0.014);
          this.particles.emitSoft(s);
        }
      }
    } else this.dustAcc = 0;

    // speed ribbon: a dense stream of short-lived glowing motes along the path
    if (sp > 18 || boosting) {
      this.trailAcc += dt * 160 * this.quality;
      while (this.trailAcc >= 1) {
        this.trailAcc -= 1;
        const s = this.glow();
        s.x = p.x + (R() - 0.5) * 0.06; s.y = p.y + (R() - 0.5) * 0.06; s.z = p.z + (R() - 0.5) * 0.06;
        s.vx = -v.x * 0.05; s.vy = -v.y * 0.05; s.vz = -v.z * 0.05;
        s.life = 0.28; s.size0 = 0.16; s.size1 = 0.02;
        s.r = trailColor.r * 1.6; s.g = trailColor.g * 1.6; s.b = trailColor.b * 1.6; s.a = 0.5;
        this.particles.emitGlow(s);
      }
    } else this.trailAcc = 0;

    this.ambient(dt, camPos);
    this.updateRings(dt);
    this.particles.update(dt);
  }

  /** Per-level ambient particles around the camera (lit motes, petals, sand, snow, embers…). */
  private ambient(dt: number, cam: THREE.Vector3): void {
    const kind = this.ambientKind;
    const rate = (kind === 'rain' ? 1600 : kind === 'snow' ? 70 : 32) * this.quality;
    this.ambientAcc += dt * rate;
    while (this.ambientAcc >= 1) {
      this.ambientAcc -= 1;
      const s = this.glow();
      const rad = (kind === 'rain' ? 1.5 + R() * 12 : 4 + R() * 16), a = R() * Math.PI * 2;
      s.x = cam.x + Math.cos(a) * rad; s.y = cam.y + (R() - 0.35) * 8; s.z = cam.z + Math.sin(a) * rad;
      if (kind === 'meteors' && R() < 0.03) {
        // a meteor: a long bright streak high across the sky
        const m = this.glow();
        const ma = R() * Math.PI * 2, mr = 120 + R() * 200;
        m.x = cam.x + Math.cos(ma) * mr; m.y = cam.y + 70 + R() * 90; m.z = cam.z + Math.sin(ma) * mr;
        const sp = 90 + R() * 60;
        m.vx = (R() - 0.5) * sp; m.vy = -sp * (0.35 + R() * 0.25); m.vz = (R() - 0.5) * sp;
        m.life = 0.9 + R() * 0.6; m.size0 = 0.9; m.size1 = 0.2; m.stretch = 0.12;
        m.r = 2.4; m.g = 2.6; m.b = 3.2; m.a = 1;
        this.particles.emitGlow(m);
      }
      switch (kind) {
        case 'meteors':
        case 'motes':
        case 'fireflies': {
          s.vx = (R() - 0.5) * 0.25; s.vy = (R() - 0.3) * 0.15; s.vz = (R() - 0.5) * 0.25;
          s.life = 5 + R() * 5; s.size0 = 0.025 + R() * 0.03; s.size1 = s.size0;
          const k = kind === 'fireflies' ? 3 : 1.4;
          s.r = this.ambientColor.r * k; s.g = this.ambientColor.g * k; s.b = this.ambientColor.b * k * 0.8; s.a = kind === 'fireflies' ? 0.9 : 0.45;
          this.particles.emitGlow(s);
          break;
        }
        case 'embers': {
          s.vx = (R() - 0.5) * 0.6; s.vy = 0.6 + R() * 1.2; s.vz = (R() - 0.5) * 0.6;
          s.life = 3 + R() * 3; s.size0 = 0.03; s.size1 = 0.01; s.drag = 0.2;
          s.r = 3; s.g = 1.1; s.b = 0.3; s.a = 0.8;
          this.particles.emitGlow(s);
          break;
        }
        case 'rain': {
          s.y = cam.y + 6 + R() * 6;
          s.vx = 1.2; s.vy = -24 - R() * 6; s.vz = 0.6;
          s.life = 0.7; s.size0 = 0.026; s.size1 = 0.026; s.stretch = 0.055;
          s.r = 0.85; s.g = 0.9; s.b = 1.05; s.a = 0.7;
          this.particles.emitGlow(s);
          break;
        }
        default: {
          // petals / leaves / sand / snow: lit soft particles drifting down
          const petal = kind === 'petals' || kind === 'leaves';
          s.y = cam.y + 3 + R() * 6;
          s.vx = 0.6 + R() * 0.6; s.vy = kind === 'sand' ? (R() - 0.5) * 0.3 : -0.4 - R() * 0.4; s.vz = (R() - 0.5) * 0.8;
          if (kind === 'sand') { s.vx = 3 + R() * 2; }
          s.life = 6 + R() * 4; s.size0 = petal ? 0.07 : 0.03; s.size1 = s.size0; s.spin = (R() - 0.5) * 4;
          s.stretch = petal ? -1 : 0;
          if (kind === 'petals') { s.r = 1; s.g = 0.72; s.b = 0.8; } else if (kind === 'leaves') { s.r = 0.8; s.g = 0.5; s.b = 0.2; } else if (kind === 'snow') { s.r = 1; s.g = 1; s.b = 1; } else { s.r = 0.85; s.g = 0.6; s.b = 0.4; }
          s.a = 0.85;
          this.particles.emitSoft(s);
        }
      }
    }
  }

  /** Finish portal: rising swirl of light (call every frame with the portal state). */
  portal(dt: number, pos: THREE.Vector3, color: THREE.Color, power: number): void {
    this.portalAcc += dt * (12 + power * 40) * this.quality;
    while (this.portalAcc >= 1) {
      this.portalAcc -= 1;
      const s = this.glow();
      const a = R() * Math.PI * 2, r = 0.4 + R() * 1.0;
      s.x = pos.x + Math.cos(a) * r; s.y = pos.y + 0.1; s.z = pos.z + Math.sin(a) * r;
      // tangential + up: reads as a swirl
      s.vx = -Math.sin(a) * 1.4 - Math.cos(a) * 0.2; s.vy = 1.2 + R() * 2.5 * (0.5 + power); s.vz = Math.cos(a) * 1.4 - Math.sin(a) * 0.2;
      s.drag = 0.6; s.life = 1.6 + R(); s.size0 = 0.05; s.size1 = 0.015;
      s.r = color.r * 2.2; s.g = color.g * 2.2; s.b = color.b * 2.2; s.a = 0.7;
      this.particles.emitGlow(s);
    }
  }

  // -------------------------------------------------------------------------------------------
  // one-shots

  private ring(x: number, y: number, z: number, nx: number, ny: number, nz: number, size: number, color: THREE.Color, life: number): void {
    const r = this.rings[this.ringIdx];
    this.ringIdx = (this.ringIdx + 1) % this.rings.length;
    r.mesh.position.set(x + nx * 0.01, y + ny * 0.01, z + nz * 0.01);
    r.mesh.quaternion.setFromUnitVectors(this.tmp.set(0, 0, 1), this.tmp2.set(nx, ny, nz));
    (r.mesh.material as THREE.MeshBasicMaterial).color.copy(color);
    r.mesh.visible = true;
    r.t = 0; r.life = life; r.size = size;
  }

  private updateRings(dt: number): void {
    for (const r of this.rings) {
      if (!r.mesh.visible) continue;
      r.t += dt;
      const f = r.t / r.life;
      if (f >= 1) { r.mesh.visible = false; continue; }
      const e = 1 - Math.pow(1 - f, 3);
      r.mesh.scale.setScalar(0.2 + r.size * e);
      (r.mesh.material as THREE.MeshBasicMaterial).opacity = (1 - f) * (1 - f) * 0.9;
    }
  }

  private burst(x: number, y: number, z: number, n: number, speed: number, color: THREE.Color, opts: Partial<Spawn> & { up?: THREE.Vector3; cone?: number } = {}): void {
    n = Math.max(1, Math.round(n * this.quality));
    for (let i = 0; i < n; i++) {
      const s = this.glow();
      // random direction (biased to the hemisphere around `up` when given)
      let dx = R() * 2 - 1, dy = R() * 2 - 1, dz = R() * 2 - 1;
      const l = Math.hypot(dx, dy, dz) || 1;
      dx /= l; dy /= l; dz /= l;
      if (opts.up) {
        const d = dx * opts.up.x + dy * opts.up.y + dz * opts.up.z;
        if (d < 0) { dx -= 2 * d * opts.up.x; dy -= 2 * d * opts.up.y; dz -= 2 * d * opts.up.z; }
        const c = opts.cone ?? 0;
        dx += opts.up.x * c; dy += opts.up.y * c; dz += opts.up.z * c;
      }
      const sp = speed * (0.4 + R() * 0.6);
      s.x = x; s.y = y; s.z = z;
      s.vx = dx * sp; s.vy = dy * sp; s.vz = dz * sp;
      s.life = (opts.life ?? 0.6) * (0.6 + R() * 0.6);
      s.drag = opts.drag ?? 2.5; s.gravity = opts.gravity ?? 0.4;
      s.size0 = opts.size0 ?? 0.05; s.size1 = opts.size1 ?? 0.01;
      s.stretch = opts.stretch ?? 0.04;
      s.r = color.r; s.g = color.g; s.b = color.b; s.a = opts.a ?? 1;
      s.delay = opts.delay ?? 0;
      this.particles.emitGlow(s);
    }
  }

  private puff(x: number, y: number, z: number, up: THREE.Vector3, n: number, radius: number, speed: number, a: number): void {
    n = Math.max(1, Math.round(n * this.quality));
    // tangent basis
    const t1 = this.tmp.set(up.y, -up.x, 0);
    if (t1.lengthSq() < 1e-4) t1.set(1, 0, 0);
    t1.normalize();
    const t2 = this.tmp2.crossVectors(up, t1);
    for (let i = 0; i < n; i++) {
      const ang = (i / n) * Math.PI * 2 + R() * 0.4;
      const c = Math.cos(ang), sn = Math.sin(ang);
      const dx = t1.x * c + t2.x * sn, dy = t1.y * c + t2.y * sn, dz = t1.z * c + t2.z * sn;
      const s = this.glow();
      s.x = x + dx * radius; s.y = y + dy * radius; s.z = z + dz * radius;
      const sp = speed * (0.7 + R() * 0.5);
      s.vx = dx * sp + up.x * 0.3; s.vy = dy * sp + up.y * 0.3; s.vz = dz * sp + up.z * 0.3;
      s.drag = 4; s.gravity = 0; s.life = 0.6 + R() * 0.4;
      s.size0 = 0.1; s.size1 = 0.32 + R() * 0.15; s.spin = (R() - 0.5) * 2;
      s.r = this.dust.r; s.g = this.dust.g; s.b = this.dust.b; s.a = a;
      this.particles.emitSoft(s);
    }
  }

  landing(x: number, y: number, z: number, n: THREE.Vector3, impact: number, surf: number): void {
    const k = Math.min(1, (impact - 4) / 14);
    _c.setRGB(2.6, 1.9, 1.2);
    if (surf === SURF_BOUNCY) _c.setRGB(1.6, 2.4, 2.6);
    this.ring(x, y, z, n.x, n.y, n.z, 0.8 + k * 1.6, _c.clone().multiplyScalar(0.35), 0.45 + k * 0.2);
    this.burst(x, y, z, 6 + k * 22, 3 + k * 6, _c, { up: n, cone: 0.4, life: 0.45, size0: 0.035, gravity: 0.6 });
    this.puff(x, y, z, n, 6 + Math.round(k * 10), 0.15, 1.5 + k * 3, 0.22 + k * 0.15);
  }

  jump(x: number, y: number, z: number, n: THREE.Vector3): void {
    this.puff(x, y, z, n, 12, 0.12, 2.2, 0.22);
  }

  scrape(x: number, y: number, z: number, n: THREE.Vector3, v: THREE.Vector3, speed: number): void {
    _c.setRGB(3.2, 1.8, 0.7);
    const tangential = this.tmp.copy(v).addScaledVector(n, -v.dot(n)).normalize();
    this.burst(x, y, z, 4 + Math.min(14, speed), speed * 0.5, _c, { up: tangential, cone: 1.2, life: 0.35, stretch: 0.06, size0: 0.025, gravity: 0.8, drag: 1.5 });
  }

  gem(x: number, y: number, z: number, color: THREE.Color): void {
    _c.copy(color).multiplyScalar(3);
    this.ring(x, y - 0.9, z, 0, 1, 0, 1.6, _c.clone().multiplyScalar(0.25), 0.5);
    // flash
    const s = this.glow();
    s.x = x; s.y = y; s.z = z; s.vx = 0; s.vy = 0; s.vz = 0; s.life = 0.22; s.size0 = 1.6; s.size1 = 0.4;
    s.r = _c.r; s.g = _c.g; s.b = _c.b; s.a = 0.8;
    this.particles.emitGlow(s);
    // shards
    this.burst(x, y, z, 28, 7, _c, { life: 0.7, size0: 0.06, size1: 0.01, stretch: 0.05, gravity: 0.5, drag: 2 });
    // sparkles that collapse back inward (start on a shell, velocity toward the centre)
    const n = Math.round(18 * this.quality);
    for (let i = 0; i < n; i++) {
      const a = R() * Math.PI * 2, b = R() * Math.PI - Math.PI / 2, r = 1.1 + R() * 0.5;
      const dx = Math.cos(a) * Math.cos(b), dy = Math.sin(b), dz = Math.sin(a) * Math.cos(b);
      const t = this.glow();
      t.x = x + dx * r; t.y = y + dy * r; t.z = z + dz * r;
      t.vx = -dx * r * 2.2 - dz * 1.5; t.vy = -dy * r * 2.2; t.vz = -dz * r * 2.2 + dx * 1.5;
      t.life = 0.45; t.delay = 0.08 + R() * 0.12; t.size0 = 0.05; t.size1 = 0.02;
      t.r = 2.4; t.g = 2.4; t.b = 2.4; t.a = 0.9;
      this.particles.emitGlow(t);
    }
  }

  checkpoint(x: number, y: number, z: number): void {
    _c.setRGB(0.6, 2.6, 1.4);
    this.ring(x, y + 0.02, z, 0, 1, 0, 2.6, _c.clone().multiplyScalar(0.4), 0.8);
    const n = Math.round(90 * this.quality);
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      const s = this.glow();
      const r = 1.17;
      s.x = x + Math.cos(a) * r; s.y = y + 0.05; s.z = z + Math.sin(a) * r;
      s.vx = -Math.sin(a) * 0.5; s.vy = 2 + R() * 4.5; s.vz = Math.cos(a) * 0.5;
      s.drag = 0.8; s.life = 1.2 + R() * 0.6; s.size0 = 0.06; s.size1 = 0.015; s.stretch = 0.03;
      s.r = _c.r; s.g = _c.g; s.b = _c.b; s.a = 0.85;
      this.particles.emitGlow(s);
    }
    // pillar of light: tall, slow, wide glows stacked up
    for (let k = 0; k < 10; k++) {
      const s = this.glow();
      s.x = x; s.y = y + 0.5 + k * 0.8; s.z = z; s.vx = 0; s.vy = 1.5; s.vz = 0;
      s.life = 0.9; s.delay = k * 0.025; s.size0 = 1.4; s.size1 = 0.4;
      s.r = _c.r * 0.35; s.g = _c.g * 0.35; s.b = _c.b * 0.35; s.a = 0.5;
      this.particles.emitGlow(s);
    }
  }

  finish(x: number, y: number, z: number): void {
    // confetti (lit cards tumbling down) and firework bursts above the portal
    const n = Math.round(260 * this.quality);
    const cols = [[1, 0.78, 0.35], [1, 0.42, 0.3], [0.45, 0.8, 1], [0.95, 0.95, 0.95], [0.6, 1, 0.6]];
    for (let i = 0; i < n; i++) {
      const s = this.glow();
      const a = R() * Math.PI * 2, sp = 3 + R() * 7;
      s.x = x; s.y = y + 1; s.z = z;
      s.vx = Math.cos(a) * sp * 0.5; s.vy = 6 + R() * 9; s.vz = Math.sin(a) * sp * 0.5;
      s.drag = 1.6; s.gravity = 0.25; s.life = 3 + R() * 2;
      s.size0 = 0.09; s.size1 = 0.09; s.spin = (R() - 0.5) * 12; s.stretch = -1;
      const c = cols[i % cols.length];
      s.r = c[0]; s.g = c[1]; s.b = c[2]; s.a = 1;
      this.particles.emitSoft(s);
    }
    for (let k = 0; k < 5; k++) {
      const c = cols[k % cols.length];
      _c.setRGB(c[0] * 3, c[1] * 3, c[2] * 3);
      this.burst(x + (R() - 0.5) * 8, y + 7 + R() * 5, z + (R() - 0.5) * 8, 60, 9, _c, { life: 1.4, drag: 1.4, gravity: 0.25, size0: 0.08, size1: 0.02, stretch: 0.03, delay: 0.25 + k * 0.28 });
    }
  }

  respawn(x: number, y: number, z: number, color: THREE.Color): void {
    // particles converge onto the marble from a shell
    const n = Math.round(70 * this.quality);
    _c.copy(color).multiplyScalar(2.2);
    for (let i = 0; i < n; i++) {
      const a = R() * Math.PI * 2, b = (R() - 0.3) * Math.PI * 0.8, r = 1.2 + R() * 1.4;
      const dx = Math.cos(a) * Math.cos(b), dy = Math.sin(b), dz = Math.sin(a) * Math.cos(b);
      const s = this.glow();
      const life = 0.38;
      s.x = x + dx * r; s.y = y + dy * r; s.z = z + dz * r;
      s.vx = -dx * r / life; s.vy = -dy * r / life; s.vz = -dz * r / life;
      s.life = life; s.size0 = 0.07; s.size1 = 0.03; s.stretch = 0.02;
      s.r = _c.r; s.g = _c.g; s.b = _c.b; s.a = 0.9;
      this.particles.emitGlow(s);
    }
    this.ring(x, y - 0.19, z, 0, 1, 0, 1.4, _c.clone().multiplyScalar(0.3), 0.5);
  }

  boost(x: number, y: number, z: number, dir: THREE.Vector3, up: THREE.Vector3): void {
    _c.setRGB(3.2, 2, 0.6);
    this.tmp2.copy(dir).addScaledVector(up, 0.25).normalize();
    this.burst(x, y, z, 30, 12, _c, { up: this.tmp2, cone: 2.2, life: 0.5, stretch: 0.05, size0: 0.04, gravity: 0.3, drag: 2 });
  }

  power(x: number, y: number, z: number, color: THREE.Color, upward: boolean): void {
    _c.copy(color).multiplyScalar(2.6);
    if (upward) {
      for (let i = 0; i < 40 * this.quality; i++) {
        const s = this.glow();
        s.x = x + (R() - 0.5) * 0.3; s.y = y - 0.2; s.z = z + (R() - 0.5) * 0.3;
        s.vx = (R() - 0.5) * 0.6; s.vy = 6 + R() * 10; s.vz = (R() - 0.5) * 0.6;
        s.drag = 2; s.life = 0.6; s.size0 = 0.06; s.size1 = 0.02; s.stretch = 0.05;
        s.r = _c.r; s.g = _c.g; s.b = _c.b; s.a = 0.9;
        this.particles.emitGlow(s);
      }
    } else this.burst(x, y, z, 40, 6, _c, { life: 0.6, size0: 0.05 });
    this.ring(x, y - 0.19, z, 0, 1, 0, 2, _c.clone().multiplyScalar(0.3), 0.45);
  }

  /** Make every decal visible for the shader warm-up compile (call with false afterwards). */
  prewarm(on: boolean): void {
    for (const r of this.rings) { r.mesh.visible = on; (r.mesh.material as THREE.MeshBasicMaterial).opacity = 0; }
  }

  dispose(): void {
    this.particles.dispose();
    this.rings[0]?.mesh.geometry.dispose();
    for (const r of this.rings) (r.mesh.material as THREE.Material).dispose();
  }
}
