// Shared constants for Royal Decree (safe to import from both logic.ts and the UI).

export type Shape = 'circle' | 'triangle' | 'square';

export type Move = 'tap' | 'double' | 'triple' | 'up' | 'down' | 'hold' | Shape | 'pick' | 'number' | 'spell' | 'shake' | 'freeze';

export const MOVE_LABEL: Record<Move, string> = {
  tap: 'Tap',
  double: 'Double tap',
  triple: 'Triple tap',
  up: 'Swipe up',
  down: 'Swipe down',
  hold: 'Press and hold',
  circle: 'Trace a circle',
  triangle: 'Trace a triangle',
  square: 'Trace a square',
  // Matching moves say what to tap (their puzzle's `ask`); these are only the fallback.
  pick: 'Tap the shape',
  number: 'Tap the number',
  spell: 'Spell the word',
  shake: 'Shake',
  freeze: 'Freeze',
};

/** Extra time a slower move gets on top of the current time per move. */
export const MOVE_EXTRA_MS: Record<Move, number> = {
  tap: 0,
  double: 300,
  triple: 400,
  up: 0,
  down: 0,
  hold: 800,
  circle: 800,
  triangle: 1000,
  square: 1200,
  // Reading comes first.
  pick: 800,
  number: 800,
  spell: 1000,
  shake: 800,
  freeze: 0,
};

/** The "catch" beat on the phone before a turn's first move is timed. */
export const LEAD_MS = 700;
/** Pause between moves, so one gesture never spills into the next. */
export const GAP_MS = 300;
/** A tap burst is over after this long with no further tap. */
export const TAP_GAP_MS = 250;
/** How long a finger must rest for a press and hold. */
export const HOLD_MS = 600;
/** Travel that turns a touch into a swipe. */
export const SWIPE_PX = 50;
export const FREEZE_MS = 1700;
/** Time to come to rest before a freeze starts judging. */
export const FREEZE_SETTLE_MS = 500;
export const MAX_CHAIN = 10;

export const REHEARSAL_MS = 60_000;
export const COUNTDOWN_MS = 3000;
/** The duel reveal: one fighter, then the other, then both stand while the Prince speaks. */
export const DUEL_STEP_MS = 1250;
export const DUEL_REVEAL_MS = 4 * DUEL_STEP_MS;
export const DUEL_HOLD_MS = 3000;
/** The Prince's suspense line before the duel's verdict shows (his longest take is 2.1 s). */
export const SUSPENSE_MS = 2000;
/** The duel's verdict: the suspense, then the result on screen for 3.5 s. */
export const DUEL_RESULT_MS = SUSPENSE_MS + 3500;
export const CROWN_MS = 3500;
/**
 * A duel keeps its own clock, whatever the time in the game: its first move is as slow as half a
 * minute into play, and each move after it is as fast as five seconds later. A late duel used to
 * run at the game's top speed, where both phones missed the first move and it ended in a dead tie.
 */
export const DUEL_CLOCK_START_MS = 30_000;
export const DUEL_CLOCK_STEP_MS = 5_000;
/** How long a finished turn stays up (obeyed, missed, out) before the sceptre moves on. */
export const RESULT_MS = 1400;
/** A knocked-out guest's one chance to win a life back: a chain this long, all obeyed. */
export const GOLDEN_CHAIN = 5;
/** How long after a guest is out (or after the last golden sceptre) the next one can land. */
export const GOLDEN_DELAY_MS = 5000;
/** The golden sceptre's longer catch beat: the room hears the drumroll before the first move. */
export const GOLDEN_LEAD_MS = 2000;
/** Touch points a phone sends in one burst, for the TV's echo of the holder's finger. */
export const MAX_TOUCH_POINTS = 24;
/**
 * How often a phone sends a burst of touch points while a finger moves. The room re-projects every
 * view on each action, so this stays near Forgery's live ink rather than every frame.
 */
export const TOUCH_SEND_MS = 120;
