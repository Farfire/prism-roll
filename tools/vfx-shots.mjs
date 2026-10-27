#!/usr/bin/env node
// VFX screenshots, each frozen mid-animation: rolling dust, landing impact, jump, gem burst,
// checkpoint pillar, finish celebration, respawn. node tools/vfx-shots.mjs [--level id]
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { launch, waitLoaded, frames, ROOT } from './harness.mjs';

const args = process.argv.slice(2);
const level = args.includes('--level') ? args[args.indexOf('--level') + 1] : 'golden-causeway';
const out = join(ROOT, 'shots/vfx');
mkdirSync(out, { recursive: true });
const { app, page, logs } = await launch({ level, quality: 'high', width: 1600, height: 900 });
const shot = async (name) => page.screenshot({ path: join(out, `${level}--${name}.png`) });
try {
  await waitLoaded(page);
  await page.evaluate(() => { window.__prism.play.restart(true); });
  await frames(page, 20);
  // rolling dust: roll forward for a second
  await page.keyboard.down('KeyW');
  await page.waitForTimeout(1100);
  await shot('rolling');
  await page.keyboard.up('KeyW');
  await page.waitForTimeout(600);
  // jump puff
  await page.keyboard.press('Space');
  await frames(page, 6);
  await shot('jump');
  await page.waitForTimeout(900);
  // landing impact: drop from 4 units
  await page.evaluate(() => { const m = window.__prism.play.session.marble; m.p.y += 4; m.v.set(0, -2, 0); });
  await page.waitForFunction(() => window.__prism.play.session.marble.grounded, null, { timeout: 5000 });
  await frames(page, 5);
  await shot('landing');
  // gem burst, checkpoint pillar, finish confetti and respawn, triggered in front of the camera
  const ahead = async (fn, wait, name) => {
    await page.evaluate(fn);
    await frames(page, wait);
    await shot(name);
    await frames(page, 90);
  };
  await ahead(() => { const a = window.__prism; const m = a.play.session.marble; a.play.vfx.gem(m.p.x, m.p.y + 0.6, m.p.z - 2.5, new (a.play.trailColor.constructor)('#3d8bff')); }, 8, 'gem');
  await ahead(() => { const a = window.__prism; const m = a.play.session.marble; a.play.vfx.checkpoint(m.p.x, m.p.y - 0.2, m.p.z - 3.5); }, 14, 'checkpoint');
  await ahead(() => { const a = window.__prism; const m = a.play.session.marble; a.play.vfx.finish(m.p.x, m.p.y - 0.2, m.p.z - 6); }, 50, 'finish');
  await ahead(() => { window.__prism.play.requestRespawn(); window.__prism.play.respawnFade = 1; const a = window.__prism; const m = a.play.session.marble; a.play.vfx.respawn(m.p.x, m.p.y, m.p.z, a.play.trailColor); }, 10, 'respawn');
  const bad = logs.filter((l) => l.type === 'error' || l.type === 'pageerror' || l.type === 'warning');
  console.log(bad.length ? `${bad.length} console errors/warnings` : 'clean');
  for (const e of bad.slice(0, 8)) console.log('  ', e.type, e.text.slice(0, 300));
} finally {
  await app.close();
}
