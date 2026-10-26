// Shared Playwright/Electron harness for screenshots, E2E and perf runs (local, needs a GPU).
import { _electron as electron } from 'playwright';
import { existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const PACKAGED = join(ROOT, 'release/mac-arm64/PRISM ROLL.app/Contents/MacOS/PRISM ROLL');

export async function launch({ level, quality = 'high', width = 1600, height = 900, packaged = false, hidden = true, extraEnv = {} } = {}) {
  const env = {
    ...process.env,
    PRISM_TEST: '1',
    PRISM_HIDDEN: hidden ? '1' : '0',
    PRISM_WIDTH: String(width),
    PRISM_HEIGHT: String(height),
    ...(level ? { PRISM_LEVEL: level } : {}),
    PRISM_QUALITY: quality,
    ...extraEnv,
  };
  const opts = packaged
    ? { executablePath: PACKAGED, env }
    : { args: [join(ROOT, 'dist-electron/main.cjs')], env, cwd: ROOT };
  if (packaged && !existsSync(PACKAGED)) throw new Error('packaged app not built: run npm run build:mac');
  const app = await electron.launch(opts);
  const page = await app.firstWindow();
  const logs = [];
  page.on('console', (m) => logs.push({ type: m.type(), text: m.text() }));
  page.on('pageerror', (e) => logs.push({ type: 'pageerror', text: String(e?.stack ?? e) }));
  return { app, page, logs };
}

export async function waitLoaded(page, timeout = 120000) {
  await page.waitForFunction(() => {
    const p = window.__prism;
    return p && p.play && p.state().loaded;
  }, null, { timeout, polling: 200 });
}

export async function frames(page, n) {
  await page.evaluate((n) => new Promise((res) => {
    let k = 0;
    const f = () => (++k >= n ? res(null) : requestAnimationFrame(f));
    requestAnimationFrame(f);
  }), n);
}
