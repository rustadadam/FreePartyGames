// Royal Decree's own cues: the sceptre landing, a life lost and the duel drum.
import { defineSfx } from '../../client/kit';

export const play = defineSfx({
  /** The sceptre lands: two bright bells. Also the holder's own chime. */
  land: {
    play(v) {
      v.tone({ f: 880, dur: 0.18, type: 'triangle', vol: 0.5 });
      v.tone({ f: 1320, at: 0.09, dur: 0.25, type: 'triangle', vol: 0.45 });
    },
  },
  hit: {
    vary: 0,
    play(v) {
      v.tone({ f: 220, to: 70, dur: 0.35, type: 'sawtooth', vol: 0.35, lp: 900 });
      v.noise({ dur: 0.12, freq: 500, vol: 0.3 });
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
