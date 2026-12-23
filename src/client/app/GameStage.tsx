// Mounts the current game's Player or Screen component (lazy chunk) inside its
// data-game sub-palette, with loading and crash states.
import { Component, type ComponentChildren } from 'preact';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import type { Lobby } from '../../shared/types';
import { useAssets } from '../kit/hooks';
import type { RoomClient } from '../net/room';
import { telemetry } from '../net/telemetry';
import { useGameModule } from './useGameModule';

/** How long the game stays inert after a resume, so a second tap on Resume never lands in it. */
const RESUME_GUARD_MS = 300;

/** Which game the held view belongs to, and whether a fresh one is still on its way. */
export interface StageSync {
  viewGameId: string | null;
  /** Reconnected, waiting for the room's current view: controls stay visible but inert. */
  syncing: boolean;
}

class Boundary extends Component<{ children: ComponentChildren; resetKey: unknown }, { failed: boolean }> {
  override state = { failed: false };
  override componentDidCatch(err: unknown) {
    console.error('game UI crashed', err);
    telemetry.snag();
    this.setState({ failed: true });
  }
  override componentDidUpdate(prev: { resetKey: unknown }) {
    if (prev.resetKey !== this.props.resetKey && this.state.failed) this.setState({ failed: false });
  }
  override render() {
    if (this.state.failed)
      return (
        <div class="stage-msg">
          <p>Well, that was unexpected—this screen tripped over its own cape! It will right itself on the next update.</p>
        </div>
      );
    return this.props.children;
  }
}

export function GameStage({
  lobby,
  view,
  sync,
  client,
  kind,
}: {
  lobby: Lobby;
  view: unknown;
  sync: StageSync;
  client: RoomClient;
  kind: 'player' | 'screen';
}) {
  const id = lobby.currentGameId;
  const { mod, error, retry } = useGameModule(id);
  const assets = useAssets();
  const send = useCallback((a: unknown) => client.action(a), [client]);
  const me = client.state.you?.kind === 'player' ? client.state.you.id : '';
  const paused = lobby.pause.since !== null;
  const stage = useRef<HTMLDivElement>(null);
  // True from a pause until RESUME_GUARD_MS past the resume.
  const [guarded, setGuarded] = useState(false);
  useEffect(() => {
    if (paused) return setGuarded(true);
    const id = setTimeout(() => setGuarded(false), RESUME_GUARD_MS);
    return () => clearTimeout(id);
  }, [paused]);

  // A pause closes the keyboard: the game under it is inert and must not keep the focus.
  useLayoutEffect(() => {
    const focused = document.activeElement;
    if (paused && focused instanceof HTMLElement && stage.current?.contains(focused)) focused.blur();
  }, [paused]);

  let body: ComponentChildren;
  if (error)
    body = (
      <div class="stage-msg">
        <p>Couldn’t quite reach this game. Check your connection and let’s try again.</p>
        <button type="button" class="btn" onClick={retry}>
          Try again
        </button>
      </div>
    );
  // A view from another game (the lobby switched first, or the reverse) is never handed to this game.
  else if (!mod || view == null || sync.viewGameId !== id)
    body = (
      <div class="stage-msg" aria-busy="true">
        <span class="loader" aria-hidden="true" />
        <span class="sr-only">Loading game</span>
      </div>
    );
  else
    body = (
      <Boundary resetKey={view}>
        {kind === 'screen' ? (
          <mod.Screen view={view} assets={assets} lobby={lobby} />
        ) : (
          <mod.Player view={view} send={send} me={me} assets={assets} lobby={lobby} />
        )}
      </Boundary>
    );
  return (
    <div
      ref={stage}
      class={`stage stage-${kind}${sync.syncing ? ' is-syncing' : ''}${paused ? ' is-paused' : ''}`}
      data-game={id ?? undefined}
      inert={sync.syncing || paused || guarded}
    >
      {body}
    </div>
  );
}
