// Red Handed signature sound cues (synthesized via Web Audio).
import { defineSfx } from '../../client/kit';

export const play = defineSfx({
  /** Someone bailed safely: crisp coin-drop clink. */
  bail: {
    gap: 80,
    play(v) {
      v.tone({ f: 740, to: 1110, dur: 0.11, vol: 0.16, type: 'triangle' });
      v.tone({ f: 1110, at: 0.08, dur: 0.14, vol: 0.12, type: 'triangle' });
    },
  },
  /** Bystander secretly added +3% sabotage: sly low ratchet click. */
  sabotage: {
    gap: 100,
    play(v) {
      v.tone({ f: 220, to: 140, dur: 0.16, vol: 0.22, type: 'sawtooth', lp: 900 });
      v.noise({ at: 0.05, dur: 0.06, vol: 0.2, filter: 'bandpass', freq: 1400 });
    },
  },
  /** Stayers survived the step: rising relief chord. */
  survive: {
    duck: 0.6,
    vary: 0,
    play(v) {
      [523.25, 659.25, 783.99].forEach((f, i) => v.tone({ f, at: i * 0.06, dur: 0.22, vol: 0.16, type: 'triangle' }));
    },
  },
  /** Stayers busted: sharp alarm drop. */
  bust: {
    duck: 1.0,
    vary: 0,
    play(v) {
      v.tone({ f: 440, to: 110, dur: 0.48, vol: 0.28, type: 'sawtooth', lp: 1500 });
      v.noise({ dur: 0.18, vol: 0.3, filter: 'lowpass', freq: 900 });
    },
  },
  /** End-of-game ledger opens: dramatic reveal chime. */
  ledger: {
    duck: 0.8,
    vary: 0,
    play(v) {
      [392, 493.88, 587.33, 783.99].forEach((f, i) => v.tone({ f, at: i * 0.08, dur: 0.3, vol: 0.14, type: 'triangle' }));
    },
  },
});
