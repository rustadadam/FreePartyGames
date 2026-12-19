// Invariant: each game's clip specs and cast name only files that exist, and every recorded
// file is played by some spec, so a renamed or stray file can't go silently unused.
import { describe, expect, it } from 'vitest';
import { PRINCE_MISSING } from '../src/client/cast/prince';
import { clips } from '../src/games/royal-decree/clips';
import { clips as wikiClips } from '../src/games/wiki-what/clips';

describe('royal-decree clips', () => {
  it('name only files that exist', () => {
    expect(clips.missing).toEqual([]);
  });
  it('play every recorded file', () => {
    expect(clips.unused).toEqual([]);
  });
  it('show only figures that exist', () => {
    expect(PRINCE_MISSING).toEqual([]);
  });
});

describe('wiki-what clips', () => {
  it('name only files that exist', () => {
    expect(wikiClips.missing).toEqual([]);
  });
  it('play every recorded file', () => {
    expect(wikiClips.unused).toEqual([]);
  });
});
