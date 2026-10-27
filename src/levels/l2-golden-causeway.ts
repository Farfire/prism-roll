import type { LevelDef, Piece, MoverSpec } from '../level/types';

// Golden Causeway — a long travertine causeway with arches and colonnades at golden hour.
// Staircase, a path narrowing to a beam, gaps to jump, the first swinging pendulums.

const pieces: Piece[] = [];
const movers: MoverSpec[] = [];

// Start plaza
pieces.push({ kind: 'block', pos: [0, -0.6, 1], size: [12, 1.2, 12], mat: 'travertine', bevel: 0.04 });
pieces.push({ kind: 'block', pos: [0, -2.2, 1], size: [10.8, 2, 10.8], mat: 'travertineAged', bevel: 0.1 });
pieces.push({ kind: 'spire', pos: [0, -3.1, 1], radius: 6.2, depth: 22, mat: 'rock', seed: 3 });
for (const x of [-5.2, 5.2]) for (const z of [5.6, -3.6]) pieces.push({ kind: 'column', pos: [x, 0, z], height: 6.5, radius: 0.42, mat: 'travertine' });

// Causeway A with arched undercroft
pieces.push({
  kind: 'track', points: [{ p: [0, 0, -5] }, { p: [0, 0, -22] }, { p: [0, 0, -40] }], width: 5, mat: 'travertine', lip: 'brass',
  underside: { kind: 'arches', spacing: 9, depth: 46, mat: 'travertineAged' },
});
// Ramp up to the colonnade
pieces.push({ kind: 'track', points: [{ p: [0, 0, -40] }, { p: [0, 1.25, -46] }, { p: [0, 2.5, -52] }], width: 5, mat: 'travertine', lip: 'brass', underside: { kind: 'piers', spacing: 6, depth: 46, mat: 'travertineAged' } });

// Colonnade plaza (top y = 2.5)
pieces.push({ kind: 'block', pos: [0, 1.9, -60], size: [14, 1.2, 16], mat: 'travertine', bevel: 0.04 });
pieces.push({ kind: 'block', pos: [0, 0.3, -60], size: [12.6, 2.2, 14.6], mat: 'travertineAged', bevel: 0.1 });
pieces.push({ kind: 'spire', pos: [0, -0.7, -60], radius: 7.2, depth: 26, aspect: 1.15, mat: 'rock', seed: 5 });
for (const x of [-6.2, 6.2]) for (let k = 0; k < 5; k++) pieces.push({ kind: 'column', pos: [x, 2.5, -53.6 - k * 3.2], height: 6.2, radius: 0.4, mat: 'travertine' });
pieces.push({ kind: 'arch', pos: [0, 2.5, -52.6], span: 6.2, pier: 1.3, height: 7.6, thickness: 1.1, mat: 'travertine', collide: true });
pieces.push({ kind: 'arch', pos: [0, 2.5, -67.4], span: 6.2, pier: 1.3, height: 7.6, thickness: 1.1, mat: 'travertine', collide: true });
// architrave beams over the colonnade
pieces.push({ kind: 'block', pos: [-6.2, 8.95, -60], size: [1.3, 0.6, 14.6], mat: 'travertine', bevel: 0.05 });
pieces.push({ kind: 'block', pos: [6.2, 8.95, -60], size: [1.3, 0.6, 14.6], mat: 'travertine', bevel: 0.05 });

// Grand staircase descending to the narrowing path (8 steps of 0.3125)
pieces.push({ kind: 'stairs', from: [0, 0, -79.2], yaw: 180, steps: 8, rise: 0.3125, run: 1.4, width: 5.2, mat: 'travertine' });
pieces.push({ kind: 'block', pos: [0, -0.8, -73.6], size: [5.4, 1.6, 11.4], mat: 'travertineAged', bevel: 0.08 });
pieces.push({ kind: 'spire', pos: [0, -1.5, -73.6], radius: 3.2, depth: 16, aspect: 2.0, mat: 'rock', seed: 17 });

// Narrowing path → beam
pieces.push({
  kind: 'track', points: [{ p: [0, 0, -79.2], w: 4.6 }, { p: [0, 0, -89], w: 2.6 }, { p: [0, 0, -98], w: 1.1 }],
  width: 4.6, mat: 'travertine', lip: 'brass', lipHeight: 0.12, underside: { kind: 'keel' },
});
pieces.push({ kind: 'track', points: [{ p: [0, 0, -98] }, { p: [0, 0, -113] }], width: 1.0, thickness: 0.5, mat: 'travertine', lip: false, step: 0.6, underside: { kind: 'keel' } });
// End platform
pieces.push({ kind: 'block', pos: [0, -0.6, -115.5], size: [4.4, 1.2, 5], mat: 'travertine', bevel: 0.04 });
pieces.push({ kind: 'spire', pos: [0, -1.25, -115.5], radius: 2.6, depth: 13, aspect: 1.2, mat: 'rock', seed: 9 });

// Pedestal gaps (2.5 gaps, each 0.4 lower)
const pedZ = [-122, -128, -134];
pedZ.forEach((z, i) => {
  const top = -0.4 * (i + 1);
  pieces.push({ kind: 'block', pos: [0, top - 0.5, z], size: [3.2, 1, 4], mat: 'travertine', bevel: 0.05, topMat: 'travertine' });
  pieces.push({ kind: 'spire', pos: [0, top - 1.05, z], radius: 1.9, depth: 7 + i * 2.5, mat: 'rock', seed: 11 + i, rotY: i * 40 });
});

// Pendulum gallery (top y = -1.6)
pieces.push({
  kind: 'track', points: [{ p: [0, -1.6, -137.5] }, { p: [0, -1.6, -154] }, { p: [0, -1.6, -170] }], width: 6, mat: 'travertine', lip: 'brass',
  underside: { kind: 'keel' },
});
pieces.push({ kind: 'spire', pos: [0, -2.3, -149], radius: 4.2, depth: 24, aspect: 2.6, mat: 'rock', seed: 31 });
pieces.push({ kind: 'spire', pos: [0, -2.3, -162], radius: 3.6, depth: 18, aspect: 2.2, mat: 'rock', seed: 33, rotY: 8 });
const pendZ = [-145, -153.5, -162];
pendZ.forEach((z, i) => {
  pieces.push({ kind: 'arch', pos: [0, -1.6, z], span: 7.6, pier: 1.0, height: 8.6, thickness: 1.2, mat: 'travertine', collide: true });
  movers.push({
    type: 'pendulum', pos: [0, 5.4, z], axis: [0, 0, 1], amplitude: 56, period: 3.0, phase: i * 0.75,
    blocks: [
      { pos: [0, 0, 0], size: [0.5, 0.5, 0.6], mat: 'brass', bevel: 0.08 },
      { pos: [0, -3.1, 0], size: [0.2, 6.0, 0.2], mat: 'brass', bevel: 0.05 },
      { pos: [0, -6.25, 0], size: [1.3, 1.3, 1.3], mat: '__collision' },
    ],
    bob: { offset: [0, -6.25, 0], radius: 0.78, height: 1.5 },
  });
});
// Risky shortcut ledge outside the pendulums' sweep
pieces.push({ kind: 'track', points: [{ p: [-5.4, -1.6, -139] }, { p: [-5.4, -1.6, -168] }], width: 0.9, thickness: 0.45, mat: 'brass', lip: false, step: 0.6 });

// Exit ramp and finish plaza
pieces.push({ kind: 'track', points: [{ p: [0, -1.6, -170] }, { p: [0, -0.8, -176] }, { p: [0, 0, -182] }], width: 6, mat: 'travertine', lip: 'brass', underside: { kind: 'piers', spacing: 6, depth: 44, mat: 'travertineAged' } });
pieces.push({ kind: 'block', pos: [0, -0.6, -190], size: [14, 1.2, 16], mat: 'travertine', bevel: 0.04 });
pieces.push({ kind: 'block', pos: [0, -2.2, -190], size: [12.6, 2.4, 14.6], mat: 'travertineAged', bevel: 0.1 });
pieces.push({ kind: 'spire', pos: [0, -3.3, -190], radius: 7.4, depth: 30, aspect: 1.1, mat: 'rock', seed: 21 });
for (const x of [-6.2, 6.2]) for (let k = 0; k < 4; k++) pieces.push({ kind: 'column', pos: [x, 0, -184 - k * 4], height: 7, radius: 0.45, mat: 'travertine' });
pieces.push({ kind: 'arch', pos: [0, 0, -197.6], span: 6, pier: 1.6, height: 9, thickness: 1.2, mat: 'travertine', collide: true });

export const goldenCauseway: LevelDef = {
  id: 'golden-causeway',
  name: 'Golden Causeway',
  subtitle: 'Arches over a sea of cloud',
  index: 2,
  theme: {
    hdri: 'table_mountain_1_puresky',
    sunAzimuth: -38,
    exposure: 1.0,
    sunIntensity: 4.2,
    sunColor: '#ffc98a',
    envIntensity: 0.82,
    fogColor: '#e2b88f',
    fogDensity: 0.00055,
    fogHeight: -12,
    fogFalloff: 0.011,
    clouds: { height: -32, thickness: 70, coverage: 0.56, color: '#ffe9d2', density: 1.0 },
    grade: { lift: [-0.018, -0.004, 0.03], gamma: [1.03, 1.0, 0.97], gain: [1.07, 1.0, 0.9], saturation: 1.1, contrast: 1.2, temperature: 0.2, shadows: [-0.035, 0.0, 0.045], highlights: [0.03, 0.01, -0.03] },
    accent: '#ffcf87',
    music: 'causeway',
    ambient: 'motes',
    bloom: 0.5,
    godrays: 1,
    scenery: { mountains: { distance: 1700, depth: 2200, base: -120, height: 760, mat: 'rock', tint: '#9a8a80', rotation: 0.7 } },
  },
  start: { pos: [0, 0, 3], yaw: 0 },
  finish: { pos: [0, 0, -191] },
  gems: [
    [1.6, 0.5, -28],
    [-5.3, 3.0, -64.6],
    [0, 0.5, -110],
    [0, -0.3, -128],
    [2.0, -1.1, -149.3],
  ],
  checkpoints: [
    { pos: [0, 2.5, -56], yaw: 0 },
    { pos: [0, 0, -115.5], yaw: 0 },
  ],
  pieces,
  movers,
  killY: -26,
  par: { diamond: 22.2, gold: 25, silver: 30.5 }, // clean autopilot golden replay 21.78 s × 1.02 / 1.15 / 1.4
  autopilot: [
    { p: [0, 0, -5] },
    { p: [1.6, 0, -28], r: 0.6 },
    { p: [0, 0, -38] },
    { p: [0, 2.5, -53] },
    { p: [-4.6, 2.5, -63.5], r: 0.7, speed: 0.6 },
    { p: [-1.2, 2.5, -66.5], r: 0.8, speed: 0.55 },
    { p: [0, 2.5, -69.5], r: 0.6, speed: 0.6 },
    { p: [0, 0, -80], speed: 0.75 },
    { p: [0, 0, -97], speed: 0.8 },
    { p: [0, 0, -112], speed: 0.8 },
    { p: [0, 0, -117.6], jump: true, speed: 0.3, r: 0.6 },
    { p: [0, -0.4, -122], wait: 0.2, r: 0.5 },
    { p: [0, -0.4, -123.6], jump: true, speed: 0.3, r: 0.6 },
    { p: [0, -0.8, -128], wait: 0.2, r: 0.5 },
    { p: [0, -0.8, -129.6], jump: true, speed: 0.3, r: 0.6 },
    { p: [0, -1.2, -134], wait: 0.2, r: 0.5 },
    { p: [0, -1.2, -135.6], jump: true, speed: 0.35, r: 0.6 },
    { p: [0, -1.6, -141] },
    { p: [2.0, -1.6, -149.3], r: 0.6 },
    { p: [0, -1.6, -168] },
    { p: [0, 0, -186] },
    { p: [0, 0, -191] },
  ],
  shots: [
    { name: 'start', pos: [3.5, 2.2, 9], look: [0, 0.6, -6] },
    { name: 'marble', pos: [0.75, 0.42, 3.9], look: [0, 0.22, 3.0] },
    { name: 'colonnade', pos: [5.2, 4.6, -47], look: [-1, 2.8, -64] },
    { name: 'overview', pos: [26, 14, -95], look: [0, -1, -112] },
    { name: 'pendulums', pos: [-2.8, 0.4, -138], look: [0, 0.5, -154] },
    { name: 'finish', pos: [7, 3.5, -176], look: [0, 1, -191] },
  ],
};
