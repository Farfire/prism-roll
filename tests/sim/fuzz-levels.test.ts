// Fuzz every level with seeded random inputs (stick, camera heading, jumps, power-ups): no
// exceptions, no NaN/Infinity, and the marble never ends up out of bounds without a respawn.
// CI runs 300 simulated seconds per level; PRISM_FUZZ_FULL=1 runs the full 10,000 s.
import { describe, it, expect } from 'vitest';
import { LEVELS } from '../../src/levels';
import { compileLevel } from '../../src/level/compile';
import { GameSession, emptyGameInput, quantizeInput } from '../../src/game/session';
import { TICK_RATE } from '../../src/physics/constants';

const SECONDS = process.env.PRISM_FUZZ_FULL === '1' ? 10000 : 300;

function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
}

describe(`fuzz levels (${SECONDS} s each)`, () => {
  for (const def of LEVELS) {
    it(def.id, () => {
      const L = compileLevel(def);
      const R = rng(def.index * 7919);
      let s = new GameSession(L, { skipCountdown: true });
      const gi = emptyGameInput();
      let hold = 0;
      const w = L.world;
      for (let t = 0; t < SECONDS * TICK_RATE; t++) {
        if (hold-- <= 0) {
          // change intent every 0.1–1 s
          hold = Math.floor(24 + R() * 216);
          const a = R() * Math.PI * 2;
          gi.camX = Math.sin(a); gi.camY = 0; gi.camZ = -Math.cos(a);
          gi.moveX = R() < 0.3 ? R() * 2 - 1 : 0;
          gi.moveY = R() < 0.85 ? R() * 2 - 1 : 0;
          gi.jump = R() < 0.3;
        }
        gi.jumpPressed = gi.jump && R() < 0.05;
        gi.usePressed = R() < 0.002;
        s.step(quantizeInput(gi));
        const m = s.marble;
        if (!Number.isFinite(m.p.x + m.p.y + m.p.z + m.v.x + m.v.y + m.v.z + m.w.x + m.w.y + m.w.z)) {
          throw new Error(`non-finite state at tick ${t}`);
        }
        // anything outside the level's bounds must have been respawned this tick
        const out = m.p.y < w.killY - 1 || m.p.x < w.boundsMin.x - 1 || m.p.x > w.boundsMax.x + 1 || m.p.z < w.boundsMin.z - 1 || m.p.z > w.boundsMax.z + 1;
        expect(out, `escaped at tick ${t}: ${m.p.x.toFixed(1)},${m.p.y.toFixed(1)},${m.p.z.toFixed(1)}`).toBe(false);
        if (s.finished) s = new GameSession(L, { skipCountdown: true });
      }
    }, 3_600_000);
  }
});
