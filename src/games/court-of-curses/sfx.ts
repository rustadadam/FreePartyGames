// Court of Curses signature sound cues (synthesized via Web Audio).
import { defineSfx } from '../../client/kit';

export const play = defineSfx({
  /** Wax-seal chime when a trade completes. */
  trade: {
    gap: 80,
    play(v) {
      v.tone({ f: 523.25, to: 659.25, dur: 0.14, vol: 0.22, type: 'triangle' });
      v.tone({ at: 0.08, f: 783.99, dur: 0.16, vol: 0.18, type: 'sine' });
    },
  },
  /** Vault latch thud when offering phase resolves. */
  offering: {
    duck: 0.6,
    gap: 150,
    play(v) {
      v.noise({ dur: 0.07, vol: 0.28, filter: 'lowpass', freq: 950 });
      v.tone({ f: 180, to: 92, dur: 0.2, vol: 0.34, type: 'triangle' });
      v.tone({ at: 0.12, f: 440, dur: 0.22, vol: 0.16, type: 'sine' });
    },
  },
  /** Royal Veto gavel slam. */
  veto: {
    duck: 0.8,
    gap: 200,
    play(v) {
      v.noise({ dur: 0.08, vol: 0.34, filter: 'lowpass', freq: 1100 });
      v.tone({ f: 160, to: 68, dur: 0.18, vol: 0.4, type: 'triangle' });
    },
  },
  /** Shattering seal when a player is Disgraced or the Prince is caught. */
  disgrace: {
    duck: 1.1,
    gap: 200,
    play(v) {
      v.noise({ dur: 0.14, vol: 0.3, filter: 'bandpass', freq: 1800, q: 1.4 });
      v.tone({ f: 311.13, to: 220, dur: 0.32, vol: 0.26, type: 'sawtooth', lp: 1200 });
    },
  },
  /** Final court trumpet fanfare on Verdict. */
  verdict: {
    duck: 1.4,
    vary: 0,
    gap: 300,
    play(v) {
      [392, 493.88, 587.33, 783.99].forEach((f, i) =>
        v.tone({ f, at: i * 0.09, dur: 0.55, vol: 0.16, type: 'triangle' }),
      );
    },
  },
});
