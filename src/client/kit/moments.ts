// A game's host moments: what the room hears and sees when something worth a word happens.
// One row per moment: recorded effects, the host's line, and the figures that pop up (Cameo).
//
// The host is a seasoning, not a narrator (docs/DESIGN.md, The host announces, he doesn't narrate):
//   - He teaches each phase once per room, always announces surprises, and gives a routine phase
//     a line only now and then (`chance`, about one time in three), never to narrate each action.
//   - No take repeats until the moment's other takes have played (defineClips' shuffled bag).
//   - After he speaks or pops up, he stays quiet for `quietMs` (default 5 s) once he is gone:
//     a moment that falls in that gap plays its sound effects but no line and no figure.
//   - A phase change (`phase: true`) always plays, gap or not, and cuts off a line in progress.
//   - A moment shows its figures only when its line actually starts (unless `always`), so the
//     host appears exactly when he speaks. The figures follow the Pop-ups switch, which Voices
//     off turns off too (Cameo); a title card always shows.
//   - He pops up for a few moments only, not every time he speaks: give `shots` sparingly.
//   - A title card (`title`) names the few phases big enough for it, and shows whenever the
//     moment plays, voice or not.
//   - The game's opening explanation plays once per room (`firstTimeInRoom`): a replay gets a
//     short "welcome back" instead, and every opening line stays under 10 seconds.
import { useEffect } from 'preact/hooks';
import { CAMEO_HOLD_MS, type CameoCue, type CameoShot } from './Cameo';

export interface MomentSpec<C extends string> {
  /** Recorded effects, played every time, quiet gap or not. */
  sounds?: readonly C[];
  /** The host's line. */
  line?: C;
  /** Who pops up while the line plays. */
  shots?: readonly CameoShot[];
  /** The shots are alternatives: each time, the next one pops up alone (e.g. stool, then proclamation). */
  alternate?: boolean;
  /** A title card's words (a big phase only). Shown whenever the moment plays. */
  title?: string;
  /** A phase change: plays through the quiet gap and outranks any line in progress. */
  phase?: boolean;
  /** A routine moment: the share of times it gets a line (e.g. 1/3), so it never becomes a beat. */
  chance?: number;
  /** Show the figures even when the line didn't start (Voices off, a clip not loaded yet). */
  always?: boolean;
  /** How long the figures stay up. Default CAMEO_HOLD_MS. */
  holdMs?: number;
}

type Clips<C extends string> = (name: C, o?: { delay?: number; force?: boolean }) => boolean;

export const QUIET_MS = 5000;
/** The usual share of routine moments that get a line. */
export const ROUTINE_CHANCE = 1 / 3;

/**
 * The game's moments, played with `play(name)`, which returns the Cameo cue to show (or null).
 * Keep the table in the game's folder next to its clips (Royal Decree's cast.ts is the reference).
 */
export function defineMoments<C extends string, K extends string>(
  clips: Clips<C>,
  table: Record<K, MomentSpec<C>>,
  o: { quietMs?: number; random?: () => number } = {},
) {
  const random = o.random ?? Math.random;
  const quietMs = o.quietMs ?? QUIET_MS;
  let quietUntil = 0;
  let cueId = 0;
  const turns = new Map<K, number>();
  /** `sure` skips `chance`: the first time a phase is taught, or a routine moment that turned surprising. */
  const play = (name: K, p: { sure?: boolean } = {}): CameoCue | null => {
    const m = table[name];
    m.sounds?.forEach((s) => clips(s));
    const now = Date.now();
    if (!m.phase && now < quietUntil) return null;
    if (m.chance !== undefined && !p.sure && random() >= m.chance) return null;
    const spoke = m.line ? clips(m.line, { force: m.phase }) : false;
    if (!spoke && !m.always) return null;
    const hold = m.holdMs ?? CAMEO_HOLD_MS;
    quietUntil = now + hold + quietMs;
    if (!m.shots?.length && !m.title) return null;
    const turn = turns.get(name) ?? 0;
    turns.set(name, turn + 1);
    const shots = m.alternate && m.shots?.length ? [m.shots[turn % m.shots.length]] : (m.shots ?? []);
    return { id: ++cueId, shots, title: m.title, holdMs: hold };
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

/** Which moment a phase opens with, and `sure` when it must play (the room's first time there). */
export interface HostCue<K extends string> {
  name: K;
  sure?: boolean;
}

/** How long after a phase opens the host speaks, so his line lands after the screen changes. */
export const HOST_DELAY_MS = 800;

/**
 * Plays the host's moment each time `key` changes (and on mount, so a game's opening plays):
 * `pick` names it from the view as it is now, or null for none. `cameo` (the TV only) gets the
 * figure or title card. Key it on whatever marks a new phase or round, e.g. `${phase}:${round}`.
 */
export function useHostCue<K extends string>(
  moment: (name: K, p?: { sure?: boolean }) => CameoCue | null,
  key: string,
  pick: () => HostCue<K> | null,
  cameo?: (cue: CameoCue) => void,
): void {
  useEffect(() => {
    const next = pick();
    if (!next) return;
    const id = setTimeout(() => {
      const cue = moment(next.name, { sure: next.sure });
      if (cue) cameo?.(cue);
    }, HOST_DELAY_MS);
    return () => clearTimeout(id);
  }, [key]);
}

/** The opening: the full welcome the first time this room plays `game`, a short welcome back after. */
export const opening = (room: string, game: string): HostCue<'welcome' | 'back'> => ({
  name: firstTimeInRoom(room, game) ? 'welcome' : 'back',
  sure: true,
});

/** A routine phase: taught for sure the room's first time there, then a line now and then. */
export const routine = <K extends string>(room: string, game: string, name: K): HostCue<K> => ({
  name,
  sure: firstTimeInRoom(room, `${game}:${name}`),
});
