// Invariant: Royal Decree's clip specs name only files that exist, and every recorded file is
// played by some spec, so a renamed or stray file can't go silently unused.
import { describe, expect, it } from 'vitest';
import { clips } from '../src/games/royal-decree/clips';

describe('royal-decree clips', () => {
  it('name only files that exist', () => {
    expect(clips.missing).toEqual([]);
  });
  it('play every recorded file', () => {
    expect(clips.unused).toEqual([]);
  });
});
