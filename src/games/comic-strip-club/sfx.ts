// Comic Strip Club's signature cues (synthesized; ships in this game's chunk). See docs/DESIGN.md, Sound.
import { defineSfx } from '../../client/kit';

const C4 = 261.63;
const C5 = 523.25;
const E5 = 659.25;
const G5 = 783.99;
const C6 = 1046.5;

export const play = defineSfx({
  /** A panel lands in the reveal: a crisp paper page flip with a soft slap. */
  flip: {
    gap: 120,
    play(v) {
      v.noise({ dur: 0.16, vol: 0.34, freq: 3600, to: 900, q: 1.4, attack: 0.03 });
      v.tone({ f: 220, to: 120, at: 0.1, dur: 0.08, vol: 0.3 });
    },
  },
  /** The votes are in: a drum "ba-dum" and a splashy cymbal, the comic's punchline. Ducks the music. */
  rimshot: {
    duck: 1,
    vary: 0,
    play(v) {
      v.tone({ f: 240, to: 170, dur: 0.14, vol: 0.42 });
      v.tone({ f: 170, to: 115, at: 0.15, dur: 0.18, vol: 0.45 });
      v.noise({ at: 0.15, dur: 0.05, vol: 0.25, freq: 1800 });
      v.noise({ at: 0.34, dur: 0.7, vol: 0.22, filter: 'highpass', freq: 6000 });
    },
  },
  /** 3rd and 2nd place in the tally: an exciting rising award flourish (pitched higher for 2nd). */
  award: {
    vary: 0,
    gap: 150,
    play(v) {
      [C5, E5, G5].forEach((f, i) => v.tone({ f, at: i * 0.065, dur: 0.24, vol: 0.18, type: 'triangle' }));
      [C5, G5].forEach((f, i) => v.tone({ f, at: 0.18 + i * 0.02, dur: 0.36, vol: 0.1, type: 'square', lp: 2600 }));
      v.tone({ f: C4, at: 0.18, dur: 0.34, vol: 0.32, type: 'triangle' });
      v.noise({ at: 0.18, dur: 0.18, vol: 0.12, filter: 'highpass', freq: 5500 });
    },
  },
  /** 1st place in the tally: a full award-show fanfare with shimmer. Ducks the music. */
  winner: {
    duck: 1.5,
    vary: 0,
    gap: 300,
    play(v) {
      v.noise({ dur: 0.22, vol: 0.22, freq: 1200, to: 6500, q: 1.2, attack: 0.14 });
      [C5, E5, G5].forEach((f, i) => v.tone({ f, at: 0.06 + i * 0.075, dur: 0.16, vol: 0.18, type: 'square', lp: 3000 }));
      [C5, E5, G5, C6].forEach((f) => v.tone({ f, at: 0.28, dur: 0.95, vol: 0.11, type: 'sawtooth', lp: 2800, wobble: 4 }));
      v.tone({ f: C4, at: 0.28, dur: 0.9, vol: 0.42, type: 'triangle' });
      v.noise({ at: 0.28, dur: 0.75, vol: 0.12, filter: 'highpass', freq: 6500 });
    },
  },
});
