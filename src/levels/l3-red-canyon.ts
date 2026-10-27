import type { LevelDef, Piece, MoverSpec } from '../level/types';

// Red Canyon — half-pipes and banked turns carved from layered red sandstone, deep in a desert
// canyon under a late-afternoon sun. Boulders roll down a chute across the path; the first boost
// pads launch you over a gap. Skill shortcut: hop the stepping pillar inside the banked turn.

const pieces: Piece[] = [];
const movers: MoverSpec[] = [];

// Start mesa
pieces.push({ kind: 'block', pos: [0, -0.6, 1], size: [11, 1.2, 11], mat: 'sandstone', bevel: 0.06 });
pieces.push({ kind: 'spire', pos: [0, -1.2, 1], radius: 6.4, depth: 30, aspect: 1.1, mat: 'rock', seed: 61 });

// Descending half-pipe
pieces.push({
  kind: 'track', profile: 'halfpipe', points: [{ p: [0, 0, -4.5] }, { p: [0, -1.5, -18] }, { p: [0, -3, -32] }], width: 7, thickness: 0.8,
  mat: 'sandstone', lip: 'sandstone', lipHeight: 0.1, lipWidth: 0.5, underside: { kind: 'keel' },
});
pieces.push({ kind: 'spire', pos: [0, -4.2, -20], radius: 3.8, depth: 26, aspect: 2.4, mat: 'rock', seed: 63, rotY: 10 });

// Boost pad (inlaid brass chevrons), flush between two flat sections
pieces.push({ kind: 'track', points: [{ p: [0, -3, -32] }, { p: [0, -3, -34] }], width: 5, mat: 'sandstone', lip: false });
pieces.push({ kind: 'block', pos: [0, -3.4, -36], size: [5, 0.8, 4], mat: 'boost', surface: 'boost', boost: [0, 0, -1], bevel: 0.02 });
pieces.push({ kind: 'spire', pos: [0, -3.8, -36], radius: 3, depth: 14, aspect: 1.6, mat: 'rock', seed: 65 });

// Banked right-hand turn
pieces.push({
  kind: 'track',
  points: [{ p: [0, -3, -38] }, { p: [0, -3.1, -46] }, { p: [3.5, -3.3, -54], bank: 16 }, { p: [11, -3.5, -59], bank: 18 }, { p: [20, -3.7, -60.5], bank: 8 }, { p: [27, -3.8, -60.5] }],
  width: 5.5, mat: 'sandstone', lip: 'sandstone', lipHeight: 0.35, lipWidth: 0.4, lipSides: 'left', underside: { kind: 'keel' },
});
pieces.push({ kind: 'spire', pos: [9, -4.6, -57], radius: 4, depth: 22, aspect: 2.2, mat: 'rock', seed: 67, rotY: 40 });
// Shortcut stepping pillar inside the turn
pieces.push({ kind: 'block', pos: [7, -3.95, -50], size: [2.4, 0.9, 2.4], mat: 'sandstone', bevel: 0.08 });
pieces.push({ kind: 'spire', pos: [7, -4.4, -50], radius: 1.4, depth: 12, aspect: 1.3, mat: 'rock', seed: 69 });

// Boulder crossing (top y = -3.8)
pieces.push({
  kind: 'track', points: [{ p: [27, -3.8, -60.5] }, { p: [42, -3.8, -60.5] }, { p: [56, -3.8, -60.5] }], width: 6, mat: 'sandstone', lip: 'sandstone', lipHeight: 0.25,
  underside: { kind: 'keel' },
});
// the chute the boulders come down (render + collision), aimed across the path
pieces.push({
  kind: 'track', profile: 'halfpipe', points: [{ p: [41, 10, -88] }, { p: [41, 3, -76] }, { p: [41, -3.8, -64] }], width: 3.6, thickness: 0.6,
  mat: 'canyonRock', lip: 'sandstone', lipHeight: 0.1, lipWidth: 0.4, underside: { kind: 'keel' },
});
for (const [phase, seed] of [[0, 1], [2.6, 2]] as const) {
  movers.push({
    type: 'boulder', pos: [41, 11, -89], radius: 1.0, period: 5.2, phase, mat: 'canyonRock',
    path: [[41, 11.2, -89], [41, 4, -76.5], [41, -2.8, -64.5], [41, -2.8, -55], [41, -40, -30]],
  });
  void seed;
}

// Second boost into a gap jump down to the finish mesa
pieces.push({ kind: 'block', pos: [59, -4.2, -60.5], size: [6, 0.8, 6], mat: 'boost', surface: 'boost', boost: [1, 0, 0], bevel: 0.02 });
pieces.push({ kind: 'spire', pos: [59, -4.6, -60.5], radius: 3.6, depth: 20, aspect: 1.2, mat: 'rock', seed: 71 });
pieces.push({ kind: 'block', pos: [79, -5.9, -60.5], size: [22, 1.2, 13], mat: 'sandstone', bevel: 0.06 });
pieces.push({ kind: 'spire', pos: [79, -6.5, -60.5], radius: 10.6, depth: 36, aspect: 1.2, mat: 'rock', seed: 73 });
// parapet at the far end: catches a hot boost landing
pieces.push({ kind: 'block', pos: [90.6, -4.6, -60.5], size: [1.2, 1.6, 13], mat: 'sandstone', bevel: 0.12 });
for (const z of [-66, -55]) for (const x of [72, 86]) pieces.push({ kind: 'column', pos: [x, -5.3, z], height: 4.4, radius: 0.5, mat: 'sandstone', capital: true });

export const redCanyon: LevelDef = {
  id: 'red-canyon',
  name: 'Red Canyon',
  subtitle: 'Sandstone, sun and stone rivers',
  index: 3,
  theme: {
    hdri: 'qwantani_late_afternoon_puresky',
    skyTint: '#9fc0ff',
    sunAzimuth: 165,
    sunElevation: 36,
    exposure: 1.0,
    sunIntensity: 5.2,
    sunColor: '#ffbf80',
    envIntensity: 0.95,
    fogColor: '#d99a72',
    fogDensity: 0.0007,
    fogHeight: -20,
    fogFalloff: 0.02,
    clouds: { height: -70, thickness: 40, coverage: 0.32, color: '#ffd2b0', density: 0.6 },
    grade: { lift: [-0.01, -0.012, 0.02], gamma: [1.02, 1.0, 0.98], gain: [1.08, 1.0, 0.9], saturation: 1.12, contrast: 1.2, temperature: 0.3, shadows: [-0.03, 0.0, 0.05], highlights: [0.04, 0.012, -0.03] },
    accent: '#ffad6b',
    music: 'canyon',
    ambient: 'sand',
    bloom: 0.5,
    godrays: 0.8,
    // canyon walls: a close ring of high ridges in red rock
    scenery: {
      canyon: { path: [[0, 12], [0, -18], [7, -44], [28, -59], [60, -61], [92, -60]], offsets: [17, 37], base: -70, top: 20, mat: 'canyonRock', tint: '#d9926a', seed: 5, floor: { y: -44, mat: 'sandstone', tint: '#c98a62' } },
      mountains: { distance: 120, depth: 420, base: -90, height: 420, mat: 'sandstone', tint: '#b06a50', rotation: 0.4 } },
  },
  start: { pos: [0, 0, 3], yaw: 0 },
  finish: { pos: [83, -5.3, -60.5] },
  gems: [
    [-2.05, 0, -16],
    [11, -3.0, -58.8],
    [47, -3.3, -60.5],
    [76, -4.8, -57.5],
  ],
  checkpoints: [{ pos: [30, -3.8, -60.5], yaw: 90 }],
  movers,
  pieces,
  signs: [{ pos: [3.4, 0, -1.4], yaw: -18, title: 'Boost', text: 'Brass chevrons fling you forward' }],
  killY: -34,
  par: { diamond: 16, gold: 18, silver: 21.9 }, // clean autopilot golden replay 15.64 s × 1.02 / 1.15 / 1.4
  autopilot: [
    { p: [0, 0, -6] },
    { p: [-2.2, -1.2, -16], r: 0.6 },
    { p: [0, -3, -30] },
    { p: [0, -3, -40] },
    { p: [0, -3.1, -46], speed: 0.8 },
    { p: [3.5, -3.3, -54], speed: 0.8 },
    { p: [11, -3.5, -59], r: 0.6, speed: 0.75 },
    { p: [20, -3.7, -60.5] },
    { p: [33, -3.8, -60.5], wait: 0.05 },
    { p: [47, -3.8, -60.5], r: 0.6 },
    { p: [55, -3.8, -60.5] },
    { p: [76, -5.3, -57.5], r: 0.7, speed: 0.6 },
    { p: [83, -5.3, -60.5] },
  ],
  shots: [
    { name: 'start', pos: [4, 2.6, 8], look: [0, -1, -12] },
    { name: 'marble', pos: [0.75, 0.42, 3.9], look: [0, 0.22, 3.0] },
    { name: 'halfpipe', pos: [0, 2.2, -2], look: [0, -2.4, -28] },
    { name: 'turn', pos: [-4, 1.5, -44], look: [12, -3.6, -60] },
    { name: 'boulders', pos: [33, 0.2, -52], look: [42, -2, -66] },
    { name: 'overview', pos: [20, 26, -10], look: [36, -6, -60] },
    { name: 'finish', pos: [60, 0, -50], look: [82, -5, -61] },
  ],
};
