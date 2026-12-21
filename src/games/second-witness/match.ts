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

/** The round's outcome from each answering guest's group: the biggest group(s) score, a guest alone is a lone witness. */
export function herdOf(groupOf: Readonly<Record<string, number>>): { herd: number[]; lone: string[]; sizes: Map<number, number> } {
  const sizes = new Map<number, number>();
  for (const g of Object.values(groupOf)) sizes.set(g, (sizes.get(g) ?? 0) + 1);
  const top = Math.max(0, ...sizes.values());
  const herd = top >= 2 ? [...sizes].filter(([, n]) => n === top).map(([g]) => g) : [];
  const lone = Object.keys(groupOf).filter((p) => sizes.get(groupOf[p]) === 1);
  return { herd, lone, sizes };
}
