// Royal Decree: sceptre counts, the lottery, the time and chain curves, turn reports, the royal
// duel and the way a phone judges gestures.
import { describe, expect, it, vi } from 'vitest';
import { ServerClock, localNow } from '../src/client/net/clock';
import type { GameCtx } from '../src/core/game';
import { Rng } from '../src/core/rng';
import royalDecree, {
  chainLength,
  drawMoves,
  duelLoser,
  duelWindows,
  pickHolder,
  sceptreCount,
  timePerMove,
  windowFor,
  type RDAction,
  type RDSettings,
  type RDState,
  type Turn,
} from '../src/games/royal-decree/logic';
import { drawPuzzle, WORDS } from '../src/games/royal-decree/puzzles';
import { isShape, type Point } from '../src/games/royal-decree/shapes';
import { ChainRunner, GestureReader, moveTime } from '../src/games/royal-decree/gestures';
import {
  DUEL_HOLD_MS,
  DUEL_REVEAL_MS,
  FREEZE_MS,
  FREEZE_SETTLE_MS,
  GAP_MS,
  GOLDEN_CHAIN,
  GOLDEN_DELAY_MS,
  MAX_CHAIN,
  RESULT_MS,
  TAP_GAP_MS,
} from '../src/games/royal-decree/rules';

function makeCtx(seed = 1) {
  const clock = { now: 1_000_000 };
  const timers = new Map<string, number>();
  const ctx: GameCtx = {
    rng: new Rng(seed),
    now: () => clock.now,
    setTimer: (k, ms) => void timers.set(k, clock.now + ms),
    clearTimer: (k) => void timers.delete(k),
    timerAt: (k) => timers.get(k) ?? null,
    putAsset: () => 'a1',
    getAsset: () => null,
    broadcastEphemeral: () => undefined,
    log: () => undefined,
  };
  /** Moves the clock to a timer and fires it. */
  const fire = (s: RDState, key = 'phase') => {
    clock.now = Math.max(clock.now, timers.get(key)!);
    timers.delete(key);
    royalDecree.onTimer!(s, ctx, key);
  };
  return { ctx, clock, timers, fire };
}

const ids = (n: number) => Array.from({ length: n }, (_, i) => `p${i + 1}`);

/** A game past rehearsal and countdown: in `play`, or in the duel intro with two players. */
function start(n: number, settings: Partial<RDSettings> = {}, caps = { shake: true }) {
  const env = makeCtx();
  const players = ids(n).map((id) => ({ id, name: id, color: '#ffffff', isBot: false }));
  const s = royalDecree.setup(env.ctx, players, { ...royalDecree.defaultSettings, ...settings });
  for (const id of ids(n)) royalDecree.onAction(s, env.ctx, id, { type: 'ready', ...caps, rtt: 100 });
  if (s.phase === 'countdown') env.fire(s);
  const report = (playerId: string, turnId: number, times: number[], failed = false) =>
    royalDecree.onAction(s, env.ctx, playerId, { type: 'turn', turnId, times, failed });
  /** Lets a finished turn's result stand its time, so the sceptre moves on. */
  const release = (turn: Turn) => env.fire(s, `turn:${turn.id}`);
  const obey = (turn: Turn) => {
    report(turn.holder, turn.id, turn.moves.map(() => 100));
    release(turn);
  };
  return { ...env, s, report, release, obey };
}

describe('royal-decree sceptres and curves', () => {
  it('hands out one sceptre per five players, rounded up, or as the setting says', () => {
    expect([2, 5, 6, 11, 26, 30].map((n) => sceptreCount(n, 5))).toEqual([1, 1, 2, 3, 6, 6]);
    expect(sceptreCount(30, 3)).toBe(10);
    expect(sceptreCount(30, 15)).toBe(2);
    expect(start(30).s.turns).toHaveLength(6);
  });

  it('keeps the starting count, but never more than alive - 1', () => {
    const { s, ctx } = start(8, { playersPerSceptre: 3 });
    const counts: Record<number, number> = {};
    for (let left = 7; left >= 2; left--) {
      royalDecree.onPlayerLeave!(s, ctx, `p${left + 1}`);
      counts[left] = s.turns.length;
      expect(new Set(s.turns.map((t) => t.holder)).size).toBe(s.turns.length);
    }
    expect(counts).toEqual({ 7: 3, 6: 3, 5: 3, 4: 3, 3: 2, 2: 0 });
    expect(s.phase).toBe('duelIntro');
  });

  it('holds 3 s a move for 15 s, then speeds up and plateaus smoothly toward 0.3 s', () => {
    expect([0, 14_999, 15_000, 30_000, 60_000, 120_000, 240_000, 900_000].map(timePerMove)).toEqual([
      3000, 3000, 2325, 1819, 1154, 570, 327, 300,
    ]);
    // Keeps getting faster around 0.4 s -> 0.3 s, at a slower rate, never dipping below 300 ms.
    const dropEarly = timePerMove(15_000) - timePerMove(30_000);
    const dropLate = timePerMove(180_000) - timePerMove(195_000);
    expect(dropLate).toBeGreaterThan(0);
    expect(dropLate).toBeLessThan(dropEarly / 10);
  });

  it('asks for one more move on average every 30 s, never more than ten', () => {
    const rng = new Rng(9);
    const mean = (clock: number) => Array.from({ length: 3000 }, () => chainLength(rng, clock, 0)).reduce((a, b) => a + b) / 3000;
    expect(mean(60_000)).toBeCloseTo(3.5, 0);
    expect(mean(90_000) - mean(60_000)).toBeCloseTo(1, 0);
    for (let i = 0; i < 500; i++) {
      expect(chainLength(rng, 0, 0)).toBeGreaterThanOrEqual(1);
      expect(chainLength(rng, 900_000, 4)).toBeLessThanOrEqual(MAX_CHAIN);
    }
  });
});

describe('royal-decree targeting', () => {
  it('evens the sceptre out across players with equal lives', () => {
    const { s } = start(6);
    s.turns = [];
    const rng = new Rng(3);
    const got: Record<string, number> = {};
    const last: Record<string, number> = {};
    let longestWait = 0;
    let holder: string | null = null;
    for (let i = 1; i <= 600; i++) {
      holder = pickHolder(s, rng, holder)!;
      got[holder] = (got[holder] ?? 0) + 1;
      longestWait = Math.max(longestWait, i - (last[holder] ?? 0));
      last[holder] = i;
      s.lastHeld[holder] = ++s.handoffs;
    }
    for (const n of Object.values(got)) expect(Math.abs(n - 100)).toBeLessThan(15);
    expect(longestWait).toBeLessThan(25);
  });

  it('gives players with more lives more turns and longer chains', () => {
    const { s, clock, obey } = start(4, { lives: 3 });
    s.lives = { p1: 3, p2: 1, p3: 1, p4: 1 };
    const turns: Record<string, number[]> = { p1: [], p2: [], p3: [], p4: [] };
    const at = clock.now;
    for (let i = 0; i < 1500; i++) {
      const turn = s.turns[0];
      turns[turn.holder].push(turn.moves.length);
      obey(turn);
      clock.now = at; // the lottery, not the clock: chains stay at the opening length
    }
    const mean = (list: number[]) => list.reduce((a, b) => a + b, 0) / list.length;
    const others = [...turns.p2, ...turns.p3, ...turns.p4];
    // About 1.23 times as many on average; no seed of 200 fell below 1.16.
    expect(turns.p1.length).toBeGreaterThan((others.length / 3) * 1.15);
    expect(mean(turns.p1) - mean(others)).toBeGreaterThan(1.4);
  });

  it('never asks for a shake a phone cannot do', () => {
    const rng = new Rng(5);
    const moves = drawMoves(rng, 3000, { shake: false }, true);
    expect(moves).not.toContain('shake');
    expect(moves).toContain('freeze');
    expect(moves.some((m, i) => m === 'freeze' && moves[i - 1] === 'freeze')).toBe(false);

    const { s, obey } = start(4, {}, { shake: false });
    for (let i = 0; i < 200; i++) {
      expect(s.turns[0].moves).not.toContain('shake');
      obey(s.turns[0]);
    }
  });

  it('never fails a non-freeze decree when a shake or jolt is registered', () => {
    const run = new ChainRunner(['tap', 'double', 'hold', 'circle'], [2000, 2000, 2000, 2000], 1000);
    run.shake(1200);
    run.jolt(1250);
    expect(run.done).toBe(false);
    expect(run.failed).toBe(false);
    expect(run.index).toBe(0);
    // Completing the tap still succeeds afterward.
    run.down(10, 10, 1300);
    run.up(1350);
    run.tick(1350 + TAP_GAP_MS + 1);
    expect(run.failed).toBe(false);
    expect(run.index).toBe(1);
  });
});

describe('royal-decree turns', () => {
  it('keeps your life when you obey, takes one when you miss or are too slow', () => {
    const { s, report, release, obey } = start(4);
    const first = s.turns[0];
    obey(first);
    expect(s.lives[first.holder]).toBe(2);
    expect(s.turns[0].holder).not.toBe(first.holder);

    const missed = s.turns[0];
    report(missed.holder, missed.id, [], true);
    expect(s.lives[missed.holder]).toBe(1);
    release(missed);

    const slow = s.turns[0];
    const before = s.lives[slow.holder];
    report(
      slow.holder,
      slow.id,
      slow.windows.map((w) => w + 200),
    );
    expect(s.lives[slow.holder]).toBe(before - 1);
  });

  it('lets the result stand for a moment, then passes the sceptre on', () => {
    const { s, report, timers, clock, fire } = start(4);
    const turn = s.turns[0];
    report(turn.holder, turn.id, [], true);
    // Judged at once, but still up, so the room sees it: a second report changes nothing.
    expect(s.turns).toEqual([expect.objectContaining({ id: turn.id, result: { ok: false } })]);
    report(turn.holder, turn.id, turn.moves.map(() => 100));
    expect(s.lives[turn.holder]).toBe(1);
    expect(timers.get(`turn:${turn.id}`)).toBe(clock.now + RESULT_MS);
    fire(s, `turn:${turn.id}`);
    expect(s.turns).toHaveLength(1);
    expect(s.turns[0]).toMatchObject({ result: null });
    expect(s.turns[0].holder).not.toBe(turn.holder);
  });

  it('ignores stale reports and other people’s, and times out a silent holder', () => {
    const { s, report, obey, fire, timers } = start(4);
    const old = s.turns[0];
    obey(old);
    const turn = s.turns[0];
    const lives = { ...s.lives };
    report(old.holder, old.id, [], true);
    report(old.holder, turn.id, [], true);
    expect(s.lives).toEqual(lives);
    expect(s.turns[0].id).toBe(turn.id);

    expect(timers.has(`turn:${turn.id}`)).toBe(true);
    fire(s, `turn:${turn.id}`);
    expect(s.lives[turn.holder]).toBe(lives[turn.holder] - 1);
    expect(s.turns[0].result).toEqual({ ok: false });
    fire(s, `turn:${turn.id}`);
    expect(s.turns[0].holder).not.toBe(turn.holder);
  });

  it('relays the holder’s touches to the room, and nobody else’s', () => {
    const { s, ctx, report } = start(4);
    const sent: unknown[] = [];
    ctx.broadcastEphemeral = (payload) => void sent.push(payload);
    const turn = s.turns[0];
    const other = ['p1', 'p2', 'p3', 'p4'].find((id) => id !== turn.holder)!;
    const touch: RDAction = { type: 'live', turnId: turn.id, n: 0, start: true, pts: [500, 250], aspect: 600 };
    royalDecree.onAction(s, ctx, other, touch);
    royalDecree.onAction(s, ctx, turn.holder, touch);
    royalDecree.onAction(s, ctx, turn.holder, { type: 'live', turnId: turn.id, n: 0, tile: 2 });
    expect(sent).toEqual([
      { kind: 'rd-step', turnId: turn.id, n: 0, start: true, pts: [500, 250], aspect: 600, id: turn.holder },
      { kind: 'rd-step', turnId: turn.id, n: 0, tile: 2, id: turn.holder },
    ]);
    report(turn.holder, turn.id, [], true);
    royalDecree.onAction(s, ctx, turn.holder, touch); // the turn is over
    expect(sent).toHaveLength(2);
  });

  it('hands a knocked-out guest one golden sceptre: obey it to come back with one life', () => {
    const { s, report, release, obey, fire, timers } = start(4, { lives: 1 });
    obey(s.turns[0]);
    expect(timers.has('golden')).toBe(false); // nobody is out: no golden sceptre for the living
    const first = s.turns[0];
    report(first.holder, first.id, [], true);
    expect(s.lives[first.holder]).toBe(0);
    release(first);

    expect(timers.has('golden')).toBe(true);
    fire(s, 'golden');
    const golden = s.turns.find((t) => t.golden)!;
    expect(golden).toMatchObject({ holder: first.holder, result: null });
    expect(golden.moves).toHaveLength(GOLDEN_CHAIN);
    expect(s.turns.filter((t) => !t.golden)).toHaveLength(1); // the game's own sceptre keeps going

    obey(golden);
    expect(s.lives[first.holder]).toBe(1);
    expect(s.outOrder).not.toContain(first.holder);
    expect(s.turns.some((t) => t.golden)).toBe(false);
    expect(timers.has('golden')).toBe(false);
  });

  it('leaves a guest out after a missed golden sceptre, never sends it twice, and skips the gone', () => {
    const { s, ctx, report, release, fire, timers } = start(6, { lives: 1, playersPerSceptre: 15 });
    const out = s.turns[0].holder;
    const [a, b] = s.playerIds.filter((id) => id !== out);
    s.lives[a] = 0;
    s.lives[b] = 0;
    s.outOrder.push(a, b);
    release(s.turns[0]); // no result yet: this times the holder out
    release(s.turns[0]);
    expect(s.lives[out]).toBe(0);

    fire(s, 'golden');
    const golden = s.turns.find((t) => t.golden)!;
    expect(golden.holder).toBe(a); // first out, first served
    royalDecree.onPlayerLeave!(s, ctx, b); // b will never get one
    report(a, golden.id, [100], true);
    expect(s.lives[a]).toBe(0);
    release(golden);

    expect(timers.get('golden')).toBe(ctx.now() + GOLDEN_DELAY_MS);
    fire(s, 'golden');
    expect(s.turns.find((t) => t.golden)?.holder).toBe(out);
    expect(s.goldenUsed).toEqual([a, out]);
  });
});

describe('royal-decree royal duel', () => {
  it('judges an exchange', () => {
    const win = { done: 10, ms: 5000, ok: true };
    expect(duelLoser(win, { done: 10, ms: 6000, ok: true })).toBe('b');
    expect(duelLoser({ done: 4, ms: 100, ok: false }, win)).toBe('a');
    expect(duelLoser({ done: 4, ms: 900, ok: false }, { done: 6, ms: 900, ok: false })).toBe('a');
    expect(duelLoser({ done: 4, ms: 900, ok: false }, { done: 4, ms: 800, ok: false })).toBe('a');
    expect(duelLoser({ done: 0, ms: 0, ok: false }, { done: 0, ms: 0, ok: false })).toBeNull();
  });

  it('reveals for 5 s, holds 3 s, then repeats ten-move duels until one player is out', () => {
    const { s, ctx, clock, fire, report } = start(2);
    expect(s.phase).toBe('duelIntro');
    const first = s.duel!;
    expect(first.goAt - first.introAt).toBe(DUEL_REVEAL_MS + DUEL_HOLD_MS);
    expect(first.moves).toHaveLength(MAX_CHAIN);
    expect(first.moves).not.toContain('freeze');

    const times = (ms: number) => first.moves.map(() => ms);
    report('p1', first.id, times(100)); // before the start: ignored
    expect(s.duel!.reports).toEqual({});

    fire(s);
    expect(s.phase).toBe('duel');
    report('p1', first.id, times(100));
    report('p2', first.id, times(200));
    expect(s.phase).toBe('duelResult');
    expect(s.lives).toEqual({ p1: 2, p2: 1 });

    fire(s);
    expect(s.phase).toBe('duelIntro');
    expect(s.duel!.id).not.toBe(first.id);
    clock.now = s.duel!.goAt;
    report('p2', s.duel!.id, [100, 100], true);
    report('p1', s.duel!.id, [100, 100, 100], true);
    expect(s.lives).toEqual({ p1: 2, p2: 0 });

    fire(s);
    expect(s.phase).toBe('crown');
    fire(s);
    expect(royalDecree.result(s)!.scores).toEqual({ p1: 2, p2: 1 });
    expect(ctx.timerAt('phase')).toBeNull();
  });

  it('runs on its own clock, slow at first and faster each move, however late it starts', () => {
    const { s, ctx, clock, fire } = start(3);
    clock.now += 10 * 60_000; // a long game: play's own clock is at its fastest
    royalDecree.onPlayerLeave!(s, ctx, 'p3');
    const duel = s.duel!;
    expect(s.phase).toBe('duelIntro');
    expect(duel.windows).toEqual(duelWindows(duel.moves, 1));
    expect(duel.windows[0]).toBe(windowFor(duel.moves[0], 30_000));
    expect(duel.windows[MAX_CHAIN - 1]).toBe(windowFor(duel.moves[MAX_CHAIN - 1], 75_000));
    // The pace steps down every 15 s of its clock, so every third move or so is faster.
    expect(duelWindows(Array(MAX_CHAIN).fill('tap'), 1)).toEqual([1819, 1819, 1819, 1439, 1439, 1439, 1154, 1154, 1154, 941]);
    // Frantic pace starts further along the same curve.
    expect(duelWindows(['tap'], 2)[0]).toBe(windowFor('tap', 42_000));
    fire(s);
    expect(s.phase).toBe('duel');
  });

  it('crowns both after three dead ties', () => {
    const { s, fire } = start(2);
    let duels = 0;
    while (s.phase !== 'done' && duels < 10) {
      if (s.phase === 'duelIntro') duels++;
      fire(s);
    }
    expect(duels).toBe(3);
    expect(royalDecree.result(s)!.scores).toEqual({ p1: 1, p2: 1 });
  });

  it('asks a duel only for moves both phones can do', () => {
    const env = makeCtx();
    const s = royalDecree.setup(env.ctx, ids(2).map((id) => ({ id, name: id, color: '#ffffff', isBot: false })), royalDecree.defaultSettings);
    royalDecree.onAction(s, env.ctx, 'p1', { type: 'ready', shake: true, rtt: 50 });
    royalDecree.onAction(s, env.ctx, 'p2', { type: 'ready', shake: false, rtt: 50 });
    for (let i = 0; i < 3; i++) {
      expect(s.duel!.moves).not.toContain('shake');
      while (s.phase !== 'duelResult') env.fire(s);
      if (i < 2) env.fire(s);
    }
  });
});

describe('royal-decree gestures', () => {
  const tap = (g: GestureReader | ChainRunner, t: number) => {
    g.down(0, 0, t);
    g.up(t + 30);
  };

  it('reads taps once the burst ends, timed from the last tap', () => {
    const g = new GestureReader();
    tap(g, 100);
    expect(g.tick(200)).toBeNull();
    expect(g.tick(130 + TAP_GAP_MS)).toEqual({ kind: 'tap', at: 130 });
    tap(g, 1000);
    tap(g, 1100);
    expect(g.tick(1600)).toEqual({ kind: 'double', at: 1130 });
    tap(g, 2000);
    tap(g, 2100);
    g.down(0, 0, 2200);
    expect(g.up(2230)).toEqual({ kind: 'triple', at: 2230 });
  });

  it('reads swipes and a press and hold', () => {
    const g = new GestureReader();
    const swipe = (x: number, y: number) => {
      g.down(100, 100, 0);
      const read = g.move(100 + x, 100 + y, 50);
      g.up(60);
      return read?.kind;
    };
    expect([swipe(0, -80), swipe(10, 80), swipe(80, 10)]).toEqual(['up', 'down', 'other']);
    g.down(0, 0, 1000);
    expect(g.tick(1700)).toEqual({ kind: 'hold', at: 1600 });
    expect(g.up(1800)).toBeNull();
    expect(g.tick(3000)).toBeNull();
  });

  it('times each move of a chain from the moment it is shown', () => {
    const run = new ChainRunner(['tap', 'up'], [1000, 1000], 500);
    tap(run, 100); // before the first move: ignored
    run.tick(500);
    tap(run, 770);
    run.tick(1100);
    expect(run.index).toBe(1);
    const shown = 1100 + GAP_MS;
    run.down(0, 200, shown + 100);
    run.pointerMove(0, 100, shown + 150);
    expect(run).toMatchObject({ done: true, failed: false, times: [300, 150] });
  });

  it('fails on a wrong touch or when time runs out, but counts taps made in time', () => {
    const wrong = new ChainRunner(['double'], [1000], 0);
    tap(wrong, 10);
    wrong.tick(600);
    expect(wrong).toMatchObject({ done: true, failed: true });

    const slow = new ChainRunner(['tap'], [1000], 0);
    slow.tick(1001);
    expect(slow.failed).toBe(true);

    const justInTime = new ChainRunner(['tap'], [1000], 0);
    tap(justInTime, 960);
    justInTime.tick(1100);
    expect(justInTime.done).toBe(false);
    justInTime.tick(990 + TAP_GAP_MS);
    expect(justInTime).toMatchObject({ done: true, failed: false, times: [990] });
  });

  it('listens to the sensors for a shake, not to touches', () => {
    const run = new ChainRunner(['shake'], [1000], 0);
    tap(run, 10);
    run.tick(400);
    expect(run.index).toBe(0);
    run.shake(500);
    expect(run).toMatchObject({ done: true, failed: false, times: [500] });
  });

  it('passes a freeze only if nothing touches or jolts the phone', () => {
    const freeze = () => new ChainRunner(['freeze'], [FREEZE_MS], 0);
    const still = freeze();
    still.down(0, 0, FREEZE_SETTLE_MS - 50); // still settling: forgiven
    still.jolt(FREEZE_SETTLE_MS - 1);
    still.tick(FREEZE_MS);
    expect(still).toMatchObject({ done: true, failed: false });

    const touched = freeze();
    touched.down(0, 0, FREEZE_SETTLE_MS + 10);
    expect(touched.failed).toBe(true);
    const jolted = freeze();
    jolted.jolt(FREEZE_SETTLE_MS + 10);
    expect(jolted.failed).toBe(true);
  });

  it('ignores wrong touches and has no clock in rehearsal', () => {
    const run = new ChainRunner(['hold'], null, 0);
    tap(run, 10);
    run.tick(100_000);
    expect(run.done).toBe(false);
    run.down(0, 0, 200_000);
    run.tick(200_700);
    expect(run).toMatchObject({ done: true, failed: false });
  });

  it('times moves on a clock that stands still while the host has paused', () => {
    vi.useFakeTimers({ toFake: ['performance'] });
    const clock = new ServerClock();
    const start = moveTime(clock);
    expect(start).toBeCloseTo(localNow(), 1);
    const run = new ChainRunner(['up'], [1000], start);
    vi.advanceTimersByTime(600);
    clock.setPause({ since: localNow(), total: 0 });
    run.interrupt(moveTime(clock));
    vi.advanceTimersByTime(60_000);
    expect(moveTime(clock) - start).toBeCloseTo(600, -1);
    clock.setPause({ since: null, total: 60_000 });
    vi.advanceTimersByTime(300);
    run.down(0, 200, moveTime(clock));
    run.pointerMove(0, 100, moveTime(clock));
    expect(run).toMatchObject({ done: true, failed: false });
    expect(run.times[0]).toBeCloseTo(900, -1);
    vi.useRealTimers();
  });

  it('drops a gesture half done at a pause, not one already made', () => {
    const half = new ChainRunner(['double'], [2000], 0);
    tap(half, 100);
    half.interrupt(200);
    tap(half, 600);
    tap(half, 700);
    half.tick(1200);
    expect(half).toMatchObject({ done: true, failed: false, times: [730] });

    const made = new ChainRunner(['tap'], [1000], 0);
    tap(made, 950);
    made.interrupt(990);
    made.tick(980 + TAP_GAP_MS);
    expect(made).toMatchObject({ done: true, failed: false, times: [980] });

    // Picking the phone back up after a pause does not break a freeze.
    const freeze = new ChainRunner(['freeze'], [FREEZE_MS], 0);
    freeze.interrupt(800);
    freeze.jolt(800 + FREEZE_SETTLE_MS - 1);
    expect(freeze.done).toBe(false);
    freeze.jolt(800 + FREEZE_SETTLE_MS);
    expect(freeze.failed).toBe(true);
  });
});

// Rough hand-drawn outlines: walked corner to corner with a wobble.
function draw(corners: [number, number][], wobble = 9, share = 1): Point[] {
  const rng = new Rng(4);
  const jitter = () => (rng.next() - 0.5) * 2 * wobble;
  const points = corners.flatMap(([x, y], i) => {
    const [nx, ny] = corners[(i + 1) % corners.length];
    return Array.from({ length: 12 }, (_, k): Point => [x + ((nx - x) * k) / 12 + jitter(), y + ((ny - y) * k) / 12 + jitter()]);
  });
  return points.slice(0, Math.round(points.length * share));
}
const ring = (rx: number, ry: number): [number, number][] =>
  Array.from({ length: 24 }, (_, i) => [200 + rx * Math.cos((i * Math.PI) / 12), 200 + ry * Math.sin((i * Math.PI) / 12)]);
const DRAWN = {
  circle: draw(ring(90, 75), 5),
  triangle: draw([[200, 80], [300, 260], [95, 250]]),
  square: draw([[100, 100], [270, 110], [262, 280], [95, 265]]),
};

describe('royal-decree traced shapes', () => {
  it('accepts sloppy shapes and tells the three apart', () => {
    for (const shape of ['circle', 'triangle', 'square'] as const) {
      expect(isShape(DRAWN[shape], shape), shape).toBe(true);
    }
    expect(isShape(DRAWN.triangle, 'circle')).toBe(false);
    expect(isShape(DRAWN.triangle, 'square')).toBe(false);
    expect(isShape(DRAWN.square, 'triangle')).toBe(false);
    expect(isShape(DRAWN.circle, 'triangle')).toBe(false);
    expect(isShape(draw([[200, 100], [300, 200], [200, 300], [100, 200]]), 'square')).toBe(true); // turned 45°
    expect(isShape(draw(ring(90, 85), 4, 0.9), 'circle')).toBe(true); // not quite closed
  });

  it('rejects a swipe, an open shape, a speck and a scribble', () => {
    const swipe = draw([[100, 300], [105, 80]]);
    const open = draw([[100, 100], [270, 100], [270, 270], [100, 270]], 4, 0.7);
    const speck = draw(ring(12, 12), 1);
    const scribble = Array.from({ length: 6 }, () => draw([[100, 100], [280, 270], [100, 270], [280, 100]])).flat();
    for (const shape of ['circle', 'triangle', 'square'] as const) {
      for (const bad of [swipe, open, speck, scribble]) expect(isShape(bad, shape)).toBe(false);
    }
  });

  it('lets a poor shape be drawn again, and fails only when time runs out', () => {
    const trace = (run: ChainRunner, line: Point[], t: number) => {
      run.down(line[0][0], line[0][1], t);
      for (const [x, y] of line) run.pointerMove(x, y, t + 100);
      run.up(t + 200);
    };
    const run = new ChainRunner(['circle'], [3000], 0);
    trace(run, DRAWN.square.slice(0, 20), 100);
    expect(run.done).toBe(false);
    trace(run, DRAWN.circle, 500);
    expect(run).toMatchObject({ done: true, failed: false, times: [700] });

    const late = new ChainRunner(['circle'], [1000], 0);
    late.tick(1001);
    expect(late.failed).toBe(true);
  });
});

describe('royal-decree matching decrees', () => {
  it('always has a right tile, and only the one asked for', () => {
    const rng = new Rng(11);
    let turned = 0;
    for (let i = 0; i < 300; i++) {
      const pick = drawPuzzle(rng, 'pick')!;
      const named = pick.tiles.map((t) => ('ink' in t ? `${t.ink} ${t.shape}` : '')).map((name) => pick.ask.endsWith(name));
      expect(named.filter(Boolean)).toHaveLength(1);
      const but = pick.ask.includes('anything but');
      if (but) turned++;
      expect(pick.right).toEqual([0, 1, 2, 3].filter((k) => named[k] !== but));

      const number = drawPuzzle(rng, 'number')!;
      const parity = number.ask.includes('odd') ? 1 : 0;
      const right = number.tiles.flatMap((t, k) => ('n' in t && t.n % 2 === parity ? [k] : []));
      expect(right).toEqual(number.right);
      expect(right).toHaveLength(1);
    }
    expect(turned).toBeGreaterThan(50);
    expect(drawPuzzle(rng, 'tap')).toBeNull();
  });

  it('passes on the right tile and costs a life on the wrong one', () => {
    const puzzle = { ask: '', tiles: [{ n: 2 }, { n: 3 }], right: [1] };
    const right = new ChainRunner(['number'], [1000], 0, [puzzle]);
    right.pick(1, 400);
    expect(right).toMatchObject({ done: true, failed: false, times: [400] });
    const wrong = new ChainRunner(['number'], [1000], 0, [puzzle]);
    wrong.pick(0, 400);
    expect(wrong.failed).toBe(true);
  });
});

describe('royal-decree spelling decrees', () => {
  it('has plenty of words, each with one way to spell it', () => {
    expect(WORDS.length).toBeGreaterThan(150);
    expect(new Set(WORDS).size).toBe(WORDS.length);
    for (const word of WORDS) expect(new Set(word.match(/[A-Z]/g)).size === 3 && word.length === 3, word).toBe(true);
  });

  it('deals the word’s own letters, shuffled', () => {
    const rng = new Rng(21);
    let turned = 0;
    for (let i = 0; i < 300; i++) {
      const puzzle = drawPuzzle(rng, 'spell')!;
      const word = puzzle.ask.split(' ').pop()!;
      const shown = puzzle.tiles.map((t) => ('letter' in t ? t.letter : '')).join('');
      expect(puzzle.right.map((k) => shown[k]).join('')).toBe(word);
      if (puzzle.spell === 'word') expect(shown).not.toBe(word);
      else turned++;
    }
    expect(turned).toBeGreaterThan(50);
  });

  // Tiles read O, N, S: SON is tiles 2, 0, 1.
  const run = (spell: 'word' | 'anything-but', windows: number[] | null, taps: number[]) => {
    const tiles = [{ letter: 'O' }, { letter: 'N' }, { letter: 'S' }];
    const chain = new ChainRunner(['spell'], windows, 0, [{ ask: '', tiles, right: [2, 0, 1], spell }]);
    taps.forEach((tile, i) => chain.pick(tile, 100 * (i + 1)));
    return chain;
  };

  it('takes a life for the first wrong letter', () => {
    expect(run('word', [2000], [2, 0, 1])).toMatchObject({ done: true, failed: false, times: [300] });
    expect(run('word', [2000], [0]).failed).toBe(true);
    expect(run('word', [2000], [2, 1]).failed).toBe(true);
    // A tile tapped twice is only used once.
    expect(run('word', [2000], [2, 2])).toMatchObject({ done: false, picked: [2] });
  });

  it('asks for all three tiles in any order but the word’s', () => {
    expect(run('anything-but', [2000], [0, 1, 2])).toMatchObject({ done: true, failed: false });
    expect(run('anything-but', [2000], [2, 0])).toMatchObject({ done: false });
    expect(run('anything-but', [2000], [2, 0, 1]).failed).toBe(true);
  });

  it('lets a spoiled word start over in rehearsal', () => {
    expect(run('word', null, [0, 2, 0, 1])).toMatchObject({ done: true, failed: false });
  });
});
