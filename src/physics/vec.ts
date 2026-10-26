// Minimal mutable 3D vector + quaternion math for the physics core.
// No three.js dependency so the simulation runs headless and deterministically in Node.

export class V3 {
  constructor(public x = 0, public y = 0, public z = 0) {}

  set(x: number, y: number, z: number): this {
    this.x = x; this.y = y; this.z = z;
    return this;
  }
  copy(v: V3): this {
    this.x = v.x; this.y = v.y; this.z = v.z;
    return this;
  }
  clone(): V3 {
    return new V3(this.x, this.y, this.z);
  }
  add(v: V3): this {
    this.x += v.x; this.y += v.y; this.z += v.z;
    return this;
  }
  sub(v: V3): this {
    this.x -= v.x; this.y -= v.y; this.z -= v.z;
    return this;
  }
  addScaled(v: V3, s: number): this {
    this.x += v.x * s; this.y += v.y * s; this.z += v.z * s;
    return this;
  }
  scale(s: number): this {
    this.x *= s; this.y *= s; this.z *= s;
    return this;
  }
  subVectors(a: V3, b: V3): this {
    this.x = a.x - b.x; this.y = a.y - b.y; this.z = a.z - b.z;
    return this;
  }
  addVectors(a: V3, b: V3): this {
    this.x = a.x + b.x; this.y = a.y + b.y; this.z = a.z + b.z;
    return this;
  }
  dot(v: V3): number {
    return this.x * v.x + this.y * v.y + this.z * v.z;
  }
  crossVectors(a: V3, b: V3): this {
    const ax = a.x, ay = a.y, az = a.z, bx = b.x, by = b.y, bz = b.z;
    this.x = ay * bz - az * by;
    this.y = az * bx - ax * bz;
    this.z = ax * by - ay * bx;
    return this;
  }
  lengthSq(): number {
    return this.x * this.x + this.y * this.y + this.z * this.z;
  }
  length(): number {
    return Math.sqrt(this.x * this.x + this.y * this.y + this.z * this.z);
  }
  normalize(): this {
    const l = this.length();
    if (l > 1e-12) this.scale(1 / l);
    return this;
  }
  distanceTo(v: V3): number {
    const dx = this.x - v.x, dy = this.y - v.y, dz = this.z - v.z;
    return Math.sqrt(dx * dx + dy * dy + dz * dz);
  }
  distanceToSq(v: V3): number {
    const dx = this.x - v.x, dy = this.y - v.y, dz = this.z - v.z;
    return dx * dx + dy * dy + dz * dz;
  }
  /** Remove the component along unit vector n. */
  projectOnPlane(n: V3): this {
    const d = this.dot(n);
    this.x -= n.x * d; this.y -= n.y * d; this.z -= n.z * d;
    return this;
  }
  lerp(v: V3, t: number): this {
    this.x += (v.x - this.x) * t;
    this.y += (v.y - this.y) * t;
    this.z += (v.z - this.z) * t;
    return this;
  }
  isFinite(): boolean {
    return Number.isFinite(this.x) && Number.isFinite(this.y) && Number.isFinite(this.z);
  }
}

export class Quat {
  constructor(public x = 0, public y = 0, public z = 0, public w = 1) {}

  set(x: number, y: number, z: number, w: number): this {
    this.x = x; this.y = y; this.z = z; this.w = w;
    return this;
  }
  copy(q: Quat): this {
    this.x = q.x; this.y = q.y; this.z = q.z; this.w = q.w;
    return this;
  }
  identity(): this {
    return this.set(0, 0, 0, 1);
  }
  setFromAxisAngle(axis: V3, angle: number): this {
    const h = angle / 2, s = Math.sin(h);
    this.x = axis.x * s; this.y = axis.y * s; this.z = axis.z * s; this.w = Math.cos(h);
    return this;
  }
  /** this = a * b */
  multiplyQuaternions(a: Quat, b: Quat): this {
    const qax = a.x, qay = a.y, qaz = a.z, qaw = a.w;
    const qbx = b.x, qby = b.y, qbz = b.z, qbw = b.w;
    this.x = qax * qbw + qaw * qbx + qay * qbz - qaz * qby;
    this.y = qay * qbw + qaw * qby + qaz * qbx - qax * qbz;
    this.z = qaz * qbw + qaw * qbz + qax * qby - qay * qbx;
    this.w = qaw * qbw - qax * qbx - qay * qby - qaz * qbz;
    return this;
  }
  normalize(): this {
    const l = Math.sqrt(this.x * this.x + this.y * this.y + this.z * this.z + this.w * this.w);
    if (l === 0) return this.identity();
    const il = 1 / l;
    this.x *= il; this.y *= il; this.z *= il; this.w *= il;
    return this;
  }
  invert(): this {
    this.x = -this.x; this.y = -this.y; this.z = -this.z;
    return this;
  }
  /** Integrate angular velocity w over dt (rad/s) in world space. */
  integrate(w: V3, dt: number): this {
    const wl = Math.sqrt(w.x * w.x + w.y * w.y + w.z * w.z);
    if (wl < 1e-12) return this;
    const ang = wl * dt;
    const h = ang / 2, s = Math.sin(h) / wl;
    const dx = w.x * s, dy = w.y * s, dz = w.z * s, dw = Math.cos(h);
    const x = this.x, y = this.y, z = this.z, qw = this.w;
    this.x = dx * qw + dw * x + dy * z - dz * y;
    this.y = dy * qw + dw * y + dz * x - dx * z;
    this.z = dz * qw + dw * z + dx * y - dy * x;
    this.w = dw * qw - dx * x - dy * y - dz * z;
    return this.normalize();
  }
}

/** Rotate v by quaternion q, writing into out (out may alias v). */
export function rotateVec(q: Quat, v: V3, out: V3): V3 {
  const x = v.x, y = v.y, z = v.z;
  const qx = q.x, qy = q.y, qz = q.z, qw = q.w;
  const tx = 2 * (qy * z - qz * y);
  const ty = 2 * (qz * x - qx * z);
  const tz = 2 * (qx * y - qy * x);
  out.x = x + qw * tx + qy * tz - qz * ty;
  out.y = y + qw * ty + qz * tx - qx * tz;
  out.z = z + qw * tz + qx * ty - qy * tx;
  return out;
}

/** Rotate v by the inverse of q. */
export function rotateVecInv(q: Quat, v: V3, out: V3): V3 {
  const x = v.x, y = v.y, z = v.z;
  const qx = -q.x, qy = -q.y, qz = -q.z, qw = q.w;
  const tx = 2 * (qy * z - qz * y);
  const ty = 2 * (qz * x - qx * z);
  const tz = 2 * (qx * y - qy * x);
  out.x = x + qw * tx + qy * tz - qz * ty;
  out.y = y + qw * ty + qz * tx - qx * tz;
  out.z = z + qw * tz + qx * ty - qy * tx;
  return out;
}

export function clamp(x: number, a: number, b: number): number {
  return x < a ? a : x > b ? b : x;
}
