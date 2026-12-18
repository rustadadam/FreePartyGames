// Royal Decree's own cues: the sceptre landing, a chain obeyed, a life lost, a guest knocked out,
// the golden sceptre's drumroll, a life won back and the duel drum. All under a second.
import { defineSfx } from '../../client/kit';

export const play = defineSfx({
  /** The sceptre lands: two bright bells. Also the holder's own chime. */
  land: {
    play(v) {
      v.tone({ f: 880, dur: 0.18, type: 'triangle', vol: 0.5 });
      v.tone({ f: 1320, at: 0.09, dur: 0.25, type: 'triangle', vol: 0.45 });
    },
  },
  /** A chain obeyed: a quick bright step up. */
  obey: {
    play(v) {
      v.tone({ f: 660, dur: 0.12, type: 'triangle', vol: 0.35 });
      v.tone({ f: 990, at: 0.08, dur: 0.24, type: 'triangle', vol: 0.35 });
    },
  },
  /** A life lost: a dropping buzz with a thud. */
  hit: {
    vary: 0,
    play(v) {
      v.tone({ f: 220, to: 70, dur: 0.35, type: 'sawtooth', vol: 0.35, lp: 900 });
      v.noise({ dur: 0.12, freq: 500, vol: 0.3 });
    },
  },
  /** Knocked out: a falling three-note "wah wah wah" into a low thud. */
  out: {
    duck: 0.9,
    vary: 0,
    play(v) {
      v.tone({ f: 392, to: 370, dur: 0.22, type: 'square', vol: 0.22, lp: 1600 });
      v.tone({ f: 330, to: 311, at: 0.22, dur: 0.22, type: 'square', vol: 0.22, lp: 1600 });
      v.tone({ f: 262, to: 98, at: 0.44, dur: 0.45, type: 'sawtooth', vol: 0.3, lp: 900 });
      v.noise({ at: 0.44, dur: 0.2, freq: 400, vol: 0.25 });
    },
  },
  /** The golden sceptre lands: a snare roll swelling into a shimmer. */
  golden: {
    duck: 0.9,
    vary: 0,
    play(v) {
      for (let i = 0; i < 10; i++) v.noise({ at: i * 0.055, dur: 0.045, freq: 1800, q: 0.8, vol: 0.12 + i * 0.02 });
      v.tone({ f: 1320, to: 1760, at: 0.56, dur: 0.38, type: 'triangle', vol: 0.3, wobble: 6 });
    },
  },
  /** A life won back: a rising major arpeggio. */
  revive: {
    duck: 0.8,
    vary: 0,
    play(v) {
      [523, 659, 784, 1047].forEach((f, i) => v.tone({ f, at: i * 0.08, dur: 0.3, type: 'triangle', vol: 0.3 }));
    },
  },
  boom: {
    duck: 0.6,
    vary: 0,
    play(v) {
      v.tone({ f: 110, to: 45, dur: 0.6, vol: 0.7 });
      v.noise({ dur: 0.25, filter: 'lowpass', freq: 600, vol: 0.35 });
    },
  },
});
