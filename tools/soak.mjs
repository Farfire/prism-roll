#!/usr/bin/env node
// Soak test: automated restarts and level switches for N minutes. Logs JS heap and GPU resource
// counts (geometries, textures, programs) after every level load, so leaks show as growth across
// repeated visits to the same level.   node tools/soak.mjs [--minutes 15]
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { launch, waitLoaded, frames, ROOT } from './harness.mjs';

const args = process.argv.slice(2);
const minutes = Number(args.includes('--minutes') ? args[args.indexOf('--minutes') + 1] : 15);
const levels = JSON.parse(readFileSync(join(ROOT, 'tools/levels.json'), 'utf8'));
const { app, page, logs } = await launch({ level: levels[0], quality: 'high', width: 1280, height: 720 });
const rows = [];
try {
  await waitLoaded(page);
  const t0 = Date.now();
  let i = 0;
  while (Date.now() - t0 < minutes * 60000) {
    const id = levels[i % levels.length];
    await page.evaluate((id) => window.__prism.loadLevel(id).then(() => window.__prism.play.restart(true)), id);
    // a few restarts and some driving on each visit
    for (let k = 0; k < 3; k++) {
      await page.keyboard.down('KeyW');
      await frames(page, 90);
      await page.keyboard.up('KeyW');
      await page.evaluate(() => window.__prism.play.restart(true));
      await frames(page, 20);
    }
    const m = await page.evaluate(() => {
      const r = window.__prism.engine.renderer.info;
      return { heapMB: (performance.memory?.usedJSHeapSize ?? 0) / 1048576, geometries: r.memory.geometries, textures: r.memory.textures, programs: r.programs?.length ?? 0 };
    });
    rows.push({ visit: i, level: id, minute: (Date.now() - t0) / 60000, ...m });
    console.log(`${String(i).padStart(3)} ${id.padEnd(20)} heap ${m.heapMB.toFixed(0)} MB  geo ${m.geometries}  tex ${m.textures}  prog ${m.programs}`);
    i++;
  }
  // compare the first and last visit of each level
  const byLevel = {};
  for (const r of rows) (byLevel[r.level] ??= []).push(r);
  const growth = Object.entries(byLevel).filter(([, v]) => v.length > 1).map(([l, v]) => ({ level: l, geo: v.at(-1).geometries - v[0].geometries, tex: v.at(-1).textures - v[0].textures, heap: v.at(-1).heapMB - v[0].heapMB }));
  console.log('growth first→last visit:', JSON.stringify(growth));
  const errs = logs.filter((l) => l.type === 'error' || l.type === 'pageerror');
  console.log(errs.length ? `${errs.length} console errors` : 'no console errors');
  mkdirSync(join(ROOT, 'test-results'), { recursive: true });
  writeFileSync(join(ROOT, 'test-results/soak.json'), JSON.stringify({ rows, growth }, null, 2));
} finally {
  await app.close();
}
