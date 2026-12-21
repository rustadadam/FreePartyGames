// Plain data types shared by server, client and games. No runtime code here.

export type Role = 'player' | 'screen';

/** Who is looking at a view. Games project their state per viewer. */
export type Viewer = { kind: 'player'; id: string } | { kind: 'screen' };

/** What a game knows about a player at setup. */
export interface PlayerInfo {
  id: string;
  name: string;
  color: string;
  isBot: boolean;
}

export interface LobbyPlayer extends PlayerInfo {
  isHost: boolean;
  connected: boolean;
  /** Left, or disconnected past the grace period. Absent counts as present. */
  away?: boolean;
  /** Away only because their phone went quiet, and not for long: still gets a seat (planSeats). */
  dropped?: boolean;
  /** Cumulative across games played in this room. */
  score: number;
}

export type ScreenMode = 'required' | 'optional' | 'none';

export interface Manifest {
  /** Lowercase slug, also the registry key. */
  id: string;
  title: string;
  tagline: string;
  minPlayers: number;
  maxPlayers: number;
  screen: ScreenMode;
  estMinutes: number;
  /** Hidden games (e.g. the dev template) are listed only in dev builds. */
  hidden?: boolean;
}

/**
 * One number the host can change in the lobby before a game starts (rounds, seconds per phase).
 * A game lists these as `settingsFields`; the shell renders them, so no game ships settings UI.
 */
export interface SettingField {
  /** Key in the game's settings object (and in `defaultSettings`). */
  key: string;
  label: string;
  /** One short line under the label. */
  hint?: string;
  min: number;
  max: number;
  step: number;
  /** Shown after the value, e.g. 's' for seconds. */
  unit?: string;
  /** Named choices indexed `0..options.length - 1` (renders as choice buttons instead of a stepper). */
  options?: string[];
}

/**
 * One list of the host's own content a game accepts, such as Second Witness prompts. A game lists these as
 * `packSlots`; the shell renders one editor for all of them, so no game ships pack UI.
 * An entry is a list of strings: a "lines" slot has one item per entry (itemsPerEntry 1..1), a "groups"
 * slot has a title and then its items (a Forgery category and its words).
 */
export interface PackSlot {
  /** Key in `CustomPack.slots` and in the `pack` that `setup` receives. */
  key: string;
  /** Short name of the list, as the editor labels it ("Prompts"). */
  label: string;
  /** One line under the label: what the game does with it. */
  hint?: string;
  minEntries: number;
  maxEntries: number;
  /** Items in one entry, the title included. */
  itemsPerEntry: { min: number; max: number };
  /** Longest item, in characters (at most MAX_PACK_ITEM_LENGTH). */
  maxItemLength: number;
  /** What the first items of an entry are called ("Category", "Word"); the last label covers the rest. */
  itemLabels?: string[];
}

/** A host's own content for one game. Lives on the host's device and in the link; the room keeps it only for its own life. */
export interface CustomPack {
  v: 1;
  gameId: string;
  name: string;
  slots: Record<string, string[][]>;
}

/** What a game's `setup` receives: the pack's entries per slot key. */
export type PackEntries = CustomPack['slots'];

/** The selected game's pack slots and which pack is in use, as the lobby shows them. Never the pack itself. */
export interface LobbyPack {
  gameId: string;
  slots: PackSlot[];
  /** The pack the next game will use, or null for the built-in content. */
  active: { name: string; counts: Record<string, number> } | null;
}

/** The selected game's settings, as the lobby shows them. */
export interface LobbySettings {
  gameId: string;
  fields: SettingField[];
  values: Record<string, number>;
}

/** Returned by GameDefinition.result() when the game is over. */
export interface GameResult {
  /** Points earned this game, per player id. Missing ids score 0. */
  scores: Record<string, number>;
  /** Optional one-line recap shown in the results screen. */
  summary?: string;
  /**
   * Players who can't take the crown whatever their score (Second Witness's soggy pie): they rank
   * after everyone else and never stand on the podium. `note` says why, beside their name.
   */
  barred?: { ids: string[]; note: string };
}

export interface LastResult extends GameResult {
  gameId: string;
  /** Player ids ordered by this game's score, best first. */
  ranking: string[];
}

export type RoomMode = 'screen' | 'hostPlayer';
/** `curtain`: the game is picked and about to begin; the stage curtain is closed while the host welcomes everyone. */
export type Phase = 'lobby' | 'curtain' | 'playing' | 'results';

/** The stage curtain before a game: which game, when it begins (server ms), and whether this room's first time with it. */
export interface Curtain {
  gameId: string;
  until: number;
  first: boolean;
}

export interface Lobby {
  code: string;
  /** Set by the first device to join: a screen makes 'screen', a player makes 'hostPlayer'. */
  mode: RoomMode | null;
  /** Who holds host controls right now. */
  host: Viewer | null;
  /**
   * Screen mode: the player whose phone is the remote. It holds host controls beside the TV
   * (`host`), so the TV keeps its own. Null in host-player mode, or when no human is left.
   */
  remoteId: string | null;
  players: LobbyPlayer[];
  hasScreen: boolean;
  screenConnected: boolean;
  phase: Phase;
  selectedGameId: string | null;
  /** Host-editable settings of the selected game, or null when it has none. */
  settings: LobbySettings | null;
  /** The selected game's custom-pack slots and active pack summary, or null when it takes none. */
  pack: LobbyPack | null;
  /** Game being played (or whose results are showing). */
  currentGameId: string | null;
  /** Set while `phase` is `curtain`. */
  curtain: Curtain | null;
  /** Player ids seated in the current game. Players who joined later wait for the next one. */
  inGame: string[];
  games: Manifest[];
  lastResult: LastResult | null;
  maxPlayers: number;
  /** Dev build: bots and hidden games are available. */
  dev: boolean;
}
