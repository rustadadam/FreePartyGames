// Red Handed's host moments: when the Prince speaks and pops up on the TV (the kit's defineMoments,
// docs/DESIGN.md "The host announces, he doesn't narrate"). He explains the game as the first round
// opens, gives new rounds a line now and then, and always reacts when the trap springs.
// When the trap springs, the Prince and a slipping King Mustard take turns.
// He pops up for the opening, the final round, the winner and its big surprise.
import { HOST_MOMENTS } from '../../client/cast/host';
import { KING, PRINCE } from '../../client/cast/prince';
import { defineMoments, opening, routine, useHostCue, ROUTINE_CHANCE, useSfxCue, type CameoCue, type HostCue } from '../../client/kit';
import { clips } from './clips';
import type { RHView } from './logic';

export const moment = defineMoments(clips, {
  // Routine phases: taught once (ui.tsx passes `sure`), then a line now and then.
  round: { line: 'round', phase: true, chance: ROUTINE_CHANCE },
  // Surprises: always announced.
  trap: { line: 'trap', shots: [PRINCE.sitdown, KING.slip], alternate: true, phase: true, always: true, holdMs: 2400 },
  ...HOST_MOMENTS,
});

export type MomentName = (typeof moment.names)[number];

const GAME = 'red-handed';
const FINAL: HostCue<MomentName> = { name: 'final', sure: true };
const WINNER: HostCue<MomentName> = { name: 'winner', sure: true };

/** Plays the Prince's moment as each phase opens (and the game's surprises) for the view as it is now. */
export function useHost(view: RHView, room: string, cameo?: (cue: CameoCue) => void): void {
  // Keyed on the round, not the phase: every step of a round passes through the same phases.
  useHostCue(
    moment,
    view.phase === 'done' ? 'done' : `round:${view.round}`,
    () => {
      if (view.phase === 'done') return WINNER;
      if (view.round === 1) return opening(room, GAME);
      return view.round === view.rounds ? FINAL : routine(room, GAME, 'round');
    },
    cameo,
  );
  // The trap springs at most once a round: it ends the round for everyone still inside.
  const sprung = view.phase === 'revealOutcome' && !!view.outcomeReveal?.busted;
  useSfxCue(sprung ? view.round : null, () => {
    const cue = moment('trap', { sure: true });
    if (cue) cameo?.(cue);
  });
}
