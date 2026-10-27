// Records golden replays with the autopilot: `npm run record [-- -t <level-id>]`.
// Writes replays/<id>.json (encoded input stream). Skipped unless PRISM_RECORD=1.
import { describe, it, expect } from 'vitest';
import { writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { LEVELS } from '../../src/levels';
import { compileLevel } from '../../src/level/compile';
import { GameSession } from '../../src/game/session';
import { Autopilot } from '../../src/game/autopilot';
import { encodeReplay } from '../../src/game/replay';
import { TICK_RATE } from '../../src/physics/constants';

const RECORD = process.env.PRISM_RECORD === '1';
const only = process.env.PRISM_LEVEL;

describe.skipIf(!RECORD)('record golden replays', () => {
  for (const def of LEVELS.filter((l) => !only || l.id === only)) {
    it(def.id, () => {
      const s = new GameSession(compileLevel(def));
      const bot = new Autopilot(def.autopilot);
      const frames = [];
      const limit = 240 * TICK_RATE;
      while (!s.finished && s.tick < limit) {
        const gi = bot.next(s);
        frames.push({ ...gi });
        const before = s.respawns;
        if (process.env.PRISM_TRACE && s.tick % 24 === 0 && s.respawns < 2) {
          const m = s.marble;
          console.log(`t=${(s.tick / 240).toFixed(2)} wp=${bot.idx} p=${m.p.x.toFixed(2)},${m.p.y.toFixed(2)},${m.p.z.toFixed(2)} v=${m.v.x.toFixed(1)},${m.v.y.toFixed(1)},${m.v.z.toFixed(1)} g=${m.grounded} jp=${gi.jumpPressed}`);
        }
        s.step(gi);
        if (process.env.PRISM_TRACE && s.respawns !== before && s.respawns < 3) console.log(`RESPAWN at tick ${s.tick}`);
      }
      const m = s.marble.p;
      console.log(`${def.id}: finished=${s.finished} time=${s.time.toFixed(3)} gems=${s.gemCount}/${s.gems.length} respawns=${s.respawns} wp=${bot.idx}/${def.autopilot.length} pos=${m.x.toFixed(1)},${m.y.toFixed(1)},${m.z.toFixed(1)}`);
      expect(s.finished).toBe(true);
      expect(s.respawns).toBe(0);
      mkdirSync('replays', { recursive: true });
      writeFileSync(join('replays', `${def.id}.json`), encodeReplay({ version: 1, levelId: def.id, time: s.time, ticks: s.timerTicks, frames }));
    }, 600000);
  }
});
