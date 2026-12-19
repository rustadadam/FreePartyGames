// Invariant: each game's clip specs name only files that exist, and every recorded file is played
// by some spec, so a renamed or stray file can't go silently unused; and the Prince's poses exist.
import { describe, expect, it } from 'vitest';
import { PRINCE_MISSING } from '../src/client/cast/prince';

type Clips = { missing: string[]; unused: string[] };
const GAMES = import.meta.glob('../src/games/*/clips.ts', { eager: true }) as Record<string, { clips: Clips }>;

describe('recorded clips', () => {
  it('cover every game with a voice', () => {
    expect(Object.keys(GAMES).length).toBeGreaterThanOrEqual(12);
  });
  for (const [path, { clips }] of Object.entries(GAMES)) {
    const game = path.split('/').at(-2);
    it(`${game}: name only files that exist`, () => expect(clips.missing).toEqual([]));
    it(`${game}: play every recorded file`, () => expect(clips.unused).toEqual([]));
  }
  it('show only poses that exist', () => expect(PRINCE_MISSING).toEqual([]));
});
