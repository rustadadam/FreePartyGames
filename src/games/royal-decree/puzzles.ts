// The decrees with tiles: "tap the blue square", "tap the odd number", "spell SON". Pure, so the
// server draws them and every phone in a duel gets the same one.
import type { Rng } from '../../core/rng';
import type { Move, Shape } from './rules';

export type Ink = 'red' | 'blue' | 'yellow' | 'white';
export type Tile = { shape: Shape; ink: Ink } | { n: number } | { letter: string };

export interface Puzzle {
  ask: string;
  tiles: Tile[];
  /** The tiles that obey the decree, by index. When spelling: the order that spells the word. */
  right: number[];
  /** Set when the tiles are tapped one after another: to spell the word, or anything but. */
  spell?: 'word' | 'anything-but';
}

const SHAPES: readonly Shape[] = ['circle', 'triangle', 'square'];
const INKS: readonly Ink[] = ['red', 'blue', 'yellow', 'white'];
/** How often a shape or spelling decree is turned on its head. */
const ANYTHING_BUT_CHANCE = 1 / 3;

/** Three different letters each, so there is only one way to spell every word. */
export const WORDS: readonly string[] = `
SON SUN CAT DOG HAT BAT RAT PIG COW HEN FOX OWL ANT APE BUG CUB ELK EMU KID RAM YAK PUG COD
BED BOX BUS CAR CUP FAN JAM JAR JET KEY LID LOG MAP MUG NET PAN PEN PIN POT RUG SAW TIN TOY VAN WEB
BAG BIN BUN GEM HUT INK KIT MAT MOP OAR ORB PEG URN WAX WIG AXE SKI TUB TAB ROD
ARM EAR LEG LIP TOE JAW RIB HIP PAW
SEA SKY ICE MUD OAK ELM FIG YAM NUT PIE TEA HAM RYE OAT DEW FOG GAS AIR OIL HAY
RUN SIT HOP DIG FLY CRY TRY MIX FIX ZIP TAP TIP CUT PUT GET LET SET WIN ROW MOW HUG SIP JOG
BIG HOT WET DRY NEW OLD SHY SLY COY FUN RED TAN LOW FEW
BOY MAN JOY ICY IVY ODE ZIG ZAG LAD PAL ONE TWO SIX TEN LAW PAY JOB VET AGE SPA DEN FIN FUR GUM HUM
`.trim().split(/\s+/);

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

/**
 * The word's three letters, shuffled. To spell it, they never lie in reading order. For "anything
 * but" they may, so tapping left to right without reading is not safe.
 */
function spellPuzzle(rng: Rng): Puzzle {
  const word = rng.pick(WORDS);
  const but = rng.chance(ANYTHING_BUT_CHANCE);
  let letters = rng.shuffle([...word]);
  while (!but && letters.join('') === word) letters = rng.shuffle(letters);
  return {
    ask: but ? `Spell anything but ${word}` : `Spell ${word}`,
    tiles: letters.map((letter) => ({ letter })),
    right: [...word].map((letter) => letters.indexOf(letter)),
    spell: but ? 'anything-but' : 'word',
  };
}

export function drawPuzzle(rng: Rng, move: Move): Puzzle | null {
  if (move === 'pick') return pickPuzzle(rng);
  if (move === 'number') return numberPuzzle(rng);
  return move === 'spell' ? spellPuzzle(rng) : null;
}
