// Pure constants and helpers shared by logic.ts (server), ui.tsx (client), and tests.
// No zod, no DOM imports.

export const DROP_MS = 45_000;
export const CONNECT_MS = 60_000;
export const MARK_MS = 55_000;
export const WRITE_MS = 40_000;
export const GRACE_MS = 2_500;

export const CASE_VOTE_MS = 30_000;
export const CASE_TALLY_MS = 6_000;

export const GRAND_PICK_MS = 20_000;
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

/** A string between two cards: `[a, b, labelIndex]`, where the label reads "A <label> B". */
export type BoardEdge = [number, number, number];

/** What the graph helpers read of a string: its two ends (the label is ignored). */
export type EdgeEnds = readonly [number, number, ...number[]];

/** Short, silly, wholesome phrases that read as "A ___ B". A string stores only its index. */
export const EDGE_LABELS = [
  'owes money to',
  'secretly married to',
  'borrowed socks from',
  'writes fan mail to',
  'is scared of',
  'bakes pies for',
  'swapped hats with',
  'hides cake from',
  'was rescued by',
  'rents rooms to',
  'loses chess to',
  'sings songs to',
  'lends a brolly to',
  'sends late cards to',
  'is the twin of',
  'tells bad jokes to',
] as const;
export const EDGE_LABEL_COUNT = EDGE_LABELS.length;
/** Longest line, in characters, a tag wraps to. Every phrase fits two lines at this width (tested). */
export const TAG_LINE_CHARS = 10;

/** Word-wraps a tag phrase the way its paper does: only between words. */
export function tagLines(text: string, cap = TAG_LINE_CHARS): string[] {
  const lines: string[] = [];
  for (const word of text.split(' ')) {
    const last = lines[lines.length - 1];
    if (last !== undefined && last.length + 1 + word.length <= cap) lines[lines.length - 1] = `${last} ${word}`;
    else lines.push(word);
  }
  return lines;
}

export const edgeLabelText = (i: number): string => EDGE_LABELS[mod(i, EDGE_LABEL_COUNT)];

export const mod = (a: number, n: number): number => ((a % n) + n) % n;

/** Canonical undirected edge (`a < b`) carrying its label index. */
export function normalizeEdge(a: number, b: number, label = 0): BoardEdge {
  return a < b ? [a, b, label] : [b, a, label];
}

/**
 * Returns the set of placed clue indices reachable from the Lead Suspect (`SUSPECT_NODE = -1`)
 * through `edges`. Every placed clue must have a path back to the suspect.
 */
export function reachableClueIndices(placedIdxs: readonly number[], edges: readonly EdgeEnds[]): Set<number> {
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

export function isConnectedToSuspect(placedIdxs: readonly number[], edges: readonly EdgeEnds[]): boolean {
  if (placedIdxs.length === 0) return false;
  const reached = reachableClueIndices(placedIdxs, edges);
  return placedIdxs.every((idx) => reached.has(idx));
}

/** Linear ease from `atFew` ms (up to 6 players) down to `atMany` ms (12 players). */
function showEase(count: number, atFew: number, atMany: number): number {
  const t = Math.min(1, Math.max(0, (count - 6) / 6));
  return Math.round(atFew - (atFew - atMany) * t);
}

/** Time each board gets in the Vote 1 showcase: 9 s up to 6 players, easing to 7 s at 12. */
export const boardShowMs = (count: number): number => showEase(count, 9_000, 7_000);

/** Time each Mastermind gets in the Vote 2 showcase: 8 s up to 6 players, easing to 6 s at 12. */
export const grandShowMs = (count: number): number => showEase(count, 8_000, 6_000);

/** Within one showcase slot: the story lands at 1.2 s, the red marks (the punchline) a little past halfway. */
export const SHOW_STORY_AT_MS = 1_200;
export const showMarksAtMs = (stepMs: number): number => Math.round(stepMs * 0.58);

/**
 * Where each string's paper tag sits, in board units (0..BOARD_UNITS), or null when an end is missing.
 * A tag goes 60% of the way from the busier end (the suspect on a tie) toward the far end, so strings
 * leaving one card do not pile their tags in one spot, then is nudged so no two tags overlap.
 * `fontU` is the tag text size in board units.
 */
export function placeEdgeTags(
  edges: ReadonlyArray<readonly [number, number, number]>,
  anchor: (node: number) => { x: number; y: number } | null,
  fontU = 30,
): Array<{ x: number; y: number } | null> {
  const deg = new Map<number, number>();
  for (const [a, b] of edges) {
    deg.set(a, (deg.get(a) ?? 0) + 1);
    deg.set(b, (deg.get(b) ?? 0) + 1);
  }
  const boxes: Array<{ x: number; y: number; w: number; h: number }> = [];
  return edges.map(([a, b, label]) => {
    const pa = anchor(a);
    const pb = anchor(b);
    if (!pa || !pb) return null;
    const da = deg.get(a) ?? 0;
    const db = deg.get(b) ?? 0;
    const fromA = da !== db ? da > db : a === SUSPECT_NODE || b !== SUSPECT_NODE;
    const [from, to] = fromA ? [pa, pb] : [pb, pa];
    const x0 = from.x + (to.x - from.x) * 0.6;
    const y0 = from.y + (to.y - from.y) * 0.6;
    const wrapped = tagLines(edgeLabelText(label));
    const lines = wrapped.length;
    const w = Math.max(...wrapped.map((l) => l.length)) * fontU * 0.52 + fontU * 0.9;
    const h = lines * fontU * 1.1 + fontU * 0.6;
    const hit = (x: number, y: number) => boxes.some((o) => Math.abs(o.x - x) < (o.w + w) / 2 && Math.abs(o.y - y) < (o.h + h) / 2);
    let best = { x: Math.min(BOARD_UNITS - w / 2, Math.max(w / 2, x0)), y: y0 };
    for (let k = 0; k < 8; k++) {
      const dy = Math.ceil(k / 2) * (h + 4) * (k % 2 === 1 ? 1 : -1);
      const y = Math.min(BOARD_UNITS - h / 2, Math.max(h / 2, y0 + dy));
      if (!hit(best.x, y)) {
        best = { x: best.x, y };
        break;
      }
    }
    boxes.push({ ...best, w, h });
    return best;
  });
}

/** Selected card geometry (percent of the board): a card is about 1.3 times taller than wide. */
export const CLUE_ASPECT = 1.3;
/** Half of the 40px button hit area, in percent of a 320px-wide board. */
export const CONTROL_HALF_PCT = 6.4;

export type Spot = { left: number; top: number };
export interface ControlSpots {
  grip: Spot;
  remove: Spot;
  link: Spot;
}

const dist = (a: Spot, b: Spot) => Math.hypot(a.left - b.left, a.top - b.top);

/**
 * Centres (0..100 board %) for a selected card's Grip, Remove and Link buttons. Each sits just
 * outside one corner of the (rotated) card so it never covers the photo, stays inside the board
 * near edges, and stays clear of the other two. Picks the corner assignment with the most room.
 */
export function controlSpots(st: { x: number; y: number; s: number; r: number }): ControlSpots {
  const hw = (CLUE_BASE_PCT * st.s) / 2;
  const hh = hw * CLUE_ASPECT;
  const a = (st.r * Math.PI) / 180;
  const cos = Math.cos(a);
  const sin = Math.sin(a);
  const out = CONTROL_HALF_PCT * 0.95;
  const lo = CONTROL_HALF_PCT;
  const hi = 100 - CONTROL_HALF_PCT;
  const cx = st.x / 10;
  const cy = st.y / 10;
  // Corners in order: bottom-right, top-left, top-right, bottom-left, each pushed outward diagonally.
  const corner = (sx: 1 | -1, sy: 1 | -1): { raw: Spot; spot: Spot } => {
    const ox = sx * (hw + out);
    const oy = sy * (hh + out);
    const raw = { left: cx + ox * cos - oy * sin, top: cy + ox * sin + oy * cos };
    return { raw, spot: { left: Math.min(hi, Math.max(lo, raw.left)), top: Math.min(hi, Math.max(lo, raw.top)) } };
  };
  const corners = [corner(1, 1), corner(-1, -1), corner(1, -1), corner(-1, 1)];
  const perms: Array<[number, number, number]> = [];
  for (let g = 0; g < 4; g++)
    for (let r = 0; r < 4; r++)
      for (let l = 0; l < 4; l++) if (g !== r && g !== l && r !== l) perms.push([g, r, l]);
  let best = perms[0];
  let bestScore = -Infinity;
  for (const p of perms) {
    const spots = p.map((i) => corners[i].spot);
    const moved = p.reduce((sum, i) => sum + dist(corners[i].raw, corners[i].spot), 0);
    const apart = Math.min(dist(spots[0], spots[1]), dist(spots[0], spots[2]), dist(spots[1], spots[2]));
    // Reward separation up to a full hit area, punish being pushed by the clamp, prefer the default order.
    const score = Math.min(apart, CONTROL_HALF_PCT * 2) * 10 - moved - (p[0] + p[1] * 0.1 + p[2] * 0.01);
    if (score > bestScore) {
      bestScore = score;
      best = p;
    }
  }
  return { grip: corners[best[0]].spot, remove: corners[best[1]].spot, link: corners[best[2]].spot };
}
