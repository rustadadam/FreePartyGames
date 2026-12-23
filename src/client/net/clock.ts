// NTP-style server clock estimate. Each ping carries the local send time `c`;
// the pong returns it with the server time `s`. With round trip rtt, the server
// clock at receipt is about s + rtt/2, so offset = s + rtt/2 - receivedAt.
// We keep the last few samples and trust the one with the lowest rtt (least queueing).
//
// What it reports is game time: server time less every pause of the current game, standing still
// while the host has paused (the lobby's `pause`). Views carry game-time deadlines, so anything
// timed from them holds and resumes with the game. Outside a pause history the two are the same.
import type { Pause } from '../../shared/types';

/** Monotonic-ish local epoch ms (immune to wall-clock jumps during a session). */
export function localNow(): number {
  return performance.timeOrigin + performance.now();
}

interface Sample {
  offset: number;
  rtt: number;
}

const KEEP = 8;

export class ServerClock {
  private samples: Sample[] = [];
  /** serverTime - localTime, in ms. */
  offset = 0;
  /** Round trip of the sample the offset came from, ms. Infinity until the first pong. */
  rtt = Infinity;
  /** The room's pause. A new object whenever it changes, so effects can depend on it. */
  pause: Pause = { since: null, total: 0 };
  private listeners = new Set<() => void>();

  /**
   * Coarse estimate from `welcome.serverNow` (no rtt known yet). Every welcome starts over:
   * performance.now() stands still while a phone sleeps, so older samples are wrong by the nap.
   */
  seed(serverNow: number): void {
    this.samples = [];
    this.rtt = Infinity;
    this.offset = serverNow - localNow();
    this.emit();
  }

  /** Feed a pong. `c` is the local time the ping was sent, `s` the server time. */
  sample(c: number, s: number, receivedAt = localNow()): void {
    const rtt = Math.max(0, receivedAt - c);
    this.samples.push({ offset: s + rtt / 2 - receivedAt, rtt });
    if (this.samples.length > KEEP) this.samples.shift();
    const best = this.samples.reduce((a, b) => (b.rtt < a.rtt ? b : a));
    this.offset = best.offset;
    this.rtt = best.rtt;
    this.emit();
  }

  /** Takes the lobby's pause. */
  setPause({ since, total }: Pause): void {
    if (since === this.pause.since && total === this.pause.total) return;
    this.pause = { since, total };
    this.emit();
  }

  get paused(): boolean {
    return this.pause.since !== null;
  }

  /** Estimated game time now, ms. */
  now(): number {
    return (this.pause.since ?? localNow() + this.offset) - this.pause.total;
  }

  /** Converts a game-time timestamp to the local clock (for scheduling audio, animations). */
  toLocal(gameMs: number): number {
    return gameMs + this.pause.total - this.offset;
  }

  /**
   * Calls `fn` once, when game time reaches `gameMs` (at once if it has): held while paused, and
   * re-armed on resume and as the estimate improves. Use it instead of setTimeout for anything
   * timed from a server timestamp. Returns cancel.
   */
  at(gameMs: number, fn: () => void): () => void {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const arm = () => {
      clearTimeout(timer);
      if (this.paused) return;
      timer = setTimeout(() => {
        if (this.now() < gameMs) return arm(); // timers can fire a hair early
        cancel();
        fn();
      }, Math.max(0, gameMs - this.now()));
    };
    const unsubscribe = this.subscribe(arm);
    const cancel = () => {
      unsubscribe();
      clearTimeout(timer);
    };
    arm();
    return cancel;
  }

  get synced(): boolean {
    return this.samples.length > 0;
  }

  subscribe(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private emit(): void {
    for (const fn of this.listeners) fn();
  }
}
