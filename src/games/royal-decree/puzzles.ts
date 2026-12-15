// The matching decrees: "tap the blue square", "tap the odd number". Pure, so the server draws
// them and every phone in a duel gets the same one.
import type { Rng } from '../../core/rng';
import type { Move, Shape } from './rules';

export type Ink = 'red' | 'blue' | 'yellow' | 'white';
export type Tile = { shape: Shape; ink: Ink } | { n: number };

export interface Puzzle {
  ask: string;
  tiles: Tile[];
  /** The tiles that obey the decree, by index. */
  right: number[];
}

const SHAPES: readonly Shape[] = ['circle', 'triangle', 'square'];
const INKS: readonly Ink[] = ['red', 'blue', 'yellow', 'white'];
/** How often a shape decree is turned on its head. */
const ANYTHING_BUT_CHANCE = 1 / 3;

/**
 * Four tiles: the one named, one of its shape in another colour, one of its colour in another
 * shape, and one that shares neither, so both words have to be read.
 */
function pickPuzzle(rng: Rng): Puzzle {
  const [shape, otherShape, thirdShape] = rng.shuffle(SHAPES);
  const [ink, otherInk, thirdInk] = rng.shuffle(INKS);
  const tiles = rng.shuffle<Tile>([
    { shape, ink },
    { shape, ink: otherInk },
    { shape: otherShape, ink },
    { shape: thirdShape, ink: thirdInk },
  ]);
  const named = tiles.findIndex((t) => 'shape' in t && t.shape === shape && t.ink === ink);
  return rng.chance(ANYTHING_BUT_CHANCE)
    ? { ask: `Tap anything but the ${ink} ${shape}`, tiles, right: [0, 1, 2, 3].filter((i) => i !== named) }
    : { ask: `Tap the ${ink} ${shape}`, tiles, right: [named] };
}

/** Three numbers, one of them the odd (or the even) one. */
function numberPuzzle(rng: Rng): Puzzle {
  const wantOdd = rng.chance(0.5);
  const numbers = rng.shuffle(Array.from({ length: 49 }, (_, i) => i + 1));
  const wanted = numbers.find((n) => n % 2 === (wantOdd ? 1 : 0))!;
  const others = numbers.filter((n) => n % 2 !== wanted % 2).slice(0, 2);
  const shown = rng.shuffle([wanted, ...others]);
  return { ask: `Tap the ${wantOdd ? 'odd' : 'even'} number`, tiles: shown.map((n) => ({ n })), right: [shown.indexOf(wanted)] };
}

export function drawPuzzle(rng: Rng, move: Move): Puzzle | null {
  return move === 'pick' ? pickPuzzle(rng) : move === 'number' ? numberPuzzle(rng) : null;
}
