import type { LevelDef, Piece, MoverSpec } from '../level/types';

// Starfall — the finale, high above the clouds at twilight while meteors streak overhead.
// Every mechanic in one long course: a boost and a banked turn, a shuttle platform, pendulums,
// a gravity wall over a chasm, and a Super Jump up into the finish. Three checkpoints.
// Skill shortcut: the gold beam cuts the banked turn diagonally.

const pieces: Piece[] = [];
const movers: MoverSpec[] = [];

const plaza = (x: number, top: number, z: number, sx: number, sz: number, seed: number) => {
  pieces.push({ kind: 'block', pos: [x, top - 0.6, z], size: [sx, 1.2, sz], mat: 'marble', bevel: 0.05 });
  pieces.push({ kind: 'block', pos: [x, top - 2.2, z], size: [sx - 1.2, 2, sz - 1.2], mat: 'darkMarble', bevel: 0.12 });
  pieces.push({ kind: 'spire', pos: [x, top - 3.1, z], radius: Math.min(sx, sz) * 0.52, depth: 22, aspect: sx / sz, mat: 'slate', seed });
};

// --- 1. Start, boost, banked turn ------------------------------------------------------------
plaza(0, 0, 1, 12, 12, 121);
for (const x of [-5.4, 5.4]) pieces.push({ kind: 'column', pos: [x, 0, -4.2], height: 6, radius: 0.4, mat: 'marble' });
pieces.push({ kind: 'track', points: [{ p: [0, 0, -5] }, { p: [0, 0, -14] }], width: 5, mat: 'marble', lip: 'gold', lipHeight: 0.14, underside: { kind: 'keel' } });
pieces.push({ kind: 'block', pos: [0, -0.4, -16], size: [5, 0.8, 4], mat: 'boost', surface: 'boost', boost: [0, 0, -1], bevel: 0.02 });
pieces.push({
  kind: 'track',
  points: [{ p: [0, 0, -18] }, { p: [0, 0, -26] }, { p: [0, -0.1, -34] }, { p: [3.5, -0.3, -42], bank: 16 }, { p: [11, -0.5, -47], bank: 18 }, { p: [20, -0.7, -48.5], bank: 8 }, { p: [30, -0.8, -48.5] }],
  width: 5.5, mat: 'marbleGrey', lip: 'gold', lipHeight: 0.35, lipWidth: 0.4, lipSides: 'left', underside: { kind: 'keel' },
});
// shortcut beam across the inside of the turn
pieces.push({ kind: 'track', points: [{ p: [1.2, 0, -26] }, { p: [15, -0.4, -37] }, { p: [30, -0.8, -47] }], width: 0.9, thickness: 0.35, mat: 'gold', lip: false, step: 0.5 });

// --- 2. Plaza 1, the shuttle, plaza 2 --------------------------------------------------------
plaza(36, -0.8, -48.5, 12, 12, 123);
movers.push({ type: 'path', pos: [44, -1.1, -48.5], path: [[0, 0, 0], [11, 0, 0]], period: 7, blocks: [{ pos: [0, 0, 0], size: [4, 0.6, 4], mat: 'gold', bevel: 0.06 }] });
plaza(63, -0.8, -48.5, 12, 12, 125);

// --- 3. Pendulum corridor ---------------------------------------------------------------------
pieces.push({ kind: 'track', points: [{ p: [69, -0.8, -48.5] }, { p: [77.5, -0.8, -48.5] }, { p: [86, -0.8, -48.5] }], width: 6, mat: 'marble', lip: 'gold', lipHeight: 0.14, underside: { kind: 'keel' } });
[74, 81].forEach((x, i) => {
  pieces.push({ kind: 'arch', pos: [x, -0.8, -48.5], rotY: 90, span: 7.4, pier: 1.0, height: 8.6, thickness: 1.1, mat: 'marble', collide: true });
  movers.push({
    type: 'pendulum', pos: [x, 6.6, -48.5], axis: [1, 0, 0], amplitude: 54, period: 3.0, phase: i * 0.75,
    blocks: [
      { pos: [0, 0, 0], size: [0.6, 0.5, 0.5], mat: 'gold', bevel: 0.08 },
      { pos: [0, -3.1, 0], size: [0.2, 6.0, 0.2], mat: 'gold', bevel: 0.05 },
      { pos: [0, -6.25, 0], size: [1.3, 1.3, 1.3], mat: '__collision' },
    ],
    bob: { offset: [0, -6.25, 0], radius: 0.78, height: 1.5 },
  });
});

// --- 4. Plaza 3, the gravity wall over the chasm ----------------------------------------------
plaza(92, -0.8, -50, 12, 12, 127);
// quarter-pipe along +X: floor z -53.5..-49.5, arc rising to a vertical face at z = -45.5
pieces.push({ kind: 'track', profile: 'quarterR', points: [{ p: [98, -0.8, -49.5] }, { p: [108, -0.8, -49.5] }], width: 8, thickness: 0.6, mat: 'gravity', surface: 'gravity', lip: false, underside: { kind: 'keel' } });
pieces.push({ kind: 'block', pos: [118, 3.2, -44.9], size: [20.4, 14, 1.2], mat: 'gravity', surface: 'gravity', bevel: 0.05 });
pieces.push({ kind: 'block', pos: [118, 3.2, -43.1], size: [24, 18, 2.4], mat: 'slate', bevel: 0.3 });
pieces.push({ kind: 'track', profile: 'quarterR', points: [{ p: [128, -0.8, -49.5] }, { p: [138, -0.8, -49.5] }], width: 8, thickness: 0.6, mat: 'gravity', surface: 'gravity', lip: false, underside: { kind: 'keel' } });

// --- 5. Plaza 4 and the Super Jump into the finish --------------------------------------------
plaza(144, -0.8, -51, 12, 12, 129);
plaza(144, 7, -66, 12, 12, 131);
for (const x of [139, 149]) for (const z of [-61, -71]) pieces.push({ kind: 'column', pos: [x, 7, z], height: 7, radius: 0.45, mat: 'marble' });

export const starfall: LevelDef = {
  id: 'starfall',
  name: 'Starfall',
  subtitle: 'The last light above the world',
  index: 8,
  theme: {
    hdri: 'qwantani_night_puresky',
    sunAzimuth: 250,
    sunElevation: 5,
    exposure: 1.0,
    sunIntensity: 3.4,
    sunColor: '#ffae84',
    envIntensity: 0.38,
    fogColor: '#30324a',
    fogDensity: 0.0005,
    fogHeight: -12,
    fogFalloff: 0.012,
    clouds: { height: -30, thickness: 60, coverage: 0.55, color: '#8a84b8', density: 0.9 },
    grade: { lift: [0.0, -0.01, 0.035], gamma: [1.0, 0.99, 1.02], gain: [1.06, 0.98, 1.0], saturation: 0.98, contrast: 1.2, temperature: -0.05, shadows: [-0.02, -0.01, 0.06], highlights: [0.05, 0.015, -0.02] },
    accent: '#a8d4ff',
    music: 'starfall',
    ambient: 'meteors',
    bloom: 0.65,
    godrays: 0.8,
    night: 1,
    aurora: 1.0,
    limb: 1,
    scenery: { mountains: { distance: 1800, depth: 2200, base: -120, height: 640, mat: 'slate', tint: '#4c4a56', rotation: 0.9 } },
  },
  start: { pos: [0, 0, 3], yaw: 0 },
  finish: { pos: [144, 7, -67] },
  gems: [
    [11, -0.1, -46.8],
    [63, -0.3, -45],
    [77.5, -0.3, -48.5],
    [118, 4.75, -46],
    [144, -0.3, -47.5],
    [140, 7.5, -64],
  ],
  powerups: [{ type: 'superJump', pos: [144, -0.3, -53] }],
  checkpoints: [{ pos: [36, -0.8, -48.5], yaw: 90 }, { pos: [92, -0.8, -50], yaw: 90 }, { pos: [144, -0.8, -49], yaw: 0 }],
  movers,
  pieces,
  signs: [{ pos: [-3.6, 0, -1.5], yaw: 18, title: 'Starfall', text: 'Everything you have learned, one last time' }],
  killY: -24,
  par: { diamond: 32.6, gold: 36.8, silver: 44.8 }, // clean autopilot golden replay 32.00 s × 1.02 / 1.15 / 1.4
  autopilot: [
    { p: [0, 0, -6] },
    { p: [0, 0, -26] },
    { p: [0, -0.1, -34], speed: 0.85 },
    { p: [3.5, -0.3, -42], speed: 0.8 },
    { p: [11, -0.5, -46.8], r: 0.7, speed: 0.75 },
    { p: [20, -0.7, -48.5] },
    // shuttle rests at plaza 1 for timer 11.32–11.88 s and reaches plaza 2 at 14.82 s
    { p: [41.2, -0.8, -48.5], at: 11.15, r: 0.5, speed: 0.4 },
    { p: [44, -0.8, -48.5], r: 0.6, speed: 0.35, at: 14.9, ride: true },
    { p: [63, -0.8, -45], r: 0.6, speed: 0.6 },
    { p: [67.5, -0.8, -48.5], at: 0, r: 0.5, speed: 0.4 },
    { p: [77.5, -0.8, -48.5], r: 0.7 },
    { p: [92, -0.8, -51.5], r: 0.7, speed: 0.6 },
    { p: [99, -0.8, -51.5], speed: 0.6 },
    { p: [106, 2.4, -45.8], r: 1.2, speed: 0.6 },
    { p: [118, 4.5, -45.8], r: 0.7, speed: 0.6 },
    { p: [130, 2.4, -45.8], r: 1.2, speed: 0.6 },
    { p: [134, -0.8, -51.5], r: 1.0, speed: 0.6 },
    { p: [144, -0.8, -47.5], r: 0.6, speed: 0.6 },
    { p: [144, -0.8, -53], r: 0.6, speed: 0.4, wait: 0.2 },
    { p: [144, -0.8, -55.8], r: 0.5, speed: 0.4, use: true },
    { p: [140, 7, -64], r: 0.7, speed: 0.5 },
    { p: [144, 7, -67] },
  ],
  shots: [
    { name: 'start', pos: [4.5, 2.6, 9], look: [0, 0.5, -12] },
    { name: 'marble', pos: [0.75, 0.42, 3.9], look: [0, 0.22, 3.0] },
    { name: 'turn', pos: [-5, 3.5, -30], look: [14, -1, -48] },
    { name: 'shuttle', pos: [38, 3, -41], look: [52, -1, -49] },
    { name: 'pendulums', pos: [66, 1.2, -46], look: [84, 1, -49] },
    { name: 'wall', pos: [112, 2, -58], look: [120, 3.5, -45] },
    { name: 'overview', pos: [70, 40, 10], look: [80, -4, -50] },
    { name: 'finish', pos: [152, 10, -52], look: [144, 8, -66] },
  ],
};
