// Alphabet Soup's host moments: when the Prince speaks and pops up on the TV (the kit's
// defineMoments, docs/DESIGN.md "The host announces, he doesn't narrate"). He explains the game
// while everyone hunts for their colour, cheers the first team to spell its word, and gives the
// reveal a line now and then.
// He pops up for the opening, the final round, the winner.
import { HOST_MOMENTS } from '../../client/cast/host';
import { PRINCE } from '../../client/cast/prince';
import { defineMoments, opening, routine, useHostCue, ROUTINE_CHANCE, useSfxCue, type CameoCue, type HostCue } from '../../client/kit';
import { clips } from './clips';
import type { ASView } from './logic';

export const moment = defineMoments(clips, {
  // The opening, from his stool while everyone gets going (under 10 s; ui.tsx picks one per room).
  welcome: { line: 'welcome', shots: [PRINCE.sit], phase: true, always: true, holdMs: 9000 },
  back: { line: 'back', shots: [PRINCE.sit], phase: true, always: true, holdMs: 3500 },
  // Routine phases: taught once (ui.tsx passes `sure`), then a line now and then.
  reveal: { line: 'reveal', phase: true, chance: ROUTINE_CHANCE },
  // Surprises: always announced.
  first: { line: 'first', phase: true },
  ...HOST_MOMENTS,
});

export type MomentName = (typeof moment.names)[number];

const GAME = 'alphabet-soup';
const FINAL: HostCue<MomentName> = { name: 'final', sure: true };
const WINNER: HostCue<MomentName> = { name: 'winner', sure: true };

/** Plays the Prince's moment as each phase opens (and the game's surprises) for the view as it is now. */
export function useHost(view: ASView, room: string, cameo?: (cue: CameoCue) => void): void {
  useHostCue(
    moment,
    `${view.phase}:${view.round}`,
    () => {
      if (view.phase === 'play') return view.round === 1 ? opening(room, GAME) : view.round === view.rounds ? FINAL : null;
      if (view.phase === 'reveal') return routine(room, GAME, 'reveal');
      return view.phase === 'done' ? WINNER : null;
    },
    cameo,
  );
  // The first team to spell its word this round.
  const solved = view.phase === 'play' && view.groups.some((g) => g.solved);
  useSfxCue(solved ? view.round : null, () => moment('first'));
}
