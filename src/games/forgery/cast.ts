// Forgery's host moments: when the Prince speaks and pops up on the TV (the kit's defineMoments,
// docs/DESIGN.md "The host announces, he doesn't narrate"). He explains the game while everyone
// reads their card, teaches the vote once, then speaks now and then, and always announces whether
// the Forger was caught.
// He pops up for the opening, the final round, the winner and its big surprise.
import { HOST_MOMENTS } from '../../client/cast/host';
import { PRINCE } from '../../client/cast/prince';
import { defineMoments, opening, routine, useHostCue, ROUTINE_CHANCE, type CameoCue, type HostCue } from '../../client/kit';
import { clips } from './clips';
import type { ForgeryView as V } from './logic';

export const moment = defineMoments(clips, {
  // The opening, from his stool while everyone gets going (under 10 s; ui.tsx picks one per room).
  welcome: { line: 'welcome', shots: [PRINCE.sit], phase: true, always: true, holdMs: 9000 },
  back: { line: 'back', shots: [PRINCE.sit], phase: true, always: true, holdMs: 3500 },
  // Routine phases: taught once (ui.tsx passes `sure`), then a line now and then.
  vote: { line: 'vote', phase: true, chance: ROUTINE_CHANCE },
  // Surprises: always announced.
  caught: { line: 'caught', shots: [PRINCE.stand], phase: true, always: true, holdMs: 3000 },
  escaped: { line: 'escaped', shots: [PRINCE.frantic], phase: true, always: true, holdMs: 3000 },
  ...HOST_MOMENTS,
});

export type MomentName = (typeof moment.names)[number];

const GAME = 'forgery';
const FINAL: HostCue<MomentName> = { name: 'final', sure: true };
const WINNER: HostCue<MomentName> = { name: 'winner', sure: true };

/** Plays the Prince's moment as each phase opens (and the game's surprises) for the view as it is now. */
export function useHost(view: V, room: string, cameo?: (cue: CameoCue) => void): void {
  useHostCue(
    moment,
    `${view.phase}:${view.round}`,
    () => {
      if (view.phase === 'role') return view.round === 1 ? opening(room, GAME) : view.round === view.rounds ? FINAL : null;
      if (view.phase === 'vote') return routine(room, GAME, 'vote');
      if (view.phase === 'guess') return { name: 'caught', sure: true };
      if (view.phase === 'reveal') return view.reveal?.outcome === 'escaped' ? { name: 'escaped', sure: true } : null;
      return view.phase === 'done' ? WINNER : null;
    },
    cameo,
  );
}
