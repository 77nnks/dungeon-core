import { RULES } from '../config';

const STEP = 1 / RULES.stepsPerSecond;

export class FixedClock {
  private remainder = 0;

  advance(elapsed: number, speed: number, paused: boolean, step: (dt: number) => void) {
    if (paused) {
      this.remainder = 0;
      return;
    }
    this.remainder += Math.min(Math.max(0, elapsed), 0.12) * speed;
    while (this.remainder >= STEP) {
      step(STEP);
      this.remainder -= STEP;
    }
  }
}
