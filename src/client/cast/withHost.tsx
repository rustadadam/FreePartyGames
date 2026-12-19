// Puts the Prince into a game without touching its views: the game's Player and Screen are
// wrapped so its host hook (cast.ts `useHost`) runs on every device, and the TV shows his
// pop-ups and title cards over the game (Cameo). Sounds play only on the room's audio device.
//
//   export default { Player: hostPlayer(Player, useHost), Screen: hostScreen(Screen, useHost), Rules };
import type { FunctionComponent } from 'preact';
import { useState } from 'preact/hooks';
import type { PlayerProps, ScreenProps } from '../gameModule';
import { Cameo, type CameoCue } from '../kit';
import { PRINCE_ART } from './prince';

/** A game's host hook: plays its moments for `view`, handing figures and title cards to `cameo`. */
export type HostHook<V> = (view: V, room: string, cameo?: (cue: CameoCue) => void) => void;

export function hostPlayer<V, A>(Body: FunctionComponent<PlayerProps<V, A>>, useHost: HostHook<V>) {
  return function Player(props: PlayerProps<V, A>) {
    useHost(props.view, props.lobby.code);
    return <Body {...props} />;
  };
}

export function hostScreen<V>(Body: FunctionComponent<ScreenProps<V>>, useHost: HostHook<V>) {
  return function Screen(props: ScreenProps<V>) {
    const [cameo, setCameo] = useState<CameoCue | null>(null);
    useHost(props.view, props.lobby.code, setCameo);
    return (
      <>
        <Body {...props} />
        <Cameo cue={cameo} preload={PRINCE_ART} />
      </>
    );
  };
}
