// What every game's host shares: the Prince's final-round and winner lines (voice/), and the
// moments that play them, so a game spreads these into its own clips and moments (cast.ts) and
// only writes the lines that are its own. The rules for when he speaks: docs/DESIGN.md,
// "The host announces, he doesn't narrate".
import type { ClipSpec, MomentSpec } from '../kit';
import { OPENING, PRINCE, small } from './prince';

/** The shared lines' files, to spread into a game's clip URLs. */
export const HOST_URLS = import.meta.glob('./voice/*.mp3', { eager: true, query: '?url', import: 'default' }) as Record<string, string>;

/** The shared lines, to spread into a game's clip specs. */
export const HOST_CLIPS = {
  final: { files: ['final-1', 'final-2', 'final-3'], voice: true, priority: 3 },
  winner: { files: ['winner-1', 'winner-2', 'winner-3', 'winner-4'], voice: true, priority: 5 },
} satisfies Record<string, ClipSpec>;

/** Every game records its own opening under these names. */
type HostClip = keyof typeof HOST_CLIPS | 'welcome' | 'back';

/** The shared moments: the opening, the last round breaks the rhythm, and a winner is always news. He stays small
 * and brief here, over scores and a new round's screen. */
export const HOST_MOMENTS = {
  // The opening, over the closed curtain before the game begins (under 10 s; app/Curtain.tsx picks one).
  // He takes turns on his stool and with his proclamation.
  welcome: { line: 'welcome', shots: OPENING, alternate: true, phase: true, always: true, holdMs: 9000 },
  back: { line: 'back', shots: OPENING, alternate: true, phase: true, always: true, holdMs: 3500 },
  final: { line: 'final', shots: [small(PRINCE.sword, 36)], phase: true, always: true, holdMs: 2600 },
  winner: { line: 'winner', shots: [small(PRINCE.fist, 34)], phase: true, always: true, holdMs: 3000 },
} satisfies Record<string, MomentSpec<HostClip>>;
