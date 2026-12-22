// Second Witness's signature cue (synthesized; ships in this game's chunk). See docs/DESIGN.md, Sound.
import { defineSfx, pentatonic, type Voice } from '../../client/kit';

/** One struck gold-plate partial set (bell-like, inharmonic). */
function plate(v: Voice, f: number, at: number, vol: number, dur: number) {
  v.tone({ f, at, dur, vol });
  v.tone({ f: f * 2.41, at, dur: dur * 0.5, vol: vol * 0.35 });
  v.tone({ f: f * 3.98, at, dur: dur * 0.25, vol: vol * 0.15 });
}

export const play = defineSfx({
  /**
   * A group of witnesses turns over in the reveal: a chime that grows with its size (Voice.n), one rising note per
   * witness up to eight, ringing longer the more there are.
   */
  /** A new pair takes the lead on the kindred-spirits board (and the final board): two bells answering each other, then a chord. */
  twins: {
    gap: 400,
    vary: 0,
    play(v) {
      plate(v, 660, 0, 0.16, 0.5);
      plate(v, 880, 0.14, 0.16, 0.5);
      [0, 4, 7].forEach((n) => plate(v, 880 * 2 ** (n / 12), 0.32, 0.11, 1.1));
    },
  },
  witness: {
    gap: 150,
    vary: 0,
    play(v) {
      const n = Math.max(2, Math.min(8, v.n));
      v.noise({ dur: 0.03, vol: 0.18, filter: 'highpass', freq: 5000 });
      for (let i = 0; i < n; i++) plate(v, 880 * 2 ** (pentatonic(i) / 12), i * 0.07, 0.15, 0.6 + n * 0.08);
    },
  },
});
