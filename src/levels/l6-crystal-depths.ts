import type { LevelDef, Piece } from '../level/types';

// Crystal Depths — a vast sinkhole cavern under the night sky, walled in dark rock and lit by
// amethyst and quartz crystals. Gravity surfaces (dark stone with luminous engraved lines) let you
// roll up a quarter-pipe onto a sheer wall, ride it across a chasm and roll back down to the floor.
// Then a slick crystal-ice bridge to the finish. Skill shortcut: the narrow beam across the hall.

const pieces: Piece[] = [];

// crystal cluster: pointed prisms leaning out from a point (render + collision, kept off the path)
const cluster = (x: number, y: number, z: number, n: number, h: number, mat: string, seed: number) => {
  for (let i = 0; i < n; i++) {
    const a = seed * 1.7 + i * 2.39;
    const r = i === 0 ? 0 : 0.3 + (i % 3) * 0.28;
    const hh = h * (i === 0 ? 1.05 : 0.45 + ((seed * 7 + i * 13) % 10) / 18);
    const tilt = i === 0 ? 6 : 16 + ((seed + i * 5) % 4) * 8;
    pieces.push({
      kind: 'crystal', pos: [x + Math.cos(a) * r, y - 0.15, z + Math.sin(a) * r], height: hh, radius: 0.2 + (i % 3) * 0.08 + hh * 0.05,
      rot: [Math.sin(a) * tilt, 0, -Math.cos(a) * tilt], mat, seed: seed * 10 + i,
    });
  }
};

// Start ledge
pieces.push({ kind: 'block', pos: [0, -0.6, 1], size: [10, 1.2, 10], mat: 'slate', bevel: 0.06 });
pieces.push({ kind: 'spire', pos: [0, -1.2, 1], radius: 5.6, depth: 24, mat: 'slate', seed: 101 });
cluster(-4, 0, 4.5, 6, 2.6, 'amethyst', 1);
cluster(4.2, 0, -2.5, 5, 2.0, 'quartz', 2);

// Approach
pieces.push({ kind: 'track', points: [{ p: [0, 0, -4] }, { p: [1, 0, -13] }, { p: [-2, 0, -22] }], width: 6, mat: 'slate', lip: 'darkMarble', lipHeight: 0.2, underside: { kind: 'keel' } });

// Gravity quarter-pipe up onto the wall (centre x=-1: floor x -5..-1, arc to vertical at x=3, y=4)
pieces.push({ kind: 'track', profile: 'quarterR', points: [{ p: [-1, 0, -22] }, { p: [-1, 0, -32] }], width: 8, thickness: 0.6, mat: 'gravity', surface: 'gravity', lip: false, underside: { kind: 'keel' } });
// The wall over the chasm (face at x = 3)
pieces.push({ kind: 'block', pos: [3.6, 4, -42], size: [1.2, 14, 20.4], mat: 'gravity', surface: 'gravity', bevel: 0.05 });
pieces.push({ kind: 'block', pos: [5.4, 4, -42], size: [2.4, 18, 24], mat: 'rock', bevel: 0.3 });
// ...and back down to the floor
pieces.push({ kind: 'track', profile: 'quarterR', points: [{ p: [-1, 0, -52] }, { p: [-1, 0, -62] }], width: 8, thickness: 0.6, mat: 'gravity', surface: 'gravity', lip: false, underside: { kind: 'keel' } });
cluster(-6.5, -3, -42, 7, 4, 'amethyst', 3);

// Crystal hall
pieces.push({ kind: 'track', points: [{ p: [-2, 0, -62] }, { p: [-2, 0, -72] }, { p: [0, 0, -80] }], width: 6, mat: 'slate', lip: 'darkMarble', lipHeight: 0.2, underside: { kind: 'keel' } });
pieces.push({ kind: 'block', pos: [0, -0.6, -87], size: [16, 1.2, 14], mat: 'slate', bevel: 0.06 });
pieces.push({ kind: 'spire', pos: [0, -1.2, -87], radius: 8.6, depth: 30, aspect: 1.14, mat: 'slate', seed: 103 });
cluster(-6.4, 0, -82, 6, 3.2, 'amethyst', 4);
cluster(6.6, 0, -84, 5, 2.6, 'quartz', 5);
cluster(-6.2, 0, -92, 5, 3.6, 'quartz', 6);
cluster(6.4, 0, -92.5, 7, 3.0, 'amethyst', 7);

// Crystal-ice bridge (slick), S-curving down to the finish island; walled so slides are survivable
pieces.push({
  kind: 'track', points: [{ p: [0, 0, -94] }, { p: [3, -0.6, -102] }, { p: [-3, -1.4, -112] }, { p: [0, -2, -120] }],
  width: 4, mat: 'ice', surface: 'ice', lip: 'quartz', lipHeight: 0.45, lipWidth: 0.3, underside: { kind: 'keel' },
});
// Shortcut beam straight across
pieces.push({ kind: 'track', points: [{ p: [-0.4, 0, -94] }, { p: [-0.2, -1, -107] }, { p: [0, -2, -120] }], width: 0.8, thickness: 0.35, mat: 'darkMarble', lip: false, step: 0.5 });
// Finish island
pieces.push({ kind: 'block', pos: [0, -2.6, -126], size: [12, 1.2, 12], mat: 'slate', bevel: 0.06 });
pieces.push({ kind: 'spire', pos: [0, -3.2, -126], radius: 6.6, depth: 24, mat: 'slate', seed: 105 });
cluster(-4.6, -2, -131.5, 6, 3.4, 'amethyst', 8);
cluster(4.8, -2, -131, 6, 3.0, 'quartz', 9);

// Cavern roof: overlapping rock masses (spires hang downward, so they read as a lumpy ceiling with
// stalactites). Kept well above the course; tips near the centre line stop above y = 24.
{
  let seed = 101;
  for (let x = -96; x <= 96; x += 32) {
    for (let z = 50; z >= -200; z -= 30) {
      const j = (seed * 37) % 11;
      const centre = Math.abs(x) < 20;
      pieces.push({ kind: 'spire', pos: [x + (j - 5), 52 + (j % 4) * 3, z + ((j * 7) % 9) - 4], radius: 21, depth: centre ? 14 + (j % 5) : 22 + j * 2, aspect: 0.8 + (j % 4) * 0.15, mat: 'slate', seed: seed++, rotY: j * 31 });
    }
  }
  // a few long stalactites off the line of play
  for (const [x, z, d] of [[-22, -20, 34], [24, -55, 30], [-26, -95, 38], [20, -122, 28], [-18, 10, 26]] as const) {
    pieces.push({ kind: 'spire', pos: [x, 46, z], radius: 3.2, depth: d, aspect: 1.1, mat: 'slate', seed: seed++ });
  }
}

export const crystalDepths: LevelDef = {
  id: 'crystal-depths',
  name: 'Crystal Depths',
  subtitle: 'Where gravity bends to the stone',
  index: 6,
  theme: {
    hdri: 'qwantani_night_puresky',
    // a deep night sky through the sinkhole (the HDRI's hazy lavender read as a flat disc)
    skyTint: '#4a4f8c',
    sunAzimuth: 205,
    sunElevation: 38,
    exposure: 0.8,
    sunIntensity: 2.0,
    sunColor: '#a9c2ff',
    envIntensity: 0.55,
    fogColor: '#140f2c',
    fogDensity: 0.006,
    fogHeight: -6,
    fogFalloff: 0.02,
    clouds: { height: -48, thickness: 40, coverage: 0, color: '#3c3478', density: 0.7 },
    grade: { lift: [0.005, -0.004, 0.03], gamma: [0.99, 0.98, 1.03], gain: [1.0, 0.97, 1.1], saturation: 1.15, contrast: 1.18, temperature: -0.3, shadows: [-0.01, -0.01, 0.05], highlights: [0.03, 0.0, 0.02] },
    accent: '#c3a6ff',
    music: 'crystal',
    ambient: 'fireflies',
    bloom: 0.75,
    godrays: 0.4,
    night: 1,
    // cavern walls: a close, tall ring of dark rock
    scenery: { mountains: { distance: 90, depth: 360, base: -80, height: 320, mat: 'rock', tint: '#4a4458', rotation: 1.0 } },
  },
  start: { pos: [0, 0, 3], yaw: 0 },
  finish: { pos: [0, -2, -128] },
  gems: [
    [1.2, 0.5, -13],
    [2.5, 5.2, -42],
    [-5.5, 0.5, -88],
    [-2.4, -0.82, -111],
  ],
  checkpoints: [{ pos: [-2, 0, -66], yaw: 0 }],
  pieces,
  signs: [{ pos: [-3.4, 0, -18], yaw: 14, title: 'Gravity Stone', text: 'Glowing lines hold you — roll up the wall' }],
  killY: -24,
  par: { diamond: 18.6, gold: 21, silver: 25.5 }, // clean autopilot golden replay 18.24 s × 1.02 / 1.15 / 1.4
  autopilot: [
    { p: [0, 0, -6] },
    { p: [1.2, 0, -13], r: 0.6 },
    { p: [-2, 0, -21], r: 0.7, speed: 0.6 },
    { p: [-2, 0, -25], speed: 0.6 },
    { p: [2.8, 3.2, -31], r: 1.2, speed: 0.6 },
    { p: [2.8, 5, -42], r: 0.7, speed: 0.6 },
    { p: [2.8, 3.2, -52], r: 1.2, speed: 0.6 },
    { p: [-3, 0, -57], r: 1.0, speed: 0.6 },
    { p: [-2, 0, -64] },
    { p: [-2, 0, -72] },
    { p: [-5.5, 0, -88], r: 0.6, speed: 0.7 },
    { p: [0, 0, -93.5], r: 0.7, speed: 0.5 },
    { p: [3, -0.6, -102], speed: 0.45 },
    { p: [-2.4, -1.4, -111], r: 0.8, speed: 0.4 },
    { p: [0, -2, -120], speed: 0.5 },
    { p: [0, -2, -128] },
  ],
  shots: [
    { name: 'start', pos: [4, 2.6, 8], look: [0, 0.5, -12] },
    { name: 'marble', pos: [0.75, 0.42, 3.9], look: [0, 0.22, 3.0] },
    { name: 'gravity', pos: [-4, 3, -18], look: [2, 3, -36] },
    { name: 'wall', pos: [-6, 6, -36], look: [3, 4, -46] },
    { name: 'overview', pos: [-22, 20, -30], look: [0, -2, -80] },
    { name: 'hall', pos: [7, 3.5, -74], look: [0, 0, -90] },
    { name: 'finish', pos: [7, 2, -100], look: [0, -2, -127] },
  ],
};
