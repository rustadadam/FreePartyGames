// Everything inside a room: picks the screen or phone view, and owns the
// connection chrome (reconnect banner, error toast, wake lock, end states).
import { useEffect, useState } from 'preact/hooks';
import { useRoomAudio } from '../audio/room';
import { RoomContext, useRoomState } from '../net/context';
import type { EndReason, RoomClient, RoomState } from '../net/room';
import { PlayerView } from './PlayerView';
import { ScreenView } from './ScreenView';
import { useWakeLock } from './wakeLock';

const ENDED: Record<EndReason, { title: string; body: string }> = {
  kicked: {
    title: 'You’ve been excused',
    body: 'The host gently showed you out of this room. Join again with the code whenever you are invited back.',
  },
  replaced: {
    title: 'Your seat moved',
    body: 'Looks like you opened this seat in another tab or device. Close that one, or tap below to take your seat back here.',
  },
  left: { title: 'Until next time!', body: 'You’ve left the room, and your seat is open whenever you want to rejoin with the code.' },
  gone: {
    title: 'The ballroom has closed',
    body: 'Rooms close after a quiet couple of hours. Head home anytime to open a fresh one.',
  },
  full: { title: 'A full house!', body: 'A room seats up to 30 guests. Ask the host to make room, or open a ballroom of your own.' },
  screen_taken: { title: 'We already have a TV', body: 'Another screen is already hosting the big show here. Join on your phone as a guest instead!' },
};

export function Room({ client, onExit, onRejoin }: { client: RoomClient; onExit(): void; onRejoin(): void }) {
  const state = useRoomState(client);
  // Phones and the TV both stay awake: a laptop screen dimming mid-game is as bad as a phone locking.
  useWakeLock(state.status !== 'ended');
  // One device per room plays music and sound effects: the TV, or the host's phone when no TV
  // is connected. Every other phone stays silent; the room's sound comes from the main screen.
  // `isRoomHost`, not `isHost`: the phone remote holds host controls but is not the main device.
  const playsAudio =
    !state.ended &&
    // A TV whose socket died goes quiet once it notices (12 s), before the server hands the
    // sound to a phone (30 s grace), so two devices never play at once.
    ((state.you?.kind === 'screen' && state.status !== 'reconnecting') ||
      (state.you?.kind === 'player' && client.isRoomHost && !state.lobby?.screenConnected));
  useRoomAudio(state.lobby ?? null, playsAudio);
  // Dev only (the browser party simulator): mirror this connection into window.__fpg.
  useEffect(() => {
    if (!import.meta.env.DEV) return;
    let detach: (() => void) | null = null;
    let live = true;
    void import('../dev/simHooks').then((m) => {
      if (live) detach = m.attach(client);
    });
    return () => {
      live = false;
      detach?.();
    };
  }, [client]);

  if (state.ended) {
    const e = ENDED[state.ended];
    return (
      <main class="ended">
        <span class="ticket-mini">{client.code}</span>
        <h1 class="ended-title">{e.title}</h1>
        <p>{e.body}</p>
        <div class="ended-actions">
          {state.ended === 'replaced' && (
            <button type="button" class="btn btn-primary btn-block" onClick={onRejoin}>
              Use this device
            </button>
          )}
          <button type="button" class="btn btn-block" onClick={onExit}>
            Go to home page
          </button>
        </div>
      </main>
    );
  }

  const bannered = (state.status === 'reconnecting' || state.status === 'syncing') && !!state.lobby;
  const sync = { viewGameId: state.viewGameId, syncing: state.status === 'syncing' };
  return (
    <RoomContext.Provider value={client}>
      <ReconnectBanner state={state} />
      <Toast state={state} />
      <div class={bannered ? 'is-reconnecting' : undefined}>
        {!state.lobby || !state.you ? (
          <main class="arriving" aria-busy="true">
            <span class="ticket-mini">{client.code}</span>
            <p>{state.status === 'reconnecting' ? 'Finding our way back to the room…' : 'Stepping into the room…'}</p>
          </main>
        ) : state.you.kind === 'screen' ? (
          <ScreenView client={client} lobby={state.lobby} view={state.view} sync={sync} />
        ) : (
          <PlayerView client={client} lobby={state.lobby} view={state.view} sync={sync} meId={state.you.id} />
        )}
      </div>
    </RoomContext.Provider>
  );
}

function ReconnectBanner({ state }: { state: RoomState }) {
  // Only after a first successful join: the "arriving" screen covers the first connect.
  if (!state.lobby) return null;
  if (state.status === 'syncing')
    return (
      <div class="banner" role="status">
        <span class="banner-dot" aria-hidden="true" />
        <span>Catching up…</span>
      </div>
    );
  if (state.status !== 'reconnecting') return null;
  return (
    <div class="banner" role="status">
      <span class="banner-dot" aria-hidden="true" />
      <span>
        Reconnecting{state.attempt > 2 ? ` (try ${state.attempt})` : ''}… your seat is saved.
        {state.pendingActions > 0 && ` Sending ${state.pendingActions} pending ${state.pendingActions === 1 ? 'action' : 'actions'} when reconnected.`}
      </span>
    </div>
  );
}

function Toast({ state }: { state: RoomState }) {
  const [shown, setShown] = useState<RoomState['notice']>(null);
  useEffect(() => {
    if (!state.notice) return;
    setShown(state.notice);
    const t = setTimeout(() => setShown(null), 3500);
    return () => clearTimeout(t);
  }, [state.notice?.at]);
  if (!shown) return null;
  return (
    <div class="toast" role="alert">
      {shown.message}
    </div>
  );
}
