// Invariants of the music: a loop starts where a song goes quiet, not where its file ends, and one
// sound's duck never lifts the music while another is still holding it down.
import { describe, expect, it } from 'vitest';
import { audibleEnd, mergeDuck } from '../src/client/audio/engine';

describe('audibleEnd', () => {
  it('ignores the near silence a song ends in', () => {
    const rate = 1000;
    const song = new Float32Array(10 * rate).fill(0.001);
    song.fill(0.2, 0, 7 * rate);
    expect(audibleEnd(song, rate)).toBeCloseTo(7, 1);
  });
});

describe('mergeDuck', () => {
  it('keeps a long line ducked when a short sting lands on it', () => {
    expect(mergeDuck({ until: 6, depth: 0.45 }, { until: 2.6, depth: 0.5 }, 2)).toEqual({ until: 6, depth: 0.45 });
  });

  it('forgets a duck that has ended', () => {
    expect(mergeDuck({ until: 6, depth: 0.45 }, { until: 9, depth: 0.5 }, 8)).toEqual({ until: 9, depth: 0.5 });
  });
});
