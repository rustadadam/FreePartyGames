// Second Witness constants shared by logic.ts (server) and ui.tsx (client). No imports, no zod:
// the UI may import values from here without dragging the game logic into its chunk.

export const MIN_PLAYERS = 3;
export const MAX_PLAYERS = 20;

/** Rounds in a game, each with its own prompt (the default of the host's "Rounds" setting). */
export const ROUNDS = 5;
/** The most rounds the host can pick. */
export const MAX_ROUNDS = 10;

/** Longest answer, in characters after trimming. */
export const MAX_ANSWER_LEN = 40;

/** Time to write your answer (the default of the host's "Writing time" setting). */
export const WRITE_MS = 30_000;
/**
 * Backstop for the grouping phase (the default of the host's "Grouping time" setting). The phase
 * normally ends when every guest has checked off Done; this only stops a stuck phone holding the room.
 */
export const GROUP_MS = 30_000;

/** The reveal turns one group over per step, smallest first; steps shrink so a big room stays quick. */
export const REVEAL_STEP_MS = 1_600;
export const REVEAL_MIN_STEP_MS = 600;
/** The longest all the steps together may take. */
export const REVEAL_STEPS_MAX_MS = 12_000;
/** The last group stays up this long, with the herd and the pie, before the next round. */
export const REVEAL_HOLD_MS = 5_000;

/** Names of the themed prompt sets, in setting-index order (0 = default). */
export const PROMPT_SET_LABELS = ['General', 'Utah', 'Fantasy', 'Brandon Sanderson', 'Christmas'] as const;

/** Points for each guest in the biggest group (every group tied for biggest scores). Shown in Rules. */
export const HERD_POINTS = 1;

/** Beside the pie holder's name on the results: why they can't take the crown. */
export const PIE_NOTE = 'Holds the soggy pie, so no crown';

/** The reveal's step length for a round with `groups` groups. */
export function revealStepMs(groups: number): number {
  if (groups <= 0) return 0;
  return Math.max(REVEAL_MIN_STEP_MS, Math.min(REVEAL_STEP_MS, Math.floor(REVEAL_STEPS_MAX_MS / groups)));
}
