// A phone in the room: portrait, one-handed. Header stub, content, docked action.
import { useEffect, useLayoutEffect, useState } from 'preact/hooks';
import type { Lobby } from '../../shared/types';
import { Avatar } from '../kit/Avatar';
import { LookUp } from '../kit/LookUp';
import type { RoomClient } from '../net/room';
import { ConfirmButton } from './ConfirmButton';
import { GameStage, type StageSync } from './GameStage';
import { useHowToSheet } from './HowToPlay';
import { PauseButton, PausedPage } from './Pause';
import { AddBots, GamePicker, hostName, PlayerWall, SelectedGame, StartButton, wallSize } from './Lobby';
import { Results } from './Results';
import { Curtain, CurtainStart, useCurtainStart } from './Curtain';
import { RoomMenu } from './RoomMenu';
import { ShareButton, Ticket, TicketStub } from './Ticket';

// These one-column, text-and-card phone games are designed around a portrait layout.
const PORTRAIT_GAME_IDS = new Set(['alphabet-soup', 'wiki-what', 'second-witness']);

// CSS `orientation: landscape` only means the page is wider than tall, which a tall keyboard does
// to an upright Android phone. So the rotate hint also asks how the device itself is held.
const heldSideways = () => window.screen.orientation?.type.startsWith('landscape') ?? true;

function useHeldSideways(): boolean {
  const [sideways, setSideways] = useState(heldSideways);
  useEffect(() => {
    const orientation = window.screen.orientation;
    const update = () => setSideways(heldSideways());
    orientation?.addEventListener('change', update);
    return () => orientation?.removeEventListener('change', update);
  }, []);
  return sideways;
}

export function PlayerView({
  client,
  lobby,
  view,
  sync,
  meId,
}: {
  client: RoomClient;
  lobby: Lobby;
  view: unknown;
  sync: StageSync;
  meId: string;
}) {
  const isHost = client.isHost;
  // The phone remote in a TV room: host controls, but not the room's main device.
  const isRemote = lobby.remoteId === meId;
  const tvRoom = lobby.mode === 'screen';
  const me = lobby.players.find((p) => p.id === meId);
  const game = lobby.games.find((g) => g.id === (lobby.currentGameId ?? lobby.curtain?.gameId));
  const playing = lobby.phase === 'playing';
  const seated = lobby.inGame.includes(meId);
  const portraitGame = playing && PORTRAIT_GAME_IDS.has(game?.id ?? '');
  const sideways = useHeldSideways();
  // A new page starts at its top: the lobby's list may have been scrolled far down when Start was
  // tapped. A layout effect, so the picker's scroll to the picked game still comes after it.
  const page = `${lobby.phase}:${lobby.currentGameId ?? lobby.curtain?.gameId ?? ''}`;
  useLayoutEffect(() => window.scrollTo(0, 0), [page]);
  const paused = playing && lobby.pause.since !== null;
  // Seatless during a game: the page names it, where a long name always fits.
  const watching = playing && !seated && !paused;
  const curtainStart = useCurtainStart(client, lobby.curtain);
  // The lobby's Next up, the curtain page and the pause page show How to play themselves.
  // A seat in the game is what has a view of it: whoever only watches gets the three steps.
  const live = playing && seated && sync.viewGameId === game?.id ? view : null;
  const help = useHowToSheet(game, (playing && !paused) || lobby.phase === 'results', lobby.phase, live);

  useEffect(() => {
    if (!portraitGame || typeof window === 'undefined') return;
    const orientation = window.screen.orientation as (ScreenOrientation & {
      lock?: (orientation: string) => Promise<void>;
      unlock?: () => void;
    }) | undefined;
    const lock = orientation?.lock?.bind(orientation);
    if (!orientation || !lock) return;

    let active = true;
    let attempts = 0;
    let inFlight = false;
    let userActivated = false;
    let locked = false;
    const requestLock = () => {
      if (!active || locked || inFlight || attempts >= 2) return;
      attempts++;
      inFlight = true;
      try {
        void lock('portrait')
          .then(() => {
            if (!active) {
              orientation.unlock?.();
              return;
            }
            locked = true;
          })
          .catch(() => {
            // Browsers that only allow locking in fullscreen/PWA mode fall back to the rotate hint.
          })
          .finally(() => {
            inFlight = false;
            if (userActivated && !locked && attempts < 2) requestLock();
          });
      } catch {
        // Older browsers may expose the API but reject the request synchronously.
        inFlight = false;
      }
    };
    const requestAfterGesture = () => {
      userActivated = true;
      requestLock();
      window.removeEventListener('pointerdown', requestAfterGesture);
      window.removeEventListener('keydown', requestAfterGesture);
    };
    requestLock();
    window.addEventListener('pointerdown', requestAfterGesture);
    window.addEventListener('keydown', requestAfterGesture);
    return () => {
      active = false;
      window.removeEventListener('pointerdown', requestAfterGesture);
      window.removeEventListener('keydown', requestAfterGesture);
      try {
        orientation.unlock?.();
      } catch {
        // Ignore unsupported unlock calls during navigation.
      }
    };
  }, [portraitGame]);

  return (
    <div class={`view-phone phase-${lobby.phase}${portraitGame ? ' is-portrait-game' : ''}`}>
      {portraitGame && sideways && <div class="portrait-overlay" role="status">Turn your phone upright to play {game?.title ?? 'this game'}.</div>}
      <header class="phone-head">
        <TicketStub code={lobby.code} />
        <span class="phone-head-title">
          <span>{lobby.phase === 'lobby' ? 'Lobby' : watching ? '' : (game?.title ?? '')}</span>
        </span>
        <RoomMenu
          client={client}
          lobby={lobby}
          placement="phone"
          tools={
            <>
              {help.button}
              {isHost && playing && !paused && <PauseButton client={client} />}
            </>
          }
          head={
            <p class="menu-who">
              {me && <Avatar name={me.name} color={me.color} size="36px" host={me.isHost} />}
              <span>
                {me?.name ?? 'You'} in room <strong>{lobby.code}</strong>
                {isRemote ? <span class="badge">Remote</span> : isHost && <span class="badge">Host</span>}
              </span>
            </p>
          }
        >
          {(close) => (
            <>
              {isHost && (playing || lobby.curtain) && (
                <>
                  {playing && !paused && (
                    <button type="button" class="btn btn-block" onClick={() => (client.host({ type: 'skip' }), close())}>
                      Skip ahead
                    </button>
                  )}
                  <ConfirmButton
                    class="btn-block"
                    label="End game for everyone"
                    confirm="Tap again to end the game"
                    onConfirm={() => (client.host({ type: 'returnToLobby' }), close())}
                  />
                </>
              )}
              <ShareButton code={lobby.code} class="btn-block" />
              <ConfirmButton class="btn-block btn-ghost" label="Leave room" confirm="Tap again to leave" onConfirm={() => client.leave()} />
            </>
          )}
        </RoomMenu>
      </header>
      {help.sheet}

      <main class="phone-body">
        {lobby.phase === 'lobby' && (
          <div class="phone-lobby">
            {/* Who's here. In landscape this column sits left, beside the game list. */}
            <div class="phone-lobby-side">
            <section class="phone-welcome">
              <span class="eyebrow">You’re on the list</span>
              <h1 class="phone-hello">{me ? `Welcome, ${me.name}!` : 'Welcome!'}</h1>
            </section>
            {!lobby.screenConnected && (
              <section class="phone-share">
                <Ticket code={lobby.code} layout="horizontal" maxPlayers={lobby.maxPlayers} class="phone-ticket" />
                <ShareButton code={lobby.code} class="btn-block" />
              </section>
            )}
            <section aria-labelledby="phone-who">
              <h2 id="phone-who" class="section-h">
                Guests <span class="count">{lobby.players.length}</span>
              </h2>
              <PlayerWall
                lobby={lobby}
                meId={meId}
                canKick={isHost}
                onKick={(id) => client.host({ type: 'kick', playerId: id })}
                onMakeRemote={tvRoom ? (id) => client.host({ type: 'setRemote', playerId: id }) : undefined}
                size={wallSize(lobby.players.length, 'phone')}
              />
            </section>
            </div>
            <div class="phone-lobby-main">
            {isHost ? (
              <section aria-labelledby="phone-pick">
                <h2 id="phone-pick" class="section-h">
                  Choose a game
                </h2>
                {/* The same Next up every guest sees, opened under the picked game, settings inside. */}
                <GamePicker lobby={lobby} client={client} open={<SelectedGame lobby={lobby} rules client={client} />} />
                {lobby.dev && <AddBots client={client} />}
              </section>
            ) : lobby.selectedGameId ? (
              <SelectedGame lobby={lobby} seating rules />
            ) : (
              <p class="waiting">Waiting for {hostName(lobby)} to choose our next game.</p>
            )}
            </div>
          </div>
        )}

        {playing &&
          (seated ? (
            <GameStage lobby={lobby} view={view} sync={sync} client={client} kind="player" />
          ) : (
            // Watching this one: look up, you're in the next.
            <LookUp lobby={lobby} eyebrow={game?.title} words="You're up next" />
          ))}

        {lobby.curtain && <Curtain client={client} lobby={lobby} curtain={lobby.curtain} kind="phone" />}

        {lobby.phase === 'results' && (
          <>
            <Results lobby={lobby} meId={meId} kind="phone" />
            {isHost && <SelectedGame lobby={lobby} client={client} />}
          </>
        )}
      </main>

      {paused && game && <PausedPage client={client} gameId={game.id} />}

      {isHost && curtainStart && (
        <div class="dock">
          <CurtainStart onStart={curtainStart} class=" btn-block" />
        </div>
      )}

      {(lobby.phase === 'lobby' || lobby.phase === 'results') && (
        <div class="dock">
          {isHost ? (
            lobby.phase === 'lobby' ? (
              <StartButton lobby={lobby} client={client} />
            ) : (
              <div class="dock-row">
                <button type="button" class="btn" onClick={() => client.host({ type: 'returnToLobby' })}>
                  Lobby
                </button>
                <button type="button" class="btn btn-primary" data-must-see="" onClick={() => client.host({ type: 'start' })}>
                  Play again
                </button>
              </div>
            )
          ) : (
            <p class="dock-wait">
              {lobby.phase === 'lobby' ? `Waiting for ${hostName(lobby)} to begin` : `Waiting for ${hostName(lobby)} to pick what's next`}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
