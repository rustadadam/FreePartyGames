// How a TV grid of strips is sized to fill the screen. Pure maths, no DOM: all lengths are in --u.

export interface WallFit {
  cols: number;
  /** Card width, in --u. */
  cw: number;
  /** Premise font size, in --u. */
  cap: number;
  /** Lines to clamp a premise to, only when nothing else fits (null: premises wrap fully). */
  clamp: number | null;
  /** Vote badge diameter, in --u (tally). */
  badge: number;
}

const WALL_W = 158;
const GAP = 1.6;
/** Rough width of one display-face character, in em: errs wide so a premise never overflows its card. */
const CHAR_EM = 0.62;

/** Longest unclamped premise on a small card, in lines: past this it is a wall of text, so clamping beats wrapping. */
const MAX_LINES = 5;

/**
 * Columns and card size for `n` strips that fill one 16:9 TV screen (all sizes in --u), given the longest
 * premise and its longest word. It picks the layout with the biggest cards that still fits `height` and keeps
 * every word whole; premises wrap fully unless that cannot fit, and then they clamp to four, or three, lines.
 */
export function fitWall(count: number, maxChars: number, height = 68, badged = false, maxWord = 10, wallW = WALL_W): WallFit {
  const n = Math.max(1, count);
  const capOf = (cw: number) => Math.min(4.2, Math.max(2.2, cw * 0.075));
  const badgeOf = (cw: number) => (badged ? Math.min(11, Math.max(4.5, cw * 0.15)) : 0);
  const textW = (cw: number) => cw - 1.6 - 2.2 - 0.7;
  const cardH = (cw: number, lines: number) => {
    const f = capOf(cw);
    return 1.6 + lines * f * 1.15 + 1.7 + 0.6 + (cw - 1.6 - 2) / 4 + 1 + badgeOf(cw) / 2;
  };
  const linesAt = (cw: number) => Math.max(1, Math.ceil((maxChars * CHAR_EM * capOf(cw)) / textW(cw)));
  const best = (limit: number | null): WallFit | null => {
    let found: WallFit | null = null;
    for (let cols = 1; cols <= Math.min(n, 10); cols++) {
      const rows = Math.ceil(n / cols);
      for (let cw = (wallW - (cols - 1) * GAP) / cols; cw >= 14; cw -= 0.5) {
        if (textW(cw) < (maxWord + 1) * CHAR_EM * capOf(cw)) continue; // a word would break
        const lines = limit ? Math.min(limit, linesAt(cw)) : linesAt(cw);
        if (!limit && lines > MAX_LINES && capOf(cw) < 3) continue; // small cards: too much text
        if (rows * cardH(cw, lines) + (rows - 1) * GAP <= height) {
          if (!found || cw > found.cw + 0.01) found = { cols, cw, cap: capOf(cw), clamp: limit, badge: badgeOf(cw) };
          break;
        }
      }
    }
    return found;
  };
  const cols = Math.min(n, 8);
  const cw = (wallW - (cols - 1) * GAP) / cols;
  return best(null) ?? best(4) ?? best(3) ?? { cols, cw, cap: 2.2, clamp: 3, badge: badgeOf(cw) };
}
