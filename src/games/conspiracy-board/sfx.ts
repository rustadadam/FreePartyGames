// Conspiracy Board's signature sound cues (synthesized via Web Audio). See docs/DESIGN.md, Sound.
import { defineSfx } from '../../client/kit';

export const play = defineSfx({
  /** Thumbtack pushed into cork: crisp tap + low woody thud. */
  pin: {
    gap: 80,
    play(v) {
      v.noise({ dur: 0.035, vol: 0.28, filter: 'bandpass', freq: 2400, q: 1.6 });
      v.tone({ f: 220, to: 110, dur: 0.08, vol: 0.32, type: 'triangle' });
    },
  },
  /** Polaroid camera shutter click when uploading or dealing evidence. */
  shutter: {
    gap: 100,
    play(v) {
      v.noise({ dur: 0.04, vol: 0.25, filter: 'highpass', freq: 3200 });
      v.noise({ at: 0.045, dur: 0.05, vol: 0.2, filter: 'bandpass', freq: 1800, q: 1.8 });
      v.tone({ at: 0.04, f: 420, to: 190, dur: 0.07, vol: 0.22 });
    },
  },
  /** Red yarn snapped tight between two pins: quick elastic twang. */
  string: {
    gap: 120,
    play(v) {
      v.tone({ f: 340, to: 510, glide: 0.08, dur: 0.18, vol: 0.24, type: 'triangle' });
      v.noise({ dur: 0.04, vol: 0.16, filter: 'highpass', freq: 2800 });
    },
  },
  /** Heavy rubber stamp slammed onto a Polaroid / dossier. */
  stamp: {
    duck: 0.8,
    gap: 150,
    play(v) {
      v.noise({ dur: 0.09, vol: 0.36, filter: 'lowpass', freq: 1200 });
      v.tone({ f: 170, to: 72, dur: 0.16, vol: 0.42, type: 'triangle' });
      v.tone({ at: 0.02, f: 520, to: 260, dur: 0.09, vol: 0.14, type: 'square', lp: 1800 });
    },
  },
  /** Finale CASE CLOSED stinger: dramatic chord + stamp. */
  caseClosed: {
    duck: 1.4,
    vary: 0,
    gap: 300,
    play(v) {
      v.noise({ dur: 0.09, vol: 0.34, filter: 'lowpass', freq: 1100 });
      v.tone({ f: 165, to: 82, dur: 0.18, vol: 0.4, type: 'triangle' });
      [392, 493.88, 587.33, 783.99].forEach((f, i) =>
        v.tone({ f, at: 0.08 + i * 0.05, dur: 0.65, vol: 0.15, type: 'triangle' }),
      );
    },
  },
});
