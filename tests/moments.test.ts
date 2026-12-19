// Invariant (owner decision, docs/DESIGN.md "The host announces, he doesn't narrate"): after the host speaks or
// pops up he stays quiet for QUIET_MS once he is gone; a phase change still plays; and he only
// pops up when his line actually starts; a title card shows on its own; a game explains itself once
// per room.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { defineMoments, firstTimeInRoom, QUIET_MS } from '../src/client/kit/moments';

const shot = { src: 'prince.webp', side: 'right' } as const;

describe('host moments', () => {
  let spoken: string[];
  const clips = (name: string) => (spoken.push(name), true);
  const moment = () =>
    defineMoments(clips, {
      phase: { line: 'phaseLine', shots: [shot], phase: true, holdMs: 2000 },
      big: { sounds: ['ooh'], line: 'bigLine', shots: [shot], holdMs: 2000 },
    });
  beforeEach(() => {
    spoken = [];
    vi.useFakeTimers();
    vi.setSystemTime(0);
  });
  afterEach(() => vi.useRealTimers());

  it('stays quiet for QUIET_MS after the host leaves, but keeps sound effects', () => {
    const m = moment();
    expect(m('big')).not.toBeNull();
    vi.setSystemTime(2000 + QUIET_MS - 1);
    expect(m('big')).toBeNull();
    expect(spoken).toEqual(['ooh', 'bigLine', 'ooh']);
    vi.setSystemTime(2000 + QUIET_MS);
    expect(m('big')).not.toBeNull();
  });

  it('lets a phase change through the quiet gap', () => {
    const m = moment();
    m('big');
    vi.setSystemTime(500);
    expect(m('phase')).not.toBeNull();
    expect(spoken).toContain('phaseLine');
  });

  it('shows no figure when the line did not start', () => {
    const silent = defineMoments(() => false, { big: { line: 'x', shots: [shot] } });
    expect(silent('big')).toBeNull();
  });

  it('shows a title card even with no figure', () => {
    const m = defineMoments(clips, { duel: { line: 'duel', title: 'The Royal Duel', phase: true } });
    expect(m('duel')).toMatchObject({ title: 'The Royal Duel', shots: [] });
  });

  it('explains a game once per room', () => {
    const store = new Map<string, string>();
    vi.stubGlobal('sessionStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v) });
    expect(firstTimeInRoom('ABCD', 'royal-decree')).toBe(true);
    expect(firstTimeInRoom('ABCD', 'royal-decree')).toBe(false);
    expect(firstTimeInRoom('ABCD', 'wiki-what')).toBe(true);
    expect(firstTimeInRoom('WXYZ', 'royal-decree')).toBe(true);
    vi.unstubAllGlobals();
  });
});
