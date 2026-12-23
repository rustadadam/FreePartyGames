// Pure room engine: lobby, seats, host, game lifecycle, timers, per-viewer views,
// asset store and bots. No Cloudflare or DOM imports. src/server/RoomDO.ts wraps it.
import {
  ClientMsgSchema,
  CURTAIN_OPEN_MS,
  MAX_MESSAGE_BYTES,
  MAX_NAME_LENGTH,
  type ErrorCode,
  type HostCmd,
  type ServerMsg,
} from '../shared/protocol';
import type { Curtain, CustomPack, LastResult, Lobby, LobbyPlayer, Phase, PlayerInfo, RoomMode, Viewer } from '../shared/types';
import { packCounts, packError } from '../shared/pack';
import { normalizeCode } from '../shared/roomCode';
import { planSeats, readyCount } from '../shared/seating';
import { clampSetting } from '../shared/settings';
import type { AnyGame, GameCtx, GameRegistry } from './game';
import { contentId } from './hash';
import { Rng } from './rng';

/** The room holds this many players. Each game keeps its own maxPlayers; players over a game's cap spectate it. */
export const MAX_PLAYERS = 30;
/** A disconnected player keeps everything; after this grace they count as gone (host passes, game told). */
export const LEAVE_GRACE_MS = 30_000;
/** A player who silently dropped this recently is still seated when the next game starts. */
export const RECENT_DROP_MS = 10 * 60_000;
export const BOT_TICK_MS = 600;
/** The soonest a game begins after Start: the host's full welcome the room's first time with a game
 * (the curtain then waits for Start again), a short welcome back after (docs/DESIGN.md, The curtain). */
export const CURTAIN_MS = 10_000;
export const CURTAIN_BACK_MS = 5_500;
/** A Start this long before it counts is still taken: the sender's clock may run a little fast. */
export const START_EARLY_MS = 1_000;
/** A Skip from a device waits this long, so phones can send what they were still typing. */
export const SKIP_GRACE_MS = 800;
const BOT_JITTER_MS = 600;
const MAX_TIMER_FIRES_PER_CALL = 1000;
/** Max serialized size of one outbound `assets` message (the platform caps a WebSocket message at 1 MiB). */
export const MAX_ASSETS_MSG_BYTES = 256 * 1024;

/**
 * One seat color per seat, in the order seats are filled (the first eight are the most distinct).
 * Every color reads on the night background (#1A1033) at 4.5:1 or better and keeps its initial
 * readable with Avatar's inkOn; no two are closer than 0.08 in OKLab (tests/engine.test.ts).
 */
export const PLAYER_COLORS = [
  '#ff4d4d', '#2ea3ff', '#ffe135', '#5cd647', '#d946ff', '#ff8c1a', '#00e5d4', '#f5f5f5',
  '#3c9669', '#ffa5ff', '#a578a5', '#ff00a5', '#b4b4a5', '#b4783c', '#a5ff00', '#9678ff',
  '#a5a500', '#f078b4', '#b4ffb4', '#b4d2ff', '#ffc396', '#3cb4b4', '#00b400', '#b4a5ff',
  '#b4d278', '#00ff96', '#ff69f0', '#5a87c3', '#78ffff', '#d25ac3',
];

export type ConnIdentity = Viewer;

export interface RoomDeps {
  code: string;
  games: GameRegistry;
  now(): number;
  /** Outbound sink. The adapter serializes and writes to the socket. */
  send(connId: string, msg: ServerMsg): void;
  /** Ask the adapter to close a socket (kicked / replaced / left). */
  close?(connId: string, reason: string): void;
  /** Dev build: allows bots and lists hidden games. */
  dev?: boolean;
  /** Seed for the room Rng (new rooms only; restored rooms keep their state). */
  seed?: number;
  /** Secret seat tokens. Defaults to crypto.getRandomValues. */
  makeToken?(): string;
  log?(level: 'info' | 'warn' | 'error', message: string, data?: unknown): void;
  /** Tests: rethrow errors from game code instead of containing them. */
  strict?: boolean;
  /** Lower the stage curtain before each game. Off by default so tests start games at once. */
  curtain?: boolean;
  /** Optional, non-blocking usage metrics. Never include player identities. */
  gameStarted?(gameId: string, playerCount: number, at: number): void;
  gameEnded?(gameId: string, playerCount: number, startedAt: number, endedAt: number): void;
}

interface Seat {
  id: string;
  token: string;
  name: string;
  color: string;
  isBot: boolean;
  score: number;
  /** Explicitly left, or disconnected past LEAVE_GRACE_MS. */
  away: boolean;
  /** When the grace period ran out on a silent disconnect. Unset for a player who left or was kicked. */
  droppedAt?: number;
}

interface GameRun {
  id: string;
  /** Persisted so a game duration survives a Durable Object restart. */
  startedAt?: number;
  /** Set only after setup succeeds, so failed starts do not count as played games. */
  analyticsStarted?: boolean;
  /** A setup that finishes immediately is recorded after the start event. */
  endedAt?: number;
  state: unknown;
  playerIds: string[];
  /** Players the game was told left (onPlayerLeave), so return is reported once. */
  left: string[];
}

export interface RoomSnapshot {
  v: 1;
  code: string;
  mode: RoomMode | null;
  hostId: string | null;
  /**
   * Screen mode: the player whose phone also holds host controls (the "remote"), so nobody has to
   * walk to the TV. The first human to join gets it; it passes on like hostId. Null otherwise.
   */
  remoteId: string | null;
  seats: Seat[];
  screen: { token: string; away: boolean } | null;
  phase: Phase;
  selectedGameId: string | null;
  /** The host's picks, per game id and setting key. Kept across games so each remembers its own. */
  settings: Record<string, Record<string, number>>;
  /** The host's custom pack per game id, kept for the life of the room (never on a server beyond it). */
  packs: Record<string, CustomPack>;
  game: GameRun | null;
  /** Set while phase is `curtain`: the game that begins when the `curtain` timer fires (none while it waits). */
  curtain?: Curtain | null;
  /** Games this room has started, so the curtain knows a first time from a replay. */
  played?: string[];
  /**
   * key -> due time. Keys: `g:<game key>`, `bot`, `curtain`, `leave:<playerId|screen>`. Insertion order
   * breaks ties. `g:` and `bot` are in game time (see gameNow), the rest in server time (see dueAt).
   */
  timers: Record<string, number>;
  /** When the host paused the current game (server ms), and the ms of its finished pauses. */
  pausedAt: number | null;
  pausedMs: number;
  /** `g:` key -> which arming it is (counted by armSeq), so a Skip can name the timer it meant. */
  armed: Record<string, number>;
  armSeq: number;
  /** Host-player mode: who made the room, and so takes host controls back on returning. Null once they leave. */
  ownerId: string | null;
  lastResult: LastResult | null;
  rng: number;
  gameRng: number;
  botRng: number;
  nextSeat: number;
  /** Recent acknowledged player actions, keyed by seat, so retries after reconnect are harmless. */
  recentActionIds?: Record<string, string[]>;
  version: number;
}

const ACTION_RECEIPTS_PER_PLAYER = 32;

function defaultToken(): string {
  const bytes = new Uint8Array(18);
  globalThis.crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

class GameCodeError extends Error {}

/** Timers that belong to the running game: they are kept in game time, freeze on pause and end with it. */
const isGameTimer = (key: string) => key.startsWith('g:') || key === 'bot';

export class Room {
  readonly code: string;
  private s: RoomSnapshot;
  private readonly conns = new Map<string, ConnIdentity>();
  private readonly lastView = new Map<string, string>();
  private lastLobbyJson = '';
  private readonly assets = new Map<string, unknown>();
  private newAssets: string[] = [];
  /** Bumped (in memory) whenever the broadcast lobby changes: seats, host, phase, scores. */
  private lobbyChanges = 0;
  private readonly rng: Rng;
  private readonly gameRng: Rng;
  private readonly botRng: Rng;
  private readonly ctx: GameCtx;

  constructor(
    private readonly deps: RoomDeps,
    snapshot?: RoomSnapshot,
  ) {
    this.code = deps.code;
    const seed = deps.seed ?? Math.floor(Math.random() * 2 ** 32);
    this.s = snapshot ?? {
      v: 1,
      code: deps.code,
      mode: null,
      hostId: null,
      remoteId: null,
      seats: [],
      screen: null,
      phase: 'lobby',
      selectedGameId: null,
      settings: {},
      packs: {},
      game: null,
      timers: {},
      pausedAt: null,
      pausedMs: 0,
      armed: {},
      armSeq: 0,
      ownerId: null,
      lastResult: null,
      rng: seed >>> 0,
      gameRng: 0,
      botRng: (seed ^ 0x9e3779b9) >>> 0,
      nextSeat: 1,
      recentActionIds: {},
      version: 0,
    };
    this.rng = new Rng(this.s.rng);
    this.gameRng = new Rng(this.s.gameRng);
    this.botRng = new Rng(this.s.botRng);
    this.ctx = this.makeCtx();
  }

  static restore(snapshot: RoomSnapshot, deps: RoomDeps, assets?: Iterable<[string, unknown]>): Room {
    const room = new Room(deps, structuredClone(snapshot));
    room.s.settings ??= {}; // snapshots from before game settings
    room.s.packs ??= {}; // snapshots from before custom packs
    room.s.recentActionIds ??= {};
    room.s.remoteId ??= null; // snapshots from before the phone remote
    room.s.pausedAt ??= null; // snapshots from before pause
    room.s.pausedMs ??= 0;
    room.s.armed ??= {};
    room.s.armSeq ??= 0;
    if (room.s.ownerId === undefined) room.s.ownerId = room.s.mode === 'hostPlayer' ? room.s.hostId : null;
    // Snapshots from before the curtain could wait: every curtain had its timer at `until`.
    if (room.s.curtain && room.s.curtain.opensAt === undefined) room.s.curtain.opensAt = room.s.curtain.until;
    for (const [id, data] of assets ?? []) room.assets.set(id, data);
    return room;
  }

  // ---------- adapter API ----------

  /** Bumped on every persisted change. The adapter persists when it differs from what it last saved. */
  get version(): number {
    return this.s.version;
  }

  snapshot(): RoomSnapshot {
    this.s.rng = this.rng.state;
    this.s.gameRng = this.gameRng.state;
    this.s.botRng = this.botRng.state;
    return structuredClone(this.s);
  }

  /** Counts lobby-level changes (seats, tokens, host, phase, scores). The adapter persists these at once. */
  get lobbyVersion(): number {
    return this.lobbyChanges;
  }

  /** Re-binds a socket after hibernation (identity came from the socket attachment). Sends nothing. */
  attach(connId: string, who: ConnIdentity): void {
    if (who.kind === 'player' && !this.seat(who.id)) return;
    if (who.kind === 'screen' && !this.s.screen) return;
    this.conns.set(connId, who);
  }

  /**
   * Call once after restore + attach. A seat the snapshot thinks is present but has no socket
   * (its socket died while the object was evicted, so no close event ever reached us) gets a
   * leave-grace timer, exactly as if it had just disconnected. Without this, the host never
   * passes and the game is never told, so it can wait on that player forever.
   */
  reconcileConnections(): void {
    const at = this.deps.now() + LEAVE_GRACE_MS;
    let changed = false;
    for (const seat of this.s.seats) {
      if (seat.isBot || seat.away || this.isConnected(seat.id) || `leave:${seat.id}` in this.s.timers) continue;
      this.setTimerAt(`leave:${seat.id}`, at);
      changed = true;
    }
    const screen = this.s.screen;
    if (screen && !screen.away && !this.isConnected('screen') && !('leave:screen' in this.s.timers)) {
      this.setTimerAt('leave:screen', at);
      changed = true;
    }
    if (changed) this.s.version++;
  }

  identity(connId: string): ConnIdentity | null {
    return this.conns.get(connId) ?? null;
  }

  /** Earliest timer due time, for the single DO alarm. Timers a pause holds don't count. */
  nextAlarmAt(): number | null {
    const key = this.earliestTimer(() => true);
    const at = key === null ? Infinity : this.dueAt(key);
    return at === Infinity ? null : at;
  }

  fireDueTimers(): void {
    for (let i = 0; i < MAX_TIMER_FIRES_PER_CALL; i++) {
      const key = this.earliestTimer(() => true);
      if (key === null || this.dueAt(key) > this.deps.now()) break;
      delete this.s.timers[key];
      this.fireTimer(key);
    }
    this.commit();
  }

  /** New assets since the last call, for the adapter to persist under their own keys. */
  drainNewAssets(): Array<[string, unknown]> {
    const out = this.newAssets.map((id): [string, unknown] => [id, this.assets.get(id)]);
    this.newAssets = [];
    return out;
  }

  putAsset(data: unknown): string {
    const id = contentId(data);
    if (!this.assets.has(id)) {
      this.assets.set(id, structuredClone(data));
      this.newAssets.push(id);
    }
    return id;
  }

  getAsset(id: string): unknown {
    return this.assets.get(id);
  }

  getLobby(): Lobby {
    const host = this.host();
    const inGame = this.s.game?.playerIds ?? [];
    const players: LobbyPlayer[] = this.s.seats.map((seat) => ({
      id: seat.id,
      name: seat.name,
      color: seat.color,
      isBot: seat.isBot,
      score: seat.score,
      connected: seat.isBot || this.isConnected(seat.id),
      isHost: host?.kind === 'player' && host.id === seat.id,
      away: seat.away,
      dropped: seat.away && seat.droppedAt !== undefined && this.deps.now() - seat.droppedAt < RECENT_DROP_MS,
    }));
    return {
      code: this.code,
      mode: this.s.mode,
      host,
      players,
      remoteId: this.s.mode === 'screen' ? this.s.remoteId : null,
      hasScreen: this.s.screen !== null,
      screenConnected: this.s.screen !== null && this.isConnected('screen'),
      phase: this.s.phase,
      selectedGameId: this.s.selectedGameId,
      settings: this.lobbySettings(),
      pack: this.lobbyPack(),
      currentGameId: this.s.game?.id ?? null,
      curtain: this.s.phase === 'curtain' ? (this.s.curtain ?? null) : null,
      pause: { since: this.s.pausedAt, total: this.s.pausedMs },
      inGame: [...inGame],
      games: this.listedGames().map((g) => ({ ...g.manifest })),
      lastResult: this.s.lastResult,
      maxPlayers: MAX_PLAYERS,
      dev: !!this.deps.dev,
    };
  }

  /** The selected game's settings fields with their current values, or null when it has none. */
  private lobbySettings(): Lobby['settings'] {
    const def = this.s.selectedGameId ? this.deps.games[this.s.selectedGameId] : undefined;
    if (!def?.settingsFields?.length) return null;
    return {
      gameId: def.manifest.id,
      fields: def.settingsFields.map((f) => ({ ...f })),
      values: this.settingsFor(def),
    };
  }

  /** The selected game's pack slots and a summary (name, counts) of the pack in use, or null when it takes none. */
  private lobbyPack(): Lobby['pack'] {
    const def = this.s.selectedGameId ? this.deps.games[this.s.selectedGameId] : undefined;
    if (!def?.packSlots?.length) return null;
    const pack = this.packFor(def);
    return {
      gameId: def.manifest.id,
      slots: def.packSlots.map((s) => ({ ...s, itemsPerEntry: { ...s.itemsPerEntry }, itemLabels: s.itemLabels && [...s.itemLabels] })),
      active: pack ? { name: pack.name, counts: packCounts(pack) } : null,
    };
  }

  /** The host's pack for this game if it still fits the game's slots, else null (built-in content). */
  private packFor(def: AnyGame): CustomPack | null {
    const pack = this.s.packs[def.manifest.id];
    return pack && def.packSlots && !packError(pack, def.packSlots) ? pack : null;
  }

  /** `defaultSettings` overlaid with the host's picks for this game, each re-clamped to its field. */
  private settingsFor(def: AnyGame): Record<string, number> {
    const out: Record<string, number> = structuredClone(def.defaultSettings);
    const picks = this.s.settings[def.manifest.id] ?? {};
    for (const f of def.settingsFields ?? []) if (f.key in picks) out[f.key] = clampSetting(f, picks[f.key]);
    return out;
  }

  /** Entry point for every inbound socket message. Never throws on bad input. */
  handleMessage(connId: string, raw: unknown): void {
    let data: unknown = raw;
    if (typeof raw === 'string') {
      if (raw.length > MAX_MESSAGE_BYTES) return this.error(connId, 'bad_message', 'Message too large');
      try {
        data = JSON.parse(raw);
      } catch {
        return this.error(connId, 'bad_message', 'Invalid JSON');
      }
    }
    const parsed = ClientMsgSchema.safeParse(data);
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      return this.error(connId, 'bad_message', `${issue?.path.join('.') || 'message'}: ${issue?.message ?? 'invalid'}`);
    }
    const msg = parsed.data;
    if (msg.type === 'ping') return this.deps.send(connId, { type: 'pong', c: msg.c, s: this.deps.now() });
    // Production answers hb at the edge (RoomDO auto-response); this keeps dev and tests the same.
    if (msg.type === 'hb') return this.deps.send(connId, { type: 'hbAck' });

    const who = this.conns.get(connId);
    if (msg.type === 'hello') {
      if (who) return this.error(connId, 'bad_message', 'Already joined');
      this.hello(connId, msg.code, msg.name, msg.role, msg.token);
      return this.commit();
    }
    if (!who) return this.error(connId, 'not_joined', 'Say hello first');

    switch (msg.type) {
      case 'assetReq':
        return this.sendAssets(connId, msg.ids);
      case 'action': {
        if (who.kind !== 'player') return this.error(connId, 'not_in_game', 'Screens cannot act');
        if (msg.id && this.hasActionReceipt(who.id, msg.id)) {
          this.deps.send(connId, { type: 'actionAck', id: msg.id });
          return;
        }
        if (msg.id) this.rememberAction(who.id, msg.id);
        const err = this.playerAction(who.id, msg.payload);
        if (err) this.error(connId, err.code, err.message);
        this.commit();
        if (msg.id) this.deps.send(connId, { type: 'actionAck', id: msg.id });
        return;
      }
      case 'host': {
        if (!this.isHost(who)) return this.error(connId, 'not_host', 'Only the host can do that');
        const err = this.runHostCommand(msg.cmd, who);
        if (err) this.error(connId, 'bad_command', err);
        return;
      }
      case 'leave':
        this.leave(who);
        return this.commit();
    }
  }

  /** Socket closed. The seat is kept; after LEAVE_GRACE_MS it counts as gone. */
  disconnect(connId: string): void {
    const who = this.conns.get(connId);
    if (!who) return;
    this.conns.delete(connId);
    this.lastView.delete(connId);
    const key = who.kind === 'screen' ? 'screen' : who.id;
    if (!this.isConnected(key)) this.setTimerAt(`leave:${key}`, this.deps.now() + LEAVE_GRACE_MS);
    this.commit();
  }

  /**
   * Runs a game action as `playerId` without a socket: the same phase, seat and actionSchema
   * checks as a real message. For trusted callers (testkit fuzzing). Returns an error or null.
   */
  runAction(playerId: string, payload: unknown): string | null {
    const err = this.playerAction(playerId, payload);
    this.commit();
    return err?.message ?? null;
  }

  /**
   * Runs a host command without an authorization check (handleMessage checks first).
   * Also used by trusted callers such as the testkit. Returns an error message or null.
   */
  runHostCommand(cmd: HostCmd, by?: ConnIdentity): string | null {
    const err = this.hostCommand(cmd, by);
    this.commit();
    return err;
  }

  // ---------- joining / leaving ----------

  private hello(connId: string, code: string, name: string, role: 'player' | 'screen', token?: string): void {
    if (normalizeCode(code) !== this.code) return this.error(connId, 'wrong_room', 'Wrong room code');
    const now = this.deps.now();
    if (role === 'screen') {
      const screen = this.s.screen;
      if (screen && token !== screen.token) {
        if (!screen.away) return this.error(connId, 'screen_taken', 'This room already has a screen');
        screen.token = this.newToken(); // the old screen is gone for good: take over
      }
      if (!this.s.screen) this.s.screen = { token: this.newToken(), away: false };
      this.s.mode ??= 'screen';
      this.s.screen.away = false;
      this.bind(connId, { kind: 'screen' }, this.s.screen.token, now);
      return;
    }

    let seat = token ? this.s.seats.find((p) => !p.isBot && p.token === token) : undefined;
    if (!seat) {
      if (this.s.seats.length >= MAX_PLAYERS) return this.error(connId, 'room_full', 'Room is full');
      seat = this.addSeat(name, false);
      if (this.s.mode === null) {
        this.s.mode = 'hostPlayer';
        this.s.ownerId = seat.id;
      }
    }
    // The one who made the room takes host controls back.
    if (this.s.mode === 'hostPlayer' && (this.s.hostId === null || seat.id === this.s.ownerId)) this.s.hostId = seat.id;
    if (this.s.mode === 'screen' && this.s.remoteId === null) this.s.remoteId = seat.id;
    this.bind(connId, { kind: 'player', id: seat.id }, seat.token, now);
    if (seat.away) {
      seat.away = false;
      delete seat.droppedAt;
      this.playerReturned(seat.id);
    }
  }

  private bind(connId: string, who: ConnIdentity, token: string, now: number): void {
    const key = who.kind === 'screen' ? 'screen' : who.id;
    // One live socket per seat: a newer socket replaces an older one.
    for (const [other, id] of this.conns) {
      if ((id.kind === 'screen' ? 'screen' : id.id) === key) this.drop(other, 'replaced', 'Opened somewhere else');
    }
    delete this.s.timers[`leave:${key}`];
    this.conns.set(connId, who);
    this.deps.send(connId, { type: 'welcome', you: who, token, serverNow: now });
    this.deps.send(connId, { type: 'room', lobby: this.getLobby() });
  }

  private addSeat(rawName: string, isBot: boolean): Seat {
    const used = new Set(this.s.seats.map((p) => p.color));
    const seat: Seat = {
      id: `p${this.s.nextSeat++}`,
      token: isBot ? '' : this.newToken(),
      name: this.uniqueName(rawName),
      color: PLAYER_COLORS.find((c) => !used.has(c)) ?? PLAYER_COLORS[this.s.seats.length % PLAYER_COLORS.length],
      isBot,
      score: 0,
      away: false,
    };
    this.s.seats.push(seat);
    return seat;
  }

  private uniqueName(name: string): string {
    const taken = new Set(this.s.seats.map((p) => p.name.toLowerCase()));
    if (!taken.has(name.toLowerCase())) return name;
    for (let n = 2; ; n++) {
      const suffix = ` ${n}`;
      const candidate = name.slice(0, MAX_NAME_LENGTH - suffix.length).trimEnd() + suffix;
      if (!taken.has(candidate.toLowerCase())) return candidate;
    }
  }

  private leave(who: ConnIdentity): void {
    if (who.kind === 'screen') {
      for (const [connId, id] of this.conns) if (id.kind === 'screen') this.drop(connId, 'kicked', 'You left');
      this.s.screen = null;
      delete this.s.timers['leave:screen'];
      return;
    }
    this.removePlayer(who.id, 'You left', 'kicked', this.s.phase === 'playing' && this.inGame(who.id));
  }

  /** Kick or leave. Mid-game leavers keep their seat (marked away) unless kicked. */
  private removePlayer(id: string, message: string, code: ErrorCode, keepSeat: boolean): void {
    for (const [connId, who] of this.conns) if (who.kind === 'player' && who.id === id) this.drop(connId, code, message);
    delete this.s.timers[`leave:${id}`];
    const seat = this.seat(id);
    if (!seat) return;
    seat.away = true;
    delete seat.droppedAt; // they chose to go: never seated as a sleeping phone
    if (this.s.ownerId === id) this.s.ownerId = null; // and the room is no longer theirs to take back
    this.playerGone(id); // before removal, so host passes to the next seat in order
    if (!keepSeat) {
      this.s.seats = this.s.seats.filter((p) => p !== seat);
      delete this.s.recentActionIds?.[id];
    }
  }

  private drop(connId: string, code: ErrorCode, message: string): void {
    this.error(connId, code, message);
    this.conns.delete(connId);
    this.lastView.delete(connId);
    this.deps.close?.(connId, code);
  }

  /** Seat is gone for now (grace expired, left or kicked): tell the game (unless `tell` is false), move host. */
  private playerGone(id: string, tell = true): void {
    const game = this.s.game;
    if (tell && game && this.s.phase === 'playing' && game.playerIds.includes(id) && !game.left.includes(id)) {
      game.left.push(id);
      this.callGame((def) => def.onPlayerLeave?.(game.state, this.ctx, id));
    }
    if (this.s.hostId === id) this.s.hostId = this.nextHost(id);
    if (this.s.remoteId === id) this.s.remoteId = this.nextHost(id);
  }

  private playerReturned(id: string): void {
    const game = this.s.game;
    if (!game || !game.left.includes(id)) return;
    game.left = game.left.filter((p) => p !== id);
    if (this.s.phase === 'playing') this.callGame((def) => def.onPlayerReturn?.(game.state, this.ctx, id));
  }

  // ---------- host ----------

  /**
   * Screen mode: the screen while present, else the remote while connected, else the first present
   * human. Host-player mode: hostId. The remote also holds host controls beside it (isHost).
   */
  private host(): Viewer | null {
    if (this.s.mode === 'screen') {
      if (this.s.screen && !this.s.screen.away) return { kind: 'screen' };
      const remote = this.s.remoteId ? this.seat(this.s.remoteId) : undefined;
      const fallback =
        remote && !remote.away && this.isConnected(remote.id)
          ? remote
          : this.s.seats.find((p) => !p.isBot && !p.away && this.isConnected(p.id));
      return fallback ? { kind: 'player', id: fallback.id } : null;
    }
    return this.s.hostId ? { kind: 'player', id: this.s.hostId } : null;
  }

  /** Holds host controls: the host (see host()) or, in screen mode, the remote. */
  private isHost(who: ConnIdentity): boolean {
    if (who.kind === 'player' && this.s.mode === 'screen' && who.id === this.s.remoteId) return true;
    const host = this.host();
    if (!host) return false;
    return host.kind === 'screen' ? who.kind === 'screen' : who.kind === 'player' && who.id === host.id;
  }

  /** Next human after `fromId` in seat order (wrapping): connected first, then any not away. */
  private nextHost(fromId: string): string | null {
    const seats = this.s.seats;
    const start = Math.max(0, seats.findIndex((p) => p.id === fromId));
    const order = [...seats.slice(start + 1), ...seats.slice(0, start + 1)].filter(
      (p) => !p.isBot && !p.away && p.id !== fromId,
    );
    return (order.find((p) => this.isConnected(p.id)) ?? order[0])?.id ?? null;
  }

  /** `by`: who sent it (absent for trusted callers). */
  private hostCommand(cmd: HostCmd, by?: ConnIdentity): string | null {
    switch (cmd.type) {
      case 'selectGame': {
        if (this.busy()) return 'Finish or end the current game first';
        if (cmd.gameId === null) {
          // Retapping the picked game clears it, in the lobby only: Play again needs a game.
          if (this.s.phase !== 'lobby') return 'Pick a game to play again';
          this.s.selectedGameId = null;
          return null;
        }
        if (!this.listedGames().some((g) => g.manifest.id === cmd.gameId)) return 'Unknown game';
        this.s.selectedGameId = cmd.gameId;
        return null;
      }
      case 'setSetting': {
        if (this.busy()) return 'Change settings between games';
        const def = this.s.selectedGameId ? this.deps.games[this.s.selectedGameId] : undefined;
        const field = def?.settingsFields?.find((f) => f.key === cmd.key);
        if (!def || !field) return 'Unknown setting';
        (this.s.settings[def.manifest.id] ??= {})[field.key] = clampSetting(field, cmd.value);
        return null;
      }
      case 'setPack': {
        if (this.busy()) return 'Change the pack between games';
        const def = this.listedGames().find((g) => g.manifest.id === cmd.gameId);
        if (!def?.packSlots?.length) return 'This game has no custom pack';
        if (cmd.pack === null) {
          delete this.s.packs[cmd.gameId];
          return null;
        }
        if (cmd.pack.gameId !== cmd.gameId) return 'This pack was made for another game';
        const problem = packError(cmd.pack, def.packSlots);
        if (problem) return problem;
        this.s.packs[cmd.gameId] = cmd.pack;
        return null;
      }
      case 'start':
        return this.start(cmd.now);
      case 'pause':
        if (this.s.phase === 'playing') this.s.pausedAt ??= this.deps.now();
        return null;
      case 'resume':
        this.resume();
        return null;
      case 'skip':
        return this.skip(cmd.step);
      case 'kick': {
        const seat = this.seat(cmd.playerId);
        if (!seat) return 'No such player';
        const host = this.host();
        if ((host?.kind === 'player' && host.id === seat.id) || (by?.kind === 'player' && by.id === seat.id)) {
          return 'You cannot kick yourself';
        }
        this.removePlayer(seat.id, 'You were removed by the host', 'kicked', false);
        return null;
      }
      case 'setRemote': {
        if (this.s.mode !== 'screen') return 'Only a room with a TV has a remote';
        const seat = this.seat(cmd.playerId);
        if (!seat || seat.isBot || seat.away) return 'Pick a player who is here';
        this.s.remoteId = seat.id;
        return null;
      }
      case 'returnToLobby':
        this.endGame();
        this.dropCurtain();
        this.s.phase = 'lobby';
        return null;
      case 'addBots': {
        if (!this.deps.dev) return 'Bots are only available in dev builds';
        if (this.busy()) return 'Add bots between games';
        const room = MAX_PLAYERS - this.s.seats.length;
        if (room <= 0) return 'Room is full';
        for (let i = 0; i < Math.min(cmd.count, room); i++) {
          const n = this.s.seats.filter((p) => p.isBot).length + 1;
          this.addSeat(`Bot ${n}`, true);
        }
        return null;
      }
    }
  }

  // ---------- pause and skip ----------

  /** Game time: what the game and its timers run on. It stands still while the host has paused. */
  private gameNow(): number {
    return (this.s.pausedAt ?? this.deps.now()) - this.s.pausedMs;
  }

  /** Banks the running pause, if any. Game time carries on from where it stood. */
  private endPause(): void {
    if (this.s.pausedAt === null) return;
    this.s.pausedMs += this.deps.now() - this.s.pausedAt;
    this.s.pausedAt = null;
  }

  private resume(): void {
    const game = this.s.game;
    if (this.s.pausedAt === null || !game) return;
    this.endPause();
    // A grace that ran out during the pause told the game nothing: whoever is still gone gets a fresh one.
    const at = this.deps.now() + LEAVE_GRACE_MS;
    for (const id of game.playerIds) {
      const seat = this.seat(id);
      if (seat && !seat.isBot && !game.left.includes(id) && !this.isConnected(id)) this.setTimerAt(`leave:${id}`, at);
    }
  }

  /** The timer Skip would fire: the game's next one. Game timers share a clock, so this holds while paused. */
  private skipTarget(): string | null {
    return this.earliestTimer((k) => k.startsWith('g:'), (k) => this.s.timers[k]);
  }

  /** Names the current skip target for clients (opaque: keys can be secret), or null when there is none. */
  private step(): string | null {
    const key = this.s.phase === 'playing' ? this.skipTarget() : null;
    return key === null ? null : String(this.s.armed[key] ?? 0);
  }

  /**
   * Fires the game's next timer early. A device names the step it saw: then phones first send their
   * drafts and the timer fires SKIP_GRACE_MS later. Without a step (trusted callers) it fires at once.
   * The curtain is left to Start.
   */
  private skip(step?: string): string | null {
    if (this.s.phase === 'curtain') return null;
    if (step !== undefined && step !== this.step()) return null; // that phase is already over
    if (this.s.phase !== 'playing') return 'No game running';
    if (this.s.pausedAt !== null) return null;
    const key = this.skipTarget();
    if (key === null) return 'Nothing to skip';
    if (step === undefined) {
      delete this.s.timers[key];
      this.fireTimer(key);
      return null;
    }
    // Due within the grace anyway (this also covers a second Skip during it): let it run.
    const at = this.gameNow() + SKIP_GRACE_MS;
    if (this.s.timers[key] <= at) return null;
    for (const [connId, who] of this.conns) if (who.kind === 'player') this.deps.send(connId, { type: 'flush' });
    // The timer itself moves up, so it freezes with a pause and is dropped if the phase ends first.
    this.s.timers[key] = at;
    return null;
  }

  // ---------- game lifecycle ----------

  /** A game is running or about to (the curtain is down): the lobby's choices are locked. */
  private busy(): boolean {
    return this.s.phase === 'playing' || this.s.phase === 'curtain';
  }

  /** Why the picked game can't begin now, or null; with the seats that would play it. */
  private readiness(): { def: AnyGame; seats: Seat[] } | string {
    const def = this.s.selectedGameId ? this.deps.games[this.s.selectedGameId] : undefined;
    if (!def) return 'Pick a game first';
    const { minPlayers, maxPlayers, screen } = def.manifest;
    // The room may hold more players than this game: the first maxPlayers by planSeats play, the rest spectate.
    const seated = new Set(planSeats(this.getLobby().players, maxPlayers).seated.map((p) => p.id));
    const seats = this.s.seats.filter((p) => seated.has(p.id));
    if (readyCount(this.getLobby().players) < minPlayers) return `Needs at least ${minPlayers} players`;
    if (screen === 'required' && !(this.s.screen && this.isConnected('screen'))) return 'This game needs a screen';
    return { def, seats };
  }

  /** Start: lower the curtain (the host welcomes everyone), or begin at once where there is none. */
  private start(now?: boolean): string | null {
    if (this.s.phase === 'curtain') return this.openCurtain(now);
    if (this.busy()) return 'A game is already running';
    const ready = this.readiness();
    if (typeof ready === 'string') return ready;
    if (!this.deps.curtain) return this.begin(ready.def, ready.seats);
    const id = ready.def.manifest.id;
    const first = !(this.s.played ?? []).includes(id);
    this.endGame();
    this.s.phase = 'curtain';
    const until = this.deps.now() + (first ? CURTAIN_MS : CURTAIN_BACK_MS);
    // The first time, it waits for the host; a replay opens on its own.
    this.s.curtain = { gameId: id, until, first, opensAt: first ? null : until };
    if (!first) this.setTimerAt('curtain', until);
    return null;
  }

  /**
   * Start while the curtain is down opens one that waits, never so soon that the game would begin
   * before `until`. Anything else (too early, twice, a replay's) is ignored. `skipWait` (scripts
   * only) opens any curtain at once, in a dev room.
   */
  private openCurtain(skipWait?: boolean): null {
    const curtain = this.s.curtain;
    if (skipWait && this.deps.dev) {
      this.raiseCurtain();
      return null;
    }
    const now = this.deps.now();
    if (!curtain || curtain.opensAt !== null || now < curtain.until - CURTAIN_OPEN_MS - START_EARLY_MS) return null;
    curtain.opensAt = Math.max(curtain.until, now + CURTAIN_OPEN_MS);
    this.setTimerAt('curtain', curtain.opensAt);
    return null;
  }

  /** The curtain rises: the game begins with whoever is ready now, or the room goes back to the lobby. */
  private raiseCurtain(): void {
    if (this.s.phase !== 'curtain') return;
    this.dropCurtain();
    this.s.phase = 'lobby';
    const ready = this.readiness();
    if (typeof ready === 'string') return;
    this.begin(ready.def, ready.seats);
  }

  private dropCurtain(): void {
    this.s.curtain = null;
    delete this.s.timers.curtain;
  }

  private begin(def: AnyGame, seats: Seat[]): string | null {
    this.s.played = [...new Set([...(this.s.played ?? []), def.manifest.id])];
    this.endGame();
    this.gameRng.state = this.rng.uint32();
    const players: PlayerInfo[] = seats.map(({ id, name, color, isBot }) => ({ id, name, color, isBot }));
    const startedAt = this.deps.now();
    this.s.phase = 'playing';
    this.s.game = { id: def.manifest.id, startedAt, state: null, playerIds: players.map((p) => p.id), left: [] };
    const ok = this.callGame(() => {
      this.s.game!.state = def.setup(this.ctx, players, this.settingsFor(def), this.packFor(def)?.slots ?? null);
    });
    if (!ok) {
      // A crashed setup leaves no usable state: back to the lobby instead of a dead game.
      this.endGame();
      this.s.phase = 'lobby';
      return 'The game failed to start';
    }
    this.s.game!.analyticsStarted = true;
    this.deps.gameStarted?.(def.manifest.id, players.length, startedAt);
    if (this.s.game!.endedAt !== undefined) {
      this.deps.gameEnded?.(def.manifest.id, players.length, startedAt, this.s.game!.endedAt);
    }
    // A seated phone that is still asleep: the game never waits on it, and hello() brings it back in.
    for (const seat of seats) if (seat.away) this.playerGone(seat.id);
    if (this.s.phase === 'playing' && seats.some((p) => p.isBot)) this.armBots();
    return null;
  }

  /** Clears the current game (state, game and bot timers). Leaves `phase` to the caller. */
  private endGame(): void {
    const game = this.s.game;
    if (game && this.s.phase === 'playing' && game.analyticsStarted && game.startedAt !== undefined) {
      this.deps.gameEnded?.(game.id, game.playerIds.length, game.startedAt, this.deps.now());
    }
    this.s.game = null;
    this.s.pausedAt = null;
    this.s.pausedMs = 0;
    this.clearGameTimers();
  }

  private clearGameTimers(): void {
    for (const key of Object.keys(this.s.timers)) if (isGameTimer(key)) delete this.s.timers[key];
    this.s.armed = {};
  }

  private playerAction(playerId: string, payload: unknown): { code: ErrorCode; message: string } | null {
    const game = this.s.game;
    const def = this.currentDef();
    if (!game || !def || this.s.phase !== 'playing' || !game.playerIds.includes(playerId) || game.left.includes(playerId)) {
      return { code: 'not_in_game', message: 'You are not in a running game' };
    }
    const parsed = def.actionSchema.safeParse(payload);
    if (!parsed.success) return { code: 'bad_action', message: 'Invalid action' };
    const ok = this.callGame((d) => d.onAction(game.state, this.ctx, playerId, parsed.data));
    return ok ? null : { code: 'game_error', message: 'The game could not handle that' };
  }

  private fireTimer(key: string): void {
    if (key === 'curtain') {
      this.raiseCurtain();
    } else if (key.startsWith('g:')) {
      const game = this.s.game;
      if (game && this.s.phase === 'playing') this.callGame((def) => def.onTimer?.(game.state, this.ctx, key.slice(2)));
    } else if (key === 'bot') {
      this.runBots();
    } else if (key.startsWith('leave:')) {
      const id = key.slice('leave:'.length);
      if (id === 'screen') {
        if (this.s.screen && !this.isConnected('screen')) this.s.screen.away = true;
      } else {
        const seat = this.seat(id);
        if (seat && !this.isConnected(id)) {
          seat.away = true;
          seat.droppedAt ??= this.deps.now(); // kept when a pause held the game's notice back
          this.playerGone(id, this.s.pausedAt === null);
        }
      }
    }
  }

  private armBots(): void {
    this.setTimerAt('bot', this.gameNow() + BOT_TICK_MS + this.botRng.int(BOT_JITTER_MS));
  }

  private runBots(): void {
    const game = this.s.game;
    const def = this.currentDef();
    if (!game || !def || this.s.phase !== 'playing') return;
    const bots = this.botRng.shuffle(
      game.playerIds.filter((id) => this.seat(id)?.isBot && !game.left.includes(id)),
    );
    for (const id of bots) {
      if (this.s.phase !== 'playing') break;
      this.callGame((d) => {
        const view = JSON.parse(JSON.stringify(d.view(game.state, { kind: 'player', id }) ?? null));
        const action = d.bot.act(view, this.botRng, id);
        if (action === null || action === undefined) return;
        const parsed = d.actionSchema.safeParse(action);
        if (!parsed.success) throw new GameCodeError(`bot ${id} produced an invalid action: ${JSON.stringify(action)}`);
        d.onAction(game.state, this.ctx, id, parsed.data);
      });
    }
    if (this.s.phase === 'playing') this.armBots();
  }

  /** Runs game code, containing errors (or rethrowing in strict mode), then checks for a result. */
  private callGame(fn: (def: AnyGame) => void): boolean {
    const def = this.currentDef();
    if (!def) return false;
    try {
      fn(def);
    } catch (err) {
      if (this.deps.strict) throw err;
      this.deps.log?.('error', `game ${def.manifest.id} threw`, String(err));
      return false;
    }
    this.checkResult();
    return true;
  }

  private checkResult(): void {
    const game = this.s.game;
    const def = this.currentDef();
    if (!game || !def || this.s.phase !== 'playing') return;
    let result;
    try {
      result = def.result(game.state);
    } catch (err) {
      if (this.deps.strict) throw err;
      this.deps.log?.('error', `game ${def.manifest.id} result() threw`, String(err));
      return;
    }
    if (!result) return;
    const scores: Record<string, number> = {};
    const raw: Record<string, unknown> = result.scores && typeof result.scores === 'object' ? result.scores : {};
    for (const id of game.playerIds) {
      const pts = Number(Object.prototype.hasOwnProperty.call(raw, id) ? raw[id] : 0);
      scores[id] = Number.isFinite(pts) ? pts : 0;
    }
    for (const seat of this.s.seats) seat.score += scores[seat.id] ?? 0;
    const ranking = [...game.playerIds].sort((a, b) => scores[b] - scores[a]);
    this.s.lastResult = { gameId: game.id, scores, ranking, ...(result.summary ? { summary: String(result.summary) } : {}) };
    game.endedAt = this.deps.now();
    if (game.analyticsStarted && game.startedAt !== undefined) this.deps.gameEnded?.(game.id, game.playerIds.length, game.startedAt, game.endedAt);
    this.s.phase = 'results';
    this.endPause(); // an action that arrived during a pause can end the game
    this.clearGameTimers();
  }

  private makeCtx(): GameCtx {
    return {
      rng: this.gameRng,
      now: () => this.gameNow(),
      setTimer: (key, ms) => this.setTimerAt(`g:${key}`, this.gameNow() + Math.max(0, Number(ms) || 0)),
      clearTimer: (key) => {
        delete this.s.timers[`g:${key}`];
      },
      timerAt: (key) => this.s.timers[`g:${key}`] ?? null,
      putAsset: (data) => this.putAsset(data),
      getAsset: (id) => this.getAsset(id),
      broadcastEphemeral: (payload, opts) => {
        for (const [connId, who] of this.conns) {
          if (opts?.except && who.kind === 'player' && who.id === opts.except) continue;
          this.deps.send(connId, { type: 'ephemeral', payload });
        }
      },
      log: (message, data) => this.deps.log?.('info', message, data),
    };
  }

  // ---------- outbound ----------

  /** Marks state changed and pushes lobby/view updates that differ from what each socket last got. */
  private commit(): void {
    this.s.version++;
    const lobby = this.getLobby();
    const lobbyJson = JSON.stringify(lobby);
    const lobbyChanged = lobbyJson !== this.lastLobbyJson;
    this.lastLobbyJson = lobbyJson;
    if (lobbyChanged) this.lobbyChanges++;
    // The game id is part of what was "last sent", so a new game always sends a fresh view
    // even when it projects the same data (e.g. null for a viewer outside both games).
    const gameId = this.s.game?.id ?? null;
    const step = this.step();
    const cache = new Map<string, string>();
    for (const [connId, who] of this.conns) {
      if (lobbyChanged) this.deps.send(connId, { type: 'room', lobby });
      const key = who.kind === 'screen' ? 'screen' : who.id;
      let json = cache.get(key);
      if (json === undefined) {
        json = this.viewJson(who);
        cache.set(key, json);
      }
      const sent = `${gameId ?? ''}\n${step ?? ''}\n${json}`;
      if (this.lastView.get(connId) !== sent) {
        this.lastView.set(connId, sent);
        this.deps.send(connId, { type: 'view', gameId, step, gameView: JSON.parse(json) });
      }
    }
  }

  /** Serialized view; a view that cannot be serialized (cycle, BigInt) becomes null instead of throwing. */
  private viewJson(who: Viewer): string {
    try {
      return JSON.stringify(this.viewFor(who) ?? null);
    } catch (err) {
      if (this.deps.strict) throw err;
      this.deps.log?.('error', 'view could not be serialized', String(err));
      return 'null';
    }
  }

  /** Answers an assetReq, split into messages of at most MAX_ASSETS_MSG_BYTES each. */
  private sendAssets(connId: string, ids: string[]): void {
    let items: Record<string, unknown> = {};
    let bytes = 0;
    let count = 0;
    let sent = false;
    for (const id of new Set(ids)) {
      if (!this.assets.has(id)) continue;
      const data = this.assets.get(id);
      const size = (JSON.stringify(data) ?? '').length + id.length + 4;
      if (count > 0 && bytes + size > MAX_ASSETS_MSG_BYTES) {
        this.deps.send(connId, { type: 'assets', items });
        sent = true;
        items = {};
        bytes = 0;
        count = 0;
      }
      items[id] = data;
      bytes += size;
      count++;
    }
    if (count > 0 || !sent) this.deps.send(connId, { type: 'assets', items });
  }

  private viewFor(who: Viewer): unknown {
    const game = this.s.game;
    const def = this.currentDef();
    if (!game || !def) return null;
    if (who.kind === 'player' && !game.playerIds.includes(who.id)) return null;
    try {
      return def.view(game.state, who);
    } catch (err) {
      if (this.deps.strict) throw err;
      this.deps.log?.('error', `game ${def.manifest.id} view() threw`, String(err));
      return null;
    }
  }

  private error(connId: string, code: ErrorCode, message: string): void {
    this.deps.send(connId, { type: 'error', code, message: message.slice(0, 200) });
  }

  private hasActionReceipt(playerId: string, id: string): boolean {
    return this.s.recentActionIds?.[playerId]?.includes(id) ?? false;
  }

  private rememberAction(playerId: string, id: string): void {
    const receipts = (this.s.recentActionIds ??= {});
    const ids = (receipts[playerId] ??= []);
    ids.push(id);
    if (ids.length > ACTION_RECEIPTS_PER_PLAYER) ids.splice(0, ids.length - ACTION_RECEIPTS_PER_PLAYER);
  }

  // ---------- helpers ----------

  private currentDef(): AnyGame | undefined {
    return this.s.game ? this.deps.games[this.s.game.id] : undefined;
  }

  private listedGames(): AnyGame[] {
    return Object.values(this.deps.games).filter((g) => this.deps.dev || !g.manifest.hidden);
  }

  private seat(id: string): Seat | undefined {
    return this.s.seats.find((p) => p.id === id);
  }

  private inGame(id: string): boolean {
    return !!this.s.game?.playerIds.includes(id);
  }

  /** `key` is a player id or 'screen'. Bots never have sockets. */
  private isConnected(key: string): boolean {
    for (const who of this.conns.values()) if ((who.kind === 'screen' ? 'screen' : who.id) === key) return true;
    return false;
  }

  private setTimerAt(key: string, at: number): void {
    delete this.s.timers[key]; // re-insert so insertion order reflects arming order
    this.s.timers[key] = at;
    if (key.startsWith('g:')) this.s.armed[key] = ++this.s.armSeq;
  }

  /** When timer `key` is due in server time: never (Infinity) while a pause holds it. */
  private dueAt(key: string): number {
    const at = this.s.timers[key];
    if (!isGameTimer(key)) return at;
    return this.s.pausedAt === null ? at + this.s.pausedMs : Infinity;
  }

  private earliestTimer(filter: (key: string) => boolean, time = (key: string) => this.dueAt(key)): string | null {
    let best: string | null = null;
    for (const key of Object.keys(this.s.timers)) {
      if (filter(key) && (best === null || time(key) < time(best))) best = key;
    }
    return best;
  }

  private newToken(): string {
    return (this.deps.makeToken ?? defaultToken)();
  }
}
