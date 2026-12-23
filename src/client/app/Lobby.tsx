// Lobby building blocks shared by the screen and phone views:
// the player wall, the game picker, the host bar, and the selected-game card.
import { Fragment, type ComponentChildren, type JSX } from 'preact';
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { ChevronDown, Gamepad2 } from 'lucide-preact';
import type { Lobby, LobbyPlayer, Manifest } from '../../shared/types';
import { planSeats, readyCount } from '../../shared/seating';
import { Avatar } from '../kit/Avatar';
import { u } from '../kit/units';
import type { RoomClient } from '../net/room';
import { HowToPlay } from './HowToPlay';
import { canEditSettings, GameSettingsEditor, settingsSummary } from './Settings';
import { useGameModule } from './useGameModule';

/** Avatar size for a wall of `n` players: shrinks in steps so 30 fit (screen: --u, phone: px). */
export function wallSize(n: number, kind: 'screen' | 'phone'): string {
  const steps = kind === 'screen' ? ([[5, 8.5], [6, 8], [8, 7], [22, 6.2]] as const) : ([[12, 48], [20, 42]] as const);
  const last = kind === 'screen' ? 5.4 : 38;
  const size = steps.find(([upTo]) => n <= upTo)?.[1] ?? last;
  return kind === 'screen' ? u(size) : `${size}px`;
}

/** Past this many players the wall tightens its gaps, and the TV lobby trades the Next-up rules for room. */
export const DENSE_WALL = 14;

/** "Make remote" applies: a TV room, and a human who is here and is not the remote already. */
export function canBeRemote(lobby: Lobby, p: LobbyPlayer): boolean {
  return lobby.mode === 'screen' && !p.isBot && p.connected && p.id !== lobby.remoteId;
}

export function PlayerWall({
  lobby,
  meId,
  canKick,
  onKick,
  onMakeRemote,
  size,
}: {
  lobby: Lobby;
  meId?: string;
  canKick: boolean;
  onKick(id: string): void;
  /** Host controls in a TV room: the picker also offers "Make remote". */
  onMakeRemote?(id: string): void;
  size: string;
}) {
  const [picked, setPicked] = useState<string | null>(null);
  const pickedPlayer = lobby.players.find((p) => p.id === picked);
  const remotable = !!onMakeRemote && !!pickedPlayer && canBeRemote(lobby, pickedPlayer);
  if (!lobby.players.length) return <p class="empty">No guests yet! Scan the code or open the link to take your seat.</p>;
  return (
    <div class={`wall${lobby.players.length > DENSE_WALL ? ' wall-dense' : ''}`} style={{ '--punch': size } as JSX.CSSProperties}>
      <ul class="wall-grid" aria-label="Players">
        {lobby.players.map((p) => (
          <li key={p.id}>
            {canKick && p.id !== meId ? (
              <button
                type="button"
                class={`wall-btn${picked === p.id ? ' is-picked' : ''}`}
                aria-pressed={picked === p.id}
                onClick={() => setPicked(picked === p.id ? null : p.id)}
              >
                <PlayerPunch p={p} size={size} me={p.id === meId} remote={p.id === lobby.remoteId} />
              </button>
            ) : (
              <PlayerPunch p={p} size={size} me={p.id === meId} remote={p.id === lobby.remoteId} />
            )}
          </li>
        ))}
      </ul>
      {canKick && pickedPlayer && (
        <div class="wall-action">
          <span>{pickedPlayer.name}</span>
          {remotable && (
            <button
              type="button"
              class="btn btn-s"
              onClick={() => {
                onMakeRemote(pickedPlayer.id);
                setPicked(null);
              }}
            >
              <Gamepad2 class="btn-icon" aria-hidden="true" strokeWidth={2.25} />
              Make remote
            </button>
          )}
          <button
            type="button"
            class="btn btn-danger btn-s"
            onClick={() => {
              onKick(pickedPlayer.id);
              setPicked(null);
            }}
          >
            Remove from room
          </button>
          <button type="button" class="btn btn-ghost btn-s" onClick={() => setPicked(null)}>
            Cancel
          </button>
        </div>
      )}
    </div>
  );
}

/**
 * The remote wears the host ring (it holds host controls) and a controller badge on its shoulder,
 * so the name under it keeps the whole width. Your own name is in the highlight color.
 */
function PlayerPunch({ p, size, me, remote }: { p: LobbyPlayer; size: string; me: boolean; remote: boolean }) {
  return (
    <span class={`punch${me ? ' is-me' : ''}${remote ? ' is-remote' : ''}`}>
      <Avatar name={p.name} color={p.color} size={size} host={p.isHost || remote} away={!p.connected} bot={p.isBot} pop />
      {remote && (
        <span class="punch-remote" aria-hidden="true">
          <Gamepad2 strokeWidth={2.5} />
        </span>
      )}
      <span class="punch-name">
        {p.name}
        {me && <span class="sr-only"> (you)</span>}
        {remote && <span class="sr-only"> (remote)</span>}
      </span>
    </span>
  );
}

/** The phone-remote marker: a small controller glyph. */
export function RemoteMark() {
  return <Gamepad2 class="remote-mark" aria-hidden="true" strokeWidth={2.5} />;
}

/** Why Start is disabled, or null when the game can start. */
export function startBlocker(lobby: Lobby): string | null {
  const g = lobby.games.find((m) => m.id === lobby.selectedGameId);
  if (!g) return 'Pick a game';
  // Only players here right now count: one whose phone dropped (inside the grace) can't make a game startable.
  const n = readyCount(lobby.players);
  if (n < g.minPlayers) return `Need ${g.minPlayers - n} more ${g.minPlayers - n === 1 ? 'guest' : 'guests'}`;
  if (g.screen === 'required' && !lobby.screenConnected) return 'This game needs the TV screen';
  return null;
}

/** "20 play, 6 watch" when the room holds more players than the selected game seats, else null. */
export function seatingNote(lobby: Lobby): string | null {
  const g = lobby.games.find((m) => m.id === lobby.selectedGameId);
  if (!g) return null;
  const { seated, watching } = planSeats(lobby.players, g.maxPlayers);
  return watching.length ? `${seated.length} play, ${watching.length} watch` : null;
}

function playersLabel(m: Manifest): string {
  return m.minPlayers === m.maxPlayers ? `${m.minPlayers} players` : `${m.minPlayers}–${m.maxPlayers} players`;
}

/** Whether "More games" is unfolded, remembered on this device for this room. */
function useMoreGames(code: string): [boolean, (open: boolean) => void] {
  const key = `fpg:more:${code}`;
  const [open, setOpen] = useState(() => {
    try {
      return sessionStorage.getItem(key) === '1';
    } catch {
      return false;
    }
  });
  const remember = (next: boolean) => {
    setOpen(next);
    try {
      sessionStorage.setItem(key, next ? '1' : '0');
    } catch {
      // Private mode: remembered until the list is next drawn.
    }
  };
  return [open, remember];
}

/**
 * Blank room left under the list when it folds, so a page scrolled down never shortens under the
 * thumb and jumps. `hold(px)` as the list folds; it gives the room back as the page scrolls up.
 */
function useHeldRoom(): [number, (px: number) => void] {
  const [room, setRoom] = useState(0);
  const held = room > 0;
  useLayoutEffect(() => {
    if (!held) return;
    const trim = () =>
      setRoom((r) => Math.max(0, Math.min(r, Math.ceil(window.scrollY + window.innerHeight - (document.documentElement.scrollHeight - r)))));
    trim();
    window.addEventListener('scroll', trim, { passive: true });
    return () => window.removeEventListener('scroll', trim);
  }, [held]);
  return [room, setRoom];
}

/**
 * The host's game list: the classics, then the rest behind "More games". Folded, a picked game
 * from the rest stays in view after the button. Tapping the picked game again clears it (in the
 * lobby). `open` is drawn right under the picked card (the phone's Next
 * up), so its details unfold where the tap was. `compact`: title-only chips (the TV, where full
 * cards do not fit beside a wall of players).
 */
export function GamePicker({ lobby, client, compact, open }: { lobby: Lobby; client: RoomClient; compact?: boolean; open?: ComponentChildren }) {
  const selRef = useRef<HTMLButtonElement>(null);
  const classics = lobby.games.filter((g) => g.classic);
  const rest = lobby.games.filter((g) => !g.classic);
  const shelved = classics.length > 0 && rest.length > 0;
  const [more, setMore] = useMoreGames(lobby.code);
  const [room, hold] = useHeldRoom();
  const restRef = useRef<HTMLDivElement>(null);
  const toggle = () => {
    // The TV's list fits its page: only a phone's scrolls.
    if (!compact) hold(more ? (restRef.current?.offsetHeight ?? 0) : 0);
    setMore(!more);
  };
  // Phone: keep the picked game in view above the docked Start (scroll-margin in shell.css), when
  // it is picked (here or on the TV) and when the phone turns. Only a width change counts as a
  // turn: the height also changes as the browser bar hides on scroll, and that must not jump.
  useEffect(() => {
    if (compact) return;
    const show = () => selRef.current?.scrollIntoView({ block: 'nearest' });
    show();
    let width = window.innerWidth;
    const onResize = () => {
      if (window.innerWidth === width) return;
      width = window.innerWidth;
      show();
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [lobby.selectedGameId, compact]);

  const list = (games: Manifest[], label: string, featured = false) => (
    <div class={`picker${compact ? ' picker-compact' : ''}${featured ? ' is-featured' : ''}`} role="radiogroup" aria-label={label}>
      {games.map((g) => {
        const on = g.id === lobby.selectedGameId;
        const card = (
          <button
            key={g.id}
            ref={on ? selRef : undefined}
            type="button"
            role="radio"
            aria-checked={on}
            data-game={g.id}
            class={`picker-card${on ? ' is-on' : ''}`}
            onClick={() => client.host({ type: 'selectGame', gameId: on && lobby.phase === 'lobby' ? null : g.id })}
          >
            <span class="picker-title">{g.title}</span>
            <span class="picker-tag">{g.tagline}</span>
            <span class="picker-meta">
              {playersLabel(g)} · {g.estMinutes} min{g.hidden ? ' · dev' : ''}
            </span>
          </button>
        );
        return on && open ? (
          <Fragment key={g.id}>
            {card}
            <div class="picker-open">{open}</div>
          </Fragment>
        ) : (
          card
        );
      })}
    </div>
  );

  if (!shelved) return list(lobby.games, 'Choose a game');
  const unfolded = more ? rest : rest.filter((g) => g.id === lobby.selectedGameId);
  return (
    <div class={`shelf${compact ? ' shelf-compact' : ''}${more ? ' is-open' : ''}`}>
      {list(classics, 'Choose a game', !!compact && !more)}
      <button type="button" class="shelf-more" aria-expanded={more} onClick={toggle}>
        {more ? 'Hide more games' : 'More games'}
        <ChevronDown class="howto-chevron" aria-hidden="true" strokeWidth={2.5} />
      </button>
      {unfolded.length > 0 && (
        <div class="shelf-rest" ref={restRef}>
          {list(unfolded, 'More games')}
        </div>
      )}
      {room > 0 && <div aria-hidden="true" style={{ height: `${room}px` }} />}
    </div>
  );
}

/**
 * Next up: the picked game, its players and time, its settings (editable when `client` is the
 * host's) and, when `rules` is set, How to play. The TV shows no rules (read from the couch, the
 * name and tagline are enough until the curtain).
 */
export function SelectedGame({ lobby, seating, rules, client }: { lobby: Lobby; seating?: boolean; rules?: boolean; client?: RoomClient }) {
  const g = lobby.games.find((m) => m.id === lobby.selectedGameId);
  // Without the rules, still fetch the game's chunk now, so Start doesn't wait on it.
  useGameModule(g?.id ?? null);
  if (!g) return null;
  return (
    <section class={`selected${rules ? '' : ' selected-tagline'}`} data-game={g.id} aria-label="Next game">
      <span class="eyebrow">Next up</span>
      <h2 class="selected-title">{g.title}</h2>
      <p class="selected-tag">{g.tagline}</p>
      <span class="selected-meta">
        {playersLabel(g)} · {rules ? 'about ' : ''}
        {g.estMinutes} min
      </span>
      {canEditSettings(lobby, client) ? (
        <GameSettingsEditor lobby={lobby} client={client} />
      ) : (
        settingsSummary(lobby) && <span class="selected-settings">{settingsSummary(lobby)}</span>
      )}
      {seating && seatingNote(lobby) && <span class="selected-seating">{seatingNote(lobby)}</span>}
      {rules && <HowToPlay id={g.id} />}
    </section>
  );
}

export function AddBots({ client }: { client: RoomClient }) {
  return (
    <div class="bots">
      <span class="eyebrow">Dev</span>
      {[1, 3, 5].map((n) => (
        <button key={n} type="button" class="btn btn-s" onClick={() => client.host({ type: 'addBots', count: n })}>
          Add {n} bot{n > 1 ? 's' : ''}
        </button>
      ))}
    </div>
  );
}

export function StartButton({ lobby, client, label = 'Start game' }: { lobby: Lobby; client: RoomClient; label?: string }) {
  const blocker = startBlocker(lobby);
  const note = blocker ? null : seatingNote(lobby);
  return (
    <div class="start">
      {note && <p class="start-note">{note}</p>}
      <button type="button" class="btn btn-primary btn-block btn-start" data-must-see="" disabled={!!blocker} onClick={() => client.host({ type: 'start' })}>
        {blocker ?? label}
      </button>
    </div>
  );
}

/** Screen mode: the player whose phone is the remote (holds host controls beside the TV), or null. */
export function remotePlayer(lobby: Lobby): LobbyPlayer | null {
  return lobby.players.find((p) => p.id === lobby.remoteId) ?? null;
}

/** Who the phones wait on, for "waiting for X": the remote's name in a TV room that has one. */
export function hostName(lobby: Lobby): string {
  const remote = remotePlayer(lobby);
  if (remote) return remote.name;
  const h = lobby.host;
  if (!h) return 'the host';
  if (h.kind === 'screen') return 'the TV';
  return lobby.players.find((p) => p.id === h.id)?.name ?? 'the host';
}
