// Second Witness's host moments: when the Prince speaks and pops up on the TV (the kit's
// defineMoments, docs/DESIGN.md "The host announces, he doesn't narrate"). He explains the game
// over the curtain, teaches grouping the first time the room reaches it, and after that speaks only
// now and then. A new pair taking the lead on the kindred-spirits board is the game's surprise: he always
// announces it, and pops up for it small, so the board stays clear. After the last round he crowns the
// kindred spirits, then the shared winner line plays on the podium.
import { HOST_MOMENTS } from '../../client/cast/host';
import { PRINCE, small } from '../../client/cast/prince';
import { defineMoments, routine, useHostCue, ROUTINE_CHANCE, type CameoCue, type HostCue } from '../../client/kit';
import { clips } from './clips';
import type { SWView } from './logic';

export const moment = defineMoments(clips, {
  // Routine phases: taught once (`routine` makes the room's first time sure), then a line now and then.
  write: { line: 'write', phase: true, chance: ROUTINE_CHANCE },
  group: { line: 'group', phase: true, chance: ROUTINE_CHANCE },
  shared: { line: 'shared', chance: ROUTINE_CHANCE },
  twins: { line: 'twins', shots: [small(PRINCE.laugh, 30)], phase: true, always: true, holdMs: 2600 },
  crown: { line: 'crown', shots: [small(PRINCE.fist, 30)], phase: true, always: true, holdMs: 3000 },
  ...HOST_MOMENTS,
});

export type MomentName = (typeof moment.names)[number];

const GAME = 'second-witness';
const FINAL: HostCue<MomentName> = { name: 'final', sure: true };
const WINNER: HostCue<MomentName> = { name: 'winner', sure: true };

/** The reveal is told once every group is turned over. */
export const isTold = (view: SWView): boolean => view.phase === 'reveal' && view.shown >= view.groups.length;

/** Plays the Prince's moment as each phase opens (and the game's surprises) for the view as it is now. */
export function useHost(view: SWView, room: string, cameo?: (cue: CameoCue) => void): void {
  const told = isTold(view);
  useHostCue(
    moment,
    `${view.phase}:${view.round}:${told}`,
    () => {
      if (view.phase === 'write') return view.round === 1 ? null : view.round === view.rounds ? FINAL : routine(room, GAME, 'write');
      if (view.phase === 'group') return routine(room, GAME, 'group');
      if (told) return view.groups.some((g) => g.count > 1) ? { name: 'shared' } : null;
      if (view.phase === 'twins') return view.final ? { name: 'crown', sure: true } : view.leaderNew ? { name: 'twins', sure: true } : null;
      return view.phase === 'done' ? WINNER : null;
    },
    cameo,
  );
}
