// Royal Decree's host moments: when the Prince speaks and pops up on the TV (the kit's
// defineMoments, docs/DESIGN.md "The host announces, he doesn't narrate"). He explains the game
// from his stool
// while everyone practises (once per room; a replay gets a short welcome back), then announces
// only phase changes, the golden sceptre and lost lives. He pops up for the opening, the golden
// sceptre, a guest going out and the crown; the duel gets a title card instead. Everything else in
// the rush of play is carried by sound effects, so the room can hear itself. When a guest goes out,
// the Prince and a slipping King Mustard take turns.
import { HOST_MOMENTS } from '../../client/cast/host';
import { KING, PRINCE, small } from '../../client/cast/prince';
import { defineMoments } from '../../client/kit';
import { clips } from './clips';

const { hot: HOT, frantic: FRANTIC, laugh: LAUGH } = PRINCE;

export const moment = defineMoments(clips, {
  // The opening, shared by every game: stool and proclamation take turns.
  welcome: HOST_MOMENTS.welcome,
  back: HOST_MOMENTS.back,
  // Phase changes and announcements: always heard.
  go: { sounds: ['splash'], line: 'go', phase: true },
  golden: { sounds: ['fanfare'], line: 'golden', shots: [HOT], phase: true, always: true, holdMs: 4500 },
  duel: { sounds: ['gong'], line: 'duel', title: 'The Royal Duel', phase: true, always: true, holdMs: 3400 },
  suspense: { line: 'suspense', phase: true },
  duelHit: { sounds: ['ooh'], line: 'hit', phase: true },
  duelOut: { sounds: ['trombone'], line: 'out', shots: [small(FRANTIC, 34), KING.slip], alternate: true, phase: true, always: true, holdMs: 2600 },
  crown: { sounds: ['cheer'], line: 'crown', shots: [LAUGH], title: 'Long live the champion', phase: true, always: true, holdMs: 4400 },
  // Lost lives in play: heard unless he spoke in the last few seconds.
  hit: { sounds: ['ooh'], line: 'hit' },
  out: { sounds: ['trombone'], line: 'out', shots: [FRANTIC, KING.slip], alternate: true, holdMs: 2600 },
  // The rush of play: sound effects only.
  land: { sounds: ['sizzle'] },
});

export type MomentName = (typeof moment.names)[number];
