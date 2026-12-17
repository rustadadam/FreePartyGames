// Pure constants and helpers shared by logic.ts (server), ui.tsx (client), and tests.
// No zod, no DOM imports.

export const DROP_MS = 45_000;
export const CONNECT_MS = 60_000;
export const MARK_MS = 55_000;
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
export const CLUE_BASE_PCT = 24;
export const LEAD_SPOT = { x: 500, y: 240 } as const;
export const DEFAULT_CLUE_SPOTS = [
  { x: 195, y: 690, s: 0.9, r: -4 },
  { x: 805, y: 690, s: 0.9, r: 4 },
  { x: 500, y: 760, s: 0.9, r: 1 },
] as const;

export const MAX_HAND_CARDS = 3;
export const MAX_EDGES = 6;
export const SUSPECT_NODE = -1;
export const MAX_MARK_STROKES = 12;
export const MARKER_COLOR = '#c81e32';

export const MAX_TOP_CASES = 3;

export const CASE_RANK_WEIGHTS = [3, 2, 1] as const;
export const CASE_RANK_PTS = [150, 100, 50] as const;
export const GRAND_PTS_PER_VOTE = 200;

export type BoardEdge = [number, number];

export const mod = (a: number, n: number): number => ((a % n) + n) % n;

/** Canonical undirected edge key (`a < b`). */
export function normalizeEdge(a: number, b: number): BoardEdge {
  return a < b ? [a, b] : [b, a];
}

/**
 * Returns the set of placed clue indices reachable from the Lead Suspect (`SUSPECT_NODE = -1`)
 * through `edges`. Every placed clue must have a path back to the suspect.
 */
export function reachableClueIndices(placedIdxs: readonly number[], edges: readonly BoardEdge[]): Set<number> {
  const valid = new Set<number>([SUSPECT_NODE, ...placedIdxs]);
  const adj = new Map<number, number[]>();
  for (const [rawA, rawB] of edges) {
    if (!valid.has(rawA) || !valid.has(rawB) || rawA === rawB) continue;
    (adj.get(rawA) ?? (() => { const a: number[] = []; adj.set(rawA, a); return a; })()).push(rawB);
    (adj.get(rawB) ?? (() => { const a: number[] = []; adj.set(rawB, a); return a; })()).push(rawA);
  }
  const visited = new Set<number>([SUSPECT_NODE]);
  const queue: number[] = [SUSPECT_NODE];
  while (queue.length > 0) {
    const cur = queue.shift()!;
    for (const next of adj.get(cur) ?? []) {
      if (!visited.has(next)) {
        visited.add(next);
        queue.push(next);
      }
    }
  }
  visited.delete(SUSPECT_NODE);
  return visited;
}

export function isConnectedToSuspect(placedIdxs: readonly number[], edges: readonly BoardEdge[]): boolean {
  if (placedIdxs.length === 0) return false;
  const reached = reachableClueIndices(placedIdxs, edges);
  return placedIdxs.every((idx) => reached.has(idx));
}

/** Per-item show cadence during Vote 1 and Grandmaster showcases, capped so 12-player rooms never drag. */
export function showStepMs(count: number, minMs = 1_800, maxMs = 3_500): number {
  const n = Math.max(1, count);
  return Math.max(minMs, Math.min(maxMs, Math.floor(22_000 / n)));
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
