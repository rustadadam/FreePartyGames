// Pure constants and helpers shared by logic.ts (server), ui.tsx (client), and tests.
// No zod, no DOM imports.

export const DROP_MS = 45_000;
export const MARK_MS = 25_000;
export const WRITE_MS = 35_000;
export const GRAND_PHOTO_MS = 40_000;
export const GRAND_WRITE_MS = 45_000;
export const GRACE_MS = 2_500;

export const CASE_VOTE_MS = 30_000;
export const CASE_TALLY_MS = 6_000;

export const GRAND_VOTE_MS = 25_000;
export const FINALE_MS = 10_000;

export const MAX_HEADLINE_CHARS = 80;
export const MAX_GRAND_CHARS = 160;

export const MAX_DATA_URL_CHARS = 52_000;
export const TARGET_DATA_URL_CHARS = 45_000;
export const PHOTO_SIZE_PX = 420;

export const MAX_MARK_STROKES = 3;
export const MARKER_COLOR = '#c81e32';

export const MAX_TOP_CASES = 3;

export const CASE_RANK_WEIGHTS = [3, 2, 1] as const;
export const CASE_RANK_PTS = [150, 100, 50] as const;
export const GRAND_PTS_PER_VOTE = 200;

export const mod = (a: number, n: number): number => ((a % n) + n) % n;

/** Per-board show cadence during Vote 1 reveal, capped so 12-player rooms never drag. */
export function caseShowMs(count: number): number {
  const n = Math.max(1, count);
  return Math.max(1_800, Math.min(3_200, Math.floor(18_000 / n)));
}
