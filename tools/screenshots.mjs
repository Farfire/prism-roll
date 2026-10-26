#!/usr/bin/env node
// Screenshot runner: for each level, capture its predefined camera poses (+ a gameplay frame).
//   node tools/screenshots.mjs [--level id] [--quality high] [--out shots/dir] [--width 1920 --height 1080]
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { launch, waitLoaded, frames, ROOT } from './harness.mjs';

const args = process.argv.slice(2);
const arg = (k, d) => { const i = args.indexOf(`--${k}`); return i >= 0 ? args[i + 1] : d; };
const quality = arg('quality', 'high');
const out = join(ROOT, arg('out', `shots/${quality}`));
const width = Number(arg('width', 1920)), height = Number(arg('height', 1080));
const only = arg('level', null);
const gameplay = !args.includes('--no-gameplay');
mkdirSync(out, { recursive: true });

const levels = only ? [only] : (await import('./levels.json', { with: { type: 'json' } }).catch(() => ({ default: ['golden-causeway'] }))).default;

for (const level of levels) {
  const { app, page, logs } = await launch({ level, quality, width, height });
  try {
    await waitLoaded(page);
    await frames(page, 30);
    const shots = await page.evaluate(() => window.__prism.play.level.def.shots ?? []);
    if (gameplay) {
      // a gameplay frame from the default chase camera after the countdown
      await page.evaluate(() => { window.__prism.play.restart(true); });
      await frames(page, 90);
      await page.screenshot({ path: join(out, `${level}--play.png`) });
    }
    for (const s of shots) {
      await page.evaluate((s) => window.__prism.setCameraPose(s.pos, s.look), s);
      await frames(page, 45);
      await page.screenshot({ path: join(out, `${level}--${s.name}.png`) });
    }
    const errs = logs.filter((l) => l.type === 'error' || l.type === 'pageerror' || l.type === 'warning');
    console.log(level, `${shots.length + (gameplay ? 1 : 0)} shots`, errs.length ? `${errs.length} console errors/warnings` : 'clean');
    for (const e of errs.slice(0, 10)) console.log('  ', e.type, e.text.slice(0, 300));
  } finally {
    await app.close();
  }
}
