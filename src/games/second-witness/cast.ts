// Second Witness's host moments: when the Prince speaks and pops up on the TV (the kit's
// defineMoments, docs/DESIGN.md "The host announces, he doesn't narrate"). He explains the game
// over the curtain, teaches grouping the first time the room reaches it, and after that speaks only
// now and then. The soggy pie is the game's surprise: he always announces it, and he (or King
// Mustard, by turns) pops up for it, small, so the reveal stays clear. He pops up for the final
// round and the winner too.
import { HOST_MOMENTS } from '../../client/cast/host';
import { KING, PRINCE, small } from '../../client/cast/prince';
import { defineMoments, routine, useHostCue, ROUTINE_CHANCE, type CameoCue, type HostCue } from '../../client/kit';
import { clips } from './clips';
import type { SWView } from './logic';

export const moment = defineMoments(clips, {
  // Routine phases: taught once (`routine` makes the room's first time sure), then a line now and then.
  write: { line: 'write', phase: true, chance: ROUTINE_CHANCE },
  group: { line: 'group', phase: true, chance: ROUTINE_CHANCE },
  herd: { line: 'herd', chance: ROUTINE_CHANCE },
  pie: { line: 'pie', shots: [small(PRINCE.facepalm, 30), small(KING.slip, 30)], alternate: true, phase: true, always: true, holdMs: 2600 },
  ...HOST_MOMENTS,
});

export type MomentName = (typeof moment.names)[number];

const GAME = 'second-witness';
const FINAL: HostCue<MomentName> = { name: 'final', sure: true };
const WINNER: HostCue<MomentName> = { name: 'winner', sure: true };
const PIE: HostCue<MomentName> = { name: 'pie', sure: true };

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
      if (told) return view.pieNew ? PIE : view.herd.length ? { name: 'herd' } : null;
      return view.phase === 'done' ? WINNER : null;
    },
    cameo,
  );
}
