#!/usr/bin/env node
// Perf run: plays each level (golden replay if present, else holds forward) at fullscreen size on
// the built-in Retina display and reports the frame-time distribution, draw calls, triangles, heap.
//   node tools/perf.mjs [--level id] [--quality high] [--seconds 20] [--uncapped] [--hide name,name] [--skin id]  (hide = scene objects by name, for A/B costs)
import { writeFileSync, existsSync, readFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { launch, waitLoaded, frames, ROOT } from './harness.mjs';

const args = process.argv.slice(2);
const arg = (k, d) => { const i = args.indexOf(`--${k}`); return i >= 0 ? args[i + 1] : d; };
const quality = arg('quality', 'high');
const seconds = Number(arg('seconds', 20));
const uncapped = args.includes('--uncapped');
const only = arg('level', null);
const qo = arg('qo', null);
const fullscreen = args.includes('--fullscreen');
const levels = only ? [only] : JSON.parse(readFileSync(join(ROOT, 'tools/levels.json'), 'utf8'));
const out = [];
for (const level of levels) {
  const { app, page, logs } = await launch({ level, quality, width: 1512, height: 982, hidden: !args.includes('--visible'), extraEnv: { ...(fullscreen ? { PRISM_FULLSCREEN: '1' } : {}), ...(uncapped ? { PRISM_UNCAPPED: '1' } : {}), ...(qo ? { PRISM_QO: qo } : {}) } });
  try {
    await waitLoaded(page, 180000);
    const hide = arg('hide', '');
    const skin = arg('skin', '');
    if (skin) await page.evaluate((id) => { const p = window.__prism.play; p.marble.setSkin(id); window.__prism.engine.prepareMaterials(); }, skin);
    if (hide) await page.evaluate((names) => { window.__prism.engine.scene.traverse((o) => { if (names.includes(o.name)) o.visible = false; }); }, hide.split(','));
    await frames(page, 60);
    const replayPath = join(ROOT, 'replays', `${level}.json`);
    if (existsSync(replayPath)) {
      const enc = readFileSync(replayPath, 'utf8');
      await page.evaluate((e) => window.__prism.playReplay(e), enc);
    } else {
      await page.evaluate(() => window.__prism.play.restart(true));
      await page.keyboard.down('KeyW');
    }
    await page.evaluate(() => window.__prism.resetFrameStats());
    const heap0 = await page.evaluate(() => performance.memory?.usedJSHeapSize ?? 0);
    let draws = 0, tris = 0;
    for (let t = 0; t < seconds; t += 2) {
      await page.waitForTimeout(2000);
      const s = await page.evaluate(() => window.__prism.state());
      draws = Math.max(draws, s.draws); tris = Math.max(tris, s.tris);
    }
    const stats = await page.evaluate(() => window.__prism.frameStats());
    const heap1 = await page.evaluate(() => performance.memory?.usedJSHeapSize ?? 0);
    const r = { level, quality, ...stats, fps: 1000 / stats.avg, draws, tris, heapMB: heap1 / 1048576, heapDeltaMB: (heap1 - heap0) / 1048576 };
    out.push(r);
    console.log(`${level} [${quality}${qo ? ' ' + qo : ''}] avg ${stats.avg.toFixed(2)} ms (${r.fps.toFixed(0)} fps) p50 ${stats.p50.toFixed(2)} p95 ${stats.p95.toFixed(2)} p99 ${stats.p99.toFixed(2)} draws ${draws} tris ${(tris / 1000).toFixed(0)}k heap ${r.heapMB.toFixed(0)}MB (Δ${r.heapDeltaMB.toFixed(1)})`);
    const spikes = await page.evaluate(() => window.__prism.spikeLog.slice(0, 40));
    if (spikes.length) console.log('  spikes (ms@tick):', spikes.map((x) => `${x.ms}@${x.tick}(cpu${x.cpu})`).join(' '));
    const errs = logs.filter((l) => l.type === 'error' || l.type === 'warning');
    if (errs.length) console.log('  console:', errs.slice(0, 3).map((e) => e.text.slice(0, 150)));
  } finally {
    await app.close();
  }
}
mkdirSync(join(ROOT, 'test-results'), { recursive: true });
writeFileSync(join(ROOT, `test-results/perf-${quality}.json`), JSON.stringify(out, null, 2));
