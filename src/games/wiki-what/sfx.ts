// Wiki-what's signature cues (synthesized; ships in this game's chunk). See docs/DESIGN.md, Sound.
import { defineSfx } from '../../client/kit';

export const play = defineSfx({
  /** The real answer is shown: two bright notes up with a sparkle. */
  right: {
    vary: 0,
    play(v) {
      v.tone({ f: 1046.5, dur: 0.12, vol: 0.24, type: 'triangle' });
      v.tone({ f: 1568, at: 0.1, dur: 0.4, vol: 0.24, type: 'triangle' });
      v.noise({ at: 0.1, dur: 0.3, vol: 0.06, filter: 'highpass', freq: 8000 });
    },
  },
  /** A fake that fooled somebody is unmasked: a buzzy "gotcha", two notes down. */
  fooled: {
    vary: 0,
    play(v) {
      v.tone({ f: 233, dur: 0.16, vol: 0.24, type: 'sawtooth', lp: 1500 });
      v.tone({ f: 175, at: 0.18, dur: 0.34, vol: 0.26, type: 'sawtooth', lp: 1200 });
    },
  },
});
