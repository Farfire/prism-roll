// Ghost of the personal best: the best run's replay re-simulated in lockstep with the player on its
// own copy of the level (so its movers and triggers never interfere), drawn as a translucent marble.

import * as THREE from 'three';
import { compileLevel } from '../level/compile';
import type { LevelDef } from '../level/types';
import { GameSession } from './session';
import type { Replay } from './replay';
import { PHYS } from '../physics/constants';

export class Ghost {
  private session: GameSession;
  private idx = 0;
  readonly mesh: THREE.Mesh;
  private prev = new THREE.Vector3();
  private cur = new THREE.Vector3();
  private prevQ = new THREE.Quaternion();
  private curQ = new THREE.Quaternion();

  constructor(def: LevelDef, private replay: Replay, color: THREE.Color) {
    this.session = new GameSession(compileLevel(def));
    const mat = new THREE.MeshPhysicalMaterial({
      color: color.clone().lerp(new THREE.Color('#ffffff'), 0.4), transparent: true, opacity: 0.32, roughness: 0.15, metalness: 0,
      emissive: color, emissiveIntensity: 0.35, depthWrite: false, clearcoat: 1,
    });
    // banded texture-free look: a sphere with a visible equator ring so the roll reads
    this.mesh = new THREE.Mesh(new THREE.SphereGeometry(PHYS.radius, 32, 24), mat);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(PHYS.radius * 1.002, PHYS.radius * 0.06, 6, 40), mat);
    this.mesh.add(ring);
    this.mesh.renderOrder = 2;
    this.sync();
    this.prev.copy(this.cur);
    this.prevQ.copy(this.curQ);
  }

  /** Restart from the beginning (with the player's restart). */
  reset(): void {
    this.session = new GameSession(this.session.level);
    this.idx = 0;
    this.sync();
    this.prev.copy(this.cur);
    this.prevQ.copy(this.curQ);
  }

  /** Advance one physics tick. */
  step(): void {
    this.prev.copy(this.cur);
    this.prevQ.copy(this.curQ);
    const f = this.replay.frames;
    if (this.idx >= f.length || this.session.finished) return;
    this.session.step(f[this.idx++]);
    this.sync();
  }

  private sync(): void {
    const m = this.session.marble;
    this.cur.set(m.p.x, m.p.y, m.p.z);
    this.curQ.set(m.q.x, m.q.y, m.q.z, m.q.w);
  }

  update(alpha: number): void {
    this.mesh.position.lerpVectors(this.prev, this.cur, alpha);
    this.mesh.quaternion.slerpQuaternions(this.prevQ, this.curQ, alpha);
    this.mesh.visible = !this.session.finished || this.idx < this.replay.frames.length;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    (this.mesh.children[0] as THREE.Mesh).geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
  }
}
