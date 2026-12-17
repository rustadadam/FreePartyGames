// Pure constants and helpers shared by logic.ts (server), ui.tsx (client), and tests.
// No zod, no DOM imports.

export const DROP_MS = 45_000;
export const CONNECT_MS = 50_000;
export const MARK_MS = 35_000;
export const WRITE_MS = 40_000;
export const GRACE_MS = 2_500;

export const CASE_VOTE_MS = 30_000;
export const CASE_TALLY_MS = 6_000;

export const GRAND_VOTE_MS = 25_000;
export const FINALE_MS = 10_000;

export const MAX_LABEL_CHARS = 28;
export const MAX_STORY_CHARS = 160;

export const MAX_DATA_URL_CHARS = 52_000;
export const TARGET_DATA_URL_CHARS = 45_000;
export const PHOTO_SIZE_PX = 420;

export const BOARD_UNITS = 1000;
export const CLUE_BASE_PCT = 25;
export const LEAD_SPOT = { x: 500, y: 270 } as const;
export const DEFAULT_CLUE_SPOTS = [
  { x: 255, y: 710, s: 1, r: -5 },
  { x: 745, y: 710, s: 1, r: 5 },
  { x: 500, y: 755, s: 0.92, r: 2 },
] as const;

export const MAX_HAND_CARDS = 3;
export const MAX_MARK_STROKES = 12;
export const MARKER_COLOR = '#c81e32';

export const MAX_TOP_CASES = 3;

export const CASE_RANK_WEIGHTS = [3, 2, 1] as const;
export const CASE_RANK_PTS = [150, 100, 50] as const;
export const GRAND_PTS_PER_VOTE = 200;

export const mod = (a: number, n: number): number => ((a % n) + n) % n;

/** Per-item show cadence during Vote 1 and Grandmaster showcases, capped so 12-player rooms never drag. */
export function showStepMs(count: number): number {
  const n = Math.max(1, count);
  return Math.max(1_800, Math.min(3_500, Math.floor(20_000 / n)));
}

/**
 * Corner positions (in 0..100 board %) for a selected Polaroid's Grip and Remove buttons,
 * keeping handles inside the corkboard near edges (matching Cracked Cookbook).
 */
export function controlSpots(st: { x: number; y: number; s: number; r: number }): {
  grip: { left: number; top: number };
  remove: { left: number; top: number };
} {
  const h = (CLUE_BASE_PCT * st.s) / 2;
  const a = (st.r * Math.PI) / 180;
  const corner = (sign: 1 | -1) => ({
    left: st.x / 10 + sign * h * (Math.cos(a) - Math.sin(a)),
    top: st.y / 10 + sign * h * (Math.sin(a) + Math.cos(a)),
  });
  const inside = (c: { left: number; top: number }) => c.left >= 0 && c.left <= 100 && c.top >= 0 && c.top <= 100;
  const clamp = (c: { left: number; top: number }) => ({
    left: Math.min(100, Math.max(0, c.left)),
    top: Math.min(100, Math.max(0, c.top)),
  });
  const gripSign = inside(corner(1)) || !inside(corner(-1)) ? 1 : -1;
  return { grip: clamp(corner(gripSign)), remove: clamp(corner(gripSign === 1 ? -1 : 1)) };
}
