#!/usr/bin/env node
// A/B frame cost at a frozen gameplay moment: plays the golden replay to a tick, freezes the sim,
// then measures the average frame time with parts of the scene toggled off.
//   node tools/ab.mjs [--level id] [--tick 2060] [--quality high]
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { launch, waitLoaded, frames, ROOT } from './harness.mjs';

const args = process.argv.slice(2);
const arg = (k, d) => { const i = args.indexOf(`--${k}`); return i >= 0 ? args[i + 1] : d; };
const level = arg('level', 'golden-causeway');
const tick = Number(arg('tick', 2060));
const { app, page } = await launch({ level, quality: arg('quality', 'high'), width: 1512, height: 982, extraEnv: { PRISM_UNCAPPED: '1' } });
const measure = async () => {
  await frames(page, 20);
  return page.evaluate(() => new Promise((res) => {
    const ts = [];
    let last = performance.now();
    const f = () => { const n = performance.now(); ts.push(n - last); last = n; if (ts.length < 150) requestAnimationFrame(f); else { ts.sort((a, b) => a - b); res({ avg: ts.reduce((a, b) => a + b, 0) / ts.length, p90: ts[Math.floor(ts.length * 0.9)] }); } };
    requestAnimationFrame(f);
  }));
};
const from = Number(arg('from', 1950)), to = Number(arg('to', 2150));
const rep = readFileSync(join(ROOT, 'replays', `${level}.json`), 'utf8');
const window_ = async (code) => page.evaluate(async ({ rep, from, to, code }) => {
  const a = window.__prism, p = a.play, e = a.engine;
  a.playReplay(rep);
  if (code) new Function('p', 'e', 'a', code)(a.play, e, a);
  await new Promise((r) => { const f = () => (a.state().tick >= from ? r(null) : requestAnimationFrame(f)); requestAnimationFrame(f); });
  const ts = [];
  let last = performance.now();
  await new Promise((r) => { const f = () => { const n = performance.now(); ts.push(n - last); last = n; if (a.state().tick < to) requestAnimationFrame(f); else r(null); }; requestAnimationFrame(f); });
  ts.sort((x, y) => x - y);
  return { avg: ts.reduce((x, y) => x + y, 0) / ts.length, p90: ts[Math.floor(ts.length * 0.9)], n: ts.length };
}, { rep, from, to, code });
try {
  await waitLoaded(page);
  await frames(page, 30);
  const toggles = {
    baseline: '',
    'no hud': "document.getElementById('hud').style.display = 'none'",
    'hud back': "document.getElementById('hud').style.display = ''",
    'no vfx': 'p.vfx.group.visible = false',
    'vfx back': 'p.vfx.group.visible = true',
    'no cube': 'p.marble.cubeEvery = 0',
  };
  for (const [name, code] of Object.entries(toggles)) {
    const r = await window_(code);
    console.log(`${name.padEnd(12)} avg ${r.avg.toFixed(2)} ms  p90 ${r.p90.toFixed(2)} ms  (${r.n} frames)`);
  }
} finally {
  await app.close();
}
