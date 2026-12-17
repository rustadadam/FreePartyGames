// Original named relics and role metadata for Court of Curses.
// Kept zod-free so ui.tsx can import role labels and icon mappings without pulling logic.ts.

export type RelicIcon = 'crown' | 'key' | 'gem' | 'flame' | 'scroll' | 'goblet' | 'shield' | 'hourglass';

export interface RelicTemplate {
  name: string;
  icon: RelicIcon;
}

export type Team = 'loyalists' | 'usurpers';

export type RoleId =
  | 'prince'
  | 'blesser'
  | 'wizard'
  | 'appraiser'
  | 'medium'
  | 'defiler'
  | 'illusionist'
  | 'spy'
  | 'hypnotist';

export interface RoleMeta {
  id: RoleId;
  name: string;
  team: Team;
  readsAs: 'Clear' | 'Shadow';
  /** Similar length across all roles so RoleCard looks identical at a glance. */
  cardDetail: string;
  summary: string;
}

export const ROLES: Record<RoleId, RoleMeta> = {
  prince: {
    id: 'prince',
    name: 'The Crowned Prince',
    team: 'loyalists',
    readsAs: 'Shadow',
    cardDetail: 'You are a Loyalist. Pure deposits count ×2, you read as Shadow, and if Vetoed Usurpers win.',
    summary: 'Pure relics you deposit count as 2. You read as Shadow. If Vetoed, Usurpers win.',
  },
  blesser: {
    id: 'blesser',
    name: 'The Blesser',
    team: 'loyalists',
    readsAs: 'Clear',
    cardDetail: 'You are a Loyalist. When your Sense Bar fills, 1 Cursed relic you traded away turns Pure.',
    summary: 'When your Sense Bar fills, 1 random Cursed relic you traded away turns Pure.',
  },
  wizard: {
    id: 'wizard',
    name: 'The Court Wizard',
    team: 'loyalists',
    readsAs: 'Clear',
    cardDetail: 'You are a Loyalist. When your Sense Bar fills, see how many Pure and Cursed relics you got.',
    summary: 'When your Sense Bar fills, learn how many Pure and Cursed relics you received.',
  },
  appraiser: {
    id: 'appraiser',
    name: 'The Royal Appraiser',
    team: 'loyalists',
    readsAs: 'Clear',
    cardDetail: 'You are a Loyalist. When your Sense Bar fills, inspect whether 1 received relic is Pure or Cursed.',
    summary: 'When your Sense Bar fills, learn the status of 1 random named relic you received.',
  },
  medium: {
    id: 'medium',
    name: 'The Relic Medium',
    team: 'loyalists',
    readsAs: 'Clear',
    cardDetail: 'You are a Loyalist. When your Sense Bar fills, learn if the final relic you got is Pure or Cursed.',
    summary: 'When your Sense Bar fills, learn the status of the final relic you received.',
  },
  defiler: {
    id: 'defiler',
    name: 'The Defiler',
    team: 'usurpers',
    readsAs: 'Shadow',
    cardDetail: 'You are a Usurper. Every relic you trade away turns Cursed, and you read as Shadow.',
    summary: 'Every relic you trade away turns Cursed. You read as Shadow.',
  },
  illusionist: {
    id: 'illusionist',
    name: 'The Illusionist',
    team: 'usurpers',
    readsAs: 'Clear',
    cardDetail: 'You are a Usurper. You read as Clear, and relics you trade away look Pure to Loyalist info.',
    summary: 'You read as Clear. Any relic you trade away reads as Pure to Loyalist info roles.',
  },
  spy: {
    id: 'spy',
    name: 'The Spy',
    team: 'usurpers',
    readsAs: 'Shadow',
    cardDetail: 'You are a Usurper. When your Sense Bar fills, learn the exact role of 1 trade partner.',
    summary: 'When your Sense Bar fills, learn the exact role of 1 random trade partner.',
  },
  hypnotist: {
    id: 'hypnotist',
    name: 'The Hypnotist',
    team: 'usurpers',
    readsAs: 'Shadow',
    cardDetail: 'You are a Usurper. When your Sense Bar fills, learn all your partners’ roles (shuffled).',
    summary: 'When your Sense Bar fills, learn the shuffled roles of all your trade partners.',
  },
};

export const RELIC_POOL: readonly RelicTemplate[] = [
  { name: 'The Gilded Chalice', icon: 'goblet' },
  { name: 'The Obsidian Key', icon: 'key' },
  { name: "King Mustard's Ladle", icon: 'goblet' },
  { name: 'The Velvet Crown', icon: 'crown' },
  { name: 'The Brass Astrolabe', icon: 'hourglass' },
  { name: 'The Cracked Signet', icon: 'gem' },
  { name: 'The Amber Locket', icon: 'gem' },
  { name: 'The Silver Compass', icon: 'hourglass' },
  { name: 'The Waxed Charter', icon: 'scroll' },
  { name: 'The Jade Goblet', icon: 'goblet' },
  { name: 'The Iron Lantern', icon: 'flame' },
  { name: 'The Silk Gauntlet', icon: 'shield' },
  { name: 'The Pearl Brooch', icon: 'gem' },
  { name: 'The Copper Bell', icon: 'crown' },
  { name: 'The Sunlit Monocle', icon: 'gem' },
  { name: 'The Crimson Sash', icon: 'scroll' },
  { name: 'The Royal Saltcellar', icon: 'goblet' },
  { name: 'The Onyx Mirror', icon: 'shield' },
  { name: 'The Moonstone Comb', icon: 'crown' },
  { name: 'The Sealed Decanter', icon: 'goblet' },
  { name: 'The Opal Hairpin', icon: 'key' },
  { name: 'The Linen Ledger', icon: 'scroll' },
  { name: 'The Ruby Thimble', icon: 'gem' },
  { name: 'The Feather Quill', icon: 'scroll' },
  { name: 'The Bronze Sundial', icon: 'hourglass' },
  { name: 'The Cobalt Vial', icon: 'flame' },
  { name: 'The Pewter Tankard', icon: 'goblet' },
  { name: 'The Golden Buckle', icon: 'shield' },
  { name: 'The Garnet Clasp', icon: 'gem' },
  { name: 'The Brass Spyglass', icon: 'hourglass' },
  { name: 'The Quartz Prism', icon: 'gem' },
  { name: 'The Oak Sceptre', icon: 'crown' },
  { name: 'The Ivory Key', icon: 'key' },
  { name: 'The Waxed Decree', icon: 'scroll' },
  { name: 'The Hearth Ember', icon: 'flame' },
  { name: 'The Heraldic Crest', icon: 'shield' },
  { name: 'The Gilded Hourglass', icon: 'hourglass' },
  { name: 'The Sapphire Ring', icon: 'gem' },
  { name: 'The Silver Latchkey', icon: 'key' },
  { name: 'The Ember Torch', icon: 'flame' },
  { name: 'The Velvet Scroll', icon: 'scroll' },
  { name: 'The Iron Buckler', icon: 'shield' },
  { name: 'The Mustard Seal', icon: 'crown' },
  { name: 'The Crystal Flagon', icon: 'goblet' },
  { name: 'The Tarnished Key', icon: 'key' },
  { name: 'The Candlewick Crown', icon: 'flame' },
  { name: 'The Parchment Map', icon: 'scroll' },
  { name: 'The Gilt Aegis', icon: 'shield' },
];
