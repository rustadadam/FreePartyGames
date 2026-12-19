// Shared constants and helpers for Red Handed (safe to import from both logic.ts and ui.tsx).
import type { Clue } from './logic';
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
/** Tables with more clue holders than this get copies of clues already dealt. */
export const MAX_UNIQUE_CLUES = 8;
/** The biggest and smallest number in a three-number clue differ by more than this. */
export const TRIPLE_MIN_SPREAD = 40;

/**
 * Inclusive whole-number range a range clue allows, read the way the phone words it, or null for
 * triples and trends. "Under X" is below X; "closer to lo than hi" is the side of the midpoint
 * nearer lo (an exact midpoint is neither).
 */
export function clueBounds(c: Clue): { lo: number; hi: number } | null {
  if (c.kind === 'bound') return c.op === 'min' ? { lo: c.pct, hi: MAX_DEATH_PCT } : { lo: 0, hi: c.pct - 1 };
  if (c.kind === 'half') {
    const mid = (c.lo + c.hi) / 2;
    return c.side === 'low' ? { lo: 0, hi: Math.ceil(mid) - 1 } : { lo: Math.floor(mid) + 1, hi: MAX_DEATH_PCT };
  }
  return null;
}
