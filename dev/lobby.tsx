// Lobby preview: the real TV and phone lobby with fake guests and a stub client. Dev only, not in the
// production build. Open /dev/lobby.html under `npm run dev`. Params: view (screen|phone),
// n (guests, default 6), game (picked id, default forgery; `none` for no pick).
import { render } from 'preact';
import { useState } from 'preact/hooks';
import '../src/client/fonts';
import '../src/client/styles/tokens.css';
import '../src/client/styles/base.css';
import '../src/client/kit/kit.css';
import '../src/client/styles/shell.css';
import { ScreenView } from '../src/client/app/ScreenView';
import { PlayerView } from '../src/client/app/PlayerView';
import { serverGames } from '../src/games/registry.server';
import type { RoomClient } from '../src/client/net/room';
import type { Lobby, LobbySettings } from '../src/shared/types';

const q = new URLSearchParams(location.search);
const view = q.get('view') === 'phone' ? 'phone' : 'screen';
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

/** The picked game's settings as the room would send them, so Next up shows its editor. */
function settingsOf(gameId: string | null): LobbySettings | null {
  const def = gameId ? serverGames[gameId] : undefined;
  if (!def?.settingsFields?.length) return null;
  return { gameId: def.manifest.id, fields: def.settingsFields, values: { ...(def.defaultSettings as Record<string, number>) } };
}

const picked = q.get('game') === 'none' ? null : (q.get('game') ?? 'forgery');
const initial: Lobby = {
  code: 'ABCD',
  mode: view === 'phone' ? 'hostPlayer' : 'screen',
  host: view === 'phone' ? { kind: 'player', id: 'p0' } : { kind: 'screen' },
  remoteId: null,
  players,
  hasScreen: view === 'screen',
  screenConnected: view === 'screen',
  phase: 'lobby',
  selectedGameId: picked,
  settings: settingsOf(picked),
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

function Preview() {
  const [lobby, setLobby] = useState(initial);
  const client = {
    isHost: true,
    host: (m: { type: string; gameId?: string | null }) => {
      if (m.type === 'selectGame') setLobby((l) => ({ ...l, selectedGameId: m.gameId ?? null, settings: settingsOf(m.gameId ?? null) }));
    },
    reload: () => {},
    leave: () => {},
  } as unknown as RoomClient;
  const sync = { viewGameId: null, syncing: false };
  return view === 'phone' ? (
    <PlayerView client={client} lobby={lobby} view={null} sync={sync} meId="p0" />
  ) : (
    <ScreenView client={client} lobby={lobby} view={null} sync={sync} />
  );
}

render(<Preview />, document.getElementById('app')!);
