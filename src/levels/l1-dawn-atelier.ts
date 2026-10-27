import type { LevelDef, Piece } from '../level/types';

// Dawn Atelier — the tutorial. White Carrara marble and brushed brass floating over a calm sea of
// cloud at sunrise. Wide paths, a gentle ramp, one easy gap, engraved hint plaques. 3 gems.
// Optional skill shortcut: the narrow brass beam from the gap platform straight to the finish.

const pieces: Piece[] = [];

// Start plaza with a colonnade frame
pieces.push({ kind: 'block', pos: [0, -0.6, 1], size: [12, 1.2, 12], mat: 'marble', bevel: 0.05 });
pieces.push({ kind: 'block', pos: [0, -2.1, 1], size: [10.6, 1.8, 10.6], mat: 'marbleGrey', bevel: 0.12 });
pieces.push({ kind: 'spire', pos: [0, -3.0, 1], radius: 5.8, depth: 18, mat: 'rock', seed: 41 });
for (const x of [-5.2, 5.2]) for (const z of [5.4, -3.4]) pieces.push({ kind: 'column', pos: [x, 0, z], height: 5.2, radius: 0.36, mat: 'marble' });
pieces.push({ kind: 'arch', pos: [0, 0, -4.6], span: 6.4, pier: 1.1, height: 6.8, thickness: 0.9, mat: 'marble', collide: true });

// Wide first path
pieces.push({
  kind: 'track', points: [{ p: [0, 0, -5] }, { p: [0, 0, -15] }, { p: [0, 0, -24] }], width: 6, mat: 'marble', lip: 'brass', lipHeight: 0.14,
  underside: { kind: 'arches', spacing: 9.5, depth: 30, mat: 'marbleGrey' },
});
// Gentle ramp up
pieces.push({
  kind: 'track', points: [{ p: [0, 0, -24] }, { p: [0, 0.75, -30] }, { p: [0, 1.5, -36] }], width: 6, mat: 'marble', lip: 'brass', lipHeight: 0.14,
  underside: { kind: 'piers', spacing: 6, depth: 30, mat: 'marbleGrey' },
});

// Plaza 2 (top y = 1.5) — checkpoint, a side gem, the jump lesson
pieces.push({ kind: 'block', pos: [0, 0.9, -42], size: [13, 1.2, 12], mat: 'marble', bevel: 0.05 });
pieces.push({ kind: 'block', pos: [0, -0.7, -42], size: [11.4, 2, 10.4], mat: 'marbleGrey', bevel: 0.12 });
pieces.push({ kind: 'spire', pos: [0, -1.6, -42], radius: 6.2, depth: 22, aspect: 1.2, mat: 'rock', seed: 43 });
for (const x of [-6, 6]) for (const z of [-37, -47]) pieces.push({ kind: 'column', pos: [x, 1.5, z], height: 5.6, radius: 0.38, mat: 'marble' });

// Platform 3 across a 2.5-unit gap
pieces.push({ kind: 'block', pos: [0, 0.9, -55.5], size: [10, 1.2, 10], mat: 'marble', bevel: 0.05 });
pieces.push({ kind: 'block', pos: [0, -0.6, -55.5], size: [8.6, 1.8, 8.6], mat: 'marbleGrey', bevel: 0.12 });
pieces.push({ kind: 'spire', pos: [0, -1.4, -55.5], radius: 4.8, depth: 16, aspect: 1.3, mat: 'rock', seed: 47, rotY: 30 });

// Main route: a gentle S-curve down to the finish
pieces.push({
  kind: 'track',
  points: [{ p: [0, 1.5, -60.5] }, { p: [-2.5, 1.25, -68] }, { p: [-4, 0.85, -76], bank: -6 }, { p: [-2.5, 0.4, -84], bank: 6 }, { p: [0, 0, -91.5] }],
  width: 6, mat: 'marble', lip: 'brass', lipHeight: 0.14, underside: { kind: 'keel' },
});
// Skill shortcut: narrow brass beam straight to the finish
pieces.push({ kind: 'track', points: [{ p: [4.4, 1.5, -59.5] }, { p: [6.2, 0.75, -75.5] }, { p: [8, 0, -91.5] }], width: 0.9, thickness: 0.4, mat: 'brass', lip: false, step: 0.6, underside: { kind: 'keel' } });

// Finish plaza
pieces.push({ kind: 'block', pos: [4, -0.6, -98], size: [14, 1.2, 13], mat: 'marble', bevel: 0.05 });
pieces.push({ kind: 'block', pos: [4, -2.2, -98], size: [12.4, 2, 11.4], mat: 'marbleGrey', bevel: 0.12 });
pieces.push({ kind: 'spire', pos: [4, -3.1, -98], radius: 6.8, depth: 26, aspect: 1.1, mat: 'rock', seed: 49 });
for (const x of [-2.4, 10.4]) for (let k = 0; k < 3; k++) pieces.push({ kind: 'column', pos: [x, 0, -93 - k * 4.5], height: 6.4, radius: 0.42, mat: 'marble' });
pieces.push({ kind: 'arch', pos: [4, 0, -104.2], span: 6, pier: 1.4, height: 8, thickness: 1.0, mat: 'marble', collide: true });

export const dawnAtelier: LevelDef = {
  id: 'dawn-atelier',
  name: 'Dawn Atelier',
  subtitle: 'First light on white marble',
  index: 1,
  theme: {
    hdri: 'qwantani_sunrise_puresky',
    sunAzimuth: 52,
    sunElevation: 15,
    exposure: 1.15,
    sunIntensity: 6.0,
    sunColor: '#ffb48c',
    envIntensity: 1.1,
    fogColor: '#efc4b8',
    fogDensity: 0.0006,
    fogHeight: -10,
    fogFalloff: 0.012,
    clouds: { height: -26, thickness: 60, coverage: 0.5, color: '#ffe0d6', density: 0.9 },
    grade: { lift: [-0.01, -0.008, 0.03], gamma: [1.02, 1.0, 1.0], gain: [1.06, 0.99, 0.94], saturation: 1.08, contrast: 1.16, temperature: 0.1, shadows: [-0.02, -0.012, 0.05], highlights: [0.035, 0.012, -0.01] },
    accent: '#ffc6a6',
    music: 'atelier',
    ambient: 'motes',
    bloom: 0.55,
    godrays: 0.9,
    scenery: { mountains: { distance: 1600, depth: 2000, base: -110, height: 620, mat: 'rock', tint: '#a294a4', rotation: 2.1 } },
  },
  start: { pos: [0, 0, 3], yaw: 0 },
  finish: { pos: [4, 0, -99] },
  gems: [
    [1.5, 0.5, -14],
    [-4.5, 2.0, -44],
    [2.5, 2.0, -57],
  ],
  checkpoints: [{ pos: [0, 1.5, -40], yaw: 0 }],
  pieces,
  signs: [
    { pos: [-3.6, 0, -1.5], yaw: 18, title: 'Roll', text: 'W A S D or the left stick' },
    { pos: [3.6, 0, -1.5], yaw: -18, title: 'Look', text: 'Move the mouse or the right stick' },
    { pos: [-2.9, 0, -18], yaw: 12, title: 'Gems', text: 'Collect every gem to open the portal' },
    { pos: [3.4, 1.5, -46.4], yaw: -12, title: 'Jump', text: 'Space or A — leap the gap' },
    { pos: [-3.6, 0, -93], yaw: 20, title: 'Finish', text: 'Roll into the light to finish' },
  ],
  killY: -20,
  par: { diamond: 12.7, gold: 14.3, silver: 17.4 }, // clean autopilot golden replay 12.44 s × 1.02 / 1.15 / 1.4
  autopilot: [
    { p: [0, 0, -6] },
    { p: [1.5, 0, -14], r: 0.6 },
    { p: [0, 0, -24] },
    { p: [0, 1.5, -36] },
    { p: [-4.5, 1.5, -44], r: 0.6, speed: 0.6 },
    { p: [0, 1.5, -42.5], r: 0.7, speed: 0.55 },
    { p: [0, 1.5, -47.3], r: 0.7, speed: 0.6, jump: true },
    { p: [2.5, 1.5, -57], r: 0.6, speed: 0.6 },
    { p: [-2.5, 1.25, -68] },
    { p: [-4, 0.85, -76] },
    { p: [-2.5, 0.4, -84] },
    { p: [0, 0, -91.5] },
    { p: [4, 0, -99] },
  ],
  shots: [
    { name: 'start', pos: [4.5, 2.4, 9], look: [0, 0.8, -6] },
    { name: 'marble', pos: [0.75, 0.42, 3.9], look: [0, 0.22, 3.0] },
    { name: 'ramp', pos: [6.5, 4.2, -20], look: [0, 1.5, -40] },
    { name: 'overview', pos: [24, 16, -46], look: [0, -1, -66] },
    { name: 'gap', pos: [-5, 3.4, -38], look: [1, 1.2, -56] },
    { name: 'finish', pos: [-6, 3.5, -82], look: [4, 1, -99] },
  ],
};
