// A game's host moments: what the room hears and sees when something worth a word happens.
// One row per moment: recorded effects, the host's line, and the figures that pop up (Cameo).
//
// The host is a seasoning, not a narrator (docs/DESIGN.md, The host announces, he doesn't narrate):
//   - He speaks only at phase changes and big moments, never to narrate each action.
//   - After he speaks or pops up, he stays quiet for `quietMs` (default 5 s) once he is gone:
//     a moment that falls in that gap plays its sound effects but no line and no figure.
//   - A phase change (`phase: true`) always plays, gap or not, and cuts off a line in progress.
//   - A moment shows its figures only when its line actually starts (unless `always`), so the
//     host appears exactly when he speaks. With Voices off, phase moments still show him.
//   - He pops up for a few moments only, not every time he speaks: give `shots` sparingly.
//   - A title card (`title`) names the few phases big enough for it, and shows whenever the
//     moment plays, voice or not.
//   - The game's opening explanation plays once per room (`firstTimeInRoom`): a replay gets a
//     short "welcome back" instead, and every opening line stays under 10 seconds.
import { CAMEO_HOLD_MS, type CameoCue, type CameoShot } from './Cameo';

export interface MomentSpec<C extends string> {
  /** Recorded effects, played every time, quiet gap or not. */
  sounds?: readonly C[];
  /** The host's line. */
  line?: C;
  /** Who pops up while the line plays. */
  shots?: readonly CameoShot[];
  /** A title card's words (a big phase only). Shown whenever the moment plays. */
  title?: string;
  /** A phase change: plays through the quiet gap and outranks any line in progress. */
  phase?: boolean;
  /** Show the figures even when the line didn't start (Voices off, a clip not loaded yet). */
  always?: boolean;
  /** How long the figures stay up. Default CAMEO_HOLD_MS. */
  holdMs?: number;
}

type Clips<C extends string> = (name: C, o?: { delay?: number; force?: boolean }) => boolean;

export const QUIET_MS = 5000;

/**
 * The game's moments, played with `play(name)`, which returns the Cameo cue to show (or null).
 * Keep the table in the game's folder next to its clips (Royal Decree's cast.ts is the reference).
 */
export function defineMoments<C extends string, K extends string>(
  clips: Clips<C>,
  table: Record<K, MomentSpec<C>>,
  o: { quietMs?: number } = {},
) {
  const quietMs = o.quietMs ?? QUIET_MS;
  let quietUntil = 0;
  let cueId = 0;
  const play = (name: K): CameoCue | null => {
    const m = table[name];
    m.sounds?.forEach((s) => clips(s));
    const now = Date.now();
    if (!m.phase && now < quietUntil) return null;
    const spoke = m.line ? clips(m.line, { force: m.phase }) : false;
    if (!spoke && !m.always) return null;
    const hold = m.holdMs ?? CAMEO_HOLD_MS;
    quietUntil = now + hold + quietMs;
    if (!m.shots?.length && !m.title) return null;
    return { id: ++cueId, shots: m.shots ?? [], title: m.title, holdMs: hold };
  };
  return Object.assign(play, {
    names: Object.keys(table) as K[],
    /** How long a moment's figures stay up, so a following moment can wait its turn. */
    holdOf: (name: K) => table[name].holdMs ?? CAMEO_HOLD_MS,
  });
}

/**
 * True the first time a room asks for `key` (and remembers it on this device for the session), so
 * the host explains a game once per room and greets a replay with a short "welcome back".
 */
export function firstTimeInRoom(room: string, key: string): boolean {
  const k = `fpg:heard:${room}:${key}`;
  try {
    if (sessionStorage.getItem(k)) return false;
    sessionStorage.setItem(k, '1');
  } catch {
    // Storage blocked: explain every time rather than never.
  }
  return true;
}
