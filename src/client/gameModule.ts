// What a game's ui.tsx default-exports. Loaded lazily through src/games/registry.client.ts.
import type { FunctionComponent } from 'preact';
import type { Lobby } from '../shared/types';
import type { CameoCue } from './kit/Cameo';
import type { HowSteps } from './kit/HowSteps';

/** Asset id -> data, filled as `assets` messages arrive. */
export type AssetMap = Record<string, unknown>;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export interface PlayerProps<V = any, A = unknown> {
  view: V;
  send(action: A): void;
  /** This player's id. */
  me: string;
  assets: AssetMap;
  /** Names, colors and scores for the ids that views reference. */
  lobby: Lobby;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export interface ScreenProps<V = any> {
  view: V;
  assets: AssetMap;
  lobby: Lobby;
}

export interface ClientGameModule {
  Player: FunctionComponent<PlayerProps>;
  Screen: FunctionComponent<ScreenProps>;
  Rules: FunctionComponent;
  /** The game in three steps, shown with the kit's HowStepsList. `Rules` is the full text behind them. */
  steps: HowSteps;
  /**
   * The host's opening, played over the closed curtain before the game begins (app/Curtain.tsx):
   * the full `welcome` the room's first time with the game, a short `back` after. Returns the
   * figure to show on the TV. The game's cast.ts `moment` (defineMoments with HOST_MOMENTS).
   */
  welcome?: (name: 'welcome' | 'back', p?: { sure?: boolean }) => CameoCue | null;
}
