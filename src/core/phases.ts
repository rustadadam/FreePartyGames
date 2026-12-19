// Shared game-logic helpers: the bookkeeping nearly every game repeats (phase timer + deadline,
// who is still present, scores, drafts on timeout). Pure TypeScript, no Cloudflare or DOM imports.
// Games import what they need; the GameDefinition contract and GameCtx do not change.
// Documented in docs/ADDING_A_GAME.md, "Shared helpers".
import type { GameCtx } from './game';

/** Any state with a `deadline` for the kit Timer. */
export interface HasDeadline {
  deadline: number | null;
}

/** Any state that tracks seated players and the ones who left (`onPlayerLeave`). */
export interface HasPlayers {
  playerIds: string[];
  gone: string[];
}

// ---------- phase timer + deadline ----------

/**
 * (Re)arms the phase timer and records the deadline views show: `s.deadline = now + ms`.
 * - `key`: the timer key (default 'phase'; use one key per phase if your `onTimer` switches on it).
 * - `timerMs`: when the timer should fire at a different time than the deadline shown, e.g. a grace
 *   period for slow phones (`ms + GRACE_MS`) or a short fuse when nobody is left (`500`).
 */
export function armPhase(s: HasDeadline, ctx: GameCtx, ms: number, opts: { key?: string; timerMs?: number } = {}): void {
  const key = opts.key ?? 'phase';
  ctx.clearTimer(key);
  ctx.setTimer(key, opts.timerMs ?? ms);
  s.deadline = ctx.now() + ms;
}

/**
 * Stops the phase timer and clears the deadline: the end of a game (or of a timed stretch).
 * `none` is what your state uses for "no deadline" (`0` when the view sends `s.deadline || null`, else `null`).
 */
export function disarmPhase(s: HasDeadline, ctx: GameCtx, none: 0 | null, key = 'phase'): void {
  ctx.clearTimer(key);
  s.deadline = none;
}

// ---------- who is present ----------

/** Seated players who have not left, in seat order. */
export const presentIds = (s: HasPlayers): string[] => s.playerIds.filter((id) => !s.gone.includes(id));

/** True for a seated player who has not left: the usual guard at the top of `onAction`. */
export const isPresent = (s: HasPlayers, id: string): boolean => s.playerIds.includes(id) && !s.gone.includes(id);

/** For `onPlayerLeave`: marks `id` as gone. Returns false when they already were (nothing changed). */
export function markGone(s: HasPlayers, id: string): boolean {
  if (s.gone.includes(id)) return false;
  s.gone.push(id);
  return true;
}

/** For `onPlayerReturn`: the player is back. */
export function markReturned(s: HasPlayers, id: string): void {
  s.gone = s.gone.filter((p) => p !== id);
}

/** "Everyone present has done it": the early-end check (`allPresent(s, (id) => id in s.inbox)`). Vacuously true when nobody is present. */
export const allPresent = (s: HasPlayers, done: (id: string) => boolean): boolean => presentIds(s).every(done);

// ---------- actions ----------

/** True when an action carries a `round` that is not the current one: ignore it (stale). An action without `round` is never stale. */
export const isStaleRound = (current: number, claimed: number | undefined): boolean => claimed !== undefined && claimed !== current;

// ---------- drafts ----------

/**
 * Drafts on timeout: runs the game's normal submit path once for each player with a draft, then
 * clears `s.drafts`. `submit` is the game's own path and must skip players who already submitted
 * or whose draft fails validation. `ids` sets the order (default: the order drafts were stored).
 */
export function flushDrafts<D>(s: { drafts: Record<string, D> }, submit: (id: string, draft: D) => void, ids: readonly string[] = Object.keys(s.drafts)): void {
  for (const id of ids) {
    const draft = s.drafts[id];
    if (draft !== undefined) submit(id, draft);
  }
  s.drafts = {};
}

// ---------- scores ----------

/** `map[id] += n`, starting from 0. */
export function addTo(map: Record<string, number>, id: string, n: number): void {
  map[id] = (map[id] ?? 0) + n;
}
