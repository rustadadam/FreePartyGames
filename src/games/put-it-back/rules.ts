// Put It Back: every number that shapes a game, in one place for tuning. Pure and zod-free, so
// the UI may import it.

/** The board every position is measured on (4:3, like the paintings). */
export const BOARD_W = 1000;
export const BOARD_H = 750;

/** Radius of an object's coin, and the least space between two coins. */
export const OBJECT_R = 34;
export const OBJECT_GAP = 16;

export const RING_IDS = ['small', 'medium', 'wide'] as const;
export type Ring = (typeof RING_IDS)[number];

/** How far the true spot may be from your marker, and what that bet pays. */
export const RINGS: Record<Ring, { radius: number; points: number }> = {
  small: { radius: 70, points: 5 },
  medium: { radius: 135, points: 3 },
  wide: { radius: 240, points: 1 },
};
export const DEFAULT_RING: Ring = 'medium';

export const DEAD_ON_RADIUS = 40;
export const DEAD_ON_BONUS = 2;
export const LAST_ROUND_MULT = 2;

export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 30;

/** Round 1 holds one object per player up to 6; later rounds may expand unique wanted objects up to 16. */
export const MAX_FIRST_OBJECTS = 6;
export const MAX_WANTED = 16;
export const EXTRAS_PER_ROUND = 3;
export const MAX_OBJECTS = 36;
/** From this round on, some objects come in look-alike pairs (same icon, another colour). */
export const LOOKALIKE_FROM_ROUND = 3;

/** The corner of the board (bottom right) that the phone's magnifier sits on, kept free of coins. */
export const MAGNIFIER = { w: 200, h: 115 };

export const MIN_ROUNDS = 2;
export const MAX_ROUNDS = 8;
export const DEFAULT_ROUNDS = 5;

export const MIN_LOOK_SECONDS = 5;
export const MAX_LOOK_SECONDS = 30;
export const DEFAULT_LOOK_SECONDS = 10;
/** Added to the look time for each object beyond MIN_FIRST_OBJECTS. */
export const LOOK_MS_PER_OBJECT = 500;

export const PLACE_MS = 25_000;

/** Reveal: the objects return, then one marker every step, then time to take it all in. */
export const REVEAL_LEAD_MS = 1500;
export const REVEAL_TAIL_MS = 4000;
const REVEAL_MARKERS_MS = 14_000;
const REVEAL_STEP_MAX_MS = 2000;
/** Time enough to find your own marker: a full room runs past the budget instead. */
const REVEAL_STEP_MIN_MS = 700;

/** The more markers, the shorter each one's moment. */
export function revealStepMs(markers: number): number {
  const even = Math.round(REVEAL_MARKERS_MS / Math.max(1, markers));
  return Math.min(REVEAL_STEP_MAX_MS, Math.max(REVEAL_STEP_MIN_MS, even));
}

export interface Point {
  x: number;
  y: number;
}

/** What a marker scores against the true spot. */
export function scoreMarker(marker: Point & { ring: Ring }, truth: Point, mult: number): { pts: number; dead: boolean; dist: number } {
  const dist = Math.hypot(marker.x - truth.x, marker.y - truth.y);
  const inside = dist <= RINGS[marker.ring].radius;
  const dead = inside && dist <= DEAD_ON_RADIUS;
  const pts = inside ? (RINGS[marker.ring].points + (dead ? DEAD_ON_BONUS : 0)) * mult : 0;
  return { pts, dead, dist };
}

/** How long the first look holds the feast back for the Prince's welcome. Zero now that he welcomes
 * everyone over the closed curtain before the game begins (app/Curtain.tsx); kept so a game can
 * still hold its first screen if it ever needs to. */
export const INTRO_MS = 0;
