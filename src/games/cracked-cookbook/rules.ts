// Cracked Cookbook constants shared by logic.ts (server) and ui.tsx (client).
// No imports, so the client chunk can use them without pulling in zod.

/** Rounds of prop drawing before the cooking round. */
export const DRAW_ROUNDS = 2;
/** Props dealt to each cook (other players' drawings first). */
export const HAND_SIZE = 6;
/** If other players made fewer props than this, the hand is topped up with the cook's own. */
export const MIN_HAND = 3;
export const MAX_STICKERS = 12;
export const NAME_MAX = 24;
/** Longest dish title. */
export const TITLE_MAX = 30;

/** How many dishes each player ranks (fewer when fewer than this many are rankable). */
export const RANK_SLOTS = 3;
/** Points the dish creator earns for a 1st, 2nd and 3rd placement. */
export const RANK_PTS: readonly number[] = [300, 200, 100];
/** Points each prop artist earns per top-three placement of a dish that used one of their props. */
export const PROP_PTS = 100;

/** Default drawing and cooking times (the host can change them). */
export const DRAW_MS = 75_000;
export const COOK_MS = 150_000;
export const VOTE_MS = 75_000;
export const REVEAL_LEAD_MS = 400;
export const FAVORITE_COUNT = 3;
export const FAVORITE_STEP_MS = 2_400;
export const REVEAL_FAST_MS = 1_750;
export const REVEAL_PODIUM_MS = 2_000;
export const REVEAL_FINAL_MS = 2_500;
/** Default hold after the top dish lands before advancing to the shell podium. */
export const REVEAL_TAIL_MS = 4_000;

/** Reveal offsets (ms from revealAt) for `count` dishes ranked best-first (0 = 1st, count-1 = last). */
export function ceremonyDelays(count: number): number[] {
  const delays = new Array<number>(count).fill(0);
  let t = REVEAL_LEAD_MS;
  for (let i = count - 1; i >= 0; i--) {
    if (i < count - 1) {
      t += i === 0 ? REVEAL_FINAL_MS : i < 3 ? REVEAL_PODIUM_MS : REVEAL_FAST_MS;
    }
    delays[i] = t;
  }
  return delays;
}

/** Stickers are authored on a square plate in a 0..PLATE_UNITS box. */
export const PLATE_UNITS = 1000;
/** A sticker at scale 1 is this percent of the plate width. */
export const STICKER_BASE_PCT = 24;

/**
 * Where a selected prop's two controls sit, in percent of the (square) plate. The grip prefers the
 * prop's lower-right corner and the remove button the opposite one. A corner outside the plate
 * would be off-screen for a prop near an edge, so the grip flips to the other corner if it is
 * outside, and the remove button takes whatever corner the grip left; a corner still outside is
 * clamped onto the plate.
 */
export function controlSpots(st: { x: number; y: number; s: number; r: number }): { grip: { left: number; top: number }; remove: { left: number; top: number } } {
  const h = (STICKER_BASE_PCT * st.s) / 2;
  const a = (st.r * Math.PI) / 180;
  const corner = (sign: 1 | -1) => ({
    left: st.x / 10 + sign * h * (Math.cos(a) - Math.sin(a)),
    top: st.y / 10 + sign * h * (Math.sin(a) + Math.cos(a)),
  });
  const inside = (c: { left: number; top: number }) => c.left >= 0 && c.left <= 100 && c.top >= 0 && c.top <= 100;
  const clamp = (c: { left: number; top: number }) => ({ left: Math.min(100, Math.max(0, c.left)), top: Math.min(100, Math.max(0, c.top)) });
  const gripSign = inside(corner(1)) || !inside(corner(-1)) ? 1 : -1;
  return { grip: clamp(corner(gripSign)), remove: clamp(corner(gripSign === 1 ? -1 : 1)) };
}
