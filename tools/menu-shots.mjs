#!/usr/bin/env node
// Menu screenshots: main menu over the orbiting level, level select, marbles, settings, pause, finish.
//   node tools/menu-shots.mjs [--out shots/menus]
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { launch, waitLoaded, frames, ROOT } from './harness.mjs';

const args = process.argv.slice(2);
const out = join(ROOT, args.includes('--out') ? args[args.indexOf('--out') + 1] : 'shots/menus');
mkdirSync(out, { recursive: true });
const { app, page, logs } = await launch({ quality: 'high', width: 1600, height: 900 });
const shot = async (name) => { await frames(page, 30); await page.screenshot({ path: join(out, `${name}.png`) }); };
try {
  await waitLoaded(page);
  await page.waitForFunction(() => window.__prism.mode === 'menu', null, { timeout: 30000 });
  await frames(page, 60);
  await shot('main');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await shot('levels');
  await page.keyboard.press('Escape');
  await frames(page, 5);
  await page.keyboard.press('ArrowDown'); await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await shot('marbles');
  await page.keyboard.press('Escape');
  await frames(page, 5);
  await page.keyboard.press('ArrowDown'); await page.keyboard.press('ArrowDown'); await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await shot('settings');
  await page.keyboard.press('Escape');
  await frames(page, 5);
  const mode0 = await page.evaluate(() => [window.__prism.mode, window.__prism.menus.current]);
  console.log('after back:', mode0);
  // Play: intro flyover, skip it, then pause
  await page.keyboard.press('Enter');
  await frames(page, 40);
  await shot('intro');
  await page.keyboard.press('Enter');
  await frames(page, 200);
  await shot('countdown');
  await page.evaluate(() => window.__prism.pause());
  await shot('pause');
  await page.evaluate(() => window.__prism.resume());
  // finish screen (synthetic info, for layout only)
  await page.evaluate(() => {
    const a = window.__prism;
    a.mode = 'finish';
    a.menus.showFinish({ level: a.play.level.def, time: 36.482, medal: 'gold', record: true, previousBest: 39.1, replay: false, unlocked: ['Clear Crystal'], hasNext: true });
  });
  await frames(page, 120);
  await shot('finish');
  const bad = logs.filter((l) => l.type === 'error' || l.type === 'pageerror' || l.type === 'warning');
  console.log(bad.length ? `${bad.length} console errors/warnings` : 'clean');
  for (const e of bad.slice(0, 8)) console.log('  ', e.type, e.text.slice(0, 300));
} finally {
  await app.close();
}
