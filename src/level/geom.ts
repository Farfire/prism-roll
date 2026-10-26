// Pure-TS geometry accumulation used by both the collision world and the renderer, so what you
// see is exactly what you collide with. Triangles are stored as a non-indexed soup.

export interface GeomOpts {
  surface?: number;
  /** Render material slot (index into the level's material palette). */
  mat?: number;
  boostDir?: [number, number, number];
  /** If false, triangles are render-only (no collision). */
  collide?: boolean;
  noShadow?: boolean;
}

export class GeomBuilder {
  pos: number[] = [];
  nrm: number[] = [];
  uv: number[] = [];
  surf: number[] = [];
  mat: number[] = [];
  boost: number[] = [];
  collide: number[] = [];
  /** 1 = render-only decoration that should not cast shadows. */
  noShadow: number[] = [];
  /** Optional per-vertex color (rgb, linear) for AO/tint baking. */
  col: number[] = [];

  get triCount(): number {
    return this.surf.length;
  }

  /** Add a triangle (CCW seen from the front). Normals default to the face normal. */
  tri(
    a: number[], b: number[], c: number[], o: GeomOpts = {},
    na?: number[], nb?: number[], nc?: number[],
    ua?: number[], ub?: number[], uc?: number[],
  ): void {
    this.pos.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
    if (!na || !nb || !nc) {
      const fn = faceNormal(a, b, c);
      na = nb = nc = fn;
    }
    this.nrm.push(na[0], na[1], na[2], nb[0], nb[1], nb[2], nc[0], nc[1], nc[2]);
    ua = ua ?? [0, 0]; ub = ub ?? [0, 0]; uc = uc ?? [0, 0];
    this.uv.push(ua[0], ua[1], ub[0], ub[1], uc[0], uc[1]);
    this.surf.push(o.surface ?? 0);
    this.mat.push(o.mat ?? 0);
    const bd = o.boostDir ?? [0, 0, 0];
    this.boost.push(bd[0], bd[1], bd[2]);
    this.collide.push(o.collide === false ? 0 : 1);
    this.noShadow.push(o.noShadow ? 1 : 0);
  }

  /** Quad a,b,c,d in CCW order. */
  quad(a: number[], b: number[], c: number[], d: number[], o: GeomOpts = {}): void {
    this.tri(a, b, c, o);
    this.tri(a, c, d, o);
  }

  /** Axis-aligned box from min to max (closed solid, outward normals). */
  box(min: number[], max: number[], o: GeomOpts = {}): void {
    const [x0, y0, z0] = min, [x1, y1, z1] = max;
    const p = [
      [x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0],
      [x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1],
    ];
    this.quad(p[4], p[5], p[6], p[7], o); // +z
    this.quad(p[1], p[0], p[3], p[2], o); // -z
    this.quad(p[5], p[1], p[2], p[6], o); // +x
    this.quad(p[0], p[4], p[7], p[3], o); // -x
    this.quad(p[3], p[7], p[6], p[2], o); // +y
    this.quad(p[0], p[1], p[5], p[4], o); // -y
  }

  append(g: GeomBuilder): void {
    const cat = (a: number[], b: number[]) => { for (let i = 0; i < b.length; i++) a.push(b[i]); };
    cat(this.pos, g.pos);
    cat(this.nrm, g.nrm);
    cat(this.uv, g.uv);
    cat(this.surf, g.surf);
    cat(this.mat, g.mat);
    cat(this.boost, g.boost);
    cat(this.collide, g.collide);
    cat(this.noShadow, g.noShadow);
  }

  /** Collision-only extraction. */
  collisionData(): { positions: Float64Array; surfaces: Uint8Array; boostDirs: Float32Array } {
    let n = 0;
    for (const c of this.collide) n += c;
    const positions = new Float64Array(n * 9);
    const surfaces = new Uint8Array(n);
    const boostDirs = new Float32Array(n * 3);
    let k = 0;
    for (let t = 0; t < this.surf.length; t++) {
      if (!this.collide[t]) continue;
      for (let i = 0; i < 9; i++) positions[k * 9 + i] = this.pos[t * 9 + i];
      surfaces[k] = this.surf[t];
      for (let i = 0; i < 3; i++) boostDirs[k * 3 + i] = this.boost[t * 3 + i];
      k++;
    }
    return { positions, surfaces, boostDirs };
  }
}

export function faceNormal(a: number[], b: number[], c: number[]): number[] {
  const e1 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const e2 = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
  const n = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
  const l = Math.hypot(n[0], n[1], n[2]) || 1;
  return [n[0] / l, n[1] / l, n[2] / l];
}
