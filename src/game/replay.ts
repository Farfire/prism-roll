// Replays: per-tick input streams (quantised exactly as the simulation consumed them) with a compact
// run-length encoded binary form for save files. Re-simulating a replay is bit-identical.

import { emptyGameInput, type GameInput } from './session';

export const REPLAY_VERSION = 1;

export interface Replay {
  version: number;
  levelId: string;
  time: number; // seconds
  ticks: number; // timer ticks
  frames: GameInput[];
}

export class ReplayRecorder {
  frames: GameInput[] = [];
  levelId = '';
  reset(levelId: string): void {
    this.levelId = levelId;
    this.frames = [];
  }
  push(i: GameInput): void {
    this.frames.push({ ...i });
  }
  finish(time: number, ticks: number): Replay {
    return { version: REPLAY_VERSION, levelId: this.levelId, time, ticks, frames: this.frames.slice() };
  }
}

// Binary layout per record: count(u16) moveX(i8) moveY(i8) flags(u8) camX camY camZ (f32)
const REC = 2 + 1 + 1 + 1 + 12;

function same(a: GameInput, b: GameInput): boolean {
  return a.moveX === b.moveX && a.moveY === b.moveY && a.camX === b.camX && a.camY === b.camY && a.camZ === b.camZ &&
    a.jump === b.jump && a.jumpPressed === b.jumpPressed && a.usePressed === b.usePressed;
}

export function encodeReplay(r: Replay): string {
  const runs: [GameInput, number][] = [];
  for (const f of r.frames) {
    const last = runs[runs.length - 1];
    if (last && last[1] < 65535 && same(last[0], f)) last[1]++;
    else runs.push([f, 1]);
  }
  const buf = new ArrayBuffer(runs.length * REC);
  const dv = new DataView(buf);
  let o = 0;
  for (const [f, n] of runs) {
    dv.setUint16(o, n, true); o += 2;
    dv.setInt8(o++, Math.round(f.moveX * 127));
    dv.setInt8(o++, Math.round(f.moveY * 127));
    dv.setUint8(o++, (f.jump ? 1 : 0) | (f.jumpPressed ? 2 : 0) | (f.usePressed ? 4 : 0));
    dv.setFloat32(o, f.camX, true); o += 4;
    dv.setFloat32(o, f.camY, true); o += 4;
    dv.setFloat32(o, f.camZ, true); o += 4;
  }
  const bytes = new Uint8Array(buf);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 8192) bin += String.fromCharCode(...bytes.subarray(i, i + 8192));
  const b64 = typeof btoa === 'function' ? btoa(bin) : Buffer.from(bytes).toString('base64');
  return JSON.stringify({ v: r.version, l: r.levelId, t: r.time, k: r.ticks, d: b64 });
}

export function decodeReplay(s: string): Replay {
  const o = JSON.parse(s) as { v: number; l: string; t: number; k: number; d: string };
  const bytes = typeof atob === 'function' ? Uint8Array.from(atob(o.d), (c) => c.charCodeAt(0)) : new Uint8Array(Buffer.from(o.d, 'base64'));
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const frames: GameInput[] = [];
  for (let p = 0; p + REC <= bytes.length;) {
    const n = dv.getUint16(p, true); p += 2;
    const mx = dv.getInt8(p++) / 127, my = dv.getInt8(p++) / 127;
    const fl = dv.getUint8(p++);
    const cx = dv.getFloat32(p, true); p += 4;
    const cy = dv.getFloat32(p, true); p += 4;
    const cz = dv.getFloat32(p, true); p += 4;
    for (let i = 0; i < n; i++) {
      const g = emptyGameInput();
      g.moveX = mx; g.moveY = my; g.camX = cx; g.camY = cy; g.camZ = cz;
      g.jump = (fl & 1) !== 0; g.jumpPressed = (fl & 2) !== 0; g.usePressed = (fl & 4) !== 0;
      frames.push(g);
    }
  }
  return { version: o.v, levelId: o.l, time: o.t, ticks: o.k, frames };
}
