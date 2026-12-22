// Alphabet Soup word sets. To add a set, append one entry to WORD_SETS: words are lowercase a–z,
// MIN_WORD..MAX_WORD letters (rules.ts), and each length needs at least 7 words (one per group
// color). Leave out words whose letters spell another everyday word (leaf/flea, frost/forts): only
// the set's own word is accepted, so the other spelling would feel like a right answer marked wrong.
// Leave out, too, any word whose letters spell a slur or a crude word: players unscramble them.

export interface WordSet {
  id: string;
  title: string;
  words: readonly string[];
}

const HARVEST: WordSet = {
  id: 'harvest',
  title: 'Thanksgiving & Fall',
  words: [
    // 3 letters
    'pie', 'hay', 'cob', 'ham', 'oat', 'nut', 'elm', 'oak', 'fog',
    'fig', 'rye', 'sun', 'ice', 'ivy', 'jam', 'jug', 'wax', 'bee',
    // 4 letters
    'fall', 'corn', 'herb', 'cook', 'dish', 'fork', 'roll', 'soup', 'tart', 'warm',
    'wind', 'wood', 'gold', 'cozy',
    'mint', 'beet', 'seed', 'root', 'moss', 'bark', 'fern', 'stem', 'twig', 'dirt', 'farm', 'herd',
    // 5 letters
    'crisp', 'gravy', 'gourd', 'apple', 'pecan', 'spice', 'clove', 'thyme', 'acorn',
    'chill', 'scarf', 'quilt', 'plaid', 'amber', 'brown', 'maize', 'wheat',
    'grain', 'roast', 'slice', 'thank', 'bless', 'grace', 'peace', 'unity', 'guest', 'toast',
    'grape', 'cocoa', 'basil', 'cream', 'sugar', 'knife', 'berry',
    'olive', 'onion', 'chive', 'dates',
    // 6 letters
    'autumn', 'turkey', 'squash', 'potato', 'carrot', 'celery', 'garlic', 'butter', 'nutmeg',
    'pastry', 'muffin', 'kernel', 'bushel', 'meadow', 'breeze', 'chilly', 'candle', 'wreath',
    'ribbon', 'gather', 'family', 'cousin', 'dinner', 'supper', 'buffet', 'goblet', 'carafe',
    'napkin', 'saucer', 'simmer', 'season', 'cheers', 'bounty', 'plenty', 'giving', 'memory',
    'joyous', 'copper', 'auburn', 'maroon', 'orange', 'yellow',
    'tomato', 'radish', 'cereal', 'waffle', 'cookie', 'pepper', 'sprout', 'clover',
    'market', 'basket', 'kettle', 'larder',
  ],
};

export const WORD_SETS: readonly WordSet[] = [HARVEST];

export const DEFAULT_WORD_SET = HARVEST.id;

export function wordSetById(id: string): WordSet {
  return WORD_SETS.find((w) => w.id === id) ?? HARVEST;
}
