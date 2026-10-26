import { describe, it, expect } from 'vitest';
import { LEVELS } from '../../src/levels';
import { compileLevel, validateLevel } from '../../src/level/compile';
import { GameSession, emptyGameInput } from '../../src/game/session';

describe('level data', () => {
  for (const def of LEVELS) {
    it(`${def.id}: validates, compiles and the marble rests stably at the start`, () => {
      validateLevel(def);
      const L = compileLevel(def);
      expect(L.geom.triCount).toBeGreaterThan(100);
      const s = new GameSession(L, { skipCountdown: true });
      const inp = emptyGameInput();
      for (let i = 0; i < 240 * 2; i++) s.step(inp);
      expect(s.respawns).toBe(0);
      expect(s.marble.grounded).toBe(true);
      expect(s.marble.v.length()).toBeLessThan(1e-3);
      expect(Math.abs(s.marble.p.y - (def.start.pos[1] + 0.2))).toBeLessThan(0.05);
    });
  }

  it('rejects invalid levels with clear errors', () => {
    const bad = { ...LEVELS[0], gems: [], killY: 100 };
    expect(() => validateLevel(bad)).toThrow(/at least one gem[\s\S]*killY/);
  });
});
