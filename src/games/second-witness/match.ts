// Second Witness answer helpers. Pure TypeScript, no zod: logic.ts, the bot and the tests all use
// these, and so can the UI. The game groups the obvious matches itself (`autoGroup`); guests move
// their own answer for the near-misses it can't know ("pie" and "apple pie").

function foldWord(w: string): string {
  if (w.length <= 3 || /\d/.test(w)) return w;
  // cookie / cookies / family / families: both ends meet at -y.
  if (w.length > 4 && (w.endsWith('ies') || w.endsWith('ie'))) return w.replace(/ies?$/, 'y');
  if (/(sses|shes|ches|xes|zes)$/.test(w)) return w.slice(0, -2);
  if (w.length > 5 && /[^aeiou]oes$/.test(w)) return w.slice(0, -2); // potatoes, heroes
  if (w.endsWith('s') && !/(ss|us|is)$/.test(w)) return w.slice(0, -1);
  return w;
}

/**
 * The form two answers are compared in: lowercase, no diacritics or punctuation, "&" as "and",
 * single spaces, no leading the/a/an, and simple plural folding ("temples" = "temple").
 * Returns '' when nothing is left (such an answer is not accepted).
 */
export function normalize(raw: string): string {
  const t = raw
    .normalize('NFD')
    .replace(/\p{M}+/gu, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/['’‘`.]/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
  const words = t.split(' ').filter(Boolean);
  if (words.length > 1 && (words[0] === 'the' || words[0] === 'a' || words[0] === 'an')) words.shift();
  return words.map(foldWord).join(' ');
}

/** Edit distance (Levenshtein), stopping early once it passes `max`. */
function distance(a: string, b: string, max: number): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    let best = i;
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      best = Math.min(best, cur[j]);
    }
    if (best > max) return max + 1;
    prev = cur;
  }
  return prev[b.length];
}

/**
 * True when two answers are the same answer: equal once normalized, or (spaces aside) a typo or two
 * apart, one slip from five letters and two from nine ("Brandon Sandersen" = "Brandon Sanderson").
 * Answers with digits must match exactly, so "Area 51" never joins "Area 52".
 */
export function sameAnswer(a: string, b: string): boolean {
  const x = normalize(a);
  const y = normalize(b);
  if (!x || !y) return false;
  if (x === y) return true;
  const xs = x.replace(/ /g, '');
  const ys = y.replace(/ /g, '');
  if (xs === ys) return true;
  if (/\d/.test(xs) || /\d/.test(ys)) return false;
  const len = Math.min(xs.length, ys.length);
  const max = len >= 9 ? 2 : len >= 5 ? 1 : 0;
  return max > 0 && distance(xs, ys, max) <= max;
}

/**
 * The game's first grouping of the round's answers: each answer joins the first earlier group it is
 * the same answer as (`sameAnswer`), else starts its own. Returns group ids from 0, in answer order.
 */
export function autoGroup(answers: readonly string[]): number[] {
  const out: number[] = [];
  let next = 0;
  answers.forEach((t, i) => {
    const j = answers.findIndex((u, k) => k < i && sameAnswer(t, u));
    out.push(j >= 0 ? out[j] : next++);
  });
  return out;
}

/** Trims, drops answers that normalize to nothing, and drops one that normalizes like an earlier one. */
export function cleanAnswers(raw: readonly string[]): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const r of raw) {
    const t = r.trim();
    const key = normalize(t);
    if (!t || !key || seen.has(key)) continue;
    seen.add(key);
    out.push(t);
  }
  return out;
}

/** A pair of guests, as one key, in seat order. */
export const pairKey = (a: string, b: string, seats: readonly string[]): string =>
  seats.indexOf(a) <= seats.indexOf(b) ? `${a}|${b}` : `${b}|${a}`;

/**
 * Adds one shared answer to the bonds: every pair among the `writers` gains 1 / (writers - 1), so a
 * pair alone on an answer gains a whole point and a crowd only a sliver each. `only` counts the
 * answers a pair shared with nobody else, which breaks ties.
 */
/** How much stronger a rival pair's bond must be to break up a pair already on the board. */
export const STICKY_BOND = 0.75;

export function addBond(bonds: Record<string, number>, only: Record<string, number>, writers: readonly string[], seats: readonly string[]): void {
  if (writers.length < 2) return;
  const w = 1 / (writers.length - 1);
  for (let i = 0; i < writers.length; i++)
    for (let j = i + 1; j < writers.length; j++) {
      const k = pairKey(writers[i], writers[j], seats);
      bonds[k] = (bonds[k] ?? 0) + w;
      if (writers.length === 2) only[k] = (only[k] ?? 0) + 1;
    }
}

export interface TwinPair {
  a: string;
  b: string;
  /** Bond strength (see addBond). */
  bond: number;
  /** Answers the two shared with nobody else. */
  only: number;
}

/**
 * The mind-twin rankings: strongest bond first (ties: more answers alone together, then seat order),
 * each guest in one pair at most, so a pair is taken only when neither guest is already ranked.
 */
export function twinRanking(
  bonds: Readonly<Record<string, number>>,
  only: Readonly<Record<string, number>>,
  seats: readonly string[],
  size: number,
  prev: readonly TwinPair[] = [],
): TwinPair[] {
  // Pairs already on the board hold their place unless a rival is clearly stronger
  // (by STICKY_BOND), so a near-tie or one crowd answer doesn't reshuffle everyone.
  const held = new Set(prev.map((t) => `${t.a}|${t.b}`));
  const pairs = Object.entries(bonds)
    .filter(([, b]) => b > 1e-9)
    .map(([k, bond]) => {
      const [a, b] = k.split('|');
      const sticky = held.has(k) ? STICKY_BOND : 0;
      return { a, b, bond, rank: bond + sticky, only: only[k] ?? 0, at: seats.indexOf(a) * seats.length + seats.indexOf(b) };
    })
    .sort((x, y) => y.rank - x.rank || y.only - x.only || x.at - y.at);
  const taken = new Set<string>();
  const out: TwinPair[] = [];
  for (const p of pairs) {
    if (out.length >= size) break;
    if (taken.has(p.a) || taken.has(p.b)) continue;
    taken.add(p.a);
    taken.add(p.b);
    out.push({ a: p.a, b: p.b, bond: p.bond, only: p.only });
  }
  // Show the board strongest first by real bond; ties keep the held pair above.
  return out.sort((x, y) => y.bond - x.bond || y.only - x.only);
}
