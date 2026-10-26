// Physics constants. Starting values come from the classic marble-game lineage (§4.2 of the brief)
// and were then tuned so the feel targets in §4.4 are met (see tests/sim/feel.test.ts).

export const TICK_RATE = 240;
export const TICK_DT = 1 / TICK_RATE;

export const PHYS = {
  radius: 0.2,
  mass: 1,
  gravity: 20,
  jumpImpulse: 7.5,
  maxRollVelocity: 15,
  /**
   * Drive torque, rad/s². The brief's reference value (75) assumes the drive acts on linear
   * speed; in this model the torque is shared with the linear motion through contact friction
   * (only 2/7 of the angular change reaches the ground speed), so it is scaled up to reach the
   * 0.6–0.9 s acceleration target.
   */
  angularAcceleration: 315,
  /** Opposite-input braking, expressed as linear deceleration (u/s²) while rolling. */
  brakingAcceleration: 30,
  airAcceleration: 5,
  staticFriction: 1.1,
  kineticFriction: 0.7,
  bounceRestitution: 0.5,
  minBounceVelocity: 0.1,
  bounceKineticFriction: 0.2,
  /** Coasting resistance on gentle ground: decel = base + linear·speed (u/s²). */
  rollingResistanceBase: 2.0,
  rollingResistanceLinear: 0.25,
  /** Grip surfaces resist rolling strongly enough to hold the marble still on a 30° slope. */
  gripResistance: 12,
  /** Rolling resistance fades out between these slope angles (deg) so inclines roll freely. */
  resistanceSlopeStart: 6,
  resistanceSlopeEnd: 16,
  coyoteTime: 0.1,
  jumpBuffer: 0.1,
  /** Allowed penetration before positional correction kicks in. */
  slop: 0.0005,
  /** Contact detection margin beyond the radius. */
  contactMargin: 0.004,
  /** Max displacement per substep as a fraction of the radius. */
  maxSubstepTravel: 0.5,
  maxSubsteps: 32,
  /** Impact speed above which a contact counts as a "landing" event. */
  impactEventSpeed: 2,
  /** Penetration depth that, if sustained, means the marble is crushed. */
  crushDepth: 0.09,
} as const;

export type SurfaceKind = 'default' | 'ice' | 'bouncy' | 'grip' | 'boost' | 'gravity' | 'bumper' | 'danger';

export interface SurfaceMaterial {
  kind: SurfaceKind;
  friction: number; // multiplier on static/kinetic friction
  restitution: number;
  /** For bouncy: minimum outgoing speed along normal. */
  minBounceSpeed?: number;
  /** For boost: speed added along the boost direction. */
  boostSpeed?: number;
  /** For bumper: outward speed. */
  bumperSpeed?: number;
}

export const SURFACES: Record<SurfaceKind, SurfaceMaterial> = {
  default: { kind: 'default', friction: 1, restitution: PHYS.bounceRestitution },
  ice: { kind: 'ice', friction: 0.04, restitution: 0.35 },
  bouncy: { kind: 'bouncy', friction: 0.9, restitution: 1.4, minBounceSpeed: 9 },
  grip: { kind: 'grip', friction: 2.5, restitution: 0.3 },
  boost: { kind: 'boost', friction: 1, restitution: PHYS.bounceRestitution, boostSpeed: 24 },
  gravity: { kind: 'gravity', friction: 1.2, restitution: 0.3 },
  bumper: { kind: 'bumper', friction: 0.5, restitution: 0.5, bumperSpeed: 13 },
  danger: { kind: 'danger', friction: 1, restitution: PHYS.bounceRestitution },
};

export const SURFACE_IDS: SurfaceKind[] = ['default', 'ice', 'bouncy', 'grip', 'boost', 'gravity', 'bumper', 'danger'];
export function surfaceId(kind: SurfaceKind): number {
  return SURFACE_IDS.indexOf(kind);
}
