// Tunes `at` (timer seconds) on autopilot waypoints for levels with timed movers: a greedy search,
// one timed waypoint at a time, for the earliest value that keeps the run clean up to the next timed
// waypoint (or the finish). Skipped unless PRISM_TUNE=<level id>. Prints the values to paste.
import { describe, it } from 'vitest';
import { writeFileSync } from 'node:fs';
import { LEVELS } from '../../src/levels';
import { compileLevel } from '../../src/level/compile';
import { GameSession } from '../../src/game/session';
import { Autopilot } from '../../src/game/autopilot';
import { TICK_RATE } from '../../src/physics/constants';

const id = process.env.PRISM_TUNE;

describe.skipIf(!id)('tune autopilot timing', () => {
  it(String(id), () => {
    const def = LEVELS.find((l) => l.id === id)!;
    const wps = def.autopilot.map((w) => ({ ...w }));
    // waypoints with a hand-set at (> 0) are fixed; at: 0 marks one to tune
    const timed = wps.map((w, i) => (w.at === 0 ? i : -1)).filter((i) => i >= 0);
    const L = compileLevel(def);
    // run until the bot passes waypoint `until` (or finishes); returns clean?
    const run = (until: number) => {
      const s = new GameSession(L);
      const bot = new Autopilot(wps);
      while (s.tick < 200 * TICK_RATE) {
        s.step(bot.next(s));
        if (s.respawns > 0) return { ok: false, t: s.time };
        if (s.finished || bot.idx > until) return { ok: true, t: s.time };
      }
      return { ok: false, t: s.time };
    };
    const log: string[] = [];
    timed.forEach((wi, k) => {
      const next = k + 1 < timed.length ? timed[k + 1] - 1 : wps.length;
      let found = -1;
      for (let at = 0; at < 30; at += 0.05) {
        wps[wi].at = Math.round(at * 100) / 100;
        if (run(next).ok) { found = wps[wi].at!; break; }
      }
      log.push(`wp ${wi} at ${found}`);
      if (found < 0) wps[wi].at = 0;
    });
    const full = run(wps.length);
    log.push(`full run clean=${full.ok} time=${full.t.toFixed(3)}`);
    writeFileSync(`test-results/tune-${id}.txt`, log.join('\n'));
  }, 1800000);
});
