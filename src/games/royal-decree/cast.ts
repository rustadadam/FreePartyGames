// The cast of Royal Decree on the TV: what the room hears and sees at each moment of the game.
// One row per moment: recorded effects, the Prince's line, and the figures that pop up (Cameo).
// Big moments always show a figure; the frequent ones (a landing, a move obeyed, a life lost)
// show the Prince only when he actually speaks, so he appears exactly as often as he talks.
import { byFileName } from '../../client/globUrls';
import { CAMEO_HOLD_MS, type CameoCue, type CameoShot } from '../../client/kit';
import { clips } from './clips';

type Clip = Parameters<typeof clips>[0];

const ART = byFileName(import.meta.glob('./art/*.webp', { eager: true, query: '?url', import: 'default' }) as Record<string, string>);
const named: string[] = [];
function art(name: string): string {
  named.push(name);
  return ART.get(name) ?? '';
}

/** Every figure image, for Cameo's preload. */
export const CAST_ART = [...ART.values()];

const prince = (pose: string): CameoShot => ({ src: art(`prince-${pose}`), side: 'right' });
const KING: CameoShot = { src: art('king'), side: 'left' };
const STAND = prince('stand');
const HOT = prince('hot');
const LAUGH = prince('laugh');
const FRANTIC = prince('frantic');
const SIT = prince('sit');

interface Moment {
  /** Recorded effects, played every time. */
  sounds?: readonly Clip[];
  /** The Prince's line (may be skipped by its chance or a bigger line). */
  line: Clip;
  shots: readonly CameoShot[];
  /** Show the figures even when the line was skipped. */
  always?: boolean;
  /** How long the figures stay up. Default CAMEO_HOLD_MS. */
  holdMs?: number;
}

const MOMENTS = {
  intro: { line: 'intro', shots: [KING, STAND], always: true, holdMs: 6800 },
  rehearsal: { line: 'rehearsal', shots: [SIT], holdMs: 5400 },
  ready: { line: 'ready', shots: [STAND], always: true, holdMs: 2800 },
  go: { sounds: ['splash'], line: 'go', shots: [HOT], always: true, holdMs: 2400 },
  land: { sounds: ['sizzle'], line: 'land', shots: [HOT] },
  obey: { line: 'obey', shots: [LAUGH] },
  hit: { sounds: ['ooh'], line: 'hit', shots: [FRANTIC], holdMs: 2200 },
  out: { sounds: ['trombone'], line: 'out', shots: [FRANTIC], always: true, holdMs: 2600 },
  golden: { sounds: ['fanfare'], line: 'golden', shots: [KING, LAUGH], always: true, holdMs: 3400 },
  revive: { line: 'revive', shots: [LAUGH], always: true },
  duel: { sounds: ['gong'], line: 'duel', shots: [STAND], always: true, holdMs: 3400 },
  duelGo: { line: 'duelGo', shots: [HOT], always: true },
  crown: { sounds: ['cheer'], line: 'crown', shots: [KING, LAUGH], always: true, holdMs: 4400 },
} satisfies Record<string, Moment>;

export type MomentName = keyof typeof MOMENTS;

/** Every moment, for the dev board (dev/kit.html). */
export const MOMENT_NAMES = Object.keys(MOMENTS) as MomentName[];

/** How long a moment's figures stay up, so a following moment can wait its turn. */
export const holdOf = (name: MomentName): number => (MOMENTS[name] as Moment).holdMs ?? CAMEO_HOLD_MS;

/** Figures the cast names that the art folder lacks (tests check this is empty). */
export const CAST_MISSING = named.filter((n) => !ART.has(n));

let cueId = 0;

/** Plays a moment's sounds and line; returns the Cameo cue to show, or null for none. */
export function moment(name: MomentName, o?: { delay?: number }): CameoCue | null {
  const m: Moment = MOMENTS[name];
  m.sounds?.forEach((s) => clips(s));
  const spoke = clips(m.line, o);
  return spoke || m.always ? { id: ++cueId, shots: m.shots, holdMs: m.holdMs } : null;
}
