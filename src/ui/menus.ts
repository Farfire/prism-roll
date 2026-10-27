// Menu screens: main, level select, marbles, settings, pause and finish. Plain DOM over the canvas,
// navigable with mouse, keyboard (arrows / Enter / Esc) and gamepad (d-pad / stick / A / B).

import type { LevelDef } from '../level/types';
import { formatTime, GEM_SVG } from './hud';
import { SKINS } from '../render/marble';
import type { Medal, SaveData, Settings } from '../game/save';
import { SKIN_UNLOCKS, isUnlocked } from '../game/save';

export type NavAction = 'up' | 'down' | 'left' | 'right' | 'confirm' | 'back';

export const MEDAL_SVG: Record<Exclude<Medal, 'none'>, string> = {
  bronze: medalSvg('#c98a52', '#7a4a24'),
  silver: medalSvg('#e4e8ee', '#8a93a0'),
  gold: medalSvg('#ffd77a', '#b07a1c'),
  diamond: `<svg viewBox="0 0 40 40"><defs><linearGradient id="md" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fff"/><stop offset=".5" stop-color="#a8f0ff"/><stop offset="1" stop-color="#6aa8ff"/></linearGradient></defs><path d="M11 6h18l7 9-16 21L4 15z" fill="url(#md)" stroke="rgba(255,255,255,.8)" stroke-width="1"/><path d="M4 15h32M11 6l9 30M29 6l-9 30M11 6l4 9 5-9 5 9 4-9" stroke="rgba(255,255,255,.6)" stroke-width=".8" fill="none"/></svg>`,
};

function medalSvg(face: string, rim: string): string {
  return `<svg viewBox="0 0 40 40"><circle cx="20" cy="20" r="16" fill="${rim}"/><circle cx="20" cy="20" r="13" fill="${face}"/><circle cx="20" cy="20" r="13" fill="none" stroke="rgba(255,255,255,.55)" stroke-width="1"/><path d="M20 11l2.6 5.6 6.1.7-4.5 4.2 1.2 6-5.4-3-5.4 3 1.2-6-4.5-4.2 6.1-.7z" fill="${rim}" opacity=".75"/></svg>`;
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', parent?: HTMLElement, html?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (html !== undefined) e.innerHTML = html;
  parent?.appendChild(e);
  return e;
}

interface Focusable {
  el: HTMLElement;
  activate?: () => void;
  adjust?: (dir: -1 | 1) => void;
}

/** One menu screen: a DOM subtree with a list of focusable items and keyboard/pad navigation. */
class Screen {
  readonly root: HTMLDivElement;
  items: Focusable[] = [];
  focus = 0;
  columns = 1;
  onBack: (() => void) | null = null;

  constructor(parent: HTMLElement, cls: string, private sound: (s: 'hover' | 'click' | 'back') => void) {
    this.root = el('div', `screen layer interactive ${cls}`, parent);
    this.root.classList.add('hidden');
  }

  clear(): void {
    this.items = [];
  }

  add(f: Focusable): Focusable {
    const i = this.items.length;
    this.items.push(f);
    f.el.addEventListener('mouseenter', () => { if (this.focus !== i) { this.setFocus(i); this.sound('hover'); } });
    f.el.addEventListener('click', (e) => { e.stopPropagation(); this.setFocus(i); if (f.activate) { this.sound('click'); f.activate(); } });
    return f;
  }

  setFocus(i: number): void {
    if (!this.items.length) return;
    this.focus = Math.max(0, Math.min(this.items.length - 1, i));
    this.items.forEach((it, k) => it.el.classList.toggle('focus', k === this.focus));
    this.items[this.focus].el.scrollIntoView?.({ block: 'nearest' });
  }

  nav(a: NavAction): void {
    const it = this.items[this.focus];
    switch (a) {
      case 'up': this.setFocus(this.focus - this.columns); this.sound('hover'); break;
      case 'down': this.setFocus(this.focus + this.columns); this.sound('hover'); break;
      case 'left':
        if (it?.adjust) { it.adjust(-1); this.sound('hover'); }
        else if (this.columns > 1) { this.setFocus(this.focus - 1); this.sound('hover'); }
        break;
      case 'right':
        if (it?.adjust) { it.adjust(1); this.sound('hover'); }
        else if (this.columns > 1) { this.setFocus(this.focus + 1); this.sound('hover'); }
        break;
      case 'confirm': if (it?.activate) { this.sound('click'); it.activate(); } break;
      case 'back': if (this.onBack) { this.sound('back'); this.onBack(); } break;
    }
  }
}

export interface MenuHooks {
  levels: LevelDef[];
  save: () => SaveData;
  play: (levelId: string) => void;
  resume: () => void;
  restart: () => void;
  quitToMenu: () => void;
  quitApp: () => void;
  watchReplay: () => void;
  nextLevel: () => void;
  setSkin: (id: string) => void;
  changeSetting: <K extends keyof Settings>(k: K, v: Settings[K]) => void;
  openGfx: () => void;
  unlockAll: () => void;
  sound: (s: 'hover' | 'click' | 'back' | 'medal' | 'record' | 'tick') => void;
}

export interface FinishInfo {
  level: LevelDef;
  time: number;
  medal: Medal;
  record: boolean;
  previousBest: number | null;
  replay: boolean; // finished while watching a replay
  unlocked: string[]; // newly unlocked skin names
  hasNext: boolean;
}

export class Menus {
  readonly root: HTMLDivElement;
  private screens = new Map<string, Screen>();
  current: string | null = null;
  private stack: string[] = [];
  private countRaf = 0;

  constructor(parent: HTMLElement, private h: MenuHooks) {
    this.root = el('div', 'layer', parent);
    this.root.id = 'menus';
    for (const name of ['main', 'levels', 'marbles', 'settings', 'pause', 'finish']) {
      this.screens.set(name, new Screen(this.root, `screen-${name}`, (s) => h.sound(s)));
    }
  }

  get open(): boolean {
    return this.current !== null;
  }

  nav(a: NavAction): void {
    if (!this.current) return;
    this.screens.get(this.current)!.nav(a);
  }

  /** Show a screen. `push` keeps the current one on a back stack (settings from pause, etc.). */
  show(name: string, push = false): void {
    if (push && this.current) this.stack.push(this.current);
    else if (!push) this.stack = [];
    for (const [n, s] of this.screens) {
      const on = n === name;
      if (on) {
        s.root.classList.remove('hidden');
        requestAnimationFrame(() => s.root.classList.add('show'));
      } else {
        s.root.classList.remove('show');
        s.root.classList.add('hidden');
      }
    }
    this.current = name;
    this.build(name);
  }

  hide(): void {
    for (const s of this.screens.values()) { s.root.classList.remove('show'); s.root.classList.add('hidden'); }
    this.current = null;
    this.stack = [];
    cancelAnimationFrame(this.countRaf);
  }

  private popTo(): void {
    const prev = this.stack.pop();
    if (!prev) return;
    const rest = this.stack;
    this.show(prev);
    this.stack = rest;
  }

  private build(name: string): void {
    const s = this.screens.get(name)!;
    s.clear();
    s.root.innerHTML = '';
    s.columns = 1;
    s.onBack = null;
    const fns: Record<string, (s: Screen) => void> = {
      main: (x) => this.buildMain(x), levels: (x) => this.buildLevels(x), marbles: (x) => this.buildMarbles(x),
      settings: (x) => this.buildSettings(x), pause: (x) => this.buildPause(x),
    };
    fns[name]?.(s);
    if (name !== 'finish') s.setFocus(0);
  }

  private button(s: Screen, parent: HTMLElement, label: string, fn: () => void, sub = ''): HTMLButtonElement {
    const b = el('button', 'btn', parent, `<span>${label}</span>${sub ? `<small>${sub}</small>` : ''}`);
    b.tabIndex = -1;
    s.add({ el: b, activate: fn });
    return b;
  }

  // ---------------------------------------------------------------------------------------------

  private buildMain(s: Screen): void {
    const wrap = el('div', 'main-wrap', s.root);
    el('div', 'logo', wrap, `<div class="logo-title">PRISM&nbsp;ROLL</div><div class="logo-sub">A marble odyssey above the clouds</div>`);
    const col = el('div', 'main-buttons', wrap);
    const save = this.h.save();
    const ids = this.h.levels.map((l) => l.id);
    // Play continues at the first level without a finish (or the last one)
    const next = this.h.levels.find((l) => save.levels[l.id]?.best == null && isUnlocked(save, ids, l.id)) ?? this.h.levels[0];
    this.button(s, col, 'Play', () => this.h.play(next.id), next.name);
    this.button(s, col, 'Level Select', () => this.show('levels', true));
    this.button(s, col, 'Marbles', () => this.show('marbles', true));
    this.button(s, col, 'Settings', () => this.show('settings', true));
    this.button(s, col, 'Quit', () => this.h.quitApp());
    el('div', 'main-foot', s.root, `<span>WASD / Stick</span> roll &nbsp;·&nbsp; <span>Space / A</span> jump &nbsp;·&nbsp; <span>Mouse / Right stick</span> camera &nbsp;·&nbsp; <span>Esc</span> pause`);
  }

  private buildLevels(s: Screen): void {
    s.onBack = () => this.popTo();
    const panel = el('div', 'levels-wrap', s.root);
    el('h2', 'screen-title', panel, 'Select a Course');
    const grid = el('div', 'level-grid', panel);
    const save = this.h.save();
    const ids = this.h.levels.map((l) => l.id);
    s.columns = 4;
    this.h.levels.forEach((l, i) => {
      const rec = save.levels[l.id];
      const open = isUnlocked(save, ids, l.id);
      const card = el('div', `level-card${open ? '' : ' locked'}`, grid);
      card.style.setProperty('--card-accent', l.theme.accent);
      const thumb = el('div', 'thumb', card);
      thumb.style.backgroundImage = `url(thumbs/${l.id}.jpg)`;
      el('div', 'num', thumb, String(i + 1).padStart(2, '0'));
      if (!open) el('div', 'lock', thumb, `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg>`);
      const info = el('div', 'info', card);
      el('div', 'name', info, l.name);
      el('div', 'sub', info, l.subtitle);
      const meta = el('div', 'meta', info);
      el('span', 'best', meta, rec?.best != null ? formatTime(rec.best) : '--:--.---');
      el('span', 'medal', meta, rec && rec.medal !== 'none' ? MEDAL_SVG[rec.medal] : '');
      s.add({ el: card, activate: open ? () => this.h.play(l.id) : undefined });
    });
    const foot = el('div', 'screen-foot', panel);
    if (this.h.levels.some((l) => !isUnlocked(save, ids, l.id))) {
      const unlock = el('button', 'btn small', foot, 'Unlock all courses');
      const doUnlock = () => { this.h.sound('click'); this.h.unlockAll(); this.build('levels'); };
      unlock.addEventListener('click', doUnlock);
      s.add({ el: unlock, activate: doUnlock });
    }
    const back = el('button', 'btn small', foot, 'Back');
    back.addEventListener('click', () => { this.h.sound('back'); this.popTo(); });
  }

  private buildMarbles(s: Screen): void {
    s.onBack = () => this.popTo();
    const panel = el('div', 'panel glass marbles-panel', s.root);
    el('h2', 'screen-title', panel, 'Marbles');
    const save = this.h.save();
    const list = el('div', 'skin-list', panel);
    for (const sk of SKINS) {
      const open = save.unlockedSkins.includes(sk.id);
      const rule = SKIN_UNLOCKS.find((u) => u.id === sk.id)?.rule ?? '';
      const row = el('div', `skin-row${open ? '' : ' locked'}${save.skin === sk.id ? ' selected' : ''}`, list);
      el('div', 'swatch', row).style.setProperty('--swatch', sk.color);
      el('div', 'skin-name', row, `${sk.name}<small>${open ? (save.skin === sk.id ? 'Equipped' : 'Unlocked') : rule}</small>`);
      s.add({ el: row, activate: open ? () => { this.h.setSkin(sk.id); this.build('marbles'); this.screens.get('marbles')!.setFocus(SKINS.indexOf(sk)); } : undefined });
    }
    const foot = el('div', 'screen-foot', panel);
    const back = el('button', 'btn small', foot, 'Back');
    back.addEventListener('click', () => { this.h.sound('back'); this.popTo(); });
  }

  private buildSettings(s: Screen): void {
    s.onBack = () => this.popTo();
    const panel = el('div', 'panel glass settings-panel', s.root);
    el('h2', 'screen-title', panel, 'Settings');
    const body = el('div', 'settings-body', panel);
    const st = this.h.save().settings;
    const section = (t: string) => el('div', 'set-section', body, t);
    const row = (label: string, render: (v: HTMLElement) => void, adjust: (d: -1 | 1) => void, activate?: () => void) => {
      const r = el('div', 'set-row', body);
      el('span', 'set-label', r, label);
      const v = el('span', 'set-value', r);
      render(v);
      const f: Focusable = { el: r, adjust: (d) => { adjust(d); render(v); }, activate: activate ? () => { activate(); render(v); } : () => { adjust(1); render(v); } };
      s.add(f);
      // clicking the arrows adjusts
      v.addEventListener('click', (e) => {
        e.stopPropagation();
        const rect = v.getBoundingClientRect();
        const d = (e as MouseEvent).clientX < rect.left + rect.width / 2 ? -1 : 1;
        f.adjust!(d as -1 | 1);
        this.h.sound('click');
      });
    };
    const choice = <K extends keyof Settings>(label: string, k: K, opts: [Settings[K], string][]) => {
      row(label, (v) => {
        const i = opts.findIndex((o) => o[0] === st[k]);
        v.innerHTML = `<i>‹</i><b>${opts[Math.max(0, i)][1]}</b><i>›</i>`;
      }, (d) => {
        const i = opts.findIndex((o) => o[0] === st[k]);
        const n = opts[(Math.max(0, i) + d + opts.length) % opts.length][0];
        st[k] = n;
        this.h.changeSetting(k, n);
      });
    };
    const toggle = <K extends keyof Settings>(label: string, k: K) => choice(label, k, [[false as Settings[K], 'Off'], [true as Settings[K], 'On']]);
    const slider = <K extends keyof Settings>(label: string, k: K, min: number, max: number, step: number, fmt: (x: number) => string) => {
      row(label, (v) => {
        const x = st[k] as number;
        const f = (x - min) / (max - min);
        v.innerHTML = `<span class="slider"><span style="width:${(f * 100).toFixed(1)}%"></span></span><b class="num">${fmt(x)}</b>`;
      }, (d) => {
        const x = Math.round(Math.min(max, Math.max(min, (st[k] as number) + d * step)) / step) * step;
        const n = Number(x.toFixed(3)) as Settings[K];
        st[k] = n;
        this.h.changeSetting(k, n);
      });
    };
    const pct = (x: number) => `${Math.round(x * 100)}%`;
    section('Graphics');
    choice('Quality', 'quality', [['low', 'Low'], ['medium', 'Medium'], ['high', 'High'], ['ultra', 'Ultra']]);
    slider('Resolution scale', 'resScale', 0.5, 1, 0.05, pct);
    choice('Frame rate cap', 'fpsCap', [[30, '30'], [60, '60'], [120, '120'], [0, 'Unlimited']]);
    toggle('Dynamic resolution', 'dynamicRes');
    toggle('Fullscreen', 'fullscreen');
    toggle('Show FPS', 'showFps');
    section('Camera & controls');
    slider('Field of view', 'fov', 70, 100, 1, (x) => `${x}°`);
    slider('Mouse sensitivity', 'mouseSensitivity', 0.2, 3, 0.1, (x) => x.toFixed(1));
    slider('Stick sensitivity', 'stickSensitivity', 0.2, 3, 0.1, (x) => x.toFixed(1));
    slider('Steering response (keys)', 'steer', 0.5, 2, 0.1, (x) => x.toFixed(1));
    toggle('Invert Y', 'invertY');
    toggle('Camera auto-follow', 'autoFollow');
    toggle('Camera shake', 'cameraShake');
    toggle('Hold jump to repeat', 'autoRepeatJump');
    section('Audio');
    slider('Master volume', 'masterVolume', 0, 1, 0.05, pct);
    slider('Music volume', 'musicVolume', 0, 1, 0.05, pct);
    slider('Effects volume', 'sfxVolume', 0, 1, 0.05, pct);
    section('Gameplay');
    toggle('Ghost of best run', 'ghost');
    toggle('Speedometer', 'showSpeed');
    const foot = el('div', 'screen-foot', panel);
    const back = el('button', 'btn small', foot, 'Back');
    back.addEventListener('click', () => { this.h.sound('back'); this.popTo(); });
  }

  private buildPause(s: Screen): void {
    s.onBack = () => this.h.resume();
    const panel = el('div', 'panel glass pause-panel', s.root);
    el('h2', 'screen-title', panel, 'Paused');
    this.button(s, panel, 'Resume', () => this.h.resume());
    this.button(s, panel, 'Restart', () => this.h.restart());
    this.button(s, panel, 'Settings', () => this.show('settings', true));
    this.button(s, panel, 'Graphics panel (F2)', () => this.h.openGfx());
    this.button(s, panel, 'Quit to Menu', () => this.h.quitToMenu());
  }

  /** Finish screen: the time counts up, the medal stamps in, NEW RECORD if it is one. */
  showFinish(f: FinishInfo): void {
    this.show('finish');
    const s = this.screens.get('finish')!;
    s.root.innerHTML = '';
    s.clear();
    s.onBack = () => this.h.quitToMenu();
    const panel = el('div', 'panel glass finish-panel', s.root);
    el('div', 'finish-level', panel, `${f.level.name}${f.replay ? ' · Replay' : ''}`);
    const time = el('div', 'finish-time', panel, '00:00.000');
    const medal = el('div', `finish-medal medal-${f.medal}`, panel, f.medal !== 'none' ? MEDAL_SVG[f.medal] : '');
    const medalName = el('div', 'finish-medal-name', panel, '');
    const rec = el('div', 'finish-record', panel, 'New Record!');
    const par = el('div', 'finish-par', panel);
    const p = f.level.par;
    par.innerHTML = [
      ['gold', p.gold], ['silver', p.silver],
      ...(f.medal === 'diamond' || f.medal === 'gold' ? [['diamond', p.diamond]] : []),
    ].map(([m, t]) => `<span>${MEDAL_SVG[m as 'gold']}${formatTime(t as number)}</span>`).join('')
      + (f.previousBest != null ? `<span class="pb">Best ${formatTime(Math.min(f.previousBest, f.time))}</span>` : '');
    if (f.unlocked.length) el('div', 'finish-unlock', panel, `Unlocked: <b>${f.unlocked.join(', ')}</b>`);
    const row = el('div', 'finish-buttons', panel);
    s.columns = 1;
    this.button(s, row, 'Retry', () => this.h.restart());
    if (f.hasNext) this.button(s, row, 'Next Course', () => this.h.nextLevel());
    this.button(s, row, 'Watch Replay', () => this.h.watchReplay());
    this.button(s, row, 'Menu', () => this.h.quitToMenu());
    s.setFocus(f.hasNext && !f.replay ? 1 : 0);
    // count-up animation
    const t0 = performance.now();
    const dur = 900;
    let lastTick = 0;
    const step = (now: number) => {
      const k = Math.min(1, (now - t0) / dur);
      const e = 1 - Math.pow(1 - k, 3);
      time.textContent = formatTime(f.time * e);
      if (now - lastTick > 70 && k < 1) { lastTick = now; this.h.sound('tick'); }
      if (k < 1) this.countRaf = requestAnimationFrame(step);
      else {
        if (f.medal !== 'none') {
          medal.classList.add('stamp');
          medalName.textContent = `${f.medal} medal`;
          this.h.sound('medal');
        }
        if (f.record && !f.replay) setTimeout(() => { rec.classList.add('show'); this.h.sound('record'); }, 380);
      }
    };
    this.countRaf = requestAnimationFrame(step);
  }
}

export { GEM_SVG };
