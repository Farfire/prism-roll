import type { LevelDef, Piece, MoverSpec } from '../level/types';

// Clockwork Cathedral — a vaulted nave of pale stone and polished walnut, where brass gears the size
// of houses turn behind tall windows and shafts of light cut through the dust. Timing matters:
// a shuttle platform, a sweeping arm, crushing pistons and collapsing floor tiles.
// Skill shortcut: a narrow brass rail along the left wall skips the sweeper hall.

const pieces: Piece[] = [];
const movers: MoverSpec[] = [];

// Nave walls with tall window gaps (light shafts), on both sides
for (const x of [-10.5, 10.5]) {
  for (let z = 6; z > -112; z -= 11) {
    pieces.push({ kind: 'block', pos: [x, 6, z - 4], size: [1.6, 26, 8], mat: 'cathedralStone', bevel: 0.1 });
    pieces.push({ kind: 'block', pos: [x, 17.5, z - 9.5], size: [1.6, 3, 3], mat: 'cathedralStone', bevel: 0.1 });
  }
}
// Vaulted roof: a diaphragm arch over each wall pier, a ceiling on top. Between the arches and the
// wall tops a clerestory gap stays open, so the interior is lit only through windows.
for (let z = 2; z > -112; z -= 11) {
  pieces.push({ kind: 'arch', pos: [0, 12, z], span: 19.4, height: 10.5, thickness: 1.2, pier: 1.4, mat: 'cathedralStone' });
}
pieces.push({ kind: 'block', pos: [0, 23, -54.5], size: [22.2, 1, 125], mat: 'walnut', bevel: 0.1 });
// End wall with a rose window behind the great gear
pieces.push({ kind: 'block', pos: [0, 6, -117], size: [22.6, 34, 1.6], mat: 'cathedralStone', bevel: 0.1 });
// tracery: 12 petals, an inner rosette of 12 short panes and a brass rim of 24 segments
for (let i = 0; i < 24; i++) {
  const a = (i / 24) * 360, r = (a * Math.PI) / 180;
  pieces.push({ kind: 'block', pos: [Math.cos(r) * 5.6, 15 + Math.sin(r) * 5.6, -116.0], size: [0.35, 1.55, 0.35], rot: [0, 0, a], mat: 'brass' });
  if (i % 2) continue;
  pieces.push({ kind: 'block', pos: [Math.cos(r) * 3.7, 15 + Math.sin(r) * 3.7, -116.1], size: [2.5, 1.0, 0.15], rot: [0, 0, a], mat: 'roseGlass' });
  pieces.push({ kind: 'block', pos: [Math.cos(r) * 1.4, 15 + Math.sin(r) * 1.4, -116.1], size: [1.1, 0.5, 0.15], rot: [0, 0, a], mat: 'roseGlass' });
}

// Floor under the nave: a deep dark well (the fall), with a few cross-beams for scale
for (let z = -12; z > -110; z -= 18) pieces.push({ kind: 'block', pos: [0, -9, z], size: [19.4, 1.2, 1.4], mat: 'walnut', bevel: 0.1 });

// Start dais
pieces.push({ kind: 'block', pos: [0, -0.6, 1], size: [10, 1.2, 10], mat: 'walnut', bevel: 0.05, topMat: 'walnut' });
pieces.push({ kind: 'block', pos: [0, -2.2, 1], size: [9, 2, 9], mat: 'darkMarble', bevel: 0.1 });
// Shuttle platform across the first gap (start edge z=-4, landing edge z=-19)
movers.push({ type: 'path', pos: [0, -0.3, -6], path: [[0, 0, 0], [0, 0, -11]], period: 7, blocks: [{ pos: [0, 0, 0], size: [4, 0.6, 4], mat: 'brass', bevel: 0.06 }] });
// Landing hall
pieces.push({ kind: 'block', pos: [0, -0.6, -24], size: [10, 1.2, 10], mat: 'walnut', bevel: 0.05 });
pieces.push({ kind: 'block', pos: [0, -2.2, -24], size: [9, 2, 9], mat: 'darkMarble', bevel: 0.1 });
pieces.push({ kind: 'track', points: [{ p: [0, 0, -29] }, { p: [0, 0, -33] }], width: 4, mat: 'walnut', lip: 'brass', lipHeight: 0.14 });
// Sweeper hall: a brass arm turning over a round walnut floor
pieces.push({ kind: 'block', pos: [0, -0.6, -40], size: [14, 1.2, 14], mat: 'walnut', bevel: 0.05 });
pieces.push({ kind: 'block', pos: [0, -2.2, -40], size: [13, 2, 13], mat: 'darkMarble', bevel: 0.1 });
pieces.push({ kind: 'column', pos: [0, 0, -40], height: 1.2, radius: 0.5, mat: 'brass', collide: true });
movers.push({
  type: 'rotate', pos: [0, 0.55, -40], axis: [0, 1, 0], speed: 60,
  blocks: [{ pos: [0, 0, 0], size: [13, 0.5, 0.5], mat: 'brass', bevel: 0.08 }, { pos: [6.3, 0.35, 0], size: [0.6, 1.1, 0.8], mat: 'danger', bevel: 0.08 }, { pos: [-6.3, 0.35, 0], size: [0.6, 1.1, 0.8], mat: 'danger', bevel: 0.08 }],
});
// Shortcut rail along the left wall, from the landing hall straight to the piston corridor
pieces.push({ kind: 'track', points: [{ p: [-4.6, 0, -28.6] }, { p: [-8.2, 0, -36] }, { p: [-8.2, 0, -44] }, { p: [-2.2, 0, -48.4] }], width: 0.85, thickness: 0.35, mat: 'brass', lip: false, step: 0.5 });

// Piston corridor (crushers from above, telegraphed by a slow creep before the slam)
pieces.push({
  kind: 'track', points: [{ p: [0, 0, -47] }, { p: [0, 0, -57] }, { p: [0, 0, -67] }], width: 5, mat: 'walnut', lip: 'brass', lipHeight: 0.4, lipWidth: 0.3,
  underside: { kind: 'arches', spacing: 10, depth: 14, mat: 'darkMarble' },
});
[-52, -57.5, -63].forEach((z, i) => {
  movers.push({
    type: 'piston', pos: [0, 3.0, z], axis: [0, -1, 0], travel: 2.55, period: 3.2, phase: i * 0.55,
    blocks: [{ pos: [0, 0, 0], size: [4.4, 0.8, 2.6], mat: 'danger', bevel: 0.06 }, { pos: [0, 2.2, 0], size: [0.6, 3.6, 0.6], mat: 'brass', bevel: 0.05 }],
  });
});
// Collapsing tile bridge to the finish
pieces.push({ kind: 'block', pos: [0, -0.6, -71], size: [8, 1.2, 8], mat: 'walnut', bevel: 0.05 });
for (let k = 0; k < 6; k++) {
  movers.push({ type: 'collapse', pos: [0, -0.25, -77 - k * 3.05], blocks: [{ pos: [0, 0, 0], size: [3.6, 0.5, 3], mat: 'walnut', bevel: 0.06 }] });
}
pieces.push({ kind: 'block', pos: [0, -0.6, -100], size: [14, 1.2, 14], mat: 'walnut', bevel: 0.05 });
pieces.push({ kind: 'block', pos: [0, -2.2, -100], size: [13, 2, 13], mat: 'darkMarble', bevel: 0.1 });
for (const x of [-5.6, 5.6]) for (const z of [-94.5, -105.5]) pieces.push({ kind: 'column', pos: [x, 0, z], height: 8, radius: 0.5, mat: 'cathedralStone', capital: true });

// Giant decorative gears behind the windows and above the finish (render + harmless collision)
const gear = (pos: [number, number, number], axis: [number, number, number], R: number, teeth: number, speed: number, thick: number) => {
  const blocks: NonNullable<MoverSpec['blocks']> = [];
  const ax = axis[0] !== 0 ? 'x' : axis[2] !== 0 ? 'z' : 'y';
  for (let i = 0; i < teeth; i++) {
    const a = (i / teeth) * Math.PI * 2;
    const c = Math.cos(a), s = Math.sin(a);
    const at = (r: number): [number, number, number] => (ax === 'x' ? [0, c * r, s * r] : ax === 'z' ? [c * r, s * r, 0] : [c * r, 0, s * r]);
    const rot = (deg: number): [number, number, number] => (ax === 'x' ? [deg, 0, 0] : ax === 'z' ? [0, 0, deg] : [0, -deg, 0]);
    const tSize: [number, number, number] = ax === 'x' ? [thick, R * 0.22, R * 0.2] : ax === 'z' ? [R * 0.22, R * 0.2, thick] : [R * 0.22, thick, R * 0.2];
    blocks.push({ pos: at(R), size: tSize, rot: rot((a * 180) / Math.PI), mat: 'gearBrass', bevel: 0.05 });
    const rim: [number, number, number] = ax === 'x' ? [thick * 0.8, R * 0.18, (2 * Math.PI * R) / teeth * 1.05] : ax === 'z' ? [R * 0.18, (2 * Math.PI * R) / teeth * 1.05, thick * 0.8] : [R * 0.18, thick * 0.8, (2 * Math.PI * R) / teeth * 1.05];
    blocks.push({ pos: at(R * 0.86), size: rim, rot: rot((a * 180) / Math.PI), mat: 'gearBrass', bevel: 0.03 });
    if (i % (teeth / 6) === 0) {
      const sp: [number, number, number] = ax === 'x' ? [thick * 0.5, R * 0.75, R * 0.08] : ax === 'z' ? [R * 0.75, R * 0.08, thick * 0.5] : [R * 0.75, thick * 0.5, R * 0.08];
      blocks.push({ pos: at(R * 0.42), size: sp, rot: rot((a * 180) / Math.PI), mat: 'gearBrass', bevel: 0.03 });
    }
  }
  movers.push({ type: 'rotate', pos, axis, speed, blocks });
};
gear([-15.5, 8, -20], [1, 0, 0], 7, 24, 9, 1.2);
gear([15.5, 6, -46], [1, 0, 0], 6, 18, -12, 1.2);
gear([-15.5, 10, -74], [1, 0, 0], 8, 24, 7, 1.2);
gear([0, 12.5, -112], [0, 0, 1], 8.5, 30, 6, 1.4);

export const clockworkCathedral: LevelDef = {
  id: 'clockwork-cathedral',
  name: 'Clockwork Cathedral',
  subtitle: 'Walnut, brass and the turning of time',
  index: 5,
  theme: {
    hdri: 'kloppenheim_07_puresky',
    sunAzimuth: 78,
    sunElevation: 26,
    exposure: 1.0,
    sunIntensity: 4.6,
    sunColor: '#ffd29a',
    envIntensity: 0.85,
    fogColor: '#3b2a1d',
    fogDensity: 0.0045,
    fogHeight: -4,
    fogFalloff: 0.03,
    clouds: { height: -40, thickness: 50, coverage: 0, color: '#ffe6c8', density: 0.9 },
    grade: { lift: [-0.006, -0.008, -0.004], gamma: [1.02, 1.0, 0.97], gain: [1.08, 1.0, 0.9], saturation: 1.08, contrast: 1.18, temperature: 0.22, shadows: [-0.01, -0.006, 0.012], highlights: [0.04, 0.02, -0.03] },
    accent: '#f2c47a',
    music: 'clockwork',
    ambient: 'motes',
    bloom: 0.55,
    godrays: 1.2,
    scenery: { mountains: { distance: 1500, depth: 1800, base: -120, height: 560, mat: 'rock', tint: '#9c8a7c', rotation: 0.3 } },
  },
  start: { pos: [0, 0, 3], yaw: 0 },
  finish: { pos: [0, 0, -102] },
  gems: [
    [3.5, 0.5, -24],
    [-5, 0.5, -36],
    [0, 0.5, -57.5],
    [0, 0.5, -89],
  ],
  checkpoints: [{ pos: [0, 0, -26.5], yaw: 0 }, { pos: [0, 0, -71], yaw: 0 }],
  movers,
  pieces,
  signs: [
    { pos: [3.6, 0, -1.5], yaw: -18, title: 'Timing', text: 'Wait for the shuttle, mind the arm' },
    { pos: [3.2, 0, -68.6], yaw: -16, title: 'Keep Moving', text: 'The tiles fall soon after you touch them' },
  ],
  killY: -14,
  par: { diamond: 20.7, gold: 23.3, silver: 28.4 }, // clean autopilot golden replay 20.27 s × 1.02 / 1.15 / 1.4
  autopilot: [
    // shuttle rests at the dais for timer 4.32–4.88 s and at the landing for 7.82–8.38 s
    { p: [0, 0, -3.2], at: 4.0, r: 0.5, speed: 0.4 },
    { p: [0, 0, -6], r: 0.6, speed: 0.35, at: 7.9, ride: true },
    { p: [0, 0, -20.5], r: 0.8, speed: 0.6 },
    { p: [3.5, 0, -24], r: 0.6, speed: 0.5 },
    { p: [0, 0, -31.5], at: 0, r: 0.5, speed: 0.4 },
    { p: [-5, 0, -36], r: 0.6, speed: 0.6 },
    { p: [0, 0, -47.5], r: 0.8, speed: 0.6 },
    { p: [0, 0, -49], at: 0, r: 0.5, speed: 0.4 },
    { p: [0, 0, -57.5], r: 0.6 },
    { p: [0, 0, -67] },
    { p: [0, 0, -74] },
    { p: [0, 0, -89], r: 0.6 },
    { p: [0, 0, -102] },
  ],
  shots: [
    { name: 'start', pos: [4, 2.6, 8], look: [0, 0.5, -12] },
    { name: 'marble', pos: [0.75, 0.42, 3.9], look: [0, 0.22, 3.0] },
    { name: 'sweeper', pos: [6, 4, -30], look: [0, 0, -42] },
    { name: 'pistons', pos: [3.5, 2.2, -45], look: [0, 1, -62] },
    { name: 'overview', pos: [0, 15, 10], look: [0, -2, -50] },
    { name: 'tiles', pos: [4, 2.5, -69], look: [0, -0.5, -88] },
    { name: 'finish', pos: [-6, 4, -84], look: [0, 3, -108] },
  ],
};
