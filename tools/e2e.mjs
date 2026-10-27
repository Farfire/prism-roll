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

  // §12.5 manual-style checks (back to live input after the replay)
  await page.evaluate(() => { window.__prism.play.playback = null; window.__prism.play.restart(true); });
  await frames(page, 10);
  // window resize: the canvas follows and keeps rendering
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1000, 640));
  await frames(page, 20);
  const sz = await page.evaluate(() => [window.innerWidth, document.getElementById('view').width]);
  check('resize: canvas follows the window', sz[0] < 1100 && sz[1] > 0, `inner ${sz[0]} canvas ${sz[1]}`);
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1280, 720));
  // rapid restart spam: 20 restarts in quick succession leave a sane state
  for (let i = 0; i < 20; i++) await page.evaluate(() => window.__prism.play.restart(true));
  await frames(page, 10);
  const sr = await page.evaluate(() => window.__prism.state());
  check('restart spam: clean state', sr.state === 'playing' && sr.respawns === 0 && Math.abs(sr.pos[2] - 3) < 0.6, `tick=${sr.tick}`);
  // pause mid-air: the marble freezes in the air and resumes
  await page.keyboard.press('Space');
  await page.waitForTimeout(150);
  await page.evaluate(() => { window.__prism.play.paused = true; });
  const y0p = (await page.evaluate(() => window.__prism.state())).pos[1];
  await page.waitForTimeout(400);
  const y1p = (await page.evaluate(() => window.__prism.state())).pos[1];
  await page.evaluate(() => { window.__prism.play.paused = false; });
  await page.waitForTimeout(600);
  const y2p = (await page.evaluate(() => window.__prism.state())).pos[1];
  check('pause mid-air freezes and resumes', y0p > 0.35 && Math.abs(y1p - y0p) < 1e-6 && y2p < y0p, `y ${y0p.toFixed(2)} → ${y1p.toFixed(2)} → ${y2p.toFixed(2)}`);
  // respawn while a power-up is held: the slot is restored to the checkpoint's state, no crash
  await page.evaluate(() => { const s = window.__prism.play.session; s.slot = 'superJump'; s.featherUntil = s.tick + 1000; window.__prism.play.requestRespawn(); });
  await frames(page, 10);
  const pr = await page.evaluate(() => { const s = window.__prism.play.session; return { slot: s.slot, feather: s.tick < s.featherUntil, respawns: s.respawns }; });
  check('respawn with a power-up active', pr.respawns >= 1 && !pr.feather, JSON.stringify(pr));
  // gamepad hot-plug (virtual pad): stick input rolls the marble, unplug stops it
  await page.evaluate(() => window.__prism.play.restart(true));
  await frames(page, 5);
  const gz0 = (await page.evaluate(() => window.__prism.state())).pos[2];
  await page.evaluate(() => { window.__prism.input.virtualPad = { axes: [0, -1, 0, 0], buttons: [] }; });
  await page.waitForTimeout(900);
  await page.evaluate(() => { window.__prism.input.virtualPad = null; });
  const gz1 = (await page.evaluate(() => window.__prism.state())).pos[2];
  const dev = await page.evaluate(() => window.__prism.input.lastDevice);
  check('gamepad hot-plug drives the marble', gz1 < gz0 - 1.5 && dev === 'pad', `Δz=${(gz1 - gz0).toFixed(2)} device=${dev}`);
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
    await app2.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.executeJavaScript("window.dispatchEvent(new Event('blur'))"));
    await frames(p2, 5);
    const fb = await p2.evaluate(() => window.__prism.mode);
    check('focus loss auto-pauses', fb === 'paused', fb);
    if (fb === 'paused') await p2.evaluate(() => window.__prism.resume());
    await frames(p2, 5);
    await p2.evaluate(() => window.__prism.pause());
    const paused = await p2.evaluate(() => [window.__prism.mode, window.__prism.menus.current]);
    check('pause menu opens', paused[0] === 'paused' && paused[1] === 'pause', paused.join('/'));
    // Resume, Restart, Settings, Graphics panel, Quit to Menu
    for (let k = 0; k < 4; k++) await p2.keyboard.press('ArrowDown');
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
// Graphics panel: F2 opens it while the game runs, effect switches apply live, and a preset change
// reloads the app straight back into the same level with the panel open.
{
  const { app: app3, page: p3, logs: logs3 } = await launch({ packaged: !dev, quality: 'medium', width: 1280, height: 720 });
  try {
    await p3.waitForFunction(() => window.__prism?.state?.().loaded, null, { timeout: 120000 });
    await p3.evaluate(() => window.__prism.playLevel('golden-causeway'));
    await frames(p3, 30);
    await p3.keyboard.press('F2');
    await frames(p3, 5);
    const open = await p3.evaluate(() => !document.querySelector('.gfx').classList.contains('hidden') && window.__prism.mode === 'play');
    check('F2 opens the graphics panel without pausing', open);
    await p3.getByText('Shadows', { exact: true }).click();
    await frames(p3, 5);
    const off = await p3.evaluate(() => window.__prism.engine.off.has('shadows') && window.__prism.engine.csm?.lights.every((l) => !l.castShadow));
    check('panel switches effects live (shadows off)', off);
    await p3.getByText('Shadows', { exact: true }).click();
    await p3.getByText('Low', { exact: true }).click({ noWaitAfter: true });
    await p3.waitForFunction(() => window.__prism?.state?.().loaded && window.__prism.engine.quality.name === 'low', null, { timeout: 120000 });
    await frames(p3, 10);
    const back = await p3.evaluate(() => [window.__prism.play?.level.def.id, window.__prism.mode, !document.querySelector('.gfx').classList.contains('hidden')]);
    check('preset change reloads into the same level, panel open', back[0] === 'golden-causeway' && back[1] === 'play' && back[2], back.join('/'));
    const bad3 = logs3.filter((l) => l.type === 'error' || l.type === 'pageerror' || l.type === 'warning');
    check('graphics panel: no console errors or warnings', bad3.length === 0, bad3.slice(0, 3).map((b) => b.text.slice(0, 160)).join(' | '));
  } catch (e) {
    check('graphics panel run', false, String(e));
  } finally {
    await app3.close();
  }
}
// Playtest regressions: unlock-all in level select, and keyboard steering that ramps in.
{
  const { app: app4, page: p4 } = await launch({ packaged: !dev, quality: 'low', width: 1280, height: 720 });
  try {
    await p4.waitForFunction(() => window.__prism?.state?.().loaded, null, { timeout: 120000 });
    // the test save persists across runs: start locked again
    await p4.evaluate(() => { window.__prism.save.allLevels = false; window.__prism.save.levels = {}; window.__prism.menus.show('levels', true); });
    await frames(p4, 10);
    const lockedBefore = await p4.evaluate(() => document.querySelectorAll('.level-card.locked').length);
    await p4.getByText('Unlock all courses', { exact: true }).click();
    await frames(p4, 10);
    const lockedAfter = await p4.evaluate(() => document.querySelectorAll('.level-card.locked').length);
    check('unlock all courses opens every level', lockedBefore > 0 && lockedAfter === 0, `${lockedBefore} -> ${lockedAfter}`);
    // keyboard steering ramps in (not full deflection on the first tick)
    const ramp = await p4.evaluate(() => {
      const inp = window.__prism.input;
      inp.down.add('KeyW');
      const seq = [];
      for (let i = 0; i < 60; i++) seq.push(inp.moveSmoothed(1 / 240)[1]);
      inp.down.delete('KeyW');
      return [seq[0], seq[59]];
    });
    check('keyboard steering ramps in smoothly', ramp[0] > 0 && ramp[0] < 0.1 && ramp[1] > 0.9, ramp.map((v) => v.toFixed(3)).join(' -> '));
  } catch (e) {
    check('playtest regressions run', false, String(e));
  } finally {
    await app4.close();
  }
}
failed = results.some((r) => !r.ok);
console.log(`\n${results.filter((r) => r.ok).length}/${results.length} checks passed`);
process.exit(failed ? 1 : 0);
