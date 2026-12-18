// Library Liars: the numbers a group might tune, in one place (docs/DESIGN.md: rules never explain the math).

/** Players on the stand each round: one Scholar and two bluffers. */
export const STAND_SIZE = 3;
/** The reveal is fixed (not a setting): bluffers unmasked one by one, then the Scholar and the briefing. */
export const REVEAL_MS = 12_000;
/** A guest who found the Scholar. */
export const FIND_PTS = 2;
/** The Scholar, for each guest who found them. */
export const SCHOLAR_PTS_PER_FINDER = 1;
/** A bluffer, for each guest they fooled. */
export const BLUFF_PTS_PER_FOOL = 1;

export const DEFAULT_ROUNDS = 6;
export const DEFAULT_READ_SECONDS = 25;
export const DEFAULT_ASK_SECONDS = 90;
