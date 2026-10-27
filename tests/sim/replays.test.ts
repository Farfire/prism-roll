// Completability: every level's golden replay (recorded by the autopilot, `npm run record`) is
// re-simulated headlessly and must finish the level with every gem collected.
import { describe, it, expect } from 'vitest';
import { readFileSync, existsSync } from 'node:fs';
import { LEVELS } from '../../src/levels';
import { compileLevel } from '../../src/level/compile';
import { GameSession } from '../../src/game/session';
import { decodeReplay } from '../../src/game/replay';
import { TICK_RATE } from '../../src/physics/constants';

describe('golden replays', () => {
  const gemsSeen = new Map<string, Set<number>>();
  for (const def of LEVELS) {
    it(`${def.id} is finished by its golden replay with all gems`, () => {
      const path = `replays/${def.id}.json`;
      expect(existsSync(path), `${path} missing: run npm run record`).toBe(true);
      const r = decodeReplay(readFileSync(path, 'utf8'));
      expect(r.levelId).toBe(def.id);
      const s = new GameSession(compileLevel(def));
      const seen = new Set<number>();
      for (const f of r.frames) {
        s.step(f);
        for (const e of s.events) if (e.type === 'gem') seen.add(e.index);
        if (s.finished) break;
      }
      gemsSeen.set(def.id, seen);
      expect(s.finished).toBe(true);
      expect(s.gemCount).toBe(def.gems.length);
      expect(s.respawns, 'golden replays are clean runs').toBe(0);
      expect(seen.size).toBe(def.gems.length);
      // bit-identical to the recording
      expect(s.timerTicks).toBe(r.ticks);
      // par times are consistent with the proven time
      expect(s.time).toBeLessThan(def.par.gold);
    });
  }

  it('checkpoints and forced fall-outs respawn at the last checkpoint', () => {
    const def = LEVELS.find((l) => (l.checkpoints ?? []).length > 0)!;
    const s = new GameSession(compileLevel(def), { skipCountdown: true });
    const cp = def.checkpoints![0];
    // teleport onto the checkpoint, then fall out of the world
    s.marble.reset(cp.pos[0], cp.pos[1] + 0.25, cp.pos[2]);
    const idle = { moveX: 0, moveY: 0, camX: 0, camY: 0, camZ: -1, jump: false, jumpPressed: false, usePressed: false };
    for (let i = 0; i < 10; i++) s.step(idle);
    expect(s.checkpoint.index).toBe(0);
    s.marble.reset(0, def.killY - 5, 0);
    s.step(idle);
    expect(s.respawns).toBe(1);
    expect(Math.hypot(s.marble.p.x - cp.pos[0], s.marble.p.z - cp.pos[2])).toBeLessThan(0.1);
    // the timer keeps running through respawns
    const t0 = s.timerTicks;
    for (let i = 0; i < TICK_RATE; i++) s.step(idle);
    expect(s.timerTicks).toBe(t0 + TICK_RATE);
  });
});
