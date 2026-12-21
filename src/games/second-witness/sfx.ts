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
  /** The soggy pie lands on a lone witness: a wet plop that sags down a minor third. */
  pie: {
    gap: 400,
    vary: 0,
    play(v) {
      v.noise({ dur: 0.12, vol: 0.3, filter: 'lowpass', freq: 600 });
      v.tone({ f: 220, to: 185, at: 0.02, dur: 0.35, vol: 0.25 });
      v.tone({ f: 165, to: 130, at: 0.18, dur: 0.5, vol: 0.2 });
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
