// Dev-only hooks for the browser party simulator (scripts/sim). Imported only inside
// `import.meta.env.DEV` branches, so none of this reaches the production bundle.
//
// window.__fpg  : what this page shows (connection, lobby phase, game, hashes of the lobby and the
//                 view) plus a few levers the sim pulls (host commands, autopilot on/off).
// ?autopilot=1  : a seated phone plays with its game's own bot.act(view), sent through the real
//                 RoomClient.action, like smoke's socket clients do.
// &hold=1       : the autopilot pauses itself whenever the view's phase (or its `sub` step) changes, before
//                 acting in the new one, so the simulator can capture every step however fast bots are.
//                 Whoever set it resumes with setAutopilot(true).
import { contentId } from '../../core/hash';
import { Rng } from '../../core/rng';
import type { HostCmd } from '../../shared/protocol';
import type { Lobby } from '../../shared/types';
import type { RoomClient } from '../net/room';

const AUTOPILOT_MS = 300;
const LOG_CAP = 400;

/** Read once at page load: the router may rewrite the URL before a room mounts. */
const autopilotFlag = new URLSearchParams(location.search).get('autopilot') === '1';
const holdFlag = new URLSearchParams(location.search).get('hold') === '1';

export interface FpgLogEntry {
  /** Lobby or view hash ('' for none). */
  hash: string;
  at: number;
}

export interface FpgHandle {
  attached: boolean;
  code: string | null;
  role: 'player' | 'screen' | null;
  meId: string | null;
  status: string;
  phase: string | null;
  gameId: string | null;
  /** The game view's own `phase` field, when it has one. */
  viewPhase: string | null;
  /** The game view's own `sub` step field (a phase's sub-steps, such as show / vote / tally), when it has one. */
  viewSub: string | null;
  lobbyHash: string;
  viewHash: string;
  lobbyLog: FpgLogEntry[];
  viewLog: FpgLogEntry[];
  /** Times the GameStage "hit a snag" boundary was seen in the DOM. */
  snags: number;
  autopilot: boolean;
  actions: number;
  /** Changes when anything above changes. */
  changedAt: number;
  host(cmd: HostCmd): void;
  skip(): void;
  /** The raw lobby and view this page holds. */
  read(): { lobby: Lobby | null; view: unknown };
  setAutopilot(on: boolean): void;
}

declare global {
  interface Window {
    __fpg?: FpgHandle;
  }
}

const hashOf = (v: unknown): string => (v == null ? '' : contentId(v));

function push(log: FpgLogEntry[], hash: string): void {
  if (log.length && log[log.length - 1].hash === hash) return;
  log.push({ hash, at: Date.now() });
  if (log.length > LOG_CAP) log.splice(0, log.length - LOG_CAP);
}

function handle(): FpgHandle {
  if (window.__fpg) return window.__fpg;
  const h: FpgHandle = {
    attached: false,
    code: null,
    role: null,
    meId: null,
    status: 'none',
    phase: null,
    gameId: null,
    viewPhase: null,
    viewSub: null,
    lobbyHash: '',
    viewHash: '',
    lobbyLog: [],
    viewLog: [],
    snags: 0,
    autopilot: autopilotFlag,
    actions: 0,
    changedAt: Date.now(),
    host: () => undefined,
    skip: () => undefined,
    read: () => ({ lobby: null, view: null }),
    setAutopilot: (on) => {
      h.autopilot = on;
    },
  };
  window.__fpg = h;
  watchSnags(h);
  return h;
}

function watchSnags(h: FpgHandle): void {
  let shown = false;
  const check = () => {
    const now = [...document.querySelectorAll('.stage-msg')].some((el) => el.textContent?.includes('hit a snag'));
    if (now && !shown) h.snags++;
    shown = now;
  };
  new MutationObserver(check).observe(document.documentElement, { childList: true, subtree: true });
}

// Create the handle at load so the sim can see the page before a room mounts.
handle();

let registry: Promise<typeof import('../../games/registry.server')> | null = null;
/** The games' bots, fetched once. */
const loadBots = () => (registry ??= import('../../games/registry.server'));

/** Mirrors a room connection into window.__fpg. Returns a detach function. */
export function attach(client: RoomClient): () => void {
  const h = handle();
  h.attached = true;
  h.code = client.code;
  h.role = client.role;
  h.host = (cmd) => client.host(cmd);
  h.skip = () => client.host({ type: 'skip' });
  h.read = () => ({ lobby: client.state.lobby, view: client.state.view });

  const sync = () => {
    const s = client.state;
    h.status = s.status;
    h.meId = s.you?.kind === 'player' ? s.you.id : null;
    h.phase = s.lobby?.phase ?? null;
    h.gameId = s.lobby?.currentGameId ?? null;
    const vp = s.view && typeof s.view === 'object' ? (s.view as { phase?: unknown }).phase : undefined;
    h.viewPhase = typeof vp === 'string' ? vp : null;
    const vs = s.view && typeof s.view === 'object' ? (s.view as { sub?: unknown }).sub : undefined;
    h.viewSub = typeof vs === 'string' ? vs : null;
    h.lobbyHash = hashOf(s.lobby);
    h.viewHash = hashOf(s.view);
    push(h.lobbyLog, h.lobbyHash);
    push(h.viewLog, h.viewHash);
    h.changedAt = Date.now();
  };
  sync();
  const unsub = client.subscribe(sync);

  let timer: ReturnType<typeof setInterval> | null = null;
  if (client.role === 'player') {
    const rng = new Rng((Math.random() * 2 ** 31) | 0);
    let busy = false;
    let lastStep: string | null = null;
    // Fetched now, while the phone is surely online: the drop-out check may cut it off before its first action.
    if (autopilotFlag) loadBots().catch(() => undefined); // a failure is reported when a bot acts
    timer = setInterval(() => {
      if (!h.autopilot || busy) return;
      const s = client.state;
      const me = s.you?.kind === 'player' ? s.you.id : null;
      const id = s.lobby?.currentGameId;
      if (s.status !== 'open' || !me || !id || s.lobby?.phase !== 'playing' || s.view == null || s.viewGameId !== id || !s.lobby.inGame.includes(me))
        return;
      if (holdFlag) {
        const step = `${h.viewPhase ?? ''}/${h.viewSub ?? ''}`;
        if (step !== lastStep) {
          lastStep = step;
          h.autopilot = false;
          return;
        }
      }
      busy = true;
      void loadBots()
        .then(({ serverGames }) => {
          const def = serverGames[id];
          const action = def?.bot.act(JSON.parse(JSON.stringify(s.view)), rng, me);
          if (action !== null && action !== undefined) {
            client.action(action);
            h.actions++;
          }
        })
        .catch((err: unknown) => console.error('autopilot: bot.act failed', err))
        .finally(() => {
          busy = false;
        });
    }, AUTOPILOT_MS);
  }

  return () => {
    unsub();
    if (timer) clearInterval(timer);
    h.attached = false;
  };
}
