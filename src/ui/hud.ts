// In-game HUD: timer, gem counter, power-up slot, countdown, toasts, speedometer, FPS.

import type { PowerUpType } from '../level/types';

export const GEM_SVG = `<svg viewBox="0 0 32 32"><defs><linearGradient id="gg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fff"/><stop offset=".45" stop-color="var(--accent)"/><stop offset="1" stop-color="#b56b2a"/></linearGradient></defs><path d="M9 4h14l6 8-13 17L3 12z" fill="url(#gg)"/><path d="M3 12h26M9 4l7 25M23 4l-7 25M9 4l3 8 4-8 4 8 3-8" stroke="rgba(255,255,255,.55)" stroke-width=".8" fill="none"/></svg>`;

export const POWER_SVG: Record<PowerUpType, string> = {
  superJump: `<svg viewBox="0 0 48 48" fill="none" stroke="#9dffab" stroke-width="3" stroke-linecap="round"><path d="M14 38c0-3 20-3 20-6s-20-3-20-6 20-3 20-6-20-3-20-6 20-3 20-6"/><path d="M24 4l-6 6M24 4l6 6"/></svg>`,
  superSpeed: `<svg viewBox="0 0 48 48" fill="none" stroke="#ffb067" stroke-width="3.4" stroke-linejoin="round" stroke-linecap="round"><path d="M8 12l12 12-12 12M24 12l12 12-12 12"/></svg>`,
  featherFall: `<svg viewBox="0 0 48 48" fill="none" stroke="#d2ecff" stroke-width="2.6" stroke-linecap="round"><path d="M38 8C22 10 12 22 10 40"/><path d="M38 8c-2 12-10 22-24 26M30 12l-8 2M34 18l-10 2M28 26l-8 1"/></svg>`,
  timeFreeze: `<svg viewBox="0 0 48 48" fill="none" stroke="#cdb2ff" stroke-width="2.8" stroke-linejoin="round"><path d="M14 6h20M14 42h20M16 6c0 10 16 12 16 18s-16 8-16 18M32 6c0 10-16 12-16 18s16 8 16 18"/></svg>`,
};

export function formatTime(t: number): string {
  const ms = Math.floor(t * 1000);
  const m = Math.floor(ms / 60000);
  const s = Math.floor((ms % 60000) / 1000);
  const r = ms % 1000;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${String(r).padStart(3, '0')}`;
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, parent?: HTMLElement, html?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  e.className = cls;
  if (html !== undefined) e.innerHTML = html;
  parent?.appendChild(e);
  return e;
}

export class Hud {
  readonly root: HTMLDivElement;
  private timer: HTMLDivElement;
  private gems: HTMLDivElement;
  private gemNum: HTMLSpanElement;
  private gemOf: HTMLSpanElement;
  private power: HTMLDivElement;
  private speed: HTMLDivElement;
  private center: HTMLDivElement;
  private toastEl: HTMLDivElement;
  private hint: HTMLDivElement;
  private replayTag: HTMLDivElement;
  private fadeEl: HTMLDivElement;
  private floatEl: HTMLDivElement;
  private lastFade = -1;
  readonly fps: HTMLDivElement;
  readonly debug: HTMLDivElement;
  private lastTime = '';
  private lastGems = -1;
  private lastPower: string | null = 'x';
  private toastTimer = 0;
  private centerTimer = 0;

  constructor(parent: HTMLElement) {
    this.root = el('div', 'layer', parent);
    this.root.id = 'hud';
    this.timer = el('div', 'hud-timer glass', this.root);
    this.gems = el('div', 'hud-gems glass', this.root, GEM_SVG);
    this.gemNum = el('span', '', this.gems);
    this.gemOf = el('span', 'of', this.gems);
    this.power = el('div', 'hud-power glass empty', this.root);
    this.speed = el('div', 'hud-speed glass hidden', this.root);
    this.center = el('div', 'hud-center', this.root);
    this.toastEl = el('div', 'toast glass', this.root);
    this.hint = el('div', 'hud-hint', this.root);
    this.fadeEl = el('div', 'fade-white', parent);
    this.floatEl = el('div', 'hud-float', this.root);
    this.replayTag = el('div', 'hud-replay glass hidden', this.root, '<i></i>Replay<span>Esc to exit</span>');
    this.fps = el('div', 'glass hidden', parent);
    this.fps.id = 'fps';
    this.debug = el('div', 'glass hidden', parent);
    this.debug.id = 'debug';
  }

  show(on: boolean): void {
    this.root.classList.toggle('show', on);
  }

  setTime(t: number, frozen: boolean): void {
    const s = formatTime(t);
    if (s !== this.lastTime) {
      this.lastTime = s;
      this.timer.innerHTML = `${s.slice(0, 5)}<span class="ms">${s.slice(5)}</span>`;
    }
    this.timer.classList.toggle('frozen', frozen);
  }

  setGems(n: number, of: number): void {
    if (n === this.lastGems) return;
    if (this.lastGems >= 0 && n > this.lastGems) {
      this.gems.classList.remove('pulse');
      void this.gems.offsetWidth;
      this.gems.classList.add('pulse');
    }
    this.lastGems = n;
    this.gemNum.textContent = String(n);
    this.gemOf.textContent = ` / ${of}`;
    this.gems.classList.toggle('complete', n === of);
  }

  setPower(p: PowerUpType | null, active: boolean, padHint: boolean): void {
    const key = `${p}|${active}|${padHint}`;
    if (key === this.lastPower) return;
    this.lastPower = key;
    this.power.classList.toggle('empty', !p);
    this.power.classList.toggle('active', active);
    this.power.innerHTML = (p ? POWER_SVG[p] : POWER_SVG.superSpeed) + `<span class="key">${padHint ? 'X / RT' : 'Click / E'}</span>`;
  }

  setSpeed(v: number | null): void {
    this.speed.classList.toggle('hidden', v === null);
    if (v !== null) this.speed.innerHTML = `<b>${v.toFixed(1)}</b> u/s`;
  }

  big(text: string, go = false, ms = 900): void {
    this.center.textContent = text;
    this.center.classList.toggle('go', go);
    this.center.classList.remove('pop');
    void this.center.offsetWidth;
    this.center.classList.add('show', 'pop');
    window.clearTimeout(this.centerTimer);
    this.centerTimer = window.setTimeout(() => this.center.classList.remove('show'), ms);
  }

  toast(html: string, ms = 1800): void {
    this.toastEl.innerHTML = html;
    this.toastEl.classList.add('show');
    window.clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => this.toastEl.classList.remove('show'), ms);
  }

  /** White respawn flash (0..1). */
  setFade(f: number): void {
    const q = Math.round(f * 100) / 100;
    if (q === this.lastFade) return;
    this.lastFade = q;
    this.fadeEl.style.opacity = String(q * q * 0.85);
  }

  floatText(text: string): void {
    this.floatEl.textContent = text;
    this.floatEl.classList.remove('go');
    void this.floatEl.offsetWidth;
    this.floatEl.classList.add('go');
  }

  setReplay(on: boolean): void {
    this.replayTag.classList.toggle('hidden', !on);
  }

  setHint(text: string): void {
    this.hint.textContent = text;
  }
}
