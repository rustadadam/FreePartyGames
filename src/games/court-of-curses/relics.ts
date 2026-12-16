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
  /** Similar length across all roles so RoleCard looks identical at a glance. */
  cardDetail: string;
  summary: string;
}

export const ROLES: Record<RoleId, RoleMeta> = {
  prince: {
    id: 'prince',
    name: 'The Crowned Prince',
    team: 'loyalists',
    cardDetail: 'Loyalist · Pure deposits count double · You read as Shadow',
    summary: 'Pure relics you deposit count as 2. You read as Shadow. If Vetoed, Usurpers win.',
  },
  blesser: {
    id: 'blesser',
    name: 'The Blesser',
    team: 'loyalists',
    cardDetail: 'Loyalist · Full Sense purifies one relic you traded away',
    summary: 'When your Sense Bar fills, 1 random Cursed relic you traded away turns Pure.',
  },
  wizard: {
    id: 'wizard',
    name: 'The Court Wizard',
    team: 'loyalists',
    cardDetail: 'Loyalist · Full Sense reveals the split of relics received',
    summary: 'When your Sense Bar fills, learn how many Pure and Cursed relics you received.',
  },
  appraiser: {
    id: 'appraiser',
    name: 'The Royal Appraiser',
    team: 'loyalists',
    cardDetail: 'Loyalist · Full Sense inspects one named relic received',
    summary: 'When your Sense Bar fills, learn the status of 1 random named relic you received.',
  },
  medium: {
    id: 'medium',
    name: 'The Relic Medium',
    team: 'loyalists',
    cardDetail: 'Loyalist · Full Sense inspects the final relic received',
    summary: 'When your Sense Bar fills, learn the status of the final relic you received.',
  },
  defiler: {
    id: 'defiler',
    name: 'The Defiler',
    team: 'usurpers',
    cardDetail: 'Usurper · Every relic you trade away becomes Cursed',
    summary: 'Every relic you trade away turns Cursed. You read as Shadow.',
  },
  illusionist: {
    id: 'illusionist',
    name: 'The Illusionist',
    team: 'usurpers',
    cardDetail: 'Usurper · Traded relics look Pure · You read as Clear',
    summary: 'You read as Clear. Any relic you trade away reads as Pure to Loyalist info roles.',
  },
  spy: {
    id: 'spy',
    name: 'The Spy',
    team: 'usurpers',
    cardDetail: 'Usurper · Full Sense reveals one trade partner role',
    summary: 'When your Sense Bar fills, learn the exact role of 1 random trade partner.',
  },
  hypnotist: {
    id: 'hypnotist',
    name: 'The Hypnotist',
    team: 'usurpers',
    cardDetail: 'Usurper · Full Sense reveals shuffled partner roles',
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
