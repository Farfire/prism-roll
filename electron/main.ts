// Electron main process: hardened window, native fullscreen, app menu, save files in userData.
import { app, BrowserWindow, Menu, ipcMain, shell, session } from 'electron';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';
import { readFileSync, writeFileSync, renameSync, mkdirSync, existsSync } from 'node:fs';

const isTest = process.env.PRISM_TEST === '1';
const hidden = process.env.PRISM_HIDDEN === '1';
app.setName('PRISM ROLL');
// Smooth 120 Hz on ProMotion; never throttle a hidden or background window (tests, perf)
app.commandLine.appendSwitch('disable-renderer-backgrounding');
app.commandLine.appendSwitch('disable-background-timer-throttling');
// procedural audio starts at boot (menu music) without waiting for a click
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');
if (process.env.PRISM_UNCAPPED === '1') app.commandLine.appendSwitch('disable-frame-rate-limit');

// automated runs never touch the player's real save
if (isTest) app.setPath('userData', join(tmpdir(), 'prism-roll-test'));
const savePath = () => join(app.getPath('userData'), 'save.json');

function createWindow(): BrowserWindow {
  const w = Number(process.env.PRISM_WIDTH ?? 1600), h = Number(process.env.PRISM_HEIGHT ?? 900);
  const win = new BrowserWindow({
    width: w,
    height: h,
    minWidth: 960,
    minHeight: 600,
    show: false,
    backgroundColor: '#07060a',
    title: 'PRISM ROLL',
    fullscreenable: true,
    webPreferences: {
      preload: join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      backgroundThrottling: false,
    },
  });
  const query: Record<string, string> = {};
  for (const k of ['level', 'quality', 'autotest', 'gldebug', 'qo']) {
    const v = process.env[`PRISM_${k.toUpperCase()}`];
    if (v) query[k] = v;
  }
  // automated runs are silent
  if (isTest) query.mute = '1';
  win.loadFile(join(__dirname, '..', 'dist', 'index.html'), { query });
  if (!hidden) win.once('ready-to-show', () => win.show());
  if (process.env.PRISM_FULLSCREEN === '1') win.setFullScreen(true);
  // never navigate away or open windows; reloading the game's own page is allowed (a graphics
  // preset change rebuilds the render pipeline that way)
  const indexPath = join(__dirname, '..', 'dist', 'index.html');
  win.webContents.on('will-navigate', (e, url) => {
    try {
      if (new URL(url).protocol === 'file:' && fileURLToPath(url) === indexPath) return;
    } catch { /* not a file URL */ }
    e.preventDefault();
  });
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://')) shell.openExternal(url);
    return { action: 'deny' };
  });
  return win;
}

function buildMenu(): void {
  const template: Electron.MenuItemConstructorOptions[] = [
    {
      label: 'PRISM ROLL',
      submenu: [
        { role: 'about', label: 'About PRISM ROLL' },
        { type: 'separator' },
        { role: 'hide', label: 'Hide PRISM ROLL' },
        { role: 'hideOthers' },
        { type: 'separator' },
        { role: 'quit', label: 'Quit PRISM ROLL' },
      ],
    },
    { label: 'View', submenu: [{ role: 'togglefullscreen' }, ...(isTest ? [{ role: 'toggleDevTools' } as const] : [])] },
    { role: 'windowMenu' },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

ipcMain.handle('save:read', () => {
  try {
    const p = savePath();
    return existsSync(p) ? readFileSync(p, 'utf8') : null;
  } catch {
    return null;
  }
});
ipcMain.handle('save:write', (_e, data: string) => {
  const p = savePath();
  mkdirSync(app.getPath('userData'), { recursive: true });
  writeFileSync(p + '.tmp', data);
  renameSync(p + '.tmp', p);
  return true;
});
ipcMain.handle('app:quit', () => app.quit());
ipcMain.handle('app:fullscreen', (e, on?: boolean) => {
  const w = BrowserWindow.fromWebContents(e.sender);
  if (!w) return false;
  w.setFullScreen(on === undefined ? !w.isFullScreen() : on);
  return w.isFullScreen();
});

app.whenReady().then(() => {
  // Offline game: block every network request that isn't a local file.
  session.defaultSession.webRequest.onBeforeRequest((details, cb) => {
    const ok = details.url.startsWith('file:') || details.url.startsWith('devtools:') || details.url.startsWith('data:') || details.url.startsWith('blob:');
    cb({ cancel: !ok });
  });
  buildMenu();
  createWindow();
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
});
app.on('window-all-closed', () => app.quit());
