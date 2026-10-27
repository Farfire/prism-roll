// Graphics panel: a side panel (F2) for testing performance while the game keeps running. It
// shows live frame statistics and a frame-time graph, and switches presets, resolution, frame
// cap, dynamic resolution and individual effects. Everything except the preset applies live.

import type { QualityName } from '../render/quality';
import type { GfxToggle } from '../render/engine';

export interface GfxStats {
  fps: number;
  avgMs: number;
  lowMs: number; // 99th percentile frame time
  width: number; // render target size in pixels
  height: number;
  drs: number;
  draws: number;
  tris: number;
}

export interface GfxHooks {
  quality(): QualityName;
  setQuality(q: QualityName): void;
  resScale(): number;
  setResScale(v: number): void;
  fpsCap(): number;
  setFpsCap(v: 0 | 30 | 60 | 120): void;
  dynamicRes(): boolean;
  setDynamicRes(on: boolean): void;
  isOn(t: GfxToggle): boolean;
  setToggle(t: GfxToggle, on: boolean): void;
  close(): void;
}

const TOGGLES: [GfxToggle, string][] = [
  ['shadows', 'Shadows'],
  ['ao', 'Ambient occlusion'],
  ['godrays', 'God rays'],
  ['bloom', 'Bloom'],
  ['clouds', 'Volumetric clouds'],
  ['reflections', 'Marble reflections'],
  ['grass', 'Grass'],
  ['foliage', 'Trees, waterfalls, birds'],
  ['smaa', 'Anti-aliasing (SMAA)'],
  ['grain', 'Film grain & lens'],
];

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, parent?: HTMLElement, html?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (html !== undefined) e.innerHTML = html;
  parent?.appendChild(e);
  return e;
}

export class GfxPanel {
  readonly root: HTMLDivElement;
  private big: HTMLDivElement;
  private detail: HTMLDivElement;
  private graph: HTMLCanvasElement;
  private hist = new Float32Array(240);
  private histAt = 0;
  private refresh: (() => void)[] = [];
  open = false;

  constructor(parent: HTMLElement, private h: GfxHooks) {
    this.root = el('div', 'gfx glass hidden', parent);
    this.root.addEventListener('pointerdown', (e) => e.stopPropagation());
    const head = el('div', 'gfx-head', this.root);
    el('div', 'gfx-title', head, 'Graphics');
    const x = el('button', 'gfx-x', head, '×');
    x.title = 'Close (F2)';
    x.addEventListener('click', () => this.h.close());
    this.big = el('div', 'gfx-big', this.root);
    this.detail = el('div', 'gfx-detail', this.root);
    this.graph = el('canvas', 'gfx-graph', this.root);
    this.graph.width = 480; this.graph.height = 110;

    this.section('Preset (reloads the level)');
    const presets = el('div', 'gfx-row seg', this.root);
    for (const [q, label] of [['low', 'Low'], ['medium', 'Medium'], ['high', 'High'], ['ultra', 'Ultra']] as [QualityName, string][]) {
      const b = el('button', 'gfx-seg', presets, label);
      b.addEventListener('click', () => { if (this.h.quality() !== q) this.h.setQuality(q); });
      this.refresh.push(() => b.classList.toggle('on', this.h.quality() === q));
    }

    this.section('Frame rate');
    const caps = el('div', 'gfx-row seg', this.root);
    for (const [v, label] of [[30, '30'], [60, '60'], [120, '120'], [0, 'Max']] as [0 | 30 | 60 | 120, string][]) {
      const b = el('button', 'gfx-seg', caps, label);
      b.addEventListener('click', () => { this.h.setFpsCap(v); this.sync(); });
      this.refresh.push(() => b.classList.toggle('on', this.h.fpsCap() === v));
    }
    this.check('Dynamic resolution (holds the target)', () => this.h.dynamicRes(), (on) => this.h.setDynamicRes(on));

    const rs = el('label', 'gfx-row', this.root);
    el('span', '', rs, 'Resolution scale');
    const slider = el('input', '', rs) as HTMLInputElement;
    slider.type = 'range'; slider.min = '0.5'; slider.max = '1'; slider.step = '0.05';
    const val = el('b', 'num', rs);
    slider.addEventListener('input', () => { this.h.setResScale(Number(slider.value)); val.textContent = `${Math.round(Number(slider.value) * 100)}%`; });
    this.refresh.push(() => { slider.value = String(this.h.resScale()); val.textContent = `${Math.round(this.h.resScale() * 100)}%`; });

    this.section('Effects');
    for (const [t, label] of TOGGLES) this.check(label, () => this.h.isOn(t), (on) => this.h.setToggle(t, on));
    el('div', 'gfx-foot', this.root, 'F2 toggles this panel · the game keeps running');
  }

  private section(title: string): void {
    el('div', 'gfx-sec', this.root, title);
  }

  private check(label: string, get: () => boolean, set: (on: boolean) => void): void {
    const row = el('label', 'gfx-row check', this.root);
    const box = el('input', '', row) as HTMLInputElement;
    box.type = 'checkbox';
    el('span', '', row, label);
    box.addEventListener('change', () => set(box.checked));
    this.refresh.push(() => { box.checked = get(); });
  }

  sync(): void {
    for (const f of this.refresh) f();
  }

  show(on: boolean): void {
    this.open = on;
    this.root.classList.toggle('hidden', !on);
    if (on) this.sync();
  }

  /** Per frame: record the frame time for the graph. */
  pushFrame(ms: number): void {
    this.hist[this.histAt] = ms;
    this.histAt = (this.histAt + 1) % this.hist.length;
  }

  /** Twice a second: numbers and graph. */
  update(s: GfxStats, targetMs: number): void {
    if (!this.open) return;
    const col = s.avgMs <= targetMs * 1.05 ? 'good' : s.avgMs <= targetMs * 1.6 ? 'warn' : 'bad';
    this.big.className = `gfx-big ${col}`;
    this.big.innerHTML = `${Math.round(s.fps)}<small> fps</small>`;
    this.detail.innerHTML =
      `avg ${s.avgMs.toFixed(1)} ms · 1% low ${s.lowMs.toFixed(1)} ms<br>` +
      `render ${s.width}×${s.height}${s.drs < 0.999 ? ` (dynamic ${Math.round(s.drs * 100)}%)` : ''}<br>` +
      `${s.draws} draws · ${(s.tris / 1e6).toFixed(2)} M tris`;
    const g = this.graph.getContext('2d')!;
    const W = this.graph.width, H = this.graph.height, maxMs = 50;
    g.clearRect(0, 0, W, H);
    const y = (ms: number) => H - (Math.min(ms, maxMs) / maxMs) * H;
    g.strokeStyle = 'rgba(255,255,255,0.18)';
    g.lineWidth = 1;
    g.font = '11px "JetBrains Mono", monospace';
    g.fillStyle = 'rgba(255,255,255,0.45)';
    for (const [ms, label] of [[16.7, '60'], [33.3, '30']] as [number, string][]) {
      g.beginPath(); g.moveTo(0, y(ms)); g.lineTo(W, y(ms)); g.stroke();
      g.fillText(label, 4, y(ms) - 3);
    }
    const n = this.hist.length;
    for (let i = 0; i < n; i++) {
      const ms = this.hist[(this.histAt + i) % n];
      if (!ms) continue;
      g.fillStyle = ms <= 17.5 ? '#7fe0a0' : ms <= 34 ? '#f2c45a' : '#ff6a5a';
      const x = (i / n) * W;
      g.fillRect(x, y(ms), W / n + 0.5, H - y(ms));
    }
  }
}
