// What every game's host shares: the Prince's final-round and winner lines (voice/), and the
// moments that play them, so a game spreads these into its own clips and moments (cast.ts) and
// only writes the lines that are its own. The rules for when he speaks: docs/DESIGN.md,
// "The host announces, he doesn't narrate".
import type { ClipSpec, MomentSpec } from '../kit';
import { PRINCE } from './prince';

/** The shared lines' files, to spread into a game's clip URLs. */
export const HOST_URLS = import.meta.glob('./voice/*.mp3', { eager: true, query: '?url', import: 'default' }) as Record<string, string>;

/** The shared lines, to spread into a game's clip specs. */
export const HOST_CLIPS = {
  final: { files: ['final-1', 'final-2', 'final-3'], voice: true, priority: 3 },
  winner: { files: ['winner-1', 'winner-2', 'winner-3', 'winner-4'], voice: true, priority: 5 },
} satisfies Record<string, ClipSpec>;

type HostClip = keyof typeof HOST_CLIPS;

/** The shared moments: the last round breaks the rhythm, and a winner is always news. */
export const HOST_MOMENTS = {
  final: { line: 'final', shots: [PRINCE.stand], phase: true, always: true, holdMs: 3000 },
  winner: { line: 'winner', shots: [PRINCE.laugh], phase: true, always: true, holdMs: 3800 },
} satisfies Record<string, MomentSpec<HostClip>>;
