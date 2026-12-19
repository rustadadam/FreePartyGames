// Invariant: Royal Decree's clip specs and cast name only files that exist, and every recorded
// file is played by some spec, so a renamed or stray file can't go silently unused.
import { describe, expect, it } from 'vitest';
import { CAST_MISSING } from '../src/games/royal-decree/cast';
import { clips } from '../src/games/royal-decree/clips';

describe('royal-decree clips', () => {
  it('name only files that exist', () => {
    expect(clips.missing).toEqual([]);
  });
  it('play every recorded file', () => {
    expect(clips.unused).toEqual([]);
  });
  it('show only figures that exist', () => {
    expect(CAST_MISSING).toEqual([]);
  });
});
