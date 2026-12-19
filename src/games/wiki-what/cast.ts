// Wiki-what's host moments: when the Prince speaks and pops up on the TV (the kit's
// defineMoments, docs/DESIGN.md "The host announces, he doesn't narrate"). He explains the game from his stool
// while everyone writes the first fib (once per room; a replay gets a short welcome back), then
// tells the room what to do as each phase opens: write, guess, see who fooled whom. He pops up
// only for the opening and the final page, and names the truth when it turns over, unless he
// spoke a moment ago.
import { PRINCE } from '../../client/cast/prince';
import { defineMoments } from '../../client/kit';
import { clips } from './clips';

export const moment = defineMoments(clips, {
  // The opening, from his stool while everyone writes (under 10 s; ui.tsx picks one per room).
  welcome: { line: 'welcome', shots: [PRINCE.sit], phase: true, always: true, holdMs: 9000 },
  back: { line: 'back', shots: [PRINCE.sit], phase: true, always: true, holdMs: 3500 },
  // Each phase opens with what to do now.
  write: { line: 'write', phase: true },
  lastPage: { line: 'lastPage', shots: [PRINCE.stand], title: 'The final page', phase: true, always: true, holdMs: 3200 },
  guess: { line: 'guess', phase: true },
  reveal: { line: 'reveal', phase: true },
  // The real answer turns over: heard unless he spoke in the last few seconds.
  truth: { line: 'truth' },
});

export type MomentName = (typeof moment.names)[number];
