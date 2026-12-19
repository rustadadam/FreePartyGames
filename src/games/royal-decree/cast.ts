// Royal Decree's host moments: when the Prince speaks and pops up on the TV (the kit's
// defineMoments, docs/DESIGN.md "The host speaks rarely"). He opens the game from his stool while
// everyone practises, then speaks only when the phase changes or a guest loses a life. Everything
// else in the rush of play is carried by sound effects, so the room can hear itself.
import { byFileName } from '../../client/globUrls';
import { defineMoments, type CameoShot } from '../../client/kit';
import { clips } from './clips';

const ART = byFileName(import.meta.glob('./art/*.webp', { eager: true, query: '?url', import: 'default' }) as Record<string, string>);
const named: string[] = [];
function art(name: string): string {
  named.push(name);
  return ART.get(name) ?? '';
}

/** Every figure image, for Cameo's preload. */
export const CAST_ART = [...ART.values()];

/** The Prince stands at the right edge; `faces` is where he looks in the drawing (Cameo turns him to the middle). */
const prince = (pose: string, faces: 'left' | 'right'): CameoShot => ({ src: art(`prince-${pose}`), side: 'right', faces });
const SIT = prince('sit', 'left');
const STAND = prince('stand', 'left');
const HOT = prince('hot', 'left');
const FRANTIC = prince('frantic', 'left');
const LAUGH = prince('laugh', 'right');

/** Figures the cast names that the art folder lacks (tests check this is empty). */
export const CAST_MISSING = named.filter((n) => !ART.has(n));

/** The welcome line's length, so the practice line follows it with a breath between. */
export const WELCOME_MS = 6500;

export const moment = defineMoments(clips, {
  // Phase changes: always heard.
  welcome: { line: 'intro', shots: [SIT], phase: true, always: true, holdMs: 12500 },
  practice: { line: 'rehearsal', phase: true },
  go: { sounds: ['splash'], line: 'go', shots: [HOT], phase: true, always: true, holdMs: 2400 },
  duel: { sounds: ['gong'], line: 'duel', shots: [STAND], phase: true, always: true, holdMs: 3400 },
  crown: { sounds: ['cheer'], line: 'crown', shots: [LAUGH], phase: true, always: true, holdMs: 4400 },
  // Big moments: heard unless he spoke in the last few seconds.
  hit: { sounds: ['ooh'], line: 'hit', shots: [FRANTIC], holdMs: 2200 },
  out: { sounds: ['trombone'], line: 'out', shots: [FRANTIC], holdMs: 2600 },
  // The rush of play: sound effects only.
  land: { sounds: ['sizzle'] },
  golden: { sounds: ['fanfare'] },
});

export type MomentName = (typeof moment.names)[number];
