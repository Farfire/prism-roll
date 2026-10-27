// The hero marble: transmissive glass shell with dispersion + clearcoat, opaque inner vanes /
// bubbles that refract through the shell (and visibly show rolling), a real-time cube-camera
// reflection, a contact shadow that is always visible and a soft fake caustic.

import * as THREE from 'three';
import { PHYS } from '../physics/constants';

export type SkinId = 'steel' | 'catseye' | 'crystal' | 'chrome' | 'obsidian' | 'opal' | 'molten' | 'diamond';

export interface SkinDef {
  id: SkinId;
  name: string;
  /** Medal requirement text / unlock key. */
  unlock: string;
  color: string; // trail / particle colour
}

export const SKINS: SkinDef[] = [
  { id: 'steel', name: 'Wet Steel', unlock: 'default', color: '#cfd8e4' },
  { id: 'catseye', name: "Cat's-Eye Glass", unlock: 'default', color: '#ffb14a' },
  { id: 'crystal', name: 'Clear Crystal', unlock: 'gold:2', color: '#bfe8ff' },
  { id: 'chrome', name: 'Polished Chrome', unlock: 'gold:4', color: '#e8eef5' },
  { id: 'obsidian', name: 'Obsidian & Gold', unlock: 'gold:6', color: '#ffcf6a' },
  { id: 'opal', name: 'Opal', unlock: 'gold:8', color: '#9ff3e0' },
  { id: 'molten', name: 'Molten Core', unlock: 'diamond:4', color: '#ff6a1e' },
  { id: 'diamond', name: 'Diamond', unlock: 'diamond:8', color: '#ffffff' },
];

function radialTexture(inner: string, outer: string, size = 128, power = 1.6): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d')!;
  const grd = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  for (let i = 0; i <= 10; i++) {
    const t = i / 10;
    const a = Math.pow(1 - t, power);
    grd.addColorStop(t, i === 10 ? outer : inner.replace('A', a.toFixed(3)));
  }
  g.fillStyle = grd;
  g.fillRect(0, 0, size, size);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Procedural obsidian/molten veins texture. */
function veinTexture(): THREE.CanvasTexture {
  const s = 512;
  const c = document.createElement('canvas');
  c.width = c.height = s;
  const g = c.getContext('2d')!;
  g.fillStyle = '#000';
  g.fillRect(0, 0, s, s);
  g.strokeStyle = '#fff';
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let k = 0; k < 26; k++) {
    let x = rnd() * s, y = rnd() * s;
    g.lineWidth = 0.6 + rnd() * 2.2;
    g.beginPath();
    g.moveTo(x, y);
    for (let i = 0; i < 18; i++) {
      x += (rnd() - 0.5) * 60;
      y += (rnd() - 0.3) * 40;
      g.lineTo(x, y);
    }
    g.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

/**
 * Wet machined steel: colour map with lathe lines and one faint machined band (so rolling reads on a mirror ball) and a
 * clearcoat normal map of beaded water droplets. Equirectangular, matching SphereGeometry UVs.
 */
function steelTextures(): { map: THREE.CanvasTexture; rough: THREE.CanvasTexture; drops: THREE.CanvasTexture } {
  const W = 512, H = 256;
  const mk = () => { const c = document.createElement('canvas'); c.width = W; c.height = H; return c; };
  // colour + roughness: two latitude grooves and a meridian ring, faint lathe lines
  const cm = mk(), gm = cm.getContext('2d')!;
  const cr = mk(), gr = cr.getContext('2d')!;
  gm.fillStyle = '#ffffff'; gm.fillRect(0, 0, W, H);
  gr.fillStyle = 'rgb(70,70,70)'; gr.fillRect(0, 0, W, H);
  let seed = 11;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let y = 0; y < H; y += 2) {
    const v = 236 + Math.floor(rnd() * 19);
    gm.fillStyle = `rgb(${v},${v},${v})`; gm.fillRect(0, y, W, 1);
    const rv = 55 + Math.floor(rnd() * 40);
    gr.fillStyle = `rgb(${rv},${rv},${rv})`; gr.fillRect(0, y, W, 1);
  }
  const groove = (g: CanvasRenderingContext2D, col: string, horiz: boolean, at: number, w: number) => {
    g.fillStyle = col;
    if (horiz) g.fillRect(0, at - w / 2, W, w); else { g.fillRect(at - w / 2, 0, w, H); g.fillRect(at + W / 2 - w / 2, 0, w, H); }
  };
  // one faint machined line (not a dark seam): enough to read the roll without a beach-ball look
  groove(gm, '#b9bec6', true, H * 0.5, 2); groove(gr, 'rgb(120,120,120)', true, H * 0.5, 2);
  // droplets: hemispherical bumps encoded as a tangent-space normal map
  const cd = mk(), gd = cd.getContext('2d')!;
  const img = gd.createImageData(W, H);
  for (let i = 0; i < img.data.length; i += 4) { img.data[i] = 128; img.data[i + 1] = 128; img.data[i + 2] = 255; img.data[i + 3] = 255; }
  for (let k = 0; k < 240; k++) {
    const cx = rnd() * W, cy = 18 + rnd() * (H - 36), rad = 1.5 + Math.pow(rnd(), 2.2) * 7;
    const rx = rad / Math.max(0.35, Math.sin((cy / H) * Math.PI)); // undo equirect squash
    for (let y = Math.floor(cy - rad); y <= cy + rad; y++) for (let x = Math.floor(cx - rx); x <= cx + rx; x++) {
      const dx = (x - cx) / rx, dy = (y - cy) / rad, d2 = dx * dx + dy * dy;
      if (d2 >= 1) continue;
      const nz = Math.sqrt(1 - d2) + 0.35;
      const l = Math.hypot(dx, dy, nz);
      const o = ((y + H) % H * W + ((x + W) % W)) * 4;
      img.data[o] = (dx / l * 0.5 + 0.5) * 255; img.data[o + 1] = (-dy / l * 0.5 + 0.5) * 255; img.data[o + 2] = (nz / l * 0.5 + 0.5) * 255;
    }
  }
  gd.putImageData(img, 0, 0);
  const tex = (c: HTMLCanvasElement, srgb: boolean) => {
    const t = new THREE.CanvasTexture(c);
    t.wrapS = THREE.RepeatWrapping;
    t.anisotropy = 8;
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    return t;
  };
  return { map: tex(cm, true), rough: tex(cr, false), drops: tex(cd, false) };
}

export class MarbleView {
  readonly group = new THREE.Group(); // positioned at marble centre (no rotation)
  readonly spin = new THREE.Group(); // rotates with the marble
  shell!: THREE.Mesh;
  private inner = new THREE.Group();
  readonly cubeRT: THREE.WebGLCubeRenderTarget;
  readonly cubeCam: THREE.CubeCamera;
  readonly shadow: THREE.Mesh;
  readonly caustic: THREE.Mesh;
  private frame = 0;
  cubeEvery = 2;
  /** Cube faces re-rendered per frame (the full cube refreshes every 6 / facesPerFrame frames). */
  facesPerFrame = 2;
  skin: SkinId = 'steel';
  private disposables: { dispose(): void }[] = [];
  private veins = veinTexture();
  private steelTex: ReturnType<typeof steelTextures> | null = null;
  private shellMat!: THREE.MeshPhysicalMaterial;
  private moltenMat: THREE.MeshStandardMaterial | null = null;

  constructor(cubeRes = 128) {
    this.cubeRT = new THREE.WebGLCubeRenderTarget(cubeRes, { type: THREE.HalfFloatType, generateMipmaps: false, minFilter: THREE.LinearFilter });
    this.cubeCam = new THREE.CubeCamera(0.12, 160, this.cubeRT);
    this.group.add(this.spin);
    this.spin.add(this.inner);
    this.group.name = 'marble';

    const shTex = radialTexture('rgba(0,0,0,A)', 'rgba(0,0,0,0)', 128, 2.6);
    this.shadow = new THREE.Mesh(
      new THREE.PlaneGeometry(1, 1),
      new THREE.MeshBasicMaterial({ map: shTex, transparent: true, depthWrite: false, opacity: 0.9, polygonOffset: true, polygonOffsetFactor: -4 }),
    );
    this.shadow.renderOrder = 2;
    const caTex = radialTexture('rgba(255,255,255,A)', 'rgba(255,255,255,0)', 128, 3.0);
    this.caustic = new THREE.Mesh(
      new THREE.PlaneGeometry(1, 1),
      new THREE.MeshBasicMaterial({ map: caTex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, color: new THREE.Color(2.2, 1.6, 0.9), polygonOffset: true, polygonOffsetFactor: -4 }),
    );
    this.caustic.renderOrder = 3;
    this.disposables.push(shTex, caTex, this.shadow.geometry, this.caustic.geometry, this.shadow.material as THREE.Material, this.caustic.material as THREE.Material, this.veins);
    this.setSkin('catseye');
  }

  setSkin(id: SkinId): void {
    this.skin = id;
    if (this.shell) {
      this.spin.remove(this.shell);
      this.shell.geometry.dispose();
      (this.shell.material as THREE.Material).dispose();
    }
    for (const c of [...this.inner.children]) {
      this.inner.remove(c);
      const m = c as THREE.Mesh;
      m.geometry?.dispose();
      (m.material as THREE.Material)?.dispose();
      if ((c as THREE.InstancedMesh).isInstancedMesh) (c as THREE.InstancedMesh).dispose();
    }
    const r = PHYS.radius;
    const env = this.cubeRT.texture;
    const geo = new THREE.SphereGeometry(r, 64, 48);
    let mat: THREE.MeshPhysicalMaterial;
    const glass = (tint: string, att: string, attD: number, disp: number, ior = 1.5): THREE.MeshPhysicalMaterial =>
      new THREE.MeshPhysicalMaterial({
        color: new THREE.Color(tint), metalness: 0, roughness: 0.02, transmission: 1, thickness: r * 1.6, ior,
        dispersion: disp, clearcoat: 1, clearcoatRoughness: 0.02, envMap: env, envMapIntensity: 1.6,
        attenuationColor: new THREE.Color(att), attenuationDistance: attD, specularIntensity: 1,
        // a soft rim at grazing angles so the outline holds against bright floors
        sheen: 0.5, sheenColor: new THREE.Color('#ffffff'), sheenRoughness: 0.35,
      });
    switch (id) {
      case 'steel': {
        const t = (this.steelTex ??= steelTextures());
        mat = new THREE.MeshPhysicalMaterial({
          color: '#c8ccd2', metalness: 1, roughness: 0.62, roughnessMap: t.rough, map: t.map,
          envMap: env, envMapIntensity: 1.35,
          clearcoat: 1, clearcoatRoughness: 0.03, clearcoatNormalMap: t.drops, clearcoatNormalScale: new THREE.Vector2(0.9, 0.9),
        });
        break;
      }
      case 'catseye': {
        mat = glass('#ffffff', '#f0fcff', 3.0, 3.5);
        this.addVanes(['#ff5a14', '#ffb52e', '#e8261c'], 3);
        this.addBubbles(5, 0.012);
        break;
      }
      case 'crystal': {
        mat = glass('#ffffff', '#d8f4ff', 2.0, 1.5);
        this.addBubbles(26, 0.016);
        break;
      }
      case 'diamond': {
        mat = glass('#ffffff', '#ffffff', 10, 12, 2.42);
        mat.thickness = r * 2;
        break;
      }
      case 'opal': {
        mat = glass('#f4fffb', '#c6f2ff', 0.6, 1);
        mat.iridescence = 1;
        mat.iridescenceIOR = 1.6;
        mat.iridescenceThicknessRange = [180, 620];
        mat.transmission = 0.55;
        mat.roughness = 0.12;
        this.addCore('#f8f2ff', 0.75, 0.6);
        break;
      }
      case 'chrome': {
        mat = new THREE.MeshPhysicalMaterial({ color: '#f2f4f8', metalness: 1, roughness: 0.04, envMap: env, envMapIntensity: 1.1, clearcoat: 0.6 });
        break;
      }
      case 'obsidian': {
        mat = new THREE.MeshPhysicalMaterial({
          color: '#0b0a0d', metalness: 0.2, roughness: 0.08, envMap: env, clearcoat: 1, clearcoatRoughness: 0.03,
          emissive: new THREE.Color('#ffb44a'), emissiveIntensity: 1.8, emissiveMap: this.veins,
        });
        break;
      }
      case 'molten': {
        mat = new THREE.MeshPhysicalMaterial({
          color: '#1a0f0c', metalness: 0, roughness: 0.55, envMap: env, envMapIntensity: 0.5,
          emissive: new THREE.Color('#ff5a12'), emissiveIntensity: 5, emissiveMap: this.veins,
        });
        this.moltenMat = mat;
        break;
      }
    }
    this.shellMat = mat;
    this.shell = new THREE.Mesh(geo, mat);
    this.shell.castShadow = true;
    this.shell.name = 'marbleShell';
    this.spin.add(this.shell);
  }

  /** Twisted cat's-eye vanes (opaque, so they refract through the transmissive shell). */
  private addVanes(colors: string[], count: number): void {
    const r = PHYS.radius * 0.66;
    for (let v = 0; v < count; v++) {
      const segU = 24, segV = 6;
      const pos: number[] = [], idx: number[] = [];
      const phase = (v / count) * Math.PI;
      for (let i = 0; i <= segU; i++) {
        const t = i / segU; // along the vane, through the centre
        const y = (t - 0.5) * 2 * r;
        // narrow, tapered vane (a classic cat's-eye ribbon) inside clear glass
        const halfW = Math.sqrt(Math.max(0, r * r - y * y)) * 0.2 * (0.55 + 0.45 * Math.sin(t * Math.PI));
        const twist = phase + (t - 0.5) * 2.6;
        for (let j = 0; j <= segV; j++) {
          const s = (j / segV) * 2 - 1;
          const w = s * halfW;
          const bulge = Math.cos(s * 1.4) * 0.012;
          pos.push(Math.cos(twist) * w - Math.sin(twist) * bulge, y, Math.sin(twist) * w + Math.cos(twist) * bulge);
        }
      }
      for (let i = 0; i < segU; i++) for (let j = 0; j < segV; j++) {
        const a = i * (segV + 1) + j, b = a + 1, c = a + segV + 1, d = c + 1;
        idx.push(a, c, b, b, c, d);
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setIndex(idx);
      g.computeVertexNormals();
      const m = new THREE.MeshStandardMaterial({
        color: colors[v % colors.length], emissive: new THREE.Color(colors[v % colors.length]), emissiveIntensity: 0.6,
        roughness: 0.35, metalness: 0.1, side: THREE.DoubleSide,
      });
      const mesh = new THREE.Mesh(g, m);
      this.inner.add(mesh);
    }
  }

  private addBubbles(n: number, size: number): void {
    let seed = 3;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    const g = new THREE.SphereGeometry(1, 10, 8);
    const m = new THREE.MeshStandardMaterial({ color: '#ffffff', emissive: new THREE.Color('#ffffff'), emissiveIntensity: 0.6, roughness: 0.1 });
    const inst = new THREE.InstancedMesh(g, m, n);
    const mtx = new THREE.Matrix4();
    for (let i = 0; i < n; i++) {
      const v = new THREE.Vector3(rnd() * 2 - 1, rnd() * 2 - 1, rnd() * 2 - 1).normalize().multiplyScalar(Math.cbrt(rnd()) * PHYS.radius * 0.75);
      const s = size * (0.4 + rnd());
      mtx.makeScale(s, s, s).setPosition(v);
      inst.setMatrixAt(i, mtx);
    }
    this.inner.add(inst);
  }

  private addCore(color: string, scale: number, emissive: number): void {
    const g = new THREE.SphereGeometry(PHYS.radius * scale, 32, 24);
    const m = new THREE.MeshStandardMaterial({ color, emissive: new THREE.Color(color), emissiveIntensity: emissive, roughness: 0.4 });
    this.inner.add(new THREE.Mesh(g, m));
  }

  /**
   * Place the marble and its ground effects. `ground` is the hit point/normal under the marble
   * (null when nothing below within range).
   */
  update(
    pos: THREE.Vector3, quat: THREE.Quaternion, ground: { point: THREE.Vector3; normal: THREE.Vector3; dist: number } | null,
    sunDir: THREE.Vector3, time: number,
  ): void {
    this.group.position.copy(pos);
    this.spin.quaternion.copy(quat);
    if (this.moltenMat) this.moltenMat.emissiveIntensity = 4 + Math.sin(time * 5) * 1.2 + Math.sin(time * 13.7) * 0.6;
    const r = PHYS.radius;
    if (ground && ground.dist < 30) {
      const h = Math.max(0, ground.dist - r);
      const s = 1 - Math.min(1, h / 12);
      this.shadow.visible = true;
      this.shadow.position.copy(ground.point).addScaledVector(ground.normal, 0.004);
      _q.setFromUnitVectors(_z.set(0, 0, 1), ground.normal);
      this.shadow.quaternion.copy(_q);
      // contact occlusion: near-black at the touch point, fading over ~1.7 r (wider and softer in the air)
      const size = r * (3.4 + h * 0.45);
      this.shadow.scale.set(size, size, 1);
      (this.shadow.material as THREE.MeshBasicMaterial).opacity = 0.35 + 0.6 * s * s;
      // caustic: focused light beside the shadow, offset from it toward the sun
      const away = _v.copy(sunDir).multiplyScalar(-1).projectOnPlane(ground.normal);
      const sunUp = Math.max(0.12, sunDir.dot(ground.normal));
      const shadowLen = Math.min(3.5, (r / sunUp) * Math.sqrt(1 - sunUp * sunUp)) + h * 0.2;
      this.caustic.visible = sunDir.dot(ground.normal) > 0.03 && this.skin !== 'chrome' && this.skin !== 'steel' && this.skin !== 'obsidian' && this.skin !== 'molten';
      this.caustic.position.copy(ground.point).addScaledVector(away.normalize(), shadowLen * 0.42).addScaledVector(ground.normal, 0.005);
      this.caustic.quaternion.copy(_q);
      const cs = r * (0.62 + h * 0.35);
      this.caustic.scale.set(cs, cs * (1 + (1 - sunUp) * 0.8), 1);
      (this.caustic.material as THREE.MeshBasicMaterial).opacity = 0.75 * s;
    } else {
      this.shadow.visible = false;
      this.caustic.visible = false;
    }
  }

  setCausticColor(c: THREE.Color): void {
    (this.caustic.material as THREE.MeshBasicMaterial).color.copy(c).multiplyScalar(2.0);
  }

  /**
   * Update the reflection cube map, one face per call (round robin) so the cost is spread over
   * frames. `force` renders all six faces (load time). The marble is hidden while rendering.
   */
  updateCube(renderer: THREE.WebGLRenderer, scene: THREE.Scene, force = false): void {
    this.frame++;
    if (!force && this.cubeEvery <= 0) return;
    this.group.visible = false;
    const shadowAuto = renderer.shadowMap.autoUpdate;
    renderer.shadowMap.autoUpdate = false;
    // CubeCamera orients its six face cameras only inside update(); we render faces one at a time
    // ourselves, so orient them once here (unoriented, every face looked the same way)
    if (this.cubeCam.coordinateSystem !== renderer.coordinateSystem) {
      this.cubeCam.coordinateSystem = renderer.coordinateSystem;
      this.cubeCam.updateCoordinateSystem();
    }
    this.cubeCam.position.copy(this.group.position);
    this.cubeCam.updateMatrixWorld(true);
    const cams = this.cubeCam.children as THREE.PerspectiveCamera[];
    const prevRT = renderer.getRenderTarget();
    const prevMip = renderer.autoClear;
    const n = Math.max(1, Math.min(6, this.facesPerFrame));
    const cycle = Math.ceil(6 / n), slot = this.frame % cycle;
    const faces = force ? [0, 1, 2, 3, 4, 5] : Array.from({ length: n }, (_, k) => slot * n + k).filter((f) => f < 6);
    for (const f of faces) {
      const cam = cams[f];
      cam.layers.set(0); // course + items; mountains/far scenery live on layer 3
      cam.layers.enable(4); // reflection-only stand-ins (the grass lawn)
      renderer.setRenderTarget(this.cubeRT, f);
      renderer.render(scene, cam);
    }
    renderer.setRenderTarget(prevRT);
    // three re-filters a render-target cube used as envMap (PMREM) only when asked; without this the
    // marble samples the cube as it was at load. Once per completed cycle: at 2 faces per frame the
    // reflection is at most 3 frames (25 ms at 120 fps) behind the world.
    if (force || slot === cycle - 1) this.cubeRT.texture.needsPMREMUpdate = true;
    renderer.autoClear = prevMip;
    renderer.shadowMap.autoUpdate = shadowAuto;
    this.group.visible = true;
  }

  dispose(): void {
    this.cubeRT.dispose();
    // the PMREM that three derives from a cube envMap is freed only by the texture's own dispose event
    this.cubeRT.texture.dispose();
    for (const d of this.disposables) d.dispose();
    if (this.steelTex) for (const t of Object.values(this.steelTex)) t.dispose();
    this.inner.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh) { m.geometry.dispose(); (m.material as THREE.Material).dispose(); }
      if ((o as THREE.InstancedMesh).isInstancedMesh) (o as THREE.InstancedMesh).dispose();
    });
    this.shell?.geometry.dispose();
    this.shellMat?.dispose();
  }
}

const _q = new THREE.Quaternion();
const _z = new THREE.Vector3();
const _v = new THREE.Vector3();
