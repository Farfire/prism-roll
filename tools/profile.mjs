#!/usr/bin/env node
// CPU profile of the golden replay between two session ticks (CDP Profiler), top functions by self time.
//   node tools/profile.mjs [--level id] [--from 1900] [--to 2200] [--quality high]
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { launch, waitLoaded, frames, ROOT } from './harness.mjs';

const args = process.argv.slice(2);
const arg = (k, d) => { const i = args.indexOf(`--${k}`); return i >= 0 ? args[i + 1] : d; };
const level = arg('level', 'golden-causeway');
const from = Number(arg('from', 1900)), to = Number(arg('to', 2200));
const { app, page } = await launch({ level, quality: arg('quality', 'high'), width: 1512, height: 982, extraEnv: { PRISM_UNCAPPED: '1' } });
try {
  await waitLoaded(page);
  await frames(page, 30);
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Profiler.enable');
  await cdp.send('Profiler.setSamplingInterval', { interval: 200 });
  await page.evaluate((e) => window.__prism.playReplay(e), readFileSync(join(ROOT, 'replays', `${level}.json`), 'utf8'));
  await page.waitForFunction((t) => window.__prism.state().tick >= t, from, { timeout: 60000, polling: 'raf' });
  await cdp.send('Profiler.start');
  await page.waitForFunction((t) => window.__prism.state().tick >= t, to, { timeout: 60000, polling: 'raf' });
  const { profile } = await cdp.send('Profiler.stop');
  const self = new Map();
  const dt = profile.timeDeltas;
  const byId = new Map(profile.nodes.map((n) => [n.id, n]));
  for (let i = 0; i < profile.samples.length; i++) {
    const n = byId.get(profile.samples[i]);
    const cf = n.callFrame;
    const key = `${cf.functionName || '(anon)'} ${cf.url.split('/').pop()}:${cf.lineNumber}`;
    self.set(key, (self.get(key) ?? 0) + (dt[i] ?? 0) / 1000);
  }
  const total = [...self.values()].reduce((a, b) => a + b, 0);
  console.log(`profiled ${total.toFixed(0)} ms`);
  for (const [k, v] of [...self.entries()].sort((a, b) => b[1] - a[1]).slice(0, 25)) console.log(`${v.toFixed(1).padStart(8)} ms  ${k}`);
} finally {
  await app.close();
}
