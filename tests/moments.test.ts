// Invariant (owner decision, docs/DESIGN.md "The host speaks rarely"): after the host speaks or
// pops up he stays quiet for QUIET_MS once he is gone; a phase change still plays; and he only
// pops up when his line actually starts.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { defineMoments, QUIET_MS } from '../src/client/kit/moments';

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
});
