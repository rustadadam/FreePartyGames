// Shared constants for Red Handed (safe to import from both logic.ts and ui.tsx).
export const DEFAULT_ROUNDS = 4;
export const DEFAULT_STEP_SECONDS = 20;
export const DEFAULT_LEDGER_STEP_SECONDS = 3;

export const BAIL_CIRCLE_MS = 1000;
export const BAIL_PAYOUT_HOLD_MS = 2000;
export const OUTCOME_REVEAL_MS = 3500;
export const ROUND_END_MS = 5500;
export const LEDGER_LAST_EXTRA_MS = 2500;
export const SABOTAGE_GRACE_MS = 4000;

export const SABOTAGE_COST = 1;
export const SABOTAGE_STEP_PCT = 3;
export const MAX_DEATH_PCT = 90;
/** At most this many players per step get an "At least X%" clue. */
export const MAX_MIN_CLUES = 2;
/** The biggest and smallest number in a three-number clue differ by more than this. */
export const TRIPLE_MIN_SPREAD = 40;
