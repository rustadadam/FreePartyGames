// Invariants of the shared game-logic helpers in src/core/phases.ts.
import { describe, expect, it } from 'vitest';
import type { GameCtx } from '../src/core/game';
import { addTo, allPresent, armPhase, disarmPhase, flushDrafts, isPresent, isStaleRound, markGone, markReturned, presentIds } from '../src/core/phases';

/** A GameCtx stub that records timers. Only the timer calls and the clock are used by the helpers. */
function fakeCtx(now = 1000) {
  const timers: Record<string, number> = {};
  const ctx = {
    now: () => now,
    setTimer: (key: string, ms: number) => void (timers[key] = ms),
    clearTimer: (key: string) => void delete timers[key],
  } as unknown as GameCtx;
  return { ctx, timers };
}

describe('phase timer', () => {
  it('armPhase sets the timer and the deadline, replacing an earlier timer', () => {
    const { ctx, timers } = fakeCtx();
    const s = { deadline: null as number | null };
    armPhase(s, ctx, 500);
    armPhase(s, ctx, 800);
    expect(timers).toEqual({ phase: 800 });
    expect(s.deadline).toBe(1800);
  });

  it('armPhase can fire later than the deadline it shows, under another key', () => {
    const { ctx, timers } = fakeCtx();
    const s = { deadline: null as number | null };
    armPhase(s, ctx, 500, { key: 'round', timerMs: 650 });
    expect(timers).toEqual({ round: 650 });
    expect(s.deadline).toBe(1500);
  });

  it('disarmPhase stops the timer and clears the deadline', () => {
    const { ctx, timers } = fakeCtx();
    const s = { deadline: null as number | null };
    armPhase(s, ctx, 500);
    disarmPhase(s, ctx, 0);
    expect(timers).toEqual({});
    expect(s.deadline).toBe(0);
  });
});

describe('who is present', () => {
  const make = () => ({ playerIds: ['a', 'b', 'c'], gone: [] as string[] });

  it('leave and return round-trip, and a repeat leave changes nothing', () => {
    const s = make();
    expect(markGone(s, 'b')).toBe(true);
    expect(markGone(s, 'b')).toBe(false);
    expect(s.gone).toEqual(['b']);
    expect(presentIds(s)).toEqual(['a', 'c']);
    expect(isPresent(s, 'b')).toBe(false);
    expect(isPresent(s, 'zed')).toBe(false);
    markReturned(s, 'b');
    expect(presentIds(s)).toEqual(['a', 'b', 'c']);
  });

  it('allPresent ignores players who left', () => {
    const s = make();
    const done = new Set(['a', 'c']);
    expect(allPresent(s, (id) => done.has(id))).toBe(false);
    markGone(s, 'b');
    expect(allPresent(s, (id) => done.has(id))).toBe(true);
  });
});

describe('actions, drafts, scores', () => {
  it('isStaleRound only flags a round that differs from the current one', () => {
    expect(isStaleRound(2, 1)).toBe(true);
    expect(isStaleRound(2, 2)).toBe(false);
    expect(isStaleRound(2, undefined)).toBe(false);
  });

  it('flushDrafts submits each draft once, in the given order, then clears them', () => {
    const s = { drafts: { b: 'two', a: 'one' } as Record<string, string> };
    const seen: string[] = [];
    flushDrafts(s, (id, d) => void seen.push(`${id}:${d}`), ['a', 'b', 'c']);
    expect(seen).toEqual(['a:one', 'b:two']);
    expect(s.drafts).toEqual({});
  });

  it('addTo starts from zero', () => {
    const m: Record<string, number> = {};
    addTo(m, 'a', 2);
    addTo(m, 'a', 3);
    expect(m).toEqual({ a: 5 });
  });
});
