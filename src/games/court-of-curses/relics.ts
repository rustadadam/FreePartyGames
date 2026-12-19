// Original named relics and role metadata for Court of Curses.
// Kept zod-free so ui.tsx can import role labels and icon mappings without pulling logic.ts.

export type RelicIcon = 'crown' | 'key' | 'gem' | 'flame' | 'scroll' | 'goblet' | 'shield' | 'hourglass';

export interface RelicTemplate {
  name: string;
  icon: RelicIcon;
}

export type Team = 'loyalists' | 'usurpers';

export type RoleId = 'prince' | 'pretender' | 'blesser' | 'appraiser' | 'defiler' | 'illusionist' | 'herald';

export interface RoleMeta {
  id: RoleId;
  name: string;
  /** The Herald can be seated on either side; the real team of every player lives in the game state. */
  team: Team | 'either';
  /** Similar length across all roles so RoleCard looks identical at a glance. */
  cardDetail: string;
  summary: string;
}

export const ROLES: Record<RoleId, RoleMeta> = {
  prince: {
    id: 'prince',
    name: 'The Crowned Prince',
    team: 'loyalists',
    cardDetail: 'After each Promenade, learn who holds two Pure relics and who holds two Cursed.',
    summary:
      'After each Promenade you learn who holds two Pure relics and who holds two Cursed, by how they show. Your Pure offerings count double. If you are Vetoed, the Usurpers win.',
  },
  pretender: {
    id: 'pretender',
    name: 'The Pretender',
    team: 'usurpers',
    cardDetail: 'After each Promenade, learn who holds two Pure relics and who holds two Cursed.',
    summary:
      "After each Promenade you learn who holds two Pure relics and who holds two Cursed, by how they show. Your Cursed offerings count double. If you're Vetoed, your Cursed offerings burn.",
  },
  blesser: {
    id: 'blesser',
    name: 'The Blesser',
    team: 'loyalists',
    cardDetail: 'Once a round, bless a relic as you hand it over. It turns Pure.',
    summary: 'Once a round, when you hand a relic over in a trade, you may bless it. It turns Pure and shows Pure.',
  },
  appraiser: {
    id: 'appraiser',
    name: 'The Royal Appraiser',
    team: 'loyalists',
    cardDetail: 'After each Promenade, learn how the last relic you received shows.',
    summary: 'After each Promenade you learn whether the last relic you received shows Pure or Cursed.',
  },
  defiler: {
    id: 'defiler',
    name: 'The Defiler',
    team: 'usurpers',
    cardDetail: 'Once a round, curse a relic as you hand it over. It turns Cursed.',
    summary: 'Once a round, when you hand a relic over in a trade, you may curse it. It turns Cursed and shows Cursed.',
  },
  illusionist: {
    id: 'illusionist',
    name: 'The Illusionist',
    team: 'usurpers',
    cardDetail: 'Relics you hand over show Pure. You hear when one fools a Loyalist.',
    summary:
      'Relics you hand over show Pure to every Loyalist who looks. You learn which relic fooled a Loyalist, and who holds it.',
  },
  herald: {
    id: 'herald',
    name: 'The Herald',
    team: 'either',
    cardDetail: 'After each Promenade, check one partner: was their relic true to their side?',
    summary:
      'After each Promenade you pick up one random trade partner and learn whether the relic they handed you matches their side: Pure from a Loyalist, Cursed from a Usurper.',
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
  { name: 'The Wassail Horn', icon: 'goblet' },
  { name: 'The Honeyed Chalice', icon: 'goblet' },
  { name: "The Lord's Soup Tureen", icon: 'goblet' },
  { name: 'The Tin Teacup', icon: 'goblet' },
  { name: 'The Cider Quaich', icon: 'goblet' },
  { name: "Queen Marigold's Punchbowl", icon: 'goblet' },
  { name: 'The Rusted Postern Key', icon: 'key' },
  { name: 'The Bell-Tower Key', icon: 'key' },
  { name: 'The Pantry Skeleton Key', icon: 'key' },
  { name: "The Warden's Latch", icon: 'key' },
  { name: 'The Cellar Key of Tuesdays', icon: 'key' },
  { name: 'The Twisted Bolt', icon: 'key' },
  { name: 'The Smoky Topaz', icon: 'gem' },
  { name: 'The Lavender Beryl', icon: 'gem' },
  { name: 'The Wedding Garnet', icon: 'gem' },
  { name: 'The Sunken Pearl', icon: 'gem' },
  { name: 'The Moss Agate', icon: 'gem' },
  { name: "The Cat's-Eye Button", icon: 'gem' },
  { name: 'The Everburning Taper', icon: 'flame' },
  { name: 'The Kitchen Cinder', icon: 'flame' },
  { name: 'The Gloomy Brazier', icon: 'flame' },
  { name: "The Dragon's Pilot Light", icon: 'flame' },
  { name: "The Hearthkeeper's Spark", icon: 'flame' },
  { name: 'The Smouldering Censer', icon: 'flame' },
  { name: 'The Unpaid Tax Roll', icon: 'scroll' },
  { name: 'The Treaty of Soft Cheeses', icon: 'scroll' },
  { name: 'The Gossip Ledger', icon: 'scroll' },
  { name: 'The Royal Grocery List', icon: 'scroll' },
  { name: 'The Sealed Petition', icon: 'scroll' },
  { name: "The Minstrel's Songbook", icon: 'scroll' },
  { name: 'The Dented Pavise', icon: 'shield' },
  { name: "The Duchess's Fan Shield", icon: 'shield' },
  { name: 'The Kettle Lid of Valor', icon: 'shield' },
  { name: 'The Moat Badge', icon: 'shield' },
  { name: "The Gatekeeper's Targe", icon: 'shield' },
  { name: 'The Lion Hatchment', icon: 'shield' },
  { name: 'The Tardy Sandglass', icon: 'hourglass' },
  { name: 'The Banquet Timer', icon: 'hourglass' },
  { name: 'The Moon-Dial', icon: 'hourglass' },
  { name: 'The Cuckoo Clockwork', icon: 'hourglass' },
  { name: 'The Midnight Pendulum', icon: 'hourglass' },
  { name: 'The Sleepy Chronometer', icon: 'hourglass' },
  { name: 'The Tin Diadem', icon: 'crown' },
  { name: 'The Ribboned Circlet', icon: 'crown' },
  { name: 'The Laurel of Larks', icon: 'crown' },
  { name: 'The Dented Coronet', icon: 'crown' },
  { name: 'The Pageant Tiara', icon: 'crown' },
  { name: 'The Moth-Eaten Crown', icon: 'crown' },
];
