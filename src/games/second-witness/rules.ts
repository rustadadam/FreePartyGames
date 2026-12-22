// Second Witness constants shared by logic.ts (server) and ui.tsx (client). No imports, no zod:
// the UI may import values from here without dragging the game logic into its chunk.

export const MIN_PLAYERS = 3;
export const MAX_PLAYERS = 20;

/** Rounds in a game, each with its own prompt (the default of the host's "Rounds" setting). */
export const ROUNDS = 5;
/** The most rounds the host can pick. */
export const MAX_ROUNDS = 10;

/** Most answers a guest may write in a round. */
export const MAX_ANSWERS = 3;
/** Longest answer, in characters after trimming. */
export const MAX_ANSWER_LEN = 40;

/** Time to write your answers (the default of the host's "Writing time" setting). */
export const WRITE_MS = 30_000;
/**
 * Backstop for the grouping phase (the default of the host's "Grouping time" setting). The phase
 * normally ends when every guest has checked off Done; this only stops a stuck phone holding the room.
 */
export const GROUP_MS = 30_000;

/** The reveal turns one group over per step; steps shrink so a big room stays quick. */
export const REVEAL_STEP_MS = 1_600;
export const REVEAL_MIN_STEP_MS = 500;
/** The longest all the steps together may take. */
export const REVEAL_STEPS_MAX_MS = 12_000;
/** The last turned step stays up this long before the kindred-spirits board. */
export const REVEAL_HOLD_MS = 2_500;
/** The kindred-spirits board after each round, and longer when a new pair takes the lead. */
export const TWINS_MS = 5_000;
export const TWINS_NEW_MS = 7_500;

/** Names of the themed prompt sets, in setting-index order (0 = default). */
export const PROMPT_SET_LABELS = ['General', 'Utah', 'Fantasy', 'Brandon Sanderson', 'Christmas'] as const;

/** Points for each of your answers that anyone else wrote too, however many did. Shown in Rules. */
export const MATCH_POINTS = 1;
/** How many pairs the kindred-spirits board shows. */
export const BOARD_SIZE = 5;
/** Bonus points at the end for each guest of the strongest kindred-spirit pair (every pair tied for strongest). */
export const TWIN_BONUS = 10;

/** The reveal's step length for a round with `steps` groups to turn over. */
export function revealStepMs(steps: number): number {
  if (steps <= 0) return 0;
  return Math.max(REVEAL_MIN_STEP_MS, Math.min(REVEAL_STEP_MS, Math.floor(REVEAL_STEPS_MAX_MS / steps)));
}
