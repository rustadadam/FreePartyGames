// The shared TV / laptop display. Landscape, readable at 3 m (sizes in --u, see tokens.css).
import type { Lobby } from '../../shared/types';
import type { RoomClient } from '../net/room';
import { ConfirmButton } from './ConfirmButton';
import { GameStage, type StageSync } from './GameStage';
import { useHowToSheet } from './HowToPlay';
import { PauseButton, PauseCurtain } from './Pause';
import { AddBots, DENSE_WALL, GamePicker, PlayerWall, RemoteMark, remotePlayer, SelectedGame, StartButton, wallSize } from './Lobby';
import { Results } from './Results';
import { Curtain } from './Curtain';
import { RoomMenu } from './RoomMenu';
import { prettyUrl, Ticket } from './Ticket';

export function ScreenView({ client, lobby, view, sync }: { client: RoomClient; lobby: Lobby; view: unknown; sync: StageSync }) {
  const isHost = client.isHost;
  const kick = (id: string) => client.host({ type: 'kick', playerId: id });
  const makeRemote = (id: string) => client.host({ type: 'setRemote', playerId: id });
  const remote = remotePlayer(lobby);
  const paused = lobby.pause.since !== null;
  // In the lobby the info button explains the picked game; both curtains have the steps on them already.
  const gameId = lobby.phase === 'lobby' ? lobby.selectedGameId : lobby.currentGameId;
  const help = useHowToSheet(
    lobby.games.find((g) => g.id === gameId),
    lobby.phase !== 'curtain' && !paused,
    lobby.phase,
    lobby.phase === 'playing' && sync.viewGameId === gameId ? view : null,
  );

  if (lobby.phase === 'lobby') {
    return (
      <main class={`view-screen screen-lobby${lobby.players.length > DENSE_WALL ? ' is-crowded' : ''}`}>
        <div class="screen-lobby-ticket">
          <Ticket code={lobby.code} maxPlayers={lobby.maxPlayers} copyLink />
        </div>
        <div class="screen-lobby-side">
          <section class="screen-who" aria-labelledby="who-title">
            <h2 id="who-title" class="screen-h">
              Guests here{' '}
              <span class="count">
                {lobby.players.length}/{lobby.maxPlayers}
              </span>
            </h2>
            <PlayerWall lobby={lobby} canKick={isHost} onKick={kick} onMakeRemote={makeRemote} size={wallSize(lobby.players.length, 'screen')} />
          </section>
          {isHost ? (
            <section class="screen-host" aria-label="Host controls">
              <h2 class="screen-h">
                Choose a game
                {remote && (
                  <span class="screen-h-note">
                    <RemoteMark />
                    or from <strong>{remote.name}</strong>'s phone
                  </span>
                )}
              </h2>
              <GamePicker lobby={lobby} client={client} />
              {lobby.dev && <AddBots client={client} />}
            </section>
          ) : (
            <p class="screen-wait">Our host is choosing the next game from their phone.</p>
          )}
          {/* Next up and Start share one line under the playbill. */}
          <div class="screen-next">
            <SelectedGame lobby={lobby} seating={!isHost} client={client} />
            {isHost && <StartButton lobby={lobby} client={client} />}
          </div>
        </div>
        <RoomMenu client={client} lobby={lobby} placement="tv-corner" tools={help.button} />
        {help.sheet}
      </main>
    );
  }

  return (
    <main class="view-screen screen-play">
      <div class="screen-stage">
        {lobby.curtain ? (
          <Curtain client={client} lobby={lobby} curtain={lobby.curtain} kind="screen" />
        ) : lobby.phase === 'results' ? (
          <div class="screen-results">
            <Results lobby={lobby} kind="screen" />
          </div>
        ) : (
          <GameStage lobby={lobby} view={view} sync={sync} client={client} kind="screen" />
        )}
        {lobby.phase === 'playing' && lobby.currentGameId && <PauseCurtain client={client} gameId={lobby.currentGameId} paused={paused} />}
      </div>
      <footer class="rail">
        <span class="ticket-mini">{lobby.code}</span>
        <span class="rail-join">
          Join at <strong>{prettyUrl(lobby.code)}</strong>
        </span>
        {isHost && (
          <span class="rail-host">
            {lobby.phase === 'results' && (
              <>
                <button type="button" class="btn btn-s" onClick={() => client.host({ type: 'returnToLobby' })}>
                  Back to lobby
                </button>
                <button type="button" class="btn btn-s btn-primary" data-must-see="" onClick={() => client.host({ type: 'start' })}>
                  Play again
                </button>
              </>
            )}
          </span>
        )}
        <RoomMenu
          client={client}
          lobby={lobby}
          placement="tv-rail"
          tools={
            <>
              {help.button}
              {isHost && lobby.phase === 'playing' && !paused && <PauseButton client={client} />}
            </>
          }
        >
          {(close) =>
            isHost &&
            (lobby.phase === 'playing' || lobby.phase === 'curtain') && (
              <>
                {lobby.phase === 'playing' && !paused && (
                  <button type="button" class="btn btn-s btn-block" onClick={() => (client.host({ type: 'skip' }), close())}>
                    Skip ahead
                  </button>
                )}
                <ConfirmButton
                  class="btn-s btn-block btn-ghost"
                  label="End game"
                  confirm="Click again to end"
                  onConfirm={() => (client.host({ type: 'returnToLobby' }), close())}
                />
              </>
            )
          }
        </RoomMenu>
      </footer>
      {help.sheet}
    </main>
  );
}
