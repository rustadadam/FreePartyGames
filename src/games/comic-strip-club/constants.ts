// Plain constants and pure helpers shared by logic.ts (server) and ui.tsx (client). No zod, no DOM.
export const PANEL_ASPECT = 4 / 3;
export const MAX_PROMPT_CHARS = 120;
export const PANELS = 3;

export const TALLY_LEAD_MS = 400;
export const TALLY_FAST_MS = 750;
export const TALLY_PODIUM_MS = 1_000;
export const TALLY_FINAL_MS = 1_500;
export const TALLY_HOLD_MS = 4_500;

/** Reveal offsets (ms from tallyAt) for `count` ranked strips (index 0 = 1st, count-1 = last). */
export function tallyDelays(count: number): number[] {
  const delays = new Array<number>(count).fill(0);
  let t = TALLY_LEAD_MS;
  for (let i = count - 1; i >= 0; i--) {
    if (i < count - 1) {
      t += i === 0 ? TALLY_FINAL_MS : i < 3 ? TALLY_PODIUM_MS : TALLY_FAST_MS;
    }
    delays[i] = t;
  }
  return delays;
}

/** Strips ranked by votes; ties share a place (1, 2, 2, 4). Stable, so equal votes keep their order. */
export function rankStrips<T extends { id: string }>(strips: T[], counts: Record<string, number> | null | undefined): { strip: T; votes: number; place: number }[] {
  const votes = (s: T) => counts?.[s.id] ?? 0;
  const sorted = [...strips].sort((a, b) => votes(b) - votes(a));
  return sorted.map((strip, i) => {
    const v = votes(strip);
    let first = i;
    while (first > 0 && votes(sorted[first - 1]) === v) first--;
    return { strip, votes: v, place: first + 1 };
  });
}
