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
export const FREEZE_MS = 1500;
/** Time to come to rest before a freeze starts judging. */
export const FREEZE_SETTLE_MS = 300;
export const MAX_CHAIN = 10;

export const REHEARSAL_MS = 60_000;
export const COUNTDOWN_MS = 3000;
/** The duel reveal: "Royal", "Duel", first player, second player. */
export const DUEL_STEP_MS = 1250;
export const DUEL_REVEAL_MS = 4 * DUEL_STEP_MS;
export const DUEL_HOLD_MS = 3000;
export const DUEL_RESULT_MS = 3500;
export const CROWN_MS = 3500;
export const CURSE_COOLDOWN_MS = 20_000;
export const MAX_CURSES = 2;
