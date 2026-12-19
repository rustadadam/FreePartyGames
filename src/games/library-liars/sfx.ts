// Library Liars' signature cues (synthesized via Web Audio; ship in this game's chunk). See docs/DESIGN.md, Sound.
import { defineSfx } from '../../client/kit';

export const play = defineSfx({
  /** Questioning opens: a desk bell, two quick strikes. */
  bell: {
    gap: 400,
    vary: 0,
    play(v) {
      for (const at of [0, 0.14]) {
        v.tone({ f: 1318, at, dur: 0.5, vol: 0.12, type: 'triangle' });
        v.tone({ f: 3180, at, dur: 0.18, vol: 0.05 });
      }
    },
  },
  /** A bluffer is unmasked: a rubber stamp thumped onto paper. */
  bluffed: {
    gap: 300,
    vary: 0.3,
    play(v) {
      v.noise({ dur: 0.07, vol: 0.28, filter: 'lowpass', freq: 900 });
      v.tone({ f: 150, to: 70, dur: 0.18, vol: 0.3, type: 'sine' });
      v.tone({ f: 420, at: 0.04, dur: 0.1, vol: 0.08, type: 'square', lp: 1200 });
    },
  },
  /** The Scholar and the real story: a book opening, then a warm chord. */
  scholar: {
    duck: 1.2,
    vary: 0,
    gap: 600,
    play(v) {
      v.noise({ dur: 0.2, vol: 0.12, filter: 'highpass', freq: 3000 });
      [392, 494, 587, 784].forEach((f, i) => v.tone({ f, at: 0.12 + i * 0.07, dur: 0.7, vol: 0.12, type: 'triangle' }));
    },
  },
});
