#!/usr/bin/env node
// E2E against the packaged app (or the dev build with --dev): clean console, WebGL2, level loads,
// the marble can be driven with the keyboard, restart and respawn work.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { launch, waitLoaded, frames, ROOT } from './harness.mjs';

const dev = process.argv.includes('--dev');
const results = [];
const check = (name, ok, info = '') => { results.push({ name, ok, info }); console.log(`${ok ? '✓' : '✗'} ${name}${info ? ` — ${info}` : ''}`); };

const { app, page, logs } = await launch({ packaged: !dev, level: 'golden-causeway', quality: 'high', width: 1280, height: 720 });
let failed = false;
const remote = [];
page.on('request', (r) => { const u = r.url(); if (!/^(file|data|blob|devtools):/.test(u)) remote.push(u); });
try {
  await waitLoaded(page, 180000);
  const st = await page.evaluate(() => window.__prism.state());
  check('WebGL2 context created', st.gl === true);
  check('level loaded', st.loaded === true && st.level === 'golden-causeway');
  await frames(page, 30);
  const hud = await page.evaluate(() => document.querySelector('.hud-timer')?.textContent ?? '');
  check('HUD renders the timer', /\d\d:\d\d\.\d{3}/.test(hud), hud);

  // countdown → GO, then hold W for a second: the marble must move forward (-Z)
  await page.waitForFunction(() => window.__prism.state().state === 'playing', null, { timeout: 10000 });
  const z0 = (await page.evaluate(() => window.__prism.state())).pos[2];
  await page.keyboard.down('KeyW');
  await page.waitForTimeout(1200);
  await page.keyboard.up('KeyW');
  const z1 = (await page.evaluate(() => window.__prism.state())).pos[2];
  check('keyboard rolls the marble forward', z1 < z0 - 2, `Δz=${(z1 - z0).toFixed(2)}`);

  // jump
  const y0 = (await page.evaluate(() => window.__prism.state())).pos[1];
  await page.keyboard.press('Space');
  await page.waitForTimeout(250);
  const y1 = (await page.evaluate(() => window.__prism.state())).pos[1];
  check('space jumps', y1 > y0 + 0.4, `Δy=${(y1 - y0).toFixed(2)}`);

  // hold-R restart returns to the start
  await page.waitForTimeout(800);
  await page.keyboard.down('KeyR');
  await page.waitForTimeout(600);
  await page.keyboard.up('KeyR');
  await frames(page, 5);
  const s2 = await page.evaluate(() => window.__prism.state());
  check('hold R restarts the level', s2.tick < 240 && Math.abs(s2.pos[2] - 3) < 0.5, `tick=${s2.tick} z=${s2.pos[2].toFixed(2)}`);

  // forced fall-out respawns
  await page.waitForFunction(() => window.__prism.state().state === 'playing', null, { timeout: 10000 });
  await page.evaluate(() => { const m = window.__prism.play.session.marble; m.p.set(30, -40, 0); });
  await frames(page, 10);
  const s3 = await page.evaluate(() => window.__prism.state());
  check('falling out respawns', s3.respawns >= 1 && s3.pos[1] > -1, `respawns=${s3.respawns}`);

  // golden replay through the real renderer (4× speed via a fixed frame step)
  const rep = readFileSync(join(ROOT, 'replays/golden-causeway.json'), 'utf8');
  await page.evaluate((r) => { window.__prism.fixedDt = 1 / 30; window.__prism.playReplay(r); }, rep);
  await page.waitForFunction(() => window.__prism.state().state === 'finished', null, { timeout: 90000 }).catch(() => undefined);
  const s4 = await page.evaluate(() => window.__prism.state());
  check('golden replay finishes in the renderer', s4.state === 'finished' && s4.gems === s4.totalGems, `state=${s4.state} gems=${s4.gems}/${s4.totalGems} t=${Number(s4.time).toFixed(2)}`);
  await page.evaluate(() => { window.__prism.fixedDt = 0; });

  check('offline: no network requests', remote.length === 0, remote.slice(0, 3).join(' '));
  const bad = logs.filter((l) => l.type === 'error' || l.type === 'pageerror' || l.type === 'warning');
  check('no console errors or warnings', bad.length === 0, bad.slice(0, 3).map((b) => b.text.slice(0, 160)).join(' | '));
} catch (e) {
  check('e2e run', false, String(e));
} finally {
  await app.close();
}
// Menu flow: boot without a level → main menu → Play → intro → skip → countdown → playing
{
  const { app: app2, page: p2, logs: logs2 } = await launch({ packaged: !dev, quality: 'medium', width: 1280, height: 720 });
  try {
    await waitLoaded(p2, 180000);
    await p2.waitForFunction(() => window.__prism.mode === 'menu', null, { timeout: 30000 });
    const btns = await p2.evaluate(() => [...document.querySelectorAll('.screen-main .btn')].map((b) => b.textContent));
    check('main menu renders', btns.length === 5, btns.join(', '));
    const au = await p2.evaluate(() => ({ state: window.__prism.audio.ctx?.state, mood: window.__prism.audio.moodId }));
    check('audio context running with menu music', au.state === 'running' && au.mood === 'menu', JSON.stringify(au));
    await p2.keyboard.press('Enter');
    await frames(p2, 20);
    const intro = await p2.evaluate(() => window.__prism.play.intro >= 0);
    check('Play starts the intro flyover', intro);
    await p2.keyboard.press('Enter');
    await p2.waitForFunction(() => window.__prism.state().state === 'playing', null, { timeout: 10000 });
    check('intro skips into the countdown and GO', true);
    await p2.evaluate(() => window.__prism.pause());
    const paused = await p2.evaluate(() => [window.__prism.mode, window.__prism.menus.current]);
    check('pause menu opens', paused[0] === 'paused' && paused[1] === 'pause', paused.join('/'));
    await p2.keyboard.press('ArrowDown'); await p2.keyboard.press('ArrowDown'); await p2.keyboard.press('ArrowDown');
    await p2.keyboard.press('Enter');
    await frames(p2, 10);
    const back = await p2.evaluate(() => [window.__prism.mode, window.__prism.menus.current]);
    check('quit to menu from pause', back[0] === 'menu' && back[1] === 'main', back.join('/'));
    const bad2 = logs2.filter((l) => l.type === 'error' || l.type === 'pageerror' || l.type === 'warning');
    check('menu flow: no console errors or warnings', bad2.length === 0, bad2.slice(0, 3).map((b) => b.text.slice(0, 160)).join(' | '));
  } catch (e) {
    check('menu flow run', false, String(e));
  } finally {
    await app2.close();
  }
}
failed = results.some((r) => !r.ok);
console.log(`\n${results.filter((r) => r.ok).length}/${results.length} checks passed`);
process.exit(failed ? 1 : 0);
