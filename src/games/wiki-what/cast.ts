// Wiki-what's host moments: when the Prince speaks and pops up on the TV (the kit's
// defineMoments, docs/DESIGN.md "The host announces, he doesn't narrate"). He explains the game
// from his stool while everyone writes the first fib (once per room; a replay gets a short welcome
// back), and tells the room what to do the first time it reaches guessing and the reveal. After
// that the pages turn in silence: he speaks again only for the final page and when the truth
// fooled everyone. He pops up only for the opening and the final page.
import { PRINCE } from '../../client/cast/prince';
import { defineMoments } from '../../client/kit';
import { clips } from './clips';

export const moment = defineMoments(clips, {
  // The opening, from his stool while everyone writes (under 10 s; ui.tsx picks one per room).
  welcome: { line: 'welcome', shots: [PRINCE.sit], phase: true, always: true, holdMs: 9000 },
  back: { line: 'back', shots: [PRINCE.sit], phase: true, always: true, holdMs: 3500 },
  // What to do now, the first time the room reaches each phase (ui.tsx decides).
  lastPage: { line: 'lastPage', shots: [PRINCE.stand], title: 'The final page', phase: true, always: true, holdMs: 3200 },
  guess: { line: 'guess', phase: true },
  reveal: { line: 'reveal', phase: true },
  // The real answer turns over and nobody found it.
  truth: { line: 'truth' },
});

export type MomentName = (typeof moment.names)[number];
