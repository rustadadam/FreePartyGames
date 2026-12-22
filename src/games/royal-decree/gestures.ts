// How a phone reads and judges a chain of moves. Pure (no DOM), so it runs in Node tests:
// the UI feeds it pointer and sensor events with their times on moveTime and calls tick() each frame.
import type { ServerClock } from '../../client/net/clock';
import type { Puzzle } from './puzzles';
import { FREEZE_SETTLE_MS, GAP_MS, HOLD_MS, SWIPE_PX, TAP_GAP_MS, type Move, type Shape } from './rules';
import { isShape, type Point } from './shapes';

/**
 * The clock moves are timed on: this device's local ms, less the host's pauses, so it stands still
 * during one. Without a pause it is plain local time. `gameMs` puts a server stamp on it.
 */
export const moveTime = (clock: Pick<ServerClock, 'now' | 'offset'>, gameMs = clock.now()) => gameMs - clock.offset;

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
    const kind = this.pending!;
    this.taps = 0;
    return { kind, at: this.lastTap };
  }

  /** What the taps so far are, should no more follow. */
  get pending(): 'tap' | 'double' | null {
    return this.taps === 1 ? 'tap' : this.taps === 2 ? 'double' : null;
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

/** Taps, swipes and holds: the moves a GestureReader can read. */
const isTouch = (m: Move) => m === 'tap' || m === 'double' || m === 'triple' || m === 'up' || m === 'down' || m === 'hold';
const isTrace = (m: Move): m is Shape => m === 'circle' || m === 'triangle' || m === 'square';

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
  /** The line being traced, or the last one that didn't count. */
  stroke: Point[] = [];
  /** Letter tiles already tapped, in order. */
  picked: number[] = [];
  private tracing = false;
  /** When the host last paused: a freeze gives time to come to rest again. */
  private pausedAt = 0;
  private reader = new GestureReader();

  constructor(
    readonly moves: readonly Move[],
    readonly windows: readonly number[] | null,
    startAt: number,
    /** By move index: what a matching move shows. */
    readonly puzzles: readonly (Puzzle | null)[] = [],
  ) {
    this.moveAt = startAt;
  }

  /** The move being asked for. */
  get move(): Move {
    return this.moves[Math.min(this.index, this.moves.length - 1)];
  }

  /** What the current matching move shows. */
  get puzzle(): Puzzle | null {
    return this.puzzles[this.index] ?? null;
  }

  private live(t: number): boolean {
    return !this.done && t >= this.moveAt;
  }

  /** A freeze judges once the phone has had time to come to rest. */
  private settled(t: number): boolean {
    return t >= Math.max(this.moveAt, this.pausedAt) + FREEZE_SETTLE_MS;
  }

  down(x: number, y: number, t: number): void {
    if (!this.live(t)) return;
    if (this.move === 'freeze') {
      if (this.settled(t)) this.fail();
      return;
    }
    if (isTrace(this.move)) {
      this.tracing = true;
      this.stroke = [[x, y]];
    } else if (isTouch(this.move)) this.reader.down(x, y, t);
  }

  pointerMove(x: number, y: number, t: number): void {
    if (!this.live(t)) return;
    if (this.tracing) this.stroke.push([x, y]);
    else this.judge(this.reader.move(x, y, t), t);
  }

  up(t: number): void {
    if (!this.live(t)) return;
    const move = this.move;
    if (!this.tracing) this.judge(this.reader.up(t), t);
    else if (isTrace(move)) {
      this.tracing = false;
      // A poor shape costs nothing: draw it again while there is time.
      const took = t - this.moveAt;
      if (isShape(this.stroke, move) && (!this.windows || took <= this.windows[this.index])) this.pass(took, t);
    }
  }

  cancel(): void {
    this.tracing = false;
    this.reader.cancel();
  }

  /** The host paused: a gesture half done is dropped, to be made again in the time that is left. */
  interrupt(t: number): void {
    if (this.done) return;
    this.pausedAt = t;
    this.cancel();
    this.stroke = [];
    // Taps that already make the move are not half done: they still count.
    if (this.reader.pending !== this.move) this.reader.reset();
  }

  /** A tile tapped. The wrong one is a wrong move; when spelling, so is a wrong letter. */
  pick(tile: number, t: number): void {
    const puzzle = this.puzzle;
    if (!this.live(t) || !puzzle) return;
    const took = t - this.moveAt;
    const inTime = !this.windows || took <= this.windows[this.index];
    let obeyed = puzzle.right.includes(tile);
    if (puzzle.spell) {
      if (this.picked.includes(tile)) return;
      const next = [...this.picked, tile];
      const spelled = next.every((letter, i) => letter === puzzle.right[i]);
      const whole = next.length === puzzle.tiles.length;
      obeyed = puzzle.spell === 'word' ? spelled : !(whole && spelled);
      if (obeyed && inTime) {
        this.picked = next;
        if (!whole) return;
      }
    }
    if (obeyed && inTime) this.pass(took, t);
    else if (this.windows) this.fail();
    // Practice: a spoiled word starts over.
    else this.picked = [];
  }

  shake(t: number): void {
    if (this.live(t) && this.move === 'shake') this.pass(t - this.moveAt, t);
  }

  /** The phone moved noticeably: only matters while freezing. */
  jolt(t: number): void {
    if (this.live(t) && this.move === 'freeze' && this.settled(t)) this.fail();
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
    this.reset();
    if (this.index >= this.moves.length) this.done = true;
    else this.moveAt = now + GAP_MS;
  }

  private fail(): void {
    this.done = true;
    this.failed = true;
    this.reader.reset();
    this.tracing = false;
  }

  private reset(): void {
    this.reader.reset();
    this.tracing = false;
    this.stroke = [];
    this.picked = [];
  }
}
