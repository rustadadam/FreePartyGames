// Put It Back's own cues: objects landing on the picture, a ring that catches, and one that misses.
import { defineSfx } from '../../client/kit';

export const play = defineSfx({
  /** A handful of things set on the table: three quick, falling taps. */
  drop: {
    play(v) {
      for (const [i, f] of [520, 430, 610].entries()) v.tone({ f, to: f * 0.4, at: i * 0.09, dur: 0.1, type: 'triangle', vol: 0.4 });
      v.noise({ at: 0.18, dur: 0.07, filter: 'lowpass', freq: 500, vol: 0.2 });
    },
  },
  /** The ring closes on the true spot: a bright rising pair. */
  catch: {
    play(v) {
      v.tone({ f: 620, to: 930, dur: 0.14, type: 'triangle', vol: 0.45 });
      v.tone({ f: 1240, at: 0.1, dur: 0.22, type: 'sine', vol: 0.3 });
    },
  },
  /** Nothing there: a dull, sinking thud. */
  miss: {
    play(v) {
      v.tone({ f: 230, to: 90, dur: 0.3, type: 'sine', vol: 0.45, lp: 700 });
      v.noise({ dur: 0.08, freq: 350, vol: 0.18 });
    },
  },
});
