// How a phone reads and judges a chain of moves. Pure (no DOM), so it runs in Node tests:
// the UI feeds it pointer and sensor events with their local times and calls tick() each frame.
import { FREEZE_SETTLE_MS, GAP_MS, HOLD_MS, SWIPE_PX, TAP_GAP_MS, type Move } from './rules';

export type Gesture = 'tap' | 'double' | 'triple' | 'up' | 'down' | 'hold' | 'other';

export interface Read {
  kind: Gesture;
  /** When the move was complete (for taps: the last tap, not the end of the wait). */
  at: number;
}

/** One finger's touches, read as taps, swipes or a press and hold. */
export class GestureReader {
  private start: { x: number; y: number; t: number } | null = null;
  /** This touch already counted as a swipe or hold. */
  private used = false;
  private taps = 0;
  private lastTap = 0;

  down(x: number, y: number, t: number): void {
    this.start = { x, y, t };
    this.used = false;
  }

  /** A swipe is reported as soon as the finger has travelled far enough. */
  move(x: number, y: number, t: number): Read | null {
    if (!this.start || this.used) return null;
    const dx = x - this.start.x;
    const dy = y - this.start.y;
    if (Math.hypot(dx, dy) < SWIPE_PX) return null;
    this.used = true;
    this.taps = 0;
    const vertical = Math.abs(dy) > Math.abs(dx);
    return { kind: vertical ? (dy < 0 ? 'up' : 'down') : 'other', at: t };
  }

  up(t: number): Read | null {
    const start = this.start;
    this.start = null;
    if (!start || this.used) return null;
    if (t - start.t >= HOLD_MS) return { kind: 'hold', at: start.t + HOLD_MS };
    this.lastTap = t;
    if (++this.taps < 3) return null;
    this.taps = 0;
    return { kind: 'triple', at: t };
  }

  cancel(): void {
    this.start = null;
  }

  /** Reports a press that has lasted long enough, or a tap burst that has ended. */
  tick(t: number): Read | null {
    if (this.start) {
      if (this.used || t - this.start.t < HOLD_MS) return null;
      this.used = true;
      this.taps = 0;
      return { kind: 'hold', at: this.start.t + HOLD_MS };
    }
    if (!this.taps || t - this.lastTap < TAP_GAP_MS) return null;
    const kind = this.taps === 1 ? 'tap' : 'double';
    this.taps = 0;
    return { kind, at: this.lastTap };
  }

  /** Time of the last tap while the burst may still grow. */
  get pendingTapAt(): number | null {
    return this.taps ? this.lastTap : null;
  }

  reset(): void {
    this.start = null;
    this.used = false;
    this.taps = 0;
  }
}

const isTouch = (m: Move) => m !== 'shake' && m !== 'shout' && m !== 'freeze';

/**
 * Runs one chain: each move is timed from the moment it is shown. `windows: null` is practice:
 * no clock, and a wrong touch is simply ignored.
 */
export class ChainRunner {
  index = 0;
  times: number[] = [];
  done = false;
  failed = false;
  /** When the current move's clock starts. */
  moveAt: number;
  private reader = new GestureReader();

  constructor(
    readonly moves: readonly Move[],
    readonly windows: readonly number[] | null,
    startAt: number,
  ) {
    this.moveAt = startAt;
  }

  /** The move being asked for. */
  get move(): Move {
    return this.moves[Math.min(this.index, this.moves.length - 1)];
  }

  private live(t: number): boolean {
    return !this.done && t >= this.moveAt;
  }

  down(x: number, y: number, t: number): void {
    if (!this.live(t)) return;
    if (this.move === 'freeze') {
      if (t >= this.moveAt + FREEZE_SETTLE_MS) this.fail();
      return;
    }
    this.reader.down(x, y, t);
  }

  pointerMove(x: number, y: number, t: number): void {
    if (this.live(t)) this.judge(this.reader.move(x, y, t), t);
  }

  up(t: number): void {
    if (this.live(t)) this.judge(this.reader.up(t), t);
  }

  cancel(): void {
    this.reader.cancel();
  }

  shake(t: number): void {
    if (this.live(t) && this.move === 'shake') this.pass(t - this.moveAt, t);
  }

  shout(t: number): void {
    if (this.live(t) && this.move === 'shout') this.pass(t - this.moveAt, t);
  }

  /** The phone moved noticeably: only matters while freezing. */
  jolt(t: number): void {
    if (this.live(t) && this.move === 'freeze' && t >= this.moveAt + FREEZE_SETTLE_MS) this.fail();
  }

  tick(t: number): void {
    if (!this.live(t)) return;
    const limit = this.windows ? this.windows[this.index] : null;
    if (this.move === 'freeze') {
      const length = limit ?? 0;
      if (t - this.moveAt >= length) this.pass(length, t);
      return;
    }
    const index = this.index;
    this.judge(this.reader.tick(t), t);
    if (this.done || this.index !== index || limit === null) return;
    const deadline = this.moveAt + limit;
    const tapped = this.reader.pendingTapAt;
    // Taps made in time are still being counted: let the burst finish.
    if (t > deadline && !(tapped !== null && tapped <= deadline && isTouch(this.move))) this.fail();
  }

  private judge(read: Read | null, t: number): void {
    if (!read || !isTouch(this.move)) return;
    const took = read.at - this.moveAt;
    const inTime = !this.windows || took <= this.windows[this.index];
    if (read.kind === this.move && inTime) this.pass(took, t);
    else if (this.windows) this.fail();
  }

  private pass(took: number, now: number): void {
    this.times.push(Math.max(0, Math.round(took)));
    this.index++;
    this.reader.reset();
    if (this.index >= this.moves.length) this.done = true;
    else this.moveAt = now + GAP_MS;
  }

  private fail(): void {
    this.done = true;
    this.failed = true;
    this.reader.reset();
  }
}
