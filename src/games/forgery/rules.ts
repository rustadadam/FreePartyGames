// Forgery constants shared by logic.ts (server) and ui.tsx (client). No imports, no zod:
// the UI may import values from here without dragging the game logic into its chunk.

export const MIN_PLAYERS = 3;
export const MAX_PLAYERS = 20;
/** Default round count is min(players, MAX_ROUNDS); the setting can lower it. */
export const MAX_ROUNDS = 4;
/** Lines each player draws in a round, unless the host picks another number. */
export const LAPS = 2;
/** Max players shown at once in the TV draw queue before switching to a centered rotating window. */
export const QUEUE_CAP = 7;

export interface QueueSlot {
  id: string;
  turnAt: number;
  state: 'done' | 'now' | 'next';
  skipped: boolean;
}

/**
 * Turns shown in the TV draw-order queue. When every player fits (`<= QUEUE_CAP`), shows the
 * full lap; otherwise returns a rotating window of `QUEUE_CAP` centered on the current drawer
 * (`n` before and `n` after) so everyone can match stroke colors to names.
 */
export function turnQueue(
  turns: readonly string[],
  turn: number,
  strokes: readonly { id: string | null }[],
  laps: number,
): QueueSlot[] {
  const lapLen = Math.floor(turns.length / laps);
  if (lapLen <= 0) return [];
  const curLap = Math.min(laps - 1, Math.floor(turn / lapLen));
  const curInLap = turn % lapLen;
  if (lapLen <= QUEUE_CAP) {
    return Array.from({ length: lapLen }, (_, i) => {
      const turnAt = curLap * lapLen + i;
      const state: QueueSlot['state'] = turnAt < turn ? 'done' : turnAt === turn ? 'now' : 'next';
      return { id: turns[turnAt], turnAt, state, skipped: turnAt < strokes.length && strokes[turnAt]?.id === null };
    });
  }
  const half = Math.floor(QUEUE_CAP / 2);
  return Array.from({ length: QUEUE_CAP }, (_, k) => {
    const offset = k - half;
    const idxInLap = (curInLap + offset + lapLen) % lapLen;
    const rawTurn = turn + offset;
    const inBounds = rawTurn >= 0 && rawTurn < turns.length;
    return {
      id: turns[idxInLap],
      turnAt: inBounds ? rawTurn : curLap * lapLen + idxInLap,
      state: offset === 0 ? 'now' : offset < 0 && rawTurn >= 0 ? 'done' : 'next',
      skipped: inBounds && rawTurn < strokes.length && strokes[rawTurn]?.id === null,
    };
  });
}

/** The private role card every round opens with: nobody draws before seeing their role. */
export const ROLE_MS = 5_000;
/** Default drawing turn (the host can change it). */
export const TURN_MS = 25_000;
export const VOTE_MS = 30_000;
export const GUESS_MS = 20_000;
export const REVEAL_MS = 10_000;
/** Reveal steps appear this far apart (ms), starting when the reveal phase begins. */
export const REVEAL_STEP_MS = 1_800;

/** Shared canvas: width / height, and the one brush every stroke uses. */
export const ASPECT = 4 / 3;
export const STROKE_W = 14;

/** Round scoring. Shown in Rules, applied by logic.ts. */
export const POINTS = {
  /** Forger was not accused (or the vote tied): forger scores. */
  escaped: 3,
  /** Forger was caught, but guessed the word: forger scores. */
  stolen: 2,
  /** Forger was caught and guessed wrong: every artist scores. */
  caught: 1,
  /** Bonus for each artist who voted for the forger, whatever the outcome. */
  sharpEye: 1,
};
