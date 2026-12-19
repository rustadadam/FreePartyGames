// Wiki-what's host moments: when the Prince speaks and pops up on the TV (the kit's
// defineMoments, docs/DESIGN.md "The host announces, he doesn't narrate"). He explains the game
// from his stool while everyone writes the first fib (once per room; a replay gets a short welcome
// back), and teaches guessing and the reveal the first time the room reaches them. After that the
// routine pages get a line only now and then; the final page always does, and so does a truth
// that fooled everyone. He pops up only for the opening and the final page.
import { HOST_MOMENTS } from '../../client/cast/host';
import { PRINCE, small } from '../../client/cast/prince';
import { defineMoments, ROUTINE_CHANCE } from '../../client/kit';
import { clips } from './clips';

export const moment = defineMoments(clips, {
  // Routine pages: taught once (ui.tsx passes `sure`), then a line now and then.
  write: { line: 'write', phase: true, chance: ROUTINE_CHANCE },
  guess: { line: 'guess', phase: true, chance: ROUTINE_CHANCE },
  reveal: { line: 'reveal', phase: true, chance: ROUTINE_CHANCE },
  // The real answer turns over: now and then, and always when nobody found it.
  truth: { line: 'truth', chance: ROUTINE_CHANCE },
  // The final page breaks the rhythm.
  lastPage: { line: 'lastPage', shots: [small(PRINCE.stand, 36)], title: 'The final page', phase: true, always: true, holdMs: 3200 },
  ...HOST_MOMENTS,
});

export type MomentName = (typeof moment.names)[number];
