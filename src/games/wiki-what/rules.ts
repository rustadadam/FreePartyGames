// Wiki-what constants and the question planner, shared by logic.ts (server) and ui.tsx (client).
// No imports, no zod: the UI may import values from here without dragging the game logic into its chunk.

/** Every question shows four answers: the real one and three fakes. */
export const OPTIONS = 4;
/** Fakes per question, written by three different players. */
export const FAKES = OPTIONS - 1;

/** Longest fake accepted, in characters. */
export const MAX_FAKE_LEN = 80;

/** Default time to write one fake (the host's "Write time" setting). The write phase gets this per fake. */
export const WRITE_MS = 30_000;
/** Default time to guess one question (the host's "Guess time" setting). */
export const GUESS_MS = 20_000;
/** The fakes are unmasked one by one, then the real answer. */
export const REVEAL_MS = 12_000;
/** The best guessers' bonus, before the shell's podium. */
export const BONUS_MS = 8_000;

/**
 * Delays (ms from bonus start) for revealing bonus rows last-to-first:
 * 1000ms podium cadence with a 1500ms anticipation beat before 1st place.
 */
export function bonusDelays(count: number): number[] {
  if (count <= 0) return [];
  const stepMs = count <= 5 ? 1000 : Math.max(500, Math.floor(5500 / count));
  const out = [0];
  for (let i = 1; i < count; i++) {
    out.push(out[i - 1] + stepMs + (i === count - 1 ? 500 : 0));
  }
  return out;
}

/** Bonus for the 1st, 2nd and 3rd most right guesses (ties share a place). */
export const BONUS_PTS = [5, 3, 1] as const;

/** The most fakes one player is asked to write in a game. */
export const MAX_EACH = 6;
/**
 * How many questions' worth of distance from the host's target a house fake costs. A count
 * within this many questions of the target where nobody needs a house fake wins over one that does.
 */
const HOUSE_COST = 2;

/** Negative when `a` is the better plan: lower cost, then no house fakes, then more questions. */
function rank(a: Plan & { cost: number }, b: Plan & { cost: number }): number {
  if (a.cost !== b.cost) return a.cost - b.cost;
  if (!a.house !== !b.house) return a.house ? 1 : -1;
  return b.questions - a.questions;
}

export interface Plan {
  /** Fakes each player writes. */
  each: number;
  questions: number;
  /** Blanks filled with a house fake from the pack (0, 1 or 2). */
  house: number;
}

/**
 * Picks the question count for `players` near `target` so everyone writes the same number of
 * fakes. Each question needs three writers, so players x each = 3 x questions comes out whole only
 * when the player count or `each` is a multiple of 3. Otherwise up to two blanks in the whole game
 * are filled with house fakes. Prefers whole fits, then the count closest to the target, then the longer game.
 */
export function planQuestions(players: number, target: number): Plan {
  const perQ = Math.min(FAKES, Math.max(1, players));
  let best: (Plan & { cost: number }) | null = null;
  for (let each = 1; each <= MAX_EACH; each++) {
    const questions = Math.ceil((players * each) / perQ);
    const house = perQ * questions - players * each;
    const cost = Math.abs(questions - target) + (house ? HOUSE_COST : 0);
    const cand = { each, questions, house, cost };
    if (!best || rank(cand, best) < 0) best = cand;
  }
  const { each, questions, house } = best!;
  return { each, questions, house };
}
