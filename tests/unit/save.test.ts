import { describe, it, expect } from 'vitest';
import { migrateSave, defaultSave, medalFor, recordFinish, updateUnlocks, isUnlocked, SAVE_VERSION } from '../../src/game/save';

describe('save data', () => {
  it('returns a fresh save for garbage input', () => {
    for (const raw of [null, 42, 'x', [], { version: 'nope' }]) expect(migrateSave(raw)).toEqual(defaultSave());
  });

  it('migrates v1 bests and keeps valid settings only', () => {
    const s = migrateSave({ version: 1, bests: { a: 40.5, b: 'bad' }, settings: { fov: 90, invertY: 'yes', bogus: 1 } });
    expect(s.version).toBe(SAVE_VERSION);
    expect(s.levels.a.best).toBe(40.5);
    expect(s.levels.b).toBeUndefined();
    expect(s.settings.fov).toBe(90);
    expect(s.settings.invertY).toBe(false);
    expect((s.settings as unknown as Record<string, unknown>).bogus).toBeUndefined();
  });

  it('round-trips through JSON', () => {
    const s = defaultSave();
    recordFinish(s, 'lvl', 33.3, 'gold', 'replay');
    expect(migrateSave(JSON.parse(JSON.stringify(s)))).toEqual(s);
  });

  it('assigns medals by par time', () => {
    const par = { diamond: 30, gold: 34, silver: 40 };
    expect(medalFor(29.9, par)).toBe('diamond');
    expect(medalFor(33, par)).toBe('gold');
    expect(medalFor(39, par)).toBe('silver');
    expect(medalFor(99, par)).toBe('bronze');
  });

  it('keeps the best time, best medal and best replay', () => {
    const s = defaultSave();
    expect(recordFinish(s, 'l', 40, 'silver', 'r1')).toBe(true);
    expect(recordFinish(s, 'l', 45, 'bronze', 'r2')).toBe(false);
    expect(s.levels.l).toEqual({ best: 40, medal: 'silver', replay: 'r1', finishes: 2 });
    expect(recordFinish(s, 'l', 30, 'diamond', 'r3')).toBe(true);
    expect(s.levels.l.replay).toBe('r3');
  });

  it('unlocks levels sequentially and skins by medals', () => {
    const s = defaultSave();
    const ids = ['a', 'b', 'c'];
    expect(isUnlocked(s, ids, 'a')).toBe(true);
    expect(isUnlocked(s, ids, 'b')).toBe(false);
    recordFinish(s, 'a', 10, 'gold', null);
    expect(isUnlocked(s, ids, 'b')).toBe(true);
    expect(updateUnlocks(s, ids)).toEqual(['crystal']);
    expect(updateUnlocks(s, ids)).toEqual([]);
  });
});
