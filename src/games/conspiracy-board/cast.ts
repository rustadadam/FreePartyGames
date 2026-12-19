// Conspiracy Board's host moments: when the Prince speaks and pops up on the TV (the kit's
// defineMoments, docs/DESIGN.md "The host announces, he doesn't narrate"). He explains the game
// while everyone snaps suspects, teaches each step the first time the room reaches it, and
// announces the grand finale with a title card.
// He pops up for the opening, the final round, the winner and its big surprise.
import { HOST_MOMENTS } from '../../client/cast/host';
import { PRINCE } from '../../client/cast/prince';
import { defineMoments, opening, routine, useHostCue, ROUTINE_CHANCE, type CameoCue, type HostCue } from '../../client/kit';
import { clips } from './clips';
import type { CbView } from './logic';

export const moment = defineMoments(clips, {
  // The opening, from his stool while everyone gets going (under 10 s; ui.tsx picks one per room).
  welcome: { line: 'welcome', shots: [PRINCE.sit], phase: true, always: true, holdMs: 9000 },
  back: { line: 'back', shots: [PRINCE.sit], phase: true, always: true, holdMs: 3500 },
  // Routine phases: taught once (ui.tsx passes `sure`), then a line now and then.
  connect: { line: 'connect', phase: true, chance: ROUTINE_CHANCE },
  write: { line: 'write', phase: true, chance: ROUTINE_CHANCE },
  vote: { line: 'vote', phase: true, chance: ROUTINE_CHANCE },
  // Surprises: always announced.
  grand: { line: 'grand', shots: [PRINCE.stand], title: 'The Grand Conspiracy', phase: true, always: true, holdMs: 3000 },
  ...HOST_MOMENTS,
});

export type MomentName = (typeof moment.names)[number];

const GAME = 'conspiracy-board';
const FINAL: HostCue<MomentName> = { name: 'final', sure: true };
const WINNER: HostCue<MomentName> = { name: 'winner', sure: true };

/** Plays the Prince's moment as each phase opens (and the game's surprises) for the view as it is now. */
const ROUTINE: Partial<Record<CbView['phase'], 'connect' | 'write' | 'vote'>> = { connect: 'connect', write: 'write', 'case-vote': 'vote' };

export function useHost(view: CbView, room: string, cameo?: (cue: CameoCue) => void): void {
  useHostCue(
    moment,
    view.phase,
    () => {
      const step = ROUTINE[view.phase];
      if (step) return routine(room, GAME, step);
      if (view.phase === 'drop-person') return opening(room, GAME);
      if (view.phase === 'grand-pick') return { name: 'grand', sure: true };
      return view.phase === 'done' ? WINNER : null;
    },
    cameo,
  );
}
