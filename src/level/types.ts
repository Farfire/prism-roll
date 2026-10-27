// Level data format. Levels are TypeScript objects (src/levels/*.ts) validated at load time.

import type { SurfaceKind } from '../physics/constants';

export type Vec3 = [number, number, number];

export interface TrackPoint {
  p: Vec3;
  /** Width override at this control point. */
  w?: number;
  /** Bank angle in degrees (positive tilts the right edge down). */
  bank?: number;
}

export type Profile = 'flat' | 'halfpipe' | 'quarterL' | 'quarterR';

export interface TrackPiece {
  kind: 'track';
  points: TrackPoint[];
  width?: number;
  profile?: Profile;
  thickness?: number;
  mat?: string;
  surface?: SurfaceKind;
  /** Raised coping at the edges: material name or false. */
  lip?: string | false;
  lipHeight?: number;
  lipWidth?: number;
  /** Which edges get lips (default both). */
  lipSides?: 'both' | 'left' | 'right';
  /** Architectural underside: piers/arches every `spacing` units down to depth. */
  underside?: { kind: 'piers' | 'arches' | 'keel'; spacing?: number; depth?: number; mat?: string };
  /** Sampling step along the curve. */
  step?: number;
  /** Boost direction is the track tangent when surface === 'boost'. */
}

export interface BlockPiece {
  kind: 'block';
  pos: Vec3; // centre
  size: Vec3;
  /** Euler rotation in degrees (applied Y, then X, then Z). */
  rot?: Vec3;
  mat?: string;
  surface?: SurfaceKind;
  bevel?: number;
  /** Boost direction (world) for boost pads. */
  boost?: Vec3;
  /** Top-surface material override (e.g. a brass inlay on a stone block). */
  topMat?: string;
}

export interface ColumnPiece {
  kind: 'column';
  pos: Vec3; // base centre
  height: number;
  radius: number;
  mat?: string;
  capital?: boolean;
  collide?: boolean;
}

export interface ArchPiece {
  kind: 'arch';
  pos: Vec3; // centre of the base line
  rotY?: number;
  span: number; // opening width
  height: number; // total wall height
  thickness: number; // depth
  pier: number; // pier width each side
  mat?: string;
  collide?: boolean;
}

export interface StairsPiece {
  kind: 'stairs';
  from: Vec3; // centre of the first step's front bottom edge
  yaw: number; // degrees, direction of ascent (0 = -Z)
  steps: number;
  rise: number;
  run: number;
  width: number;
  mat?: string;
}

/** Large decorative rock/prop instances (render only unless collide). */
export interface PropPiece {
  kind: 'prop';
  model: string;
  pos: Vec3;
  scale?: number | Vec3;
  rotY?: number;
  tint?: string;
}

/** Floating rock mass hanging below a platform (decoration, not collidable). */
export interface SpirePiece {
  kind: 'spire';
  pos: Vec3; // centre of the top face
  radius: number; // top radius (x)
  depth: number;
  /** Top footprint aspect (z radius / x radius). */
  aspect?: number;
  rotY?: number;
  mat?: string;
  seed?: number;
}

/** A natural crystal: a six-sided prism with a pointed termination (solid, flat-shaded facets). */
export interface CrystalPiece {
  kind: 'crystal';
  pos: Vec3; // centre of the base (sunk a little into the ground)
  height: number;
  radius: number;
  /** Euler rotation in degrees (applied Y, then X, then Z) about the base. */
  rot?: Vec3;
  mat?: string;
  seed?: number;
}

export type Piece = TrackPiece | BlockPiece | ColumnPiece | ArchPiece | StairsPiece | PropPiece | SpirePiece | CrystalPiece;

export type MoverType = 'path' | 'rotate' | 'pendulum' | 'piston' | 'trapdoor' | 'collapse' | 'boulder';

export interface MoverSpec {
  type: MoverType;
  /** Local geometry (blocks relative to the mover pivot). Boulders use radius. */
  blocks?: Omit<BlockPiece, 'kind'>[];
  radius?: number;
  /** Pivot / origin in world space. */
  pos: Vec3;
  /** path: keyframe offsets relative to pos; boulder: chute path (absolute). */
  path?: Vec3[];
  /** Seconds for a full cycle (path: there and back). */
  period?: number;
  /** rotate: degrees per second; pendulum: amplitude degrees. */
  speed?: number;
  amplitude?: number;
  axis?: Vec3;
  phase?: number; // seconds
  /** piston: travel along axis. */
  travel?: number;
  /** trapdoor: 'timer' | 'touch' */
  trigger?: 'timer' | 'touch';
  mat?: string;
  surface?: SurfaceKind;
  /** Render-only lathed pendulum bob (collide with a '__collision' block of similar size). */
  bob?: { offset: Vec3; radius: number; height: number };
}

export type PowerUpType = 'superJump' | 'superSpeed' | 'featherFall' | 'timeFreeze';

export interface Checkpoint {
  pos: Vec3;
  yaw: number; // camera facing (degrees, 0 = -Z)
  /** Gravity direction at this checkpoint (default down). */
  gravity?: Vec3;
}

export interface FanSpec {
  pos: Vec3; // centre of volume
  size: Vec3; // full extents
  rotY?: number;
  /** Acceleration vector in world space. */
  accel: Vec3;
  period?: number;
  duty?: number;
}

export interface Sign {
  pos: Vec3;
  yaw: number;
  title: string;
  text: string;
}

export interface AutoWaypoint {
  p: Vec3;
  jump?: boolean;
  use?: boolean;
  /** Seconds to wait at this point (timing for movers). */
  wait?: number;
  /** Hold at this point until the level timer reaches this many seconds (mover timing; runs are deterministic). */
  at?: number;
  /** While holding here, give no input (ride a moving platform instead of braking against it). */
  ride?: boolean;
  /** Max speed fraction toward this point (0..1). */
  speed?: number;
  /** Arrival radius. */
  r?: number;
}

export interface ThemeDef {
  hdri: string;
  /** Desired sun azimuth in degrees (0 = toward -Z, 90 = toward +X); the HDRI is rotated to match. */
  sunAzimuth: number;
  /** Optional override of the key light elevation (degrees); defaults to the HDRI sun's. */
  sunElevation?: number;
  exposure?: number;
  sunIntensity?: number;
  /** Override sun colour (linear hex); defaults to the HDRI's sun colour. */
  sunColor?: string;
  envIntensity?: number;
  /** Height fog / aerial perspective. */
  fogColor: string;
  fogDensity: number;
  fogHeight: number; // height below which fog thickens
  fogFalloff: number;
  /** Cloud sea under the course. */
  clouds: { height: number; thickness: number; coverage: number; color?: string; density?: number };
  /** Colour grade. */
  grade: { lift?: Vec3; gamma?: Vec3; gain?: Vec3; saturation?: number; contrast?: number; temperature?: number; shadows?: Vec3; highlights?: Vec3 };
  accent: string; // HUD accent colour
  music: string; // mood id
  ambient: 'motes' | 'petals' | 'sand' | 'rain' | 'fireflies' | 'snow' | 'embers' | 'leaves' | 'meteors';
  bloom?: number;
  godrays?: number;
  /** Star field strength (night skies) and aurora strength. */
  night?: number;
  aurora?: number;
  /** Curved planet horizon below the sky (0–1). */
  limb?: number;
  /** Multiplies the visible sky backdrop, not its lighting (e.g. a bluer sky over a hazy HDRI). */
  skyTint?: string;
  scenery?: SceneryDef;
}

export interface SceneryDef {
  mountains?: { distance: number; depth: number; base: number; height: number; mat: string; tint: string; rotation?: number };
  /**
   * Cliff walls on both sides of a path (render-only, cast shadows): a stratified canyon. `path` is
   * the canyon floor centre line in xz; `offsets` are the distances to the [left, right] walls.
   */
  canyon?: { path: [number, number][]; offsets: [number, number]; base: number; top: number; mat: string; tint: string; seed?: number; floor?: { y: number; mat: string; tint: string } };
  /** Blossoming trees (render-only): base position, height, and lean direction in degrees. */
  trees?: { pos: Vec3; height: number; lean?: number; seed?: number }[];
  /** Waterfalls spilling off an edge (render-only): lip position, outward direction (deg), width, drop. */
  waterfalls?: { pos: Vec3; yaw: number; width: number; drop: number }[];
  /** Street lamps along the autopilot line (render-only): lateral offset, every n-th waypoint. */
  lamps?: { offset: number; every?: number; color?: string };
  /** A distant city of lit towers around a centre point (render-only), instead of mountains. */
  skyline?: { center: Vec3; inner: number; outer: number; count: number; base: number; minTop: number; maxTop: number; seed?: number };
  /** A flock circling a centre point. */
  birds?: { center: Vec3; radius: number; count: number };
}

export interface LevelDef {
  id: string;
  name: string;
  subtitle: string;
  index: number;
  theme: ThemeDef;
  start: { pos: Vec3; yaw: number };
  finish: { pos: Vec3 };
  gems: Vec3[];
  powerups?: { type: PowerUpType; pos: Vec3 }[];
  checkpoints?: Checkpoint[];
  pieces: Piece[];
  movers?: MoverSpec[];
  fans?: FanSpec[];
  bumpers?: { pos: Vec3; radius: number; height: number }[];
  signs?: Sign[];
  killY: number;
  bounds?: { min: Vec3; max: Vec3 };
  /** Par times in seconds (diamond, gold, silver). Bronze = finish. */
  par: { diamond: number; gold: number; silver: number };
  autopilot: AutoWaypoint[];
  /** Camera poses for screenshots / intro flyover: [position, lookAt]. */
  shots?: { name: string; pos: Vec3; look: Vec3 }[];
}
