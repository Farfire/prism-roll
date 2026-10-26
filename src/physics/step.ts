// Fixed-timestep accumulator. The renderer interpolates between the last two physics states using
// `alpha`, so motion is smooth at any display rate while the simulation stays deterministic.

import { TICK_DT } from './constants';

export class FixedStepper {
  private acc = 0;
  alpha = 0;
  /** Cap on ticks per frame so a long hitch never spirals. */
  maxTicksPerFrame = 24;

  /** Feed real (scaled) elapsed seconds; returns how many ticks to run now. */
  advance(dt: number): number {
    this.acc += Math.min(dt, 0.25);
    let n = Math.floor(this.acc / TICK_DT + 1e-9);
    if (n > this.maxTicksPerFrame) {
      n = this.maxTicksPerFrame;
      this.acc = n * TICK_DT;
    }
    this.acc -= n * TICK_DT;
    if (this.acc < 0) this.acc = 0;
    this.alpha = this.acc / TICK_DT;
    return n;
  }

  reset(): void {
    this.acc = 0;
    this.alpha = 0;
  }
}
