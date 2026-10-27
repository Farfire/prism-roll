// Save data: best times, medals, unlocked skins, settings and best replays. JSON, versioned with
// migration. Stored through the Electron preload bridge (userData/save.json), or localStorage when
// running in a plain browser (vite dev). Pure data helpers are separate from IO so tests can use them.

import type { QualityName } from '../render/quality';

export const SAVE_VERSION = 5;

export type Medal = 'none' | 'bronze' | 'silver' | 'gold' | 'diamond';
export const MEDALS: Medal[] = ['none', 'bronze', 'silver', 'gold', 'diamond'];

export interface Settings {
  quality: QualityName;
  resScale: number; // multiplier on the preset's resolution scale (0.5–1)
  fpsCap: 0 | 30 | 60 | 120; // 0 = unlimited (vsync)
  /** Scale resolution automatically to hold the frame-rate target (the cap, or 60). */
  dynamicRes: boolean;
  /** Graphics features switched off in the graphics panel. */
  gfxOff: string[];
  fullscreen: boolean;
  fov: number;
  mouseSensitivity: number;
  stickSensitivity: number;
  /** Keyboard steering response (0.5 gentle – 2 snappy). */
  steer: number;
  invertY: boolean;
  autoFollow: boolean;
  cameraShake: boolean;
  motionBlur: boolean;
  masterVolume: number;
  musicVolume: number;
  sfxVolume: number;
  showFps: boolean;
  showSpeed: boolean;
  ghost: boolean;
  autoRepeatJump: boolean;
}

export const DEFAULT_SETTINGS: Settings = {
  quality: 'high', resScale: 1, fpsCap: 0, fullscreen: false, fov: 80, mouseSensitivity: 0.75, stickSensitivity: 1, steer: 1, invertY: false,
  autoFollow: false, cameraShake: true, motionBlur: true, masterVolume: 0.8, musicVolume: 0.6, sfxVolume: 0.8, showFps: true,
  showSpeed: false, dynamicRes: true, gfxOff: [], ghost: true, autoRepeatJump: false,
};

export interface LevelRecord {
  best: number | null; // seconds
  medal: Medal;
  replay: string | null; // encoded replay of the best run
  finishes: number;
}

export interface SaveData {
  version: number;
  settings: Settings;
  levels: Record<string, LevelRecord>;
  skin: string;
  unlockedSkins: string[];
  /** Every course playable regardless of progress (the player chose to unlock them). */
  allLevels?: boolean;
}

export function defaultSave(): SaveData {
  return { version: SAVE_VERSION, settings: { ...DEFAULT_SETTINGS, gfxOff: [] }, levels: {}, skin: 'steel', unlockedSkins: ['steel', 'catseye'] };
}

export function emptyRecord(): LevelRecord {
  return { best: null, medal: 'none', replay: null, finishes: 0 };
}

/** Parse and migrate any older save. Unknown or corrupt input yields a fresh save. */
export function migrateSave(raw: unknown): SaveData {
  const d = defaultSave();
  if (!raw || typeof raw !== 'object') return d;
  const o = raw as Record<string, unknown>;
  const v = typeof o.version === 'number' ? o.version : 1;
  // v1 stored bests as { [levelId]: seconds } under `bests`
  if (v === 1 && o.bests && typeof o.bests === 'object') {
    for (const [id, t] of Object.entries(o.bests as Record<string, unknown>)) {
      if (typeof t === 'number' && isFinite(t)) d.levels[id] = { ...emptyRecord(), best: t, finishes: 1 };
    }
  }
  if (o.settings && typeof o.settings === 'object') {
    const s = o.settings as Record<string, unknown>;
    for (const k of Object.keys(DEFAULT_SETTINGS) as (keyof Settings)[]) {
      if (k in s && typeof s[k] === typeof DEFAULT_SETTINGS[k]) (d.settings as unknown as Record<string, unknown>)[k] = s[k];
    }
  }
  if (o.levels && typeof o.levels === 'object') {
    for (const [id, r] of Object.entries(o.levels as Record<string, Partial<LevelRecord>>)) {
      if (!r || typeof r !== 'object') continue;
      d.levels[id] = {
        best: typeof r.best === 'number' && isFinite(r.best) ? r.best : null,
        medal: MEDALS.includes(r.medal as Medal) ? (r.medal as Medal) : 'none',
        replay: typeof r.replay === 'string' ? r.replay : null,
        finishes: typeof r.finishes === 'number' ? r.finishes : 0,
      };
    }
  }
  // v5: calmer default mouse look (only if the player never changed it)
  if (v < 5 && d.settings.mouseSensitivity === 1) d.settings.mouseSensitivity = 0.75;
  // v4 shows the FPS counter by default (it was off and easy to miss)
  if (v < 4) d.settings.showFps = true;
  if (!Array.isArray(d.settings.gfxOff)) d.settings.gfxOff = [];
  else d.settings.gfxOff = d.settings.gfxOff.filter((x) => typeof x === 'string');
  // v3 made Wet Steel the default; saves still on the old default (Cat's-Eye) move to it
  if (o.allLevels === true) d.allLevels = true;
  if (typeof o.skin === 'string') d.skin = v < 3 && o.skin === 'catseye' ? 'steel' : o.skin;
  if (Array.isArray(o.unlockedSkins)) d.unlockedSkins = [...new Set(['steel', 'catseye', ...o.unlockedSkins.filter((s) => typeof s === 'string')])];
  return d;
}

export function medalFor(time: number, par: { diamond: number; gold: number; silver: number }): Medal {
  if (time <= par.diamond) return 'diamond';
  if (time <= par.gold) return 'gold';
  if (time <= par.silver) return 'silver';
  return 'bronze';
}

export function medalRank(m: Medal): number {
  return MEDALS.indexOf(m);
}

/** Record a finish. Returns whether it was a new personal best. */
export function recordFinish(save: SaveData, levelId: string, time: number, medal: Medal, replay: string | null): boolean {
  const r = (save.levels[levelId] ??= emptyRecord());
  r.finishes++;
  if (medalRank(medal) > medalRank(r.medal)) r.medal = medal;
  const record = r.best === null || time < r.best;
  if (record) {
    r.best = time;
    r.replay = replay;
  }
  return record;
}

/** Skin unlock rules (by medal counts over all levels). */
export const SKIN_UNLOCKS: { id: string; rule: string; check: (s: SaveData, levelIds: string[]) => boolean }[] = [
  { id: 'steel', rule: 'Default', check: () => true },
  { id: 'catseye', rule: 'Default', check: () => true },
  { id: 'crystal', rule: 'Finish any level', check: (s) => Object.values(s.levels).some((r) => r.best !== null) },
  { id: 'chrome', rule: 'Earn 3 gold medals', check: (s) => countMedals(s, 'gold') >= 3 },
  { id: 'obsidian', rule: 'Finish every level', check: (s, ids) => ids.every((id) => s.levels[id]?.best != null) },
  { id: 'opal', rule: 'Earn 6 gold medals', check: (s) => countMedals(s, 'gold') >= 6 },
  { id: 'molten', rule: 'Gold on every level', check: (s, ids) => ids.every((id) => medalRank(s.levels[id]?.medal ?? 'none') >= medalRank('gold')) },
  { id: 'diamond', rule: 'Diamond on every level', check: (s, ids) => ids.every((id) => s.levels[id]?.medal === 'diamond') },
];

function countMedals(s: SaveData, atLeast: Medal): number {
  return Object.values(s.levels).filter((r) => medalRank(r.medal) >= medalRank(atLeast)).length;
}

/** Unlock any newly earned skins; returns their ids. */
export function updateUnlocks(save: SaveData, levelIds: string[]): string[] {
  const fresh: string[] = [];
  for (const u of SKIN_UNLOCKS) {
    if (!save.unlockedSkins.includes(u.id) && u.check(save, levelIds)) {
      save.unlockedSkins.push(u.id);
      fresh.push(u.id);
    }
  }
  return fresh;
}

/** Levels unlock sequentially: a level is open when the previous one has been finished. */
export function isUnlocked(save: SaveData, levelIds: string[], id: string): boolean {
  const i = levelIds.indexOf(id);
  return i <= 0 || !!save.allLevels || save.levels[levelIds[i - 1]]?.best != null;
}

// ---------------------------------------------------------------------------------------------
// IO

interface PrismHost {
  readSave(): Promise<string | null>;
  writeSave(data: string): Promise<boolean>;
  quit(): Promise<void>;
  toggleFullscreen(on?: boolean): Promise<boolean>;
}

export function host(): PrismHost | null {
  return (globalThis as unknown as { prismHost?: PrismHost }).prismHost ?? null;
}

const LS_KEY = 'prism-roll-save';

export async function loadSave(): Promise<SaveData> {
  try {
    const h = host();
    const txt = h ? await h.readSave() : globalThis.localStorage?.getItem(LS_KEY) ?? null;
    return migrateSave(txt ? JSON.parse(txt) : null);
  } catch {
    return defaultSave();
  }
}

let writing: Promise<unknown> = Promise.resolve();

export function writeSave(save: SaveData): Promise<unknown> {
  const txt = JSON.stringify(save);
  // serialise writes so an older snapshot never lands after a newer one
  writing = writing.then(async () => {
    try {
      const h = host();
      if (h) await h.writeSave(txt);
      else globalThis.localStorage?.setItem(LS_KEY, txt);
    } catch (e) {
      console.info('save failed', e);
    }
  });
  return writing;
}
