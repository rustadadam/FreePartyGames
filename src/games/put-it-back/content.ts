// What can go missing from the court, and what it can be painted. Names only; the icons live in
// board.tsx. An object is always spoken of as colour + name ("Blue key").

/** 48 things with silhouettes that are hard to mistake for one another. */
export const ICONS = [
  { id: 'key', name: 'key' },
  { id: 'crown', name: 'crown' },
  { id: 'anchor', name: 'anchor' },
  { id: 'bell', name: 'bell' },
  { id: 'heart', name: 'heart' },
  { id: 'star', name: 'star' },
  { id: 'moon', name: 'moon' },
  { id: 'sun', name: 'sun' },
  { id: 'cloud', name: 'cloud' },
  { id: 'umbrella', name: 'umbrella' },
  { id: 'fish', name: 'fish' },
  { id: 'bird', name: 'bird' },
  { id: 'cat', name: 'cat' },
  { id: 'dog', name: 'dog' },
  { id: 'rabbit', name: 'rabbit' },
  { id: 'snail', name: 'snail' },
  { id: 'turtle', name: 'turtle' },
  { id: 'bug', name: 'beetle' },
  { id: 'feather', name: 'feather' },
  { id: 'sailboat', name: 'boat' },
  { id: 'tree', name: 'tree' },
  { id: 'apple', name: 'apple' },
  { id: 'cherry', name: 'cherries' },
  { id: 'carrot', name: 'carrot' },
  { id: 'banana', name: 'banana' },
  { id: 'egg', name: 'egg' },
  { id: 'bone', name: 'bone' },
  { id: 'icecream', name: 'ice cream' },
  { id: 'goblet', name: 'goblet' },
  { id: 'mug', name: 'mug' },
  { id: 'scissors', name: 'scissors' },
  { id: 'hammer', name: 'hammer' },
  { id: 'axe', name: 'axe' },
  { id: 'castle', name: 'castle' },
  { id: 'sword', name: 'sword' },
  { id: 'shield', name: 'shield' },
  { id: 'gem', name: 'gem' },
  { id: 'gift', name: 'present' },
  { id: 'book', name: 'book' },
  { id: 'lamp', name: 'lamp' },
  { id: 'flame', name: 'flame' },
  { id: 'hourglass', name: 'hourglass' },
  { id: 'snowflake', name: 'snowflake' },
  { id: 'glasses', name: 'spectacles' },
  { id: 'drum', name: 'drum' },
  { id: 'skull', name: 'skull' },
  { id: 'ghost', name: 'ghost' },
  { id: 'puzzle', name: 'puzzle piece' },
] as const;

export type IconId = (typeof ICONS)[number]['id'];

/** Indexed by an object's `color`; the paint itself is in ui.css (.pib-c-<index>). */
export const COLOR_NAMES = ['Red', 'Blue', 'Green', 'Yellow', 'Black'] as const;

const NAME_BY_ID: Record<string, string> = Object.fromEntries(ICONS.map((i) => [i.id, i.name]));

/** "Blue key". */
export function objectName(o: { icon: string; color: number }): string {
  return `${COLOR_NAMES[o.color]} ${NAME_BY_ID[o.icon] ?? o.icon}`;
}

/** The paintings the host may pick, in setting order. `white` has no picture. */
export const BACKGROUNDS = [
  { id: 'feast', label: 'Grand Feast' },
  { id: 'joust', label: 'The Joust' },
  { id: 'village', label: 'Village Road' },
  { id: 'white', label: 'Plain White' },
] as const;

export type BackgroundId = (typeof BACKGROUNDS)[number]['id'];
