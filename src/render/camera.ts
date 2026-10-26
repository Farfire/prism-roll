// Third-person orbit camera: instant mouse response, smoothed position follow, gravity-relative
// frame (up slerps over ~0.35 s when gravity changes), sphere-cast pull-in against the level,
// speed FOV, landing shake, optional auto-follow.

import * as THREE from 'three';
import type { World } from '../physics/world';
import { V3 } from '../physics/vec';

export interface CameraSettings {
  fov: number;
  autoFollow: boolean;
  shake: boolean;
}

const PITCH_MIN = (-35 * Math.PI) / 180;
const PITCH_MAX = (70 * Math.PI) / 180;

export class OrbitCamera {
  readonly camera: THREE.PerspectiveCamera;
  yaw = 0; // radians, 0 looks toward -Z in the gravity frame
  pitch = 0.32; // positive looks down at the marble
  distance = 4.3;
  height = 0.55;
  settings: CameraSettings = { fov: 80, autoFollow: false, shake: true };

  private up = new THREE.Vector3(0, 1, 0);
  private targetUp = new THREE.Vector3(0, 1, 0);
  private refFwd = new THREE.Vector3(0, 0, -1); // transported forward reference ⟂ up
  private focus = new THREE.Vector3();
  private smoothPos = new THREE.Vector3();
  private hasPos = false;
  private shakeAmt = 0;
  private shakeT = 0;
  private idle = 0;
  private fovExtra = 0;
  private collideDist = 99;
  // scratch
  private q = new THREE.Quaternion();
  private t1 = new THREE.Vector3();
  private t2 = new THREE.Vector3();
  private t3 = new THREE.Vector3();
  private pivot = new THREE.Vector3();
  private o = new V3();
  private dv = new V3();

  constructor(aspect: number) {
    this.camera = new THREE.PerspectiveCamera(80, aspect, 0.08, 7000);
  }

  /** Forward direction for physics input (horizontal in the gravity frame, from camera to marble). */
  forward(out: THREE.Vector3): THREE.Vector3 {
    return out.copy(this.refFwd).applyAxisAngle(this.up, this.yaw).normalize();
  }

  rotate(dx: number, dy: number): void {
    this.yaw -= dx;
    this.pitch = Math.min(PITCH_MAX, Math.max(PITCH_MIN, this.pitch + dy));
    if (dx !== 0 || dy !== 0) this.idle = 0;
  }

  /** Snap to a facing (degrees, 0 = -Z) and gravity, e.g. on respawn. */
  snap(focus: THREE.Vector3, yawDeg: number, gravity: THREE.Vector3): void {
    this.targetUp.copy(gravity).multiplyScalar(-1).normalize();
    this.up.copy(this.targetUp);
    // reference forward: world -Z projected ⟂ up
    this.refFwd.set(0, 0, -1).projectOnPlane(this.up);
    if (this.refFwd.lengthSq() < 1e-6) this.refFwd.set(1, 0, 0).projectOnPlane(this.up);
    this.refFwd.normalize();
    this.yaw = (-yawDeg * Math.PI) / 180;
    this.pitch = 0.3;
    this.focus.copy(focus);
    this.hasPos = false;
    this.collideDist = 99;
  }

  landingShake(impact: number): void {
    if (!this.settings.shake) return;
    this.shakeAmt = Math.min(0.18, Math.max(this.shakeAmt, (impact - 6) * 0.012));
    this.shakeT = 0;
  }

  update(dt: number, marblePos: THREE.Vector3, marbleVel: THREE.Vector3, gravity: THREE.Vector3, world: World | null): void {
    // gravity-relative up: slerp toward -g over ~0.35 s, transporting the forward reference
    this.targetUp.copy(gravity).multiplyScalar(-1).normalize();
    const ang = this.up.angleTo(this.targetUp);
    if (ang > 1e-5) {
      const k = Math.min(1, dt / 0.35 * 3.2);
      const step = ang < 0.002 ? ang : ang * k;
      const axis = this.t1.crossVectors(this.up, this.targetUp);
      if (axis.lengthSq() < 1e-10) axis.copy(this.refFwd); // 180° flip: rotate about forward
      axis.normalize();
      this.q.setFromAxisAngle(axis, step);
      this.up.applyQuaternion(this.q).normalize();
      this.refFwd.applyQuaternion(this.q);
    }
    this.refFwd.projectOnPlane(this.up).normalize();

    // auto-follow: after 1.5 s without camera input, swing behind the direction of travel
    this.idle += dt;
    const horizV = this.t2.copy(marbleVel).projectOnPlane(this.up);
    if (this.settings.autoFollow && this.idle > 1.5 && horizV.length() > 2) {
      const fwd = this.forward(this.t3);
      const desired = horizV.normalize();
      const cross = this.t1.crossVectors(fwd, desired).dot(this.up);
      const angle = Math.atan2(cross, fwd.dot(desired));
      this.yaw += angle * Math.min(1, dt * 1.2);
    }

    // focus follows the marble with slight positional lag
    if (!this.hasPos) this.focus.copy(marblePos);
    else this.focus.lerp(marblePos, 1 - Math.exp(-dt * 18));
    const fwd = this.forward(this.t3);
    const right = this.t1.crossVectors(fwd, this.up).normalize();
    // camera offset: back along forward, rotated by pitch about right
    const back = this.t2.copy(fwd).multiplyScalar(-1).applyAxisAngle(right, -this.pitch);
    const pivot = this.pivot.copy(this.focus).addScaledVector(this.up, this.height);
    let dist = this.distance;
    if (world) {
      // sphere-cast approximated with 5 rays (centre + 4 offsets of the camera's radius)
      const R = 0.25;
      let hit = dist;
      for (let i = 0; i < 5; i++) {
        const ox = i === 1 ? R : i === 2 ? -R : 0, oy = i === 3 ? R : i === 4 ? -R : 0;
        this.o.set(pivot.x + right.x * ox + this.up.x * oy, pivot.y + right.y * ox + this.up.y * oy, pivot.z + right.z * ox + this.up.z * oy);
        this.dv.set(back.x, back.y, back.z);
        const t = world.raycast(this.o, this.dv, dist + 0.3, false);
        if (t < hit + 0.3) hit = Math.min(hit, t - 0.3);
      }
      hit = Math.max(0.6, hit);
      // pull in instantly, ease back out
      this.collideDist = hit < this.collideDist ? hit : this.collideDist + (hit - this.collideDist) * Math.min(1, dt * 3);
      dist = Math.min(dist, this.collideDist);
    }
    const desired = this.t1.copy(pivot).addScaledVector(back, dist);
    if (!this.hasPos) { this.smoothPos.copy(desired); this.hasPos = true; }
    else this.smoothPos.copy(desired); // rotation is instant; only the focus lags
    this.camera.position.copy(this.smoothPos);
    this.camera.up.copy(this.up);
    this.camera.lookAt(this.pivot.copy(this.focus).addScaledVector(this.up, this.height * 0.55));
    // shake
    if (this.shakeAmt > 0.001) {
      this.shakeT += dt;
      const s = this.shakeAmt * Math.exp(-this.shakeT * 7);
      this.camera.rotateX(Math.sin(this.shakeT * 53) * s * 0.06);
      this.camera.rotateY(Math.sin(this.shakeT * 41 + 1.3) * s * 0.05);
      if (s < 0.001) this.shakeAmt = 0;
    }
    // FOV widens with speed (up to +8°)
    const sp = marbleVel.length();
    const target = Math.min(8, Math.max(0, (sp - 10) * 0.6));
    this.fovExtra += (target - this.fovExtra) * Math.min(1, dt * 4);
    const fov = this.settings.fov + this.fovExtra;
    // settings FOV is horizontal-ish feel: use as vertical FOV scaled for wide screens
    const vfov = THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(fov) / 2) / Math.max(1, this.camera.aspect * 0.75)));
    if (Math.abs(this.camera.fov - vfov) > 0.01) {
      this.camera.fov = vfov;
      this.camera.updateProjectionMatrix();
    }
  }

  get upVector(): THREE.Vector3 {
    return this.up;
  }
}
