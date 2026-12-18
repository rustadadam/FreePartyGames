// Wiki-what constants and text rules, shared by logic.ts (server) and ui.tsx (client).
// No imports, no zod: the UI may import values from here without dragging the game logic into its chunk.

/** At most this many guests write a fib for one question; with more players the writers rotate. */
export const MAX_WRITERS = 8;
/** A question always shows at least this many answers; house fibs from the pack top it up. */
export const MIN_OPTIONS = 4;
/** The truth plus one answer per writer: the most answers a question can show. */
export const MAX_OPTIONS = MAX_WRITERS + 1;

/** Longest fib accepted, in characters. */
export const MAX_FIB_LEN = 80;

/** Points for picking the truth. */
export const TRUTH_PTS = 2;
/** Points to each author of a fib, for every other guest who picks it. */
export const FOOL_PTS = 1;

/** Default time to write one fib (the host's "Write time" setting). */
export const WRITE_MS = 45_000;
/** Default time to guess one question (the host's "Guess time" setting). */
export const GUESS_MS = 25_000;
/** Default time for the reveal of one question (the host's "Reveal time" setting). */
export const REVEAL_MS = 12_000;

/** The marker the pack uses for the missing answer in a prompt. */
export const BLANK = '___';

/**
 * Text as compared for "is it the same answer": lowercase, accents and punctuation gone, spaces
 * collapsed, a leading "a", "an" or "the" dropped and a trailing "s" dropped from the last word,
 * so "The emus." and "Emu" are the same answer.
 */
export function normalize(text: string): string {
  const t = text
    .normalize('NFD')
    .replace(/\p{M}+/gu, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/['’‘`]/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ');
  const words = t.split(' ').filter(Boolean);
  if (words.length > 1 && (words[0] === 'a' || words[0] === 'an' || words[0] === 'the')) words.shift();
  const last = words.length - 1;
  if (last >= 0 && words[last].length > 2 && words[last].endsWith('s') && !words[last].endsWith('ss')) words[last] = words[last].slice(0, -1);
  return words.join(' ');
}

/**
 * How an answer is shown, truth included, so style cannot give the truth away: trimmed,
 * single-spaced, first letter capitalized and one trailing full stop removed.
 */
export function display(text: string): string {
  let t = text.trim().replace(/\s+/g, ' ');
  if (t.endsWith('.')) t = t.slice(0, -1).trimEnd();
  return t.charAt(0).toUpperCase() + t.slice(1);
}
