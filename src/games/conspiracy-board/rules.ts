// Pure constants and helpers shared by logic.ts (server), ui.tsx (client), and tests.
// No zod, no DOM imports.

export const DROP_MS = 55_000;
export const WRITE_MS = 35_000;
export const MARK_MS = 25_000;
export const GRACE_MS = 2_500;

export const LEAK_VOTE_MS = 25_000;
export const LEAK_TALLY_MS = 5_000;

export const MARK_BOARD_SHOW_MS = 3_800;
export const MARK_VOTE_MS = 25_000;
export const MARK_TALLY_MS = 6_000;

export const MASTER_VOTE_MS = 25_000;
export const MASTER_FINALE_MS = 10_000;

export const MAX_LEAK_CHARS = 80;
export const MAX_OP_CHARS = 48;
export const MAX_MASTER_CHARS = 100;

export const MAX_DATA_URL_CHARS = 52_000;
export const TARGET_DATA_URL_CHARS = 45_000;
export const PHOTO_SIZE_PX = 420;

export const MAX_MARK_STROKES = 3;
export const MARKER_COLOR = '#c81e32';

export const MAX_CASE_FILES = 6;
export const MAX_MARK_BOARDS = 6;
export const MAX_FINALE_PINS = 4;

export const LEAK_PTS_PER_VOTE = 100;
export const MARK_PTS_PER_VOTE = 100;
export const MASTER_PTS_PER_VOTE = 200;

export const mod = (a: number, n: number): number => ((a % n) + n) % n;

/**
 * Plans Round 1 Case Files for `n` players (3..12).
 * - At n = 3: 1 Case File with all 3 writers (everyone votes for another writer's headline).
 * - At n >= 4: up to 6 Case Files, 2–3 writers each, leaving at least 1 non-writer voter per file.
 */
export function planFiles(n: number): number[] {
  if (n <= 3) return [n];
  const count = Math.min(MAX_CASE_FILES, Math.floor(n / 2));
  const base = Math.floor(n / count);
  const rem = n % count;
  return Array.from({ length: count }, (_, i) => base + (i < rem ? 1 : 0));
}

/**
 * Selects up to 6 board indices from `0..n-1` for Round 2 reveal & vote,
 * guaranteeing every player appears as drawer or namer on at least one selected board.
 * Because board `b` has drawer `b` and namer `(b + 1) % n`, picking stride-2 indices
 * covers all `n` players for every `n <= 12` in at most 6 boards.
 */
export function selectFeaturedIndices(n: number, prefer?: boolean[]): number[] {
  if (n <= MAX_MARK_BOARDS) return Array.from({ length: n }, (_, i) => i);
  const chosen = new Set<number>();
  for (let i = 0; i < n && chosen.size < MAX_MARK_BOARDS; i += 2) chosen.add(i);
  const remaining = Array.from({ length: n }, (_, i) => i).filter((i) => !chosen.has(i));
  if (prefer) {
    remaining.sort((a, b) => Number(!!prefer[b]) - Number(!!prefer[a]));
  }
  for (const idx of remaining) {
    if (chosen.size >= MAX_MARK_BOARDS) break;
    chosen.add(idx);
  }
  return [...chosen].sort((a, b) => a - b);
}
