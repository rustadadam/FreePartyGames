// Court of Curses's host moments: when the Prince speaks and pops up on the TV (the kit's
// defineMoments, docs/DESIGN.md "The host announces, he doesn't narrate"). He explains the game
// while everyone checks their role, teaches each phase the first time the room reaches it, then
// speaks now and then, and always announces which side won.
// He pops up for the opening, the final round, the winner and its big surprise.
import { HOST_MOMENTS } from '../../client/cast/host';
import { PRINCE } from '../../client/cast/prince';
import { defineMoments, opening, routine, useHostCue, ROUTINE_CHANCE, type CameoCue, type HostCue } from '../../client/kit';
import { clips } from './clips';
import type { CourtView } from './logic';

export const moment = defineMoments(clips, {
  // The opening, from his stool while everyone gets going (under 10 s; ui.tsx picks one per room).
  welcome: { line: 'welcome', shots: [PRINCE.sit], phase: true, always: true, holdMs: 9000 },
  back: { line: 'back', shots: [PRINCE.sit], phase: true, always: true, holdMs: 3500 },
  // Routine phases: taught once (ui.tsx passes `sure`), then a line now and then.
  offering: { line: 'offering', phase: true, chance: ROUTINE_CHANCE },
  audience: { line: 'audience', phase: true, chance: ROUTINE_CHANCE },
  veto: { line: 'veto', phase: true, chance: ROUTINE_CHANCE },
  // Surprises: always announced.
  loyal: { line: 'loyal', shots: [PRINCE.laugh], phase: true, always: true, holdMs: 3000 },
  usurp: { line: 'usurp', shots: [PRINCE.frantic], phase: true, always: true, holdMs: 3000 },
  ...HOST_MOMENTS,
});

export type MomentName = (typeof moment.names)[number];

const GAME = 'court-of-curses';
const FINAL: HostCue<MomentName> = { name: 'final', sure: true };
const WINNER: HostCue<MomentName> = { name: 'winner', sure: true };

/** Plays the Prince's moment as each phase opens (and the game's surprises) for the view as it is now. */
export function useHost(view: CourtView, room: string, cameo?: (cue: CameoCue) => void): void {
  useHostCue(
    moment,
    `${view.phase}:${view.round}`,
    () => {
      if (view.phase === 'role') return opening(room, GAME);
      if (view.phase === 'promenade') return view.round > 1 && view.round === view.maxRounds ? FINAL : null;
      if (view.phase === 'offering' || view.phase === 'audience' || view.phase === 'veto') return routine(room, GAME, view.phase);
      if (view.phase === 'verdict' && view.winner) return { name: view.winner === 'loyalists' ? 'loyal' : 'usurp', sure: true };
      return null;
    },
    cameo,
  );
}
