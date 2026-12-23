// Lobby preview: the real TV and phone lobby with fake guests and a stub client, plus mockups of
// other game-menu layouts. Dev only, not built. Open /dev/lobby.html under `npm run dev`.
// Params: view (screen|phone), n (guests, default 6), game (picked id, default forgery),
// more (1 = More games open), opt (current|playbill|acts|carousel|landscape|groups|twocol|envelope|tilted|straight).
import { render, type ComponentChildren } from 'preact';
import { useState } from 'preact/hooks';
import '../src/client/fonts';
import '../src/client/styles/tokens.css';
import '../src/client/styles/base.css';
import '../src/client/kit/kit.css';
import '../src/client/styles/shell.css';
import './lobby.css';
import { ScreenView } from '../src/client/app/ScreenView';
import { PlayerView } from '../src/client/app/PlayerView';
import { DENSE_WALL, PlayerWall, SelectedGame, StartButton, wallSize } from '../src/client/app/Lobby';
import { RoomMenu } from '../src/client/app/RoomMenu';
import { Ticket } from '../src/client/app/Ticket';
import { readyCount } from '../src/shared/seating';
import { serverGames } from '../src/games/registry.server';
import type { RoomClient } from '../src/client/net/room';
import type { Lobby, Manifest } from '../src/shared/types';

const q = new URLSearchParams(location.search);
const view = q.get('view') === 'phone' ? 'phone' : 'screen';
const opt = q.get('opt') ?? 'current';
const n = Number(q.get('n') ?? 6);
const NAMES = ['Maya', 'Theo', 'Jun', 'Priya', 'Bartholomew', 'Sol', 'Ines', 'Kofi', 'Lena', 'Omar', 'Zed', 'Ada', 'Noor', 'Gus', 'Wren', 'Tobias'];
const COLORS = ['#ff5d5d', '#ffb13b', '#2ec4b6', '#7a6bff', '#6fe3a1', '#ffffff', '#ffe14d', '#9aa5b1', '#ff8fd1', '#4da3ff'];
const players = Array.from({ length: n }, (_, i) => ({
  id: `p${i}`,
  name: NAMES[i % NAMES.length],
  color: COLORS[i % COLORS.length],
  isBot: false,
  isHost: view === 'phone' && i === 0,
  connected: true,
  score: 0,
}));
if (q.get('more') === '1') sessionStorage.setItem('fpg:more:ABCD', '1');

const initial: Lobby = {
  code: 'ABCD',
  mode: view === 'phone' ? 'hostPlayer' : 'screen',
  host: view === 'phone' ? { kind: 'player', id: 'p0' } : { kind: 'screen' },
  remoteId: null,
  players,
  hasScreen: view === 'screen',
  screenConnected: view === 'screen',
  phase: 'lobby',
  selectedGameId: q.get('game') ?? 'forgery',
  settings: null,
  pack: null,
  currentGameId: null,
  curtain: null,
  pause: { since: null, total: 0 },
  inGame: [],
  games: Object.values(serverGames)
    .map((g) => g.manifest)
    .filter((m) => !m.hidden),
  lastResult: null,
  maxPlayers: 20,
  dev: false,
};

/** Mockup packs ("acts" on the playbill). Placeholder groupings, for the layout only. */
const ACTS: { name: string; ids: string[] }[] = [
  { name: 'The Gallery', ids: ['comic-strip-club', 'forgery', 'cracked-cookbook', 'conspiracy-board'] },
  { name: 'The Library', ids: ['second-witness', 'wiki-what', 'alphabet-soup', 'library-liars'] },
  { name: 'The Court', ids: ['put-it-back', 'royal-decree', 'red-handed', 'court-of-curses'] },
];

/** The programme's order: fewest players first, then by name. */
const byPlayers = (a: Manifest, b: Manifest) => a.minPlayers - b.minPlayers || a.title.localeCompare(b.title);

const seats = (g: Manifest) => (g.minPlayers === g.maxPlayers ? `${g.minPlayers}` : `${g.minPlayers}–${g.maxPlayers}`);

/** One printed entry on the programme: title, players and time, dimmed when the room can't seat it yet. */
function Entry({ g, lobby, pick, tag }: { g: Manifest; lobby: Lobby; pick: (id: string) => void; tag?: boolean }) {
  const on = g.id === lobby.selectedGameId;
  const short = g.minPlayers - readyCount(lobby.players);
  return (
    <button
      type="button"
      role="radio"
      aria-checked={on}
      data-game={g.id}
      class={`mk-entry${on ? ' is-on' : ''}${short > 0 ? ' is-short' : ''}`}
      ref={(el) => {
        if (on && opt === 'carousel') el?.scrollIntoView({ inline: 'center', block: 'nearest' });
      }}
      onClick={() => pick(g.id)}
    >
      <span class="mk-title">{g.title}</span>
      {tag && <span class="mk-tag">{g.tagline}</span>}
      <span class="mk-meta">
        {short > 0 ? (
          `needs ${short} more`
        ) : (
          <>
            {seats(g)} <span class="mk-w">players</span> · {g.estMinutes} min
          </>
        )}
      </span>
    </button>
  );
}

/** The game menu in one of the mockup layouts. `open` goes under the picked entry's row (phone). */
function Menu({ lobby, pick, cols = 1, open }: { lobby: Lobby; pick: (id: string) => void; cols?: number; open?: ComponentChildren }) {
  const byId = (id: string) => lobby.games.find((g) => g.id === id)!;
  const [act, setAct] = useState(() => Math.max(0, ACTS.findIndex((a) => a.ids.includes(lobby.selectedGameId ?? ''))));
  const tag = ['acts', 'carousel'].includes(opt);
  const list = (games: Manifest[]) => {
    const at = games.findIndex((g) => g.id === lobby.selectedGameId);
    const rowEnd = at < 0 ? -1 : Math.min(games.length - 1, at - (at % cols) + cols - 1);
    return games.flatMap((g, i) => [
      <Entry key={g.id} g={g} lobby={lobby} pick={pick} tag={tag} />,
      i === rowEnd && open ? (
        <div key="open" class="picker-open">
          {open}
        </div>
      ) : null,
    ]);
  };
  if (opt === 'acts') {
    return (
      <div class="mk-acts">
        <div class="mk-tabs" role="tablist">
          {ACTS.map((a, i) => (
            <button key={a.name} type="button" role="tab" aria-selected={i === act} class={`mk-tab${i === act ? ' is-on' : ''}`} onClick={() => setAct(i)}>
              <span class="mk-tab-n">Act {['I', 'II', 'III'][i]}</span>
              <span class="mk-tab-name">{a.name}</span>
            </button>
          ))}
        </div>
        <div class="mk-grid mk-grid-acts">{list(ACTS[act].ids.map(byId))}</div>
      </div>
    );
  }
  const games = [...lobby.games].sort(byPlayers);
  if (opt === 'groups') {
    const mins = [...new Set(games.map((g) => g.minPlayers))];
    return (
      <div class="mk-groups">
        {mins.map((m) => (
          <div key={m} class="mk-group">
            <span class="mk-group-h">{m}+ players</span>
            <div class="mk-grid">{list(games.filter((g) => g.minPlayers === m))}</div>
          </div>
        ))}
      </div>
    );
  }
  const grid = { envelope: 'landscape', tilted: 'playbill', straight: 'playbill' }[opt] ?? opt;
  return <div class={`mk-grid mk-grid-${grid}`}>{list(opt === 'carousel' ? lobby.games : games)}</div>;
}

function TvMock({ lobby, client, pick }: { lobby: Lobby; client: RoomClient; pick: (id: string) => void }) {
  return (
    <main class={`view-screen screen-lobby mk-tv mk-${opt}${opt === 'straight' ? ' mk-playbill' : ''}${['landscape', 'groups', 'envelope'].includes(opt) ? ' mk-wide-letter' : ''}${lobby.players.length > DENSE_WALL ? ' is-crowded' : ''}`}>
      <div class="screen-lobby-ticket">
        <Ticket code={lobby.code} maxPlayers={lobby.maxPlayers} copyLink />
      </div>
      <div class="screen-lobby-side">
        <section class="screen-who">
          <h2 class="screen-h">
            Guests here{' '}
            <span class="count">
              {lobby.players.length}/{lobby.maxPlayers}
            </span>
          </h2>
          <PlayerWall lobby={lobby} canKick onKick={() => {}} size={wallSize(lobby.players.length, 'screen')} />
        </section>
        <section class="screen-host">
          <h2 class="screen-h">Choose a game</h2>
          <Menu lobby={lobby} pick={pick} />
        </section>
        <div class="mk-next">
          <SelectedGame lobby={lobby} client={client} />
          <StartButton lobby={lobby} client={client} />
        </div>
      </div>
      <RoomMenu client={client} lobby={lobby} placement="tv-corner" />
    </main>
  );
}

function PhoneMock({ lobby, client, pick }: { lobby: Lobby; client: RoomClient; pick: (id: string) => void }) {
  return (
    <div class={`view-phone phase-lobby mk-phone mk-${opt}`}>
      <header class="phone-head">
        <span class="phone-head-title">
          <span>Lobby</span>
        </span>
      </header>
      <main class="phone-body">
        <div class="phone-lobby">
          <div class="phone-lobby-side">
            <section>
              <h2 class="section-h">
                Guests <span class="count">{lobby.players.length}</span>
              </h2>
              <PlayerWall lobby={lobby} meId="p0" canKick onKick={() => {}} size={wallSize(lobby.players.length, 'phone')} />
            </section>
          </div>
          <div class="phone-lobby-main">
            <section>
              <h2 class="section-h">Choose a game</h2>
              <Menu lobby={lobby} pick={pick} cols={opt === 'playbill' ? 2 : 1} open={<SelectedGame lobby={lobby} rules client={client} />} />
            </section>
          </div>
        </div>
      </main>
      <div class="dock">
        <StartButton lobby={lobby} client={client} />
      </div>
    </div>
  );
}

function Preview() {
  const [lobby, setLobby] = useState(initial);
  const pick = (id: string | null) => setLobby((l) => ({ ...l, selectedGameId: id }));
  const client = {
    isHost: true,
    host: (m: { type: string; gameId?: string | null }) => m.type === 'selectGame' && pick(m.gameId ?? null),
    reload: () => {},
    leave: () => {},
  } as unknown as RoomClient;
  const sync = { viewGameId: null, syncing: false };
  if (opt !== 'current') return view === 'phone' ? <PhoneMock lobby={lobby} client={client} pick={pick} /> : <TvMock lobby={lobby} client={client} pick={pick} />;
  return view === 'phone' ? <PlayerView client={client} lobby={lobby} view={null} sync={sync} meId="p0" /> : <ScreenView client={client} lobby={lobby} view={null} sync={sync} />;
}

render(<Preview />, document.getElementById('app')!);
