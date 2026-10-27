import type { LevelDef, Piece } from '../level/types';

// Rain City — a speed run across rain-soaked rooftops at night, high above a city sunk in cloud.
// Wet stone with puddles, slick wet steel, chains of boost pads, a street to leap, a long narrow
// beam taken at speed, and a final gap only Super Speed can clear.
// Skill shortcut: a narrow girder from the boost descent straight to roof B, skipping the turn.

const pieces: Piece[] = [];

// rooftop: a wet basalt roof slab on top of a tall lit tower
const roof = (x: number, top: number, z: number, sx: number, sz: number) => {
  pieces.push({ kind: 'block', pos: [x, top - 0.6, z], size: [sx, 1.2, sz], mat: 'basalt', bevel: 0.05 });
  pieces.push({ kind: 'block', pos: [x, top - 1.2 - 30, z], size: [sx - 0.8, 60, sz - 0.8], mat: 'windows', bevel: 0.1 });
};

roof(0, 20, 1, 10, 10);
// Boost chain down the first descent (constant slope 0.1875 so the joints are seamless)
const yAt = (z: number) => 20 - (-4 - z) * 0.1875;
const seg = (z0: number, z1: number, boost: boolean) => pieces.push({
  kind: 'track', points: [{ p: [0, yAt(z0), z0] }, { p: [0, yAt(z1), z1] }], width: 5, mat: boost ? 'boost' : 'basalt', surface: boost ? 'boost' : undefined,
  lip: 'wetSteel', lipHeight: 0.25, lipWidth: 0.3, underside: { kind: 'keel' },
});
seg(-4, -10, false); seg(-10, -14, true); seg(-14, -24, false); seg(-24, -28, true); seg(-28, -36, false);
// Slick wet-steel banked turn to the left (walled)
pieces.push({
  kind: 'track', points: [{ p: [0, 14, -36] }, { p: [0, 13.7, -44] }, { p: [-6, 13.3, -50], bank: -14 }, { p: [-14, 12.9, -52] }, { p: [-22, 12.6, -52] }, { p: [-30, 12.5, -52] }],
  width: 5, mat: 'wetSteel', surface: 'ice', lip: 'basalt', lipHeight: 0.6, lipWidth: 0.4, underside: { kind: 'keel' },
});
// Shortcut girder (narrow, unwalled) from the descent's left edge down to roof B
pieces.push({ kind: 'track', points: [{ p: [-2.3, yAt(-28), -28] }, { p: [-18, 12.8, -40] }, { p: [-34.4, 10, -52] }], width: 0.85, thickness: 0.35, mat: 'wetSteel', lip: false, step: 0.5, underside: { kind: 'keel' } });
// Roof B across a street (top 10)
roof(-42, 10, -52, 16, 12);
// Long narrow beam to roof C
pieces.push({ kind: 'track', points: [{ p: [-50, 10, -52] }, { p: [-65, 9, -52] }, { p: [-80, 8, -52] }], width: 1.3, thickness: 0.4, mat: 'wetSteel', lip: false, step: 0.6, underside: { kind: 'keel' } });
// Roof C (top 8)
roof(-88, 8, -52, 16, 12);
// Roof D: the finish, across a wide street (top 6)
roof(-88, 6, -74, 16, 14);
// Rooftop furniture: water tanks and vents (off the racing line)
// (the start roof's tank stands ahead of the start camera, not beside it, where it read as a black blob)
for (const [x, y, z] of [[-3.6, 20, -2.4], [-47, 10, -56.4], [-93.5, 8, -47.5], [-82.6, 6, -79]] as [number, number, number][]) {
  pieces.push({ kind: 'column', pos: [x, y, z], height: 2.2, radius: 0.9, mat: 'slate', collide: true, capital: false });
}

// The city below: lit towers sinking into cloud (render + collision, all well below the course)
let k = 0;
for (let gx = -118; gx <= 26; gx += 13) {
  for (let gz = 18; gz >= -112; gz -= 13) {
    k++;
    const nearPath = (Math.abs(gx) < 9 && gz > -40) || (gz < -40 && gz > -64 && gx < 0 && gx > -100) || (gx < -76 && gx > -100 && gz < -40 && gz > -90);
    if (nearPath) continue;
    const h = 30 + ((k * 37) % 23);
    const top = -6 + ((k * 53) % 11);
    pieces.push({ kind: 'block', pos: [gx + ((k * 7) % 5) - 2, top - h / 2, gz + ((k * 11) % 5) - 2], size: [7 + (k % 4), h, 7 + ((k * 3) % 4)], mat: 'windows', bevel: 0.1 });
  }
}

export const rainCity: LevelDef = {
  id: 'rain-city',
  name: 'Rain City',
  subtitle: 'Neon, rain and a long way down',
  index: 7,
  theme: {
    hdri: 'qwantani_night_puresky',
    sunAzimuth: -140,
    sunElevation: 32,
    exposure: 1.05,
    sunIntensity: 2.2,
    sunColor: '#9fb8ff',
    envIntensity: 0.32,
    fogColor: '#2c2433',
    fogDensity: 0.0022,
    fogHeight: -8,
    fogFalloff: 0.02,
    clouds: { height: -46, thickness: 40, coverage: 0, color: '#4a5878', density: 1.0 },
    grade: { lift: [-0.005, 0.0, 0.025], gamma: [1.0, 1.0, 1.02], gain: [1.05, 1.0, 1.02], saturation: 1.15, contrast: 1.22, temperature: -0.15, shadows: [-0.015, 0.0, 0.04], highlights: [0.05, 0.02, -0.03] },
    accent: '#ffb36a',
    music: 'rain',
    ambient: 'rain',
    bloom: 0.8,
    godrays: 0.2,
    night: 0.5,
    // the rest of the city: lit towers out to the haze, instead of mountains
    scenery: { lamps: { offset: 2.8, every: 1 }, skyline: { center: [-45, 0, -40], inner: 210, outer: 620, count: 200, base: -100, minTop: -20, maxTop: 45 } },
  },
  start: { pos: [0, 20, 3], yaw: 0 },
  finish: { pos: [-88, 6, -77] },
  gems: [
    [1.2, 17.9, -18],
    [-14, 13.4, -52],
    [-42, 10.5, -48.5],
    [-65, 9.5, -52],
    [-92.5, 8.5, -56],
  ],
  powerups: [{ type: 'superSpeed', pos: [-88, 8.5, -54] }],
  checkpoints: [{ pos: [-38, 10, -52], yaw: -90 }, { pos: [-84, 8, -52], yaw: -90 }],
  pieces,
  signs: [{ pos: [3.4, 20, -1.6], yaw: -18, title: 'Super Speed', text: 'The last street is too wide to roll' }],
  killY: -40,
  par: { diamond: 18.6, gold: 21, silver: 25.5 }, // clean autopilot golden replay 18.24 s × 1.02 / 1.15 / 1.4
  autopilot: [
    { p: [0, 20, -6] },
    { p: [1.2, 17.6, -18], r: 0.7 },
    { p: [0, 14, -36] },
    { p: [0, 13.7, -44], speed: 0.85 },
    { p: [-6, 13.3, -50], speed: 0.85 },
    { p: [-14, 12.9, -52], r: 0.8, speed: 0.85 },
    { p: [-30, 12.5, -52] },
    { p: [-42, 10, -48.5], r: 0.7, speed: 0.6 },
    { p: [-48.5, 10, -52], r: 0.5, speed: 0.4 },
    { p: [-65, 9, -52], r: 0.7, speed: 0.6 },
    { p: [-80, 8, -52], speed: 0.6 },
    { p: [-88, 8, -54], r: 0.6, speed: 0.5 },
    { p: [-92.5, 8, -56], r: 0.6, speed: 0.5 },
    { p: [-88, 8, -50], r: 0.6, speed: 0.4, wait: 0.2 },
    { p: [-88, 8, -56.6], r: 0.5, speed: 0.55, use: true },
    { p: [-88, 6, -77] },
  ],
  shots: [
    { name: 'start', pos: [4, 23, 8], look: [0, 17, -14] },
    { name: 'marble', pos: [0.75, 20.42, 3.9], look: [0, 20.22, 3.0] },
    { name: 'boost', pos: [3, 19.5, -8], look: [0, 15, -30] },
    { name: 'turn', pos: [4, 17, -36], look: [-14, 12.5, -52] },
    { name: 'overview', pos: [-30, 34, 0], look: [-50, 4, -60] },
    { name: 'beam', pos: [-48, 12, -48], look: [-70, 8.5, -52] },
    { name: 'finish', pos: [-78, 11, -50], look: [-88, 6, -79] },
  ],
};
