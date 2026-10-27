import type { LevelDef, Piece } from '../level/types';

// Floating Gardens — lush islands adrift in a bright sky. A Super Jump lifts you to a high garden;
// a winding mossy path descends to the lower islands; stepping stones lead to the finish.
// Risky shortcut: take the Feather Fall from the high garden and glide straight to island four.

const pieces: Piece[] = [];

const island = (x: number, top: number, z: number, sx: number, sz: number, depth: number, seed: number) => {
  pieces.push({ kind: 'block', pos: [x, top - 0.6, z], size: [sx, 1.2, sz], mat: 'grassGround', bevel: 0.25, topMat: 'grassGround' });
  pieces.push({ kind: 'spire', pos: [x, top - 1.1, z], radius: Math.min(sx, sz) * 0.55, depth, aspect: sx / sz, mat: 'rock', seed, rotY: seed * 13 });
};

// Start island
island(0, 0, 1, 12, 12, 16, 81);
// Grassy path to island 2
pieces.push({ kind: 'track', points: [{ p: [0, 0, -5] }, { p: [1.5, 0, -13] }, { p: [0, 0, -22] }], width: 4.2, mat: 'grassGround', lip: 'mossRock', lipHeight: 0.18, lipWidth: 0.35, underside: { kind: 'keel' } });
// Island 2 (Super Jump)
island(0, 0, -28, 10, 10, 14, 83);
// High garden, island 3 (top y = 7)
island(0, 7, -43, 11, 10, 20, 85);
// Winding mossy descent from the high garden to island 4
pieces.push({
  kind: 'track',
  points: [{ p: [0, 7, -48] }, { p: [5, 5.8, -53] }, { p: [9.5, 4.2, -59] }, { p: [9.5, 2.2, -66] }, { p: [6, 0, -71], bank: -8 }, { p: [1.5, -1.8, -74] }, { p: [0, -3.5, -75] }],
  width: 3.6, mat: 'grassGround', lip: 'mossRock', lipHeight: 0.22, lipWidth: 0.35, underside: { kind: 'keel' },
});
// Island 4 (top y = -3.5)
island(0, -3.5, -81, 14, 14, 22, 87);
// Stepping stones to the finish
// (5×5 stones, 1.5 u gaps, gentle rises: a rhythm of short hops, not a precision test)
const stones: [number, number, number][] = [[0, -3.4, -92.5], [0, -3.0, -99], [0, -2.5, -105.5]];
stones.forEach(([x, y, z], i) => {
  pieces.push({ kind: 'block', pos: [x, y - 0.5, z], size: [5, 1, 5], mat: 'mossRock', bevel: 0.2, topMat: 'grassGround' });
  pieces.push({ kind: 'spire', pos: [x, y - 0.95, z], radius: 2.2, depth: 6 + i, mat: 'rock', seed: 91 + i, rotY: i * 50 });
});
// Finish island
island(0, -2, -115, 12, 12, 18, 89);

// Set dressing: ferns and rocks around the island edges (render only)
const ferns: [number, number, number, number][] = [[-4.6, 0, 4.4, 1.3], [4.8, 0, -2.6, 1.1], [-4, 0, -31.5, 1.2], [4.2, 7, -46.5, 1.4], [-4.6, 7, -39.5, 1.2], [5.6, -3.5, -76, 1.5], [-5.8, -3.5, -85, 1.3], [-4.8, -2, -119, 1.4], [4.6, -2, -111, 1.2]];
for (const [x, y, z, s] of ferns) pieces.push({ kind: 'prop', model: 'fern_02', pos: [x, y, z], scale: s, rotY: x * 37 });
for (const [x, y, z, s, m] of [[-5, 0, -2.5, 0.8, 'rock_07'], [4.6, 7, -38.6, 0.9, 'rock_09'], [-6, -3.5, -76.5, 1.1, 'boulder_01'], [5, -2, -119.4, 0.9, 'rock_07']] as [number, number, number, number, string][]) {
  pieces.push({ kind: 'prop', model: m, pos: [x, y, z], scale: s, rotY: z * 11 });
}

export const floatingGardens: LevelDef = {
  id: 'floating-gardens',
  name: 'Floating Gardens',
  subtitle: 'Islands adrift on a warm wind',
  index: 4,
  theme: {
    hdri: 'kloofendal_48d_partly_cloudy_puresky',
    sunAzimuth: 62,
    sunElevation: 24,
    exposure: 1.0,
    sunIntensity: 4.8,
    sunColor: '#ffe2b4',
    envIntensity: 0.9,
    fogColor: '#c4d8e4',
    fogDensity: 0.00035,
    fogHeight: -14,
    fogFalloff: 0.012,
    clouds: { height: -34, thickness: 60, coverage: 0.48, color: '#ffffff', density: 1.0 },
    grade: { lift: [-0.01, 0.0, 0.02], gamma: [1.0, 1.02, 0.99], gain: [1.03, 1.03, 0.96], saturation: 1.16, contrast: 1.2, temperature: 0.08, shadows: [-0.02, 0.005, 0.04], highlights: [0.025, 0.02, -0.02] },
    accent: '#c6f0a2',
    music: 'gardens',
    ambient: 'petals',
    bloom: 0.5,
    godrays: 0.7,
    scenery: {
      mountains: { distance: 1500, depth: 1800, base: -120, height: 520, mat: 'mossRock', tint: '#8fa39a', rotation: 1.2 },
      // blossoming trees on the island rims (leaning outward, clear of the line of play)
      trees: [
        { pos: [-4.6, 0, -3.2], height: 3.4, lean: 200 }, { pos: [5.2, 0, -3.8], height: 2.8, lean: 340 },
        { pos: [-4.4, 0, -31.8], height: 2.9, lean: 190 },
        { pos: [4.4, 7, -39.2], height: 3.6, lean: 340 }, { pos: [-4.5, 7, -47], height: 3.0, lean: 160 },
        { pos: [-5.6, -3.5, -86.8], height: 3.8, lean: 200 }, { pos: [5.8, -3.5, -75.6], height: 3.2, lean: 10 },
        { pos: [-4.6, -2, -110.6], height: 3.3, lean: 190 }, { pos: [4.6, -2, -119.8], height: 3.0, lean: 330 },
      ],
      waterfalls: [
        { pos: [6.1, -0.8, -1.5], yaw: 0, width: 1.7, drop: 46 },
        { pos: [-5.6, 6.0, -42.5], yaw: 180, width: 2.1, drop: 58 },
        { pos: [-7.1, -4.4, -79], yaw: 180, width: 2.4, drop: 44 },
        { pos: [6.1, -3.0, -116], yaw: 0, width: 1.6, drop: 40 },
      ],
      birds: { center: [0, 16, -60], radius: 55, count: 11 },
    },
  },
  start: { pos: [0, 0, 3], yaw: 0 },
  finish: { pos: [0, -2, -116] },
  gems: [
    [1.5, 0.5, -13],
    [-2.5, 7.5, -42],
    [-3, -3.0, -82],
    [0, -2.5, -99.5],
  ],
  powerups: [
    { type: 'superJump', pos: [0, 0.5, -27] },
    { type: 'featherFall', pos: [3, 7.5, -46] },
  ],
  checkpoints: [{ pos: [0, 7, -41], yaw: 0 }, { pos: [0, -3.5, -78], yaw: 0 }],
  pieces,
  signs: [
    { pos: [-3.4, 0, -24.6], yaw: 20, title: 'Super Jump', text: 'Grab it, then click or press E to leap' },
    { pos: [-3.8, 7, -46.6], yaw: 22, title: 'Feather Fall', text: 'Glide far — or take the path' },
  ],
  killY: -26,
  par: { diamond: 24.7, gold: 27.8, silver: 33.9 }, // clean autopilot golden replay 24.20 s × 1.02 / 1.15 / 1.4
  autopilot: [
    { p: [0, 0, -6] },
    { p: [1.5, 0, -13], r: 0.6 },
    { p: [0, 0, -22] },
    { p: [0, 0, -27], r: 0.6, speed: 0.5 },
    { p: [0, 0, -30.5], r: 0.5, speed: 0.35, wait: 0.1 },
    { p: [0, 0, -32], r: 0.5, speed: 0.4, use: true },
    { p: [-2.5, 7, -42], r: 0.7, speed: 0.6 },
    { p: [0, 7, -45], r: 0.7, speed: 0.4, wait: 0.25 },
    { p: [0, 7, -48.8], r: 0.6, speed: 0.45 },
    { p: [5, 5.8, -53], speed: 0.6 },
    { p: [9.5, 4.2, -59], speed: 0.6 },
    { p: [9.5, 2.2, -66], speed: 0.6 },
    { p: [6, 0, -71], speed: 0.6 },
    { p: [1.5, -1.8, -74], speed: 0.6 },
    { p: [-3, -3.5, -82], r: 0.6, speed: 0.6 },
    { p: [0, -3.5, -86], r: 0.6, speed: 0.4 },
    { p: [0, -3.5, -87.85], jump: true, speed: 0.34, r: 0.5 },
    { p: [0, -3.4, -92.5], wait: 0.25, r: 0.5 },
    { p: [0, -3.4, -94.6], jump: true, speed: 0.3, r: 0.5 },
    { p: [0, -3, -99], wait: 0.25, r: 0.5 },
    { p: [0, -3, -101.1], jump: true, speed: 0.3, r: 0.5 },
    { p: [0, -2.5, -105.5], wait: 0.25, r: 0.5 },
    { p: [0, -2.5, -107.6], jump: true, speed: 0.3, r: 0.5 },
    { p: [0, -2, -116] },
  ],
  shots: [
    { name: 'start', pos: [5, 2.8, 9], look: [0, 0.5, -10] },
    { name: 'marble', pos: [0.75, 0.42, 3.9], look: [0, 0.22, 3.0] },
    { name: 'highgarden', pos: [-9, 9, -26], look: [0, 6, -44] },
    { name: 'descent', pos: [18, 6, -52], look: [4, 1, -68] },
    { name: 'overview', pos: [-30, 18, -40], look: [0, -2, -80] },
    { name: 'finish', pos: [7, 1.5, -95], look: [0, -2, -115] },
  ],
};
