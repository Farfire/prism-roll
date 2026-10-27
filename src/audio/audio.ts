// Web Audio engine, fully procedural and offline: the rolling loop (filtered noise + tonal layer
// tracking ground speed, cross-faded per surface), synthesized one-shots, a generative
// cinematic-ambient score per level mood, ambient soundscapes, and spatialised world sounds.
// Node growth is bounded: one-shots are short-lived and capped by a voice limit.

type Mood = { root: number; scale: number[]; prog: number[][]; bpm: number; bright: number; perc: number; ambience: 'wind' | 'rain' | 'clock' | 'cave' | 'birds' | 'space' };

const MOODS: Record<string, Mood> = {
  menu: { root: 50, scale: [0, 2, 4, 7, 9], prog: [[0, 2, 4], [5, 7, 9], [3, 5, 7], [4, 6, 8]], bpm: 72, bright: 0.5, perc: 0, ambience: 'wind' },
  atelier: { root: 52, scale: [0, 2, 4, 5, 7, 9, 11], prog: [[0, 2, 4], [3, 5, 7], [5, 7, 9], [4, 6, 8]], bpm: 76, bright: 0.65, perc: 0.3, ambience: 'birds' },
  causeway: { root: 50, scale: [0, 2, 4, 5, 7, 9, 11], prog: [[0, 2, 4], [5, 7, 9], [3, 5, 7], [4, 6, 8]], bpm: 84, bright: 0.6, perc: 0.55, ambience: 'wind' },
  canyon: { root: 45, scale: [0, 2, 3, 5, 7, 8, 10], prog: [[0, 2, 4], [5, 7, 9], [6, 8, 10], [4, 6, 8]], bpm: 92, bright: 0.45, perc: 0.75, ambience: 'wind' },
  gardens: { root: 53, scale: [0, 2, 4, 6, 7, 9, 11], prog: [[0, 2, 4], [1, 3, 5], [4, 6, 8], [3, 5, 7]], bpm: 80, bright: 0.75, perc: 0.4, ambience: 'birds' },
  clockwork: { root: 48, scale: [0, 2, 3, 5, 7, 8, 11], prog: [[0, 2, 4], [3, 5, 7], [4, 6, 8], [0, 2, 4]], bpm: 96, bright: 0.4, perc: 0.8, ambience: 'clock' },
  crystal: { root: 49, scale: [0, 2, 3, 5, 7, 9, 10], prog: [[0, 2, 4], [2, 4, 6], [5, 7, 9], [3, 5, 7]], bpm: 70, bright: 0.8, perc: 0.35, ambience: 'cave' },
  rain: { root: 46, scale: [0, 2, 3, 5, 7, 8, 10], prog: [[0, 2, 4], [5, 7, 9], [2, 4, 6], [6, 8, 10]], bpm: 104, bright: 0.5, perc: 0.9, ambience: 'rain' },
  starfall: { root: 51, scale: [0, 2, 4, 7, 9, 11], prog: [[0, 2, 4], [3, 5, 7], [1, 3, 5], [4, 6, 8]], bpm: 88, bright: 0.85, perc: 0.7, ambience: 'space' },
};

const mtof = (m: number) => 440 * Math.pow(2, (m - 69) / 12);

export type SurfaceSound = 'default' | 'ice' | 'bouncy' | 'grip' | 'boost' | 'gravity';

export class AudioEngine {
  ctx: AudioContext | null = null;
  private master!: GainNode;
  private duckGain!: GainNode;
  private musicBus!: GainNode;
  private sfxBus!: GainNode;
  private ambBus!: GainNode;
  private reverb!: ConvolverNode;
  private reverbSend!: GainNode;
  private noise!: AudioBuffer;
  // rolling
  private rollNoise!: GainNode;
  private rollFilter!: BiquadFilterNode;
  private rollTone!: GainNode;
  private rollOsc!: OscillatorNode;
  private rollRumble!: GainNode;
  private rollRumbleFilter!: BiquadFilterNode;
  // music
  private mood: Mood = MOODS.menu;
  private moodId = '';
  private trackGain: GainNode | null = null;
  private nextBeat = 0;
  private beat = 0;
  private schedTimer = 0;
  intensity = 0; // 0..1, from speed
  // ambience
  private ambNodes: AudioNode[] = [];
  private ambTimer = 0;
  private voices = 0;
  private lastImpact = 0;
  private gemChain = 0;
  private lastGem = 0;
  private vol = { master: 0.8, music: 0.6, sfx: 0.8 };

  /** Create the context (call from a user gesture or at boot in Electron). */
  init(): void {
    if (this.ctx) return;
    const ctx = new AudioContext({ latencyHint: 'interactive' });
    this.ctx = ctx;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -10; comp.knee.value = 8; comp.ratio.value = 4; comp.attack.value = 0.004; comp.release.value = 0.2;
    this.master = ctx.createGain();
    this.duckGain = ctx.createGain();
    this.master.connect(this.duckGain).connect(comp).connect(ctx.destination);
    this.musicBus = ctx.createGain();
    this.sfxBus = ctx.createGain();
    this.ambBus = ctx.createGain();
    this.musicBus.connect(this.master);
    this.sfxBus.connect(this.master);
    this.ambBus.connect(this.master);
    // shared reverb: generated stereo impulse (exponentially decaying noise)
    this.reverb = ctx.createConvolver();
    const len = Math.floor(ctx.sampleRate * 3.2);
    const ir = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let c = 0; c < 2; c++) {
      const d = ir.getChannelData(c);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3.2);
    }
    this.reverb.buffer = ir;
    this.reverbSend = ctx.createGain();
    this.reverbSend.gain.value = 0.9;
    this.reverbSend.connect(this.reverb).connect(this.master);
    // noise
    this.noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const nd = this.noise.getChannelData(0);
    let b = 0;
    for (let i = 0; i < nd.length; i++) { const w = Math.random() * 2 - 1; b = 0.97 * b + 0.03 * w; nd[i] = w * 0.6 + b * 2.2; }
    // crossfade the loop seam so it never clicks
    const fade = 2048;
    for (let i = 0; i < fade; i++) { const k = i / fade; nd[i] = nd[i] * k + nd[nd.length - fade + i] * (1 - k); }
    this.buildRolling();
    this.applyVolumes();
    this.schedTimer = window.setInterval(() => this.schedule(), 25);
  }

  resume(): void {
    if (this.ctx && this.ctx.state !== 'running') void this.ctx.resume();
  }

  setVolumes(master: number, music: number, sfx: number): void {
    this.vol = { master, music, sfx };
    this.applyVolumes();
  }

  private applyVolumes(): void {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.master.gain.setTargetAtTime(this.vol.master, t, 0.05);
    this.musicBus.gain.setTargetAtTime(this.vol.music * 0.55, t, 0.05);
    this.sfxBus.gain.setTargetAtTime(this.vol.sfx, t, 0.05);
    this.ambBus.gain.setTargetAtTime(this.vol.sfx * 0.6, t, 0.05);
  }

  /** Duck everything (pause, focus loss). */
  duck(on: boolean): void {
    if (!this.ctx) return;
    this.duckGain.gain.setTargetAtTime(on ? 0.22 : 1, this.ctx.currentTime, on ? 0.08 : 0.25);
  }

  private loopNoise(): AudioBufferSourceNode {
    const s = this.ctx!.createBufferSource();
    s.buffer = this.noise;
    s.loop = true;
    s.playbackRate.value = 0.9 + Math.random() * 0.2;
    s.start();
    return s;
  }

  // -------------------------------------------------------------------------------------------
  // rolling loop

  private buildRolling(): void {
    const ctx = this.ctx!;
    this.rollFilter = ctx.createBiquadFilter();
    this.rollFilter.type = 'bandpass';
    this.rollFilter.Q.value = 0.9;
    this.rollNoise = ctx.createGain();
    this.rollNoise.gain.value = 0;
    this.loopNoise().connect(this.rollFilter).connect(this.rollNoise).connect(this.sfxBus);
    this.rollRumbleFilter = ctx.createBiquadFilter();
    this.rollRumbleFilter.type = 'lowpass';
    this.rollRumbleFilter.frequency.value = 160;
    this.rollRumble = ctx.createGain();
    this.rollRumble.gain.value = 0;
    this.loopNoise().connect(this.rollRumbleFilter).connect(this.rollRumble).connect(this.sfxBus);
    this.rollOsc = ctx.createOscillator();
    this.rollOsc.type = 'triangle';
    this.rollOsc.frequency.value = 50;
    this.rollTone = ctx.createGain();
    this.rollTone.gain.value = 0;
    this.rollOsc.connect(this.rollTone).connect(this.sfxBus);
    this.rollOsc.start();
  }

  /** Per frame: ground speed, contact, surface. */
  updateRolling(speed: number, grounded: boolean, surf: SurfaceSound, active: boolean): void {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const on = grounded && active ? 1 : 0;
    const k = Math.min(1, speed / 15);
    let nGain = on * k * 0.32, freq = 380 + k * 1400, rumble = on * Math.min(1, speed / 6) * 0.55, tone = on * k * 0.05;
    if (surf === 'ice') { nGain *= 0.55; freq = 2400 + k * 2400; rumble *= 0.25; tone *= 0.2; }
    else if (surf === 'bouncy') { nGain *= 0.4; freq *= 0.6; rumble *= 1.2; }
    else if (surf === 'boost' || surf === 'gravity') { tone *= 3; freq *= 1.3; }
    else if (surf === 'grip') { nGain *= 1.25; freq *= 0.85; }
    this.rollNoise.gain.setTargetAtTime(nGain, t, 0.06);
    this.rollFilter.frequency.setTargetAtTime(freq, t, 0.06);
    this.rollRumble.gain.setTargetAtTime(rumble * (0.5 + 0.5 * k), t, 0.06);
    this.rollTone.gain.setTargetAtTime(tone, t, 0.08);
    this.rollOsc.frequency.setTargetAtTime(38 + speed * 5.5, t, 0.08);
    this.intensity += ((active ? k : 0) - this.intensity) * 0.02;
  }

  // -------------------------------------------------------------------------------------------
  // one-shots

  private voice(dur: number): boolean {
    if (!this.ctx || this.voices > 28) return false;
    this.voices++;
    window.setTimeout(() => { this.voices--; }, dur * 1000 + 50);
    return true;
  }

  private out(pos: { x: number; y: number; z: number } | null): AudioNode {
    if (!pos) return this.sfxBus;
    const p = this.ctx!.createPanner();
    p.panningModel = 'equalpower';
    p.distanceModel = 'inverse';
    p.refDistance = 4;
    p.rolloffFactor = 0.6;
    p.positionX.value = pos.x; p.positionY.value = pos.y; p.positionZ.value = pos.z;
    p.connect(this.sfxBus);
    return p;
  }

  setListener(px: number, py: number, pz: number, fx: number, fy: number, fz: number, ux: number, uy: number, uz: number): void {
    if (!this.ctx) return;
    const l = this.ctx.listener;
    const t = this.ctx.currentTime;
    if (l.positionX) {
      l.positionX.setValueAtTime(px, t); l.positionY.setValueAtTime(py, t); l.positionZ.setValueAtTime(pz, t);
      l.forwardX.setValueAtTime(fx, t); l.forwardY.setValueAtTime(fy, t); l.forwardZ.setValueAtTime(fz, t);
      l.upX.setValueAtTime(ux, t); l.upY.setValueAtTime(uy, t); l.upZ.setValueAtTime(uz, t);
    }
  }

  private tone(freq: number, dur: number, opts: { type?: OscillatorType; gain?: number; attack?: number; at?: number; glide?: number; dest?: AudioNode; rev?: number; detune?: number } = {}): void {
    const ctx = this.ctx!;
    const t = ctx.currentTime + (opts.at ?? 0);
    const o = ctx.createOscillator();
    o.type = opts.type ?? 'sine';
    o.frequency.setValueAtTime(freq, t);
    if (opts.detune) o.detune.value = opts.detune;
    if (opts.glide) o.frequency.exponentialRampToValueAtTime(Math.max(20, freq * opts.glide), t + dur);
    const g = ctx.createGain();
    const a = opts.attack ?? 0.005;
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(opts.gain ?? 0.3, t + a);
    g.gain.exponentialRampToValueAtTime(0.0008, t + dur);
    o.connect(g).connect(opts.dest ?? this.sfxBus);
    if (opts.rev) { const s = ctx.createGain(); s.gain.value = opts.rev; g.connect(s).connect(this.reverbSend); }
    o.start(t);
    o.stop(t + dur + 0.05);
  }

  private noiseHit(dur: number, freq: number, opts: { q?: number; gain?: number; type?: BiquadFilterType; sweep?: number; at?: number; dest?: AudioNode; attack?: number } = {}): void {
    const ctx = this.ctx!;
    const t = ctx.currentTime + (opts.at ?? 0);
    const s = ctx.createBufferSource();
    s.buffer = this.noise;
    s.playbackRate.value = 0.8 + Math.random() * 0.4;
    const f = ctx.createBiquadFilter();
    f.type = opts.type ?? 'bandpass';
    f.frequency.setValueAtTime(freq, t);
    if (opts.sweep) f.frequency.exponentialRampToValueAtTime(freq * opts.sweep, t + dur);
    f.Q.value = opts.q ?? 1;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(opts.gain ?? 0.3, t + (opts.attack ?? 0.004));
    g.gain.exponentialRampToValueAtTime(0.0008, t + dur);
    s.connect(f).connect(g).connect(opts.dest ?? this.sfxBus);
    s.start(t, Math.random() * 1.5);
    s.stop(t + dur + 0.05);
  }

  play(type: string, a = 0, b = 0, pos: { x: number; y: number; z: number } | null = null): void {
    if (!this.ctx || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    switch (type) {
      case 'impact':
      case 'bounce': {
        if (now - this.lastImpact < 0.06 || a < 2.5 || !this.voice(0.4)) return;
        this.lastImpact = now;
        const k = Math.min(1, (a - 2) / 16);
        this.tone(70 + k * 50, 0.18 + k * 0.12, { gain: 0.25 + k * 0.4, glide: 0.5 });
        this.noiseHit(0.08 + k * 0.1, 900 + k * 1800, { gain: 0.12 + k * 0.3, q: 0.8 });
        if (type === 'bounce' || b === 2) this.tone(180, 0.25, { type: 'sine', gain: 0.18, glide: 1.8 });
        break;
      }
      case 'jump':
        if (!this.voice(0.3)) return;
        this.noiseHit(0.22, 600, { gain: 0.12, sweep: 3, q: 1.2, attack: 0.02 });
        this.tone(160, 0.16, { gain: 0.1, glide: 1.6 });
        break;
      case 'gem': {
        if (!this.voice(1.2)) return;
        // rising pitch for gems collected in quick succession
        this.gemChain = now - this.lastGem < 3 ? this.gemChain + 1 : 0;
        this.lastGem = now;
        const base = 76 + Math.min(7, this.gemChain) * 2;
        const dest = this.out(pos);
        for (const [i, iv] of [0, 7, 12, 19].entries()) this.tone(mtof(base + iv), 0.9 - i * 0.12, { gain: 0.16 - i * 0.025, at: i * 0.045, dest, rev: 0.5 });
        this.tone(mtof(base + 24), 0.5, { type: 'triangle', gain: 0.05, at: 0.12, dest, rev: 0.6 });
        if (b === 0) this.chord([64, 68, 71, 76], 1.6, 0.35, 0.09); // all gems
        break;
      }
      case 'powerup':
        if (!this.voice(0.6)) return;
        [0, 4, 7, 12].forEach((iv, i) => this.tone(mtof(67 + iv), 0.25, { type: 'triangle', gain: 0.12, at: i * 0.05, dest: this.out(pos), rev: 0.3 }));
        break;
      case 'usePowerup':
        if (!this.voice(0.8)) return;
        this.noiseHit(0.5, 400, { gain: 0.25, sweep: 6, q: 2, attack: 0.03 });
        this.tone(110, 0.5, { type: 'sawtooth', gain: 0.07, glide: 4 });
        break;
      case 'powerupEnd':
        if (!this.voice(0.4)) return;
        this.tone(660, 0.3, { type: 'triangle', gain: 0.07, glide: 0.5 });
        break;
      case 'checkpoint':
        if (!this.voice(1.5)) return;
        this.chord([60, 67, 72, 76], 1.4, 0.0, 0.11, this.out(pos));
        break;
      case 'countdown':
        if (!this.voice(0.4)) return;
        this.tone(660, 0.28, { gain: 0.2, rev: 0.2 });
        break;
      case 'go':
        if (!this.voice(0.8)) return;
        this.tone(1320, 0.6, { gain: 0.22, rev: 0.4 });
        this.tone(660, 0.6, { gain: 0.1, type: 'triangle' });
        break;
      case 'finish':
        if (!this.voice(3)) return;
        [[0, 0], [4, 0.12], [7, 0.24], [12, 0.36]].forEach(([iv, at]) => this.tone(mtof(this.mood.root + 12 + iv), 1.4, { type: 'triangle', gain: 0.14, at, rev: 0.6 }));
        this.chord([this.mood.root + 12, this.mood.root + 16, this.mood.root + 19, this.mood.root + 24], 2.8, 0.5, 0.08);
        this.noiseHit(1.2, 3000, { gain: 0.08, type: 'highpass', at: 0.5, attack: 0.3 });
        break;
      case 'record':
        if (!this.voice(2)) return;
        [0, 4, 7, 11, 14].forEach((iv, i) => this.tone(mtof(72 + iv), 0.8, { type: 'sine', gain: 0.12, at: i * 0.08, rev: 0.6 }));
        break;
      case 'medal':
        if (!this.voice(1)) return;
        this.tone(90, 0.3, { gain: 0.5, glide: 0.5 });
        this.noiseHit(0.15, 2500, { gain: 0.2 });
        this.tone(mtof(84), 0.9, { gain: 0.08, type: 'triangle', at: 0.02, rev: 0.6 });
        break;
      case 'tick':
        if (!this.voice(0.05)) return;
        this.tone(2400, 0.025, { gain: 0.03, type: 'square' });
        break;
      case 'hover':
        if (!this.voice(0.08)) return;
        this.tone(1800, 0.05, { gain: 0.025 });
        break;
      case 'click':
        if (!this.voice(0.15)) return;
        this.tone(900, 0.09, { gain: 0.07, glide: 1.5 });
        break;
      case 'back':
        if (!this.voice(0.15)) return;
        this.tone(700, 0.1, { gain: 0.06, glide: 0.6 });
        break;
      case 'respawn':
        if (!this.voice(0.9)) return;
        this.noiseHit(0.7, 300, { gain: 0.22, sweep: 8, q: 1.5, attack: 0.2 });
        this.tone(mtof(this.mood.root + 24), 0.6, { gain: 0.06, at: 0.3, rev: 0.6 });
        break;
      case 'boost':
        if (now - this.lastImpact < 0.03 || !this.voice(0.6)) return;
        this.noiseHit(0.45, 700, { gain: 0.25, sweep: 5, q: 3 });
        this.tone(220, 0.4, { type: 'sawtooth', gain: 0.05, glide: 2.5 });
        break;
      case 'bumper':
        if (!this.voice(0.4)) return;
        this.tone(140, 0.25, { gain: 0.35, glide: 2.2 });
        break;
      case 'gravity':
        if (!this.voice(0.6)) return;
        this.tone(320, 0.5, { gain: 0.08, glide: 1.5, rev: 0.6 });
        break;
      case 'crush':
      case 'danger':
        if (!this.voice(0.4)) return;
        this.noiseHit(0.35, 300, { gain: 0.35, type: 'lowpass' });
        break;
    }
  }

  private chord(notes: number[], dur: number, at: number, gain: number, dest?: AudioNode): void {
    for (const n of notes) {
      this.tone(mtof(n), dur, { type: 'sine', gain, at, attack: 0.02, dest, rev: 0.7 });
      this.tone(mtof(n), dur * 0.8, { type: 'triangle', gain: gain * 0.3, at, attack: 0.02, dest, detune: 7 });
    }
  }

  // -------------------------------------------------------------------------------------------
  // music

  /** Switch to a level's mood (cross-fades the score and the ambience). */
  setMood(id: string, ambient?: string): void {
    if (!this.ctx || id === this.moodId) return;
    this.moodId = id;
    this.mood = MOODS[id] ?? MOODS.causeway;
    const t = this.ctx.currentTime;
    if (this.trackGain) {
      const old = this.trackGain;
      old.gain.setTargetAtTime(0, t, 0.6);
      window.setTimeout(() => old.disconnect(), 4000);
    }
    this.trackGain = this.ctx.createGain();
    this.trackGain.gain.setValueAtTime(0, t);
    this.trackGain.gain.setTargetAtTime(1, t + 0.3, 0.8);
    this.trackGain.connect(this.musicBus);
    this.nextBeat = Math.max(this.nextBeat, t + 0.1);
    this.beat = 0;
    this.setAmbience(ambient === 'rain' ? 'rain' : this.mood.ambience);
  }

  private schedule(): void {
    const ctx = this.ctx;
    if (!ctx || !this.trackGain || ctx.state !== 'running') return;
    const spb = 60 / this.mood.bpm;
    while (this.nextBeat < ctx.currentTime + 0.15) {
      this.playBeat(this.beat, this.nextBeat, spb);
      this.nextBeat += spb / 2; // 8th notes
      this.beat++;
    }
  }

  private playBeat(b: number, t: number, spb: number): void {
    const ctx = this.ctx!;
    const m = this.mood;
    const dest = this.trackGain!;
    const bar = Math.floor(b / 8);
    const chord = m.prog[Math.floor(bar / 2) % m.prog.length];
    const deg = (d: number) => m.root + Math.floor(d / m.scale.length) * 12 + m.scale[((d % m.scale.length) + m.scale.length) % m.scale.length];
    const step = b % 16;
    // pad: a new chord every 2 bars, long swells through a slow lowpass
    if (step === 0) {
      const dur = spb * 8 + 0.6;
      for (const d of chord) {
        const f = mtof(deg(d) - 12);
        for (const det of [-9, 0, 8]) {
          const o = ctx.createOscillator();
          o.type = 'sawtooth';
          o.frequency.value = f;
          o.detune.value = det;
          const lp = ctx.createBiquadFilter();
          lp.type = 'lowpass';
          lp.frequency.setValueAtTime(300 + m.bright * 500, t);
          lp.frequency.linearRampToValueAtTime(700 + m.bright * 1400, t + dur * 0.5);
          lp.frequency.linearRampToValueAtTime(300 + m.bright * 400, t + dur);
          const g = ctx.createGain();
          g.gain.setValueAtTime(0, t);
          g.gain.linearRampToValueAtTime(0.022, t + 1.2);
          g.gain.setValueAtTime(0.022, t + dur - 1.0);
          g.gain.linearRampToValueAtTime(0, t + dur);
          o.connect(lp).connect(g).connect(dest);
          const send = ctx.createGain();
          send.gain.value = 0.6;
          g.connect(send).connect(this.reverbSend);
          o.start(t);
          o.stop(t + dur + 0.1);
        }
      }
      // bass
      this.toneAt(mtof(deg(chord[0]) - 24), spb * 7.5, t, 'sine', 0.12, dest, 0.05);
    }
    // plucked arpeggio on 8ths, density with intensity
    const arpOn = step % 2 === 0 || this.intensity > 0.35;
    if (arpOn) {
      const pattern = [0, 1, 2, 1, 2, 0, 1, 2];
      const d = chord[pattern[b % 8]] + (b % 16 >= 8 ? 7 : 0);
      this.toneAt(mtof(deg(d) + 12), spb * 0.9, t, 'triangle', 0.035 + this.intensity * 0.02, dest, 0.004, 0.45);
    }
    // soft percussion that intensifies with speed
    const perc = m.perc * (0.25 + this.intensity * 0.75);
    if (perc > 0.05) {
      if (step % 8 === 0 || (step === 11 && this.intensity > 0.5)) {
        const o = ctx.createOscillator();
        const g = ctx.createGain();
        o.frequency.setValueAtTime(110, t);
        o.frequency.exponentialRampToValueAtTime(42, t + 0.18);
        g.gain.setValueAtTime(0.32 * perc, t);
        g.gain.exponentialRampToValueAtTime(0.001, t + 0.3);
        o.connect(g).connect(dest);
        o.start(t); o.stop(t + 0.32);
      }
      if (step % 2 === 1 && this.intensity > 0.15) this.noiseAt(t, 0.05, 7000, 0.035 * perc, dest);
      if (step % 8 === 4) this.noiseAt(t, 0.16, 1800, 0.07 * perc, dest);
    }
  }

  private toneAt(f: number, dur: number, t: number, type: OscillatorType, gain: number, dest: AudioNode, attack: number, rev = 0): void {
    const ctx = this.ctx!;
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.value = f;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(gain, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0005, t + dur);
    o.connect(g).connect(dest);
    if (rev) { const s = ctx.createGain(); s.gain.value = rev; g.connect(s).connect(this.reverbSend); }
    o.start(t);
    o.stop(t + dur + 0.05);
  }

  private noiseAt(t: number, dur: number, freq: number, gain: number, dest: AudioNode): void {
    const ctx = this.ctx!;
    const s = ctx.createBufferSource();
    s.buffer = this.noise;
    const f = ctx.createBiquadFilter();
    f.type = 'highpass';
    f.frequency.value = freq;
    const g = ctx.createGain();
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.0005, t + dur);
    s.connect(f).connect(g).connect(dest);
    s.start(t, Math.random());
    s.stop(t + dur + 0.02);
  }

  // -------------------------------------------------------------------------------------------
  // ambience

  private setAmbience(kind: Mood['ambience']): void {
    const ctx = this.ctx!;
    for (const n of this.ambNodes) { try { (n as AudioScheduledSourceNode).stop?.(); } catch { /* */ } n.disconnect(); }
    this.ambNodes = [];
    window.clearInterval(this.ambTimer);
    // base bed: wind / rain / cave air (filtered noise with a slow LFO on the filter)
    const src = this.loopNoise();
    const f = ctx.createBiquadFilter();
    f.type = kind === 'rain' ? 'highpass' : 'lowpass';
    f.frequency.value = kind === 'rain' ? 1800 : kind === 'cave' ? 260 : kind === 'space' ? 180 : 520;
    f.Q.value = kind === 'rain' ? 0.3 : 0.7;
    const g = ctx.createGain();
    g.gain.value = kind === 'rain' ? 0.22 : kind === 'clock' ? 0.05 : 0.12;
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 0.07;
    const lg = ctx.createGain();
    lg.gain.value = kind === 'rain' ? 300 : 260;
    lfo.connect(lg).connect(f.frequency);
    lfo.start();
    src.connect(f).connect(g).connect(this.ambBus);
    this.ambNodes.push(src, f, g, lfo, lg);
    // sparse events: birds, clock ticks, cave drips, distant shimmer
    this.ambTimer = window.setInterval(() => {
      if (!this.ctx || this.ctx.state !== 'running') return;
      const r = Math.random();
      if (kind === 'birds' && r < 0.35) {
        const base = 2200 + Math.random() * 1600;
        for (let i = 0; i < 2 + Math.floor(Math.random() * 3); i++) this.tone(base * (1 + Math.random() * 0.2), 0.09, { gain: 0.025, at: i * 0.13, glide: 1.35, dest: this.ambBus });
      } else if (kind === 'wind' && r < 0.12) {
        this.noiseHit(2.5, 400 + Math.random() * 300, { gain: 0.05, attack: 1.2, sweep: 1.6, dest: this.ambBus, type: 'bandpass', q: 2 });
      } else if (kind === 'clock') {
        this.tone(3200, 0.03, { gain: 0.03, type: 'square', dest: this.ambBus });
        this.tone(2400, 0.03, { gain: 0.02, type: 'square', at: 0.5, dest: this.ambBus });
      } else if (kind === 'cave' && r < 0.3) {
        this.tone(1400 + Math.random() * 900, 0.25, { gain: 0.04, glide: 0.6, dest: this.ambBus, rev: 0.9 });
      } else if (kind === 'space' && r < 0.15) {
        this.tone(mtof(this.mood.root + 36 + [0, 4, 7, 11][Math.floor(Math.random() * 4)]), 2.5, { gain: 0.012, attack: 0.8, dest: this.ambBus, rev: 0.9 });
      }
    }, 1000);
  }

  dispose(): void {
    window.clearInterval(this.schedTimer);
    window.clearInterval(this.ambTimer);
    void this.ctx?.close();
    this.ctx = null;
  }
}
