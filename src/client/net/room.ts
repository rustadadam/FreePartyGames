// One WebSocket connection to a room, with hello/rejoin, reconnect backoff,
// the server clock, the asset cache and ephemeral fan-out. UI reads `state`
// through subscribe(); it never touches the socket.
import { HB_REQUEST, HB_RESPONSE } from '../../shared/limits';
import type { ClientMsgInput, ErrorCode, HostCmd, ServerMsg } from '../../shared/protocol';
import type { Lobby, Role, Viewer } from '../../shared/types';
import { ActionOutbox } from './actionOutbox';
import { assetCache } from './assets';
import { ServerClock, localNow } from './clock';
import { clearSession, loadSession, saveSession } from './session';
import { telemetry } from './telemetry';

/**
 * `syncing`: a fresh socket is on its way to (or just got) `welcome`, and the screen still shows
 * what the device held before. Game controls stay inert until the room has sent everything it has
 * for this device (welcome + view, or welcome + room when there is no game view to wait for).
 */
export type ConnStatus = 'connecting' | 'syncing' | 'open' | 'reconnecting' | 'ended';

/** Why a live connection was replaced by a fresh one (counted by field telemetry, step 7). */
export type ResyncReason = 'manual' | 'resume' | 'pageshow' | 'online' | 'silent' | 'ackOverdue';

/** Why the connection will not come back on its own. */
export type EndReason = 'kicked' | 'replaced' | 'left' | 'gone' | 'full' | 'screen_taken';

export interface RoomState {
  status: ConnStatus;
  /** Failed attempts since the socket was last open. */
  attempt: number;
  /** Player actions sent or waiting for a connection, until acknowledged or expired. */
  pendingActions: number;
  you: Viewer | null;
  lobby: Lobby | null;
  view: unknown;
  /** The game `view` belongs to (null between games). Compare with `lobby.currentGameId` before rendering it. */
  viewGameId: string | null;
  /** The latest view's skip token, sent back with `skip`. */
  step: string | null;
  ended: EndReason | null;
  /** Last non-fatal server error, for a toast. `at` changes on each error. */
  notice: { code: ErrorCode | 'delivery_timeout'; message: string; at: number } | null;
}

const BACKOFF_MS = [400, 1000, 2000, 4000, 8000];
/** Clock sync: a burst of server-time pings after each welcome, then one now and then. */
const PING_BURST = 5;
const PING_BURST_MS = 700;
const PING_EVERY_MS = 60_000;
/** Heartbeat while the page is visible; the edge answers it without waking the room. */
const HB_EVERY_MS = 5_000;
/** Nothing at all heard for this long on a socket means it is dead (half-open): replace it. */
const SILENT_MS = 12_000;
/** Resume events within this long of opening a socket reuse it instead of opening another. */
const FRESH_SOCKET_MS = 1_000;
/** Back on the page after being hidden this long: assume the socket died and resync at once. */
const RESUME_RESYNC_MS = 2_000;
/** Ended states where the saved seat token is useless; dropped so a reload does not silently re-seat. */
const FORGET_SEAT: ReadonlySet<EndReason> = new Set(['kicked', 'left', 'gone', 'full', 'screen_taken']);
/** After this many failed attempts, ask the API whether the room still exists. */
const CHECK_GONE_AFTER = 3;
const FATAL_HELLO: Partial<Record<ErrorCode, EndReason>> = {
  room_full: 'full',
  screen_taken: 'screen_taken',
  wrong_room: 'gone',
};

export function wsUrl(code: string): string {
  const proto = location.protocol === 'https:' ? 'wss' : 'ws';
  return `${proto}://${location.host}/ws/${code}`;
}

export class RoomClient {
  readonly clock = new ServerClock();
  state: RoomState = {
    status: 'connecting',
    attempt: 0,
    pendingActions: 0,
    you: null,
    lobby: null,
    view: null,
    viewGameId: null,
    step: null,
    ended: null,
    notice: null,
  };

  private ws: WebSocket | null = null;
  private token: string | undefined;
  private listeners = new Set<() => void>();
  private ephemeralListeners = new Set<(payload: unknown) => void>();
  private flushListeners = new Set<() => void>();
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private pingTimer: ReturnType<typeof setTimeout> | null = null;
  private hbTimer: ReturnType<typeof setInterval> | null = null;
  private silenceTimer: ReturnType<typeof setTimeout> | null = null;
  private pingsSent = 0;
  /** When anything (hb reply included) last arrived on the current socket. */
  private lastHeard = 0;
  /** The current socket got `welcome`. */
  private welcomed = false;
  /** When the current socket was opened; resume events landing right after it skip a resync. */
  private socketStartedAt = 0;
  private hiddenAt: number | null = null;
  /** When the last resync started, until the room's current state is back (telemetry: catch-up time). */
  private resyncAt: number | null = null;
  private disposed = false;
  private readonly outbox: ActionOutbox;

  constructor(
    readonly code: string,
    readonly name: string,
    readonly role: Role,
    token?: string,
  ) {
    this.token = token;
    telemetry.install(role);
    this.outbox = new ActionOutbox(
      (id, payload) => this.sendAction(id, payload),
      (pendingActions) => this.set({ pendingActions }),
      () => {
        telemetry.actionTimeout();
        this.set({
          notice: {
            code: 'delivery_timeout',
            message: 'Could not confirm that action. Check the game before tapping again.',
            at: Date.now(),
          },
        });
      },
      // A missing ack alone is not proof: a slow but alive link still delivers something (an hb
      // reply, a broadcast). Only total silence since the send means the socket is dead.
      (sentAt) => {
        if (this.welcomed && this.ws?.readyState === WebSocket.OPEN && this.lastHeard < sentAt) this.dropSocket('ackOverdue');
      },
    );
    this.hiddenAt = document.visibilityState === 'visible' ? null : Date.now();
    addEventListener('online', this.onOnline);
    addEventListener('pageshow', this.onPageShow);
    document.addEventListener('visibilitychange', this.onVisibility);
    this.connect();
  }

  // ---------- public API ----------

  subscribe(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  /** Live, unstored game traffic (e.g. in-progress strokes). */
  onEphemeral(fn: (payload: unknown) => void): () => void {
    this.ephemeralListeners.add(fn);
    return () => this.ephemeralListeners.delete(fn);
  }

  /** The host is skipping: send half-finished work now (useDraft). */
  onFlush(fn: () => void): () => void {
    this.flushListeners.add(fn);
    return () => this.flushListeners.delete(fn);
  }

  action(payload: unknown): void {
    if (this.state.ended) return;
    if (isTransientAction(payload)) return this.send({ type: 'action', payload });
    this.outbox.submit(payload);
  }

  /** A `skip` carries the step on screen now, so two taps (or two devices) skip one phase, not two. */
  host(cmd: HostCmd): void {
    this.send({ type: 'host', cmd: cmd.type === 'skip' ? { ...cmd, step: cmd.step ?? this.state.step ?? undefined } : cmd });
  }

  /**
   * True when this device holds host controls: the screen or host-player (`lobby.host`), or the
   * phone remote (`lobby.remoteId`) in a TV room. Use `isRoomHost` for "the one main device".
   */
  get isHost(): boolean {
    const { lobby, you } = this.state;
    if (you?.kind === 'player' && lobby?.remoteId === you.id) return true;
    return this.isRoomHost;
  }

  /** True when this device is `lobby.host` itself (the TV, or the host-player), not merely the remote. */
  get isRoomHost(): boolean {
    const { lobby, you } = this.state;
    const h = lobby?.host;
    if (!h || !you) return false;
    return h.kind === 'screen' ? you.kind === 'screen' : you.kind === 'player' && h.id === you.id;
  }

  /** True when a full page reload can rejoin this device's saved seat from storage. */
  canReload(): boolean {
    if (this.disposed || this.state.ended || typeof location === 'undefined') return false;
    if (this.token) saveSession(this.code, { token: this.token, name: this.name, role: this.role });
    return !!loadSession(this.code)?.token;
  }

  /**
   * Reloads the browser page so the document, lazy game chunks, UI state, and socket all start
   * fresh while rejoining the saved seat; falls back to a socket resync if storage is unavailable.
   */
  reload(countManual = true): void {
    if (this.disposed || this.state.ended) return;
    if (!this.canReload()) {
      this.resync('manual');
      return;
    }
    if (countManual) telemetry.resync('manual', Date.now() - this.lastHeard);
    const target = `/${this.code}`;
    if (location.pathname !== target) location.assign(`${target}${location.search}`);
    else location.reload();
  }

  /**
   * Replace the connection with a fresh one: the room re-sends the lobby and this device's view,
   * and unconfirmed actions are re-sent after the welcome. Shows "Catching up…" meanwhile.
   */
  resync(reason: ResyncReason = 'manual'): void {
    if (this.disposed || this.state.ended) return;
    // First join still in flight: a second token-less hello would take a second seat.
    if (!this.token && this.ws && !this.welcomed) return;
    telemetry.resync(reason, Date.now() - this.lastHeard);
    this.resyncAt ??= Date.now();
    this.abandonSocket();
    if (this.retryTimer) clearTimeout(this.retryTimer);
    this.retryTimer = null;
    this.set({ status: 'syncing' });
    this.connect();
  }

  /** Leave for good: frees the seat on the server. */
  leave(): void {
    this.send({ type: 'leave' });
    this.end('left');
  }

  dispose(): void {
    this.disposed = true;
    removeEventListener('online', this.onOnline);
    removeEventListener('pageshow', this.onPageShow);
    document.removeEventListener('visibilitychange', this.onVisibility);
    this.clearTimers();
    this.outbox.dispose();
    assetCache.setRequester(null);
    const ws = this.ws;
    this.ws = null;
    ws?.close(1000, 'bye');
  }

  // ---------- connection ----------

  private connect(): void {
    if (this.disposed || this.state.ended) return;
    let ws: WebSocket;
    try {
      ws = new WebSocket(wsUrl(this.code));
    } catch {
      return this.scheduleRetry();
    }
    this.ws = ws;
    this.welcomed = false;
    this.socketStartedAt = Date.now();
    // The silence watchdog also covers a connect attempt that never opens or never gets welcome.
    this.lastHeard = Date.now();
    this.armSilence();
    ws.onopen = () => {
      if (this.ws !== ws) return;
      this.send({ type: 'hello', code: this.code, name: this.name, role: this.role, ...(this.token ? { token: this.token } : {}) });
      if (this.hbTimer) clearInterval(this.hbTimer);
      this.hbTimer = setInterval(this.heartbeat, HB_EVERY_MS);
    };
    ws.onmessage = (ev) => {
      if (this.ws !== ws) return;
      // The edge answers hb even when the room never answers hello: before welcome, only the
      // room's own messages count, or a stuck join would sit on "Joining…" with no retry.
      if (ev.data === HB_RESPONSE) {
        if (this.welcomed) this.lastHeard = Date.now();
        return;
      }
      this.lastHeard = Date.now();
      let msg: ServerMsg;
      try {
        msg = JSON.parse(String(ev.data)) as ServerMsg;
      } catch {
        return;
      }
      this.handle(msg);
    };
    ws.onclose = (ev) => {
      if (this.ws !== ws) return;
      this.ws = null;
      this.welcomed = false;
      this.clearTimers();
      assetCache.setRequester(null);
      if (ev.code === 4000 && (ev.reason === 'kicked' || ev.reason === 'replaced')) return this.end(ev.reason);
      this.scheduleRetry();
    };
    ws.onerror = () => {
      if (this.ws !== ws) return;
      // An error is not silence: back off like a closed socket instead of reconnecting at once.
      this.abandonSocket();
      this.scheduleRetry();
    };
  }

  private handle(msg: ServerMsg): void {
    switch (msg.type) {
      case 'welcome':
        this.token = msg.token;
        this.welcomed = true;
        saveSession(this.code, { token: msg.token, name: this.name, role: this.role });
        this.clock.seed(msg.serverNow);
        assetCache.setRequester((ids) => this.send({ type: 'assetReq', ids }));
        // Not 'open' yet: the room and view that follow on this socket are what makes it current.
        this.set({ status: 'syncing', attempt: 0, you: msg.you });
        this.outbox.reconnected();
        this.pingsSent = 0;
        this.ping();
        return;
      case 'room': {
        // Right after a deploy, a room may still run the version from before pause.
        msg.lobby.pause ??= { since: null, total: 0 };
        // Before the view that follows, so its deadlines are read against the right game time.
        this.clock.setPause(msg.lobby.pause);
        telemetry.lobby(msg.lobby);
        const caughtUp = this.welcomed && this.state.status === 'syncing' && !this.awaitsView(msg.lobby);
        if (caughtUp) this.caughtUp();
        return this.set(caughtUp ? { lobby: msg.lobby, status: 'open' } : { lobby: msg.lobby });
      }
      case 'view': {
        const caughtUp = this.welcomed && this.state.status === 'syncing';
        if (caughtUp) this.caughtUp();
        return this.set({ view: msg.gameView, viewGameId: msg.gameId, step: msg.step, ...(caughtUp ? { status: 'open' as const } : {}) });
      }
      case 'flush':
        for (const fn of this.flushListeners) fn();
        return;
      case 'hbAck':
        return;
      case 'ephemeral':
        for (const fn of this.ephemeralListeners) fn(msg.payload);
        return;
      case 'assets':
        return assetCache.receive(msg.items);
      case 'pong':
        return this.clock.sample(msg.c, msg.s);
      case 'actionAck':
        return this.outbox.acknowledge(msg.id);
      case 'error': {
        const fatal = !this.welcomed ? FATAL_HELLO[msg.code] : undefined;
        if (fatal) return this.end(fatal);
        // End now rather than wait for the 4000 close: if that frame is lost, a retry with the
        // old token would silently take a fresh seat (kicked) or steal the seat back (replaced).
        if (msg.code === 'kicked' || msg.code === 'replaced') return this.end(msg.code);
        this.set({ notice: { code: msg.code, message: msg.message, at: Date.now() } });
        return;
      }
    }
  }

  private caughtUp(): void {
    if (this.resyncAt !== null) telemetry.caughtUp(Date.now() - this.resyncAt);
    this.resyncAt = null;
  }

  /** True when this device has a game view the room will send after `room` (seated, or the TV). */
  private awaitsView(lobby: Lobby): boolean {
    const you = this.state.you;
    if (lobby.phase !== 'playing' || !you) return false;
    return you.kind === 'screen' || lobby.inGame.includes(you.id);
  }

  private ping = (): void => {
    if (this.ws?.readyState !== WebSocket.OPEN) return;
    this.send({ type: 'ping', c: localNow() });
    this.pingsSent++;
    this.pingTimer = setTimeout(this.ping, this.pingsSent < PING_BURST ? PING_BURST_MS : PING_EVERY_MS);
  };

  private heartbeat = (): void => {
    if (document.visibilityState === 'visible' && this.ws?.readyState === WebSocket.OPEN) this.ws.send(HB_REQUEST);
  };

  /** Checks for silence when SILENT_MS will have passed since `lastHeard` (or after `delay`). */
  private armSilence(delay = this.lastHeard + SILENT_MS - Date.now()): void {
    if (this.silenceTimer) clearTimeout(this.silenceTimer);
    this.silenceTimer = setTimeout(this.checkSilence, Math.max(0, delay));
  }

  private checkSilence = (): void => {
    this.silenceTimer = null;
    if (!this.ws) return;
    // Hidden pages send no heartbeat and their timers are throttled: the return to the page decides.
    if (document.visibilityState !== 'visible') return this.armSilence(SILENT_MS);
    if (Date.now() - this.lastHeard >= SILENT_MS) return this.dropSocket('silent');
    this.armSilence();
  };

  private scheduleRetry(): void {
    if (this.disposed || this.state.ended || this.retryTimer) return;
    const attempt = this.state.attempt + 1;
    this.set({ status: 'reconnecting', attempt });
    if (attempt === CHECK_GONE_AFTER) void this.checkGone();
    const base = BACKOFF_MS[Math.min(attempt - 1, BACKOFF_MS.length - 1)];
    this.retryTimer = setTimeout(
      () => {
        this.retryTimer = null;
        this.connect();
      },
      base + Math.random() * base * 0.3,
    );
  }

  /**
   * The socket looks open but is dead. One that had been welcomed is replaced at once (resync);
   * a connect attempt that never got that far backs off like any failed attempt.
   */
  private dropSocket(reason: ResyncReason): void {
    if (this.welcomed) return this.resync(reason);
    this.abandonSocket();
    this.scheduleRetry();
  }

  private abandonSocket(): void {
    const ws = this.ws;
    this.ws = null;
    this.welcomed = false;
    this.clearTimers();
    assetCache.setRequester(null);
    try {
      ws?.close(1000, 'stale');
    } catch {
      /* already closed */
    }
  }

  private onVisibility = (): void => {
    if (document.visibilityState !== 'visible') {
      this.hiddenAt ??= Date.now();
      return;
    }
    const hiddenFor = this.hiddenAt === null ? 0 : Date.now() - this.hiddenAt;
    this.hiddenAt = null;
    // Phones often report a socket killed in the background as open: don't trust it.
    if (hiddenFor >= RESUME_RESYNC_MS) return this.autoResync('resume');
    if (this.ws?.readyState === WebSocket.OPEN) {
      this.heartbeat();
      this.armSilence();
      return;
    }
    // Socket already closing/closed before onclose fired: reconnect without waiting for SILENT_MS.
    if (this.ws && this.ws.readyState !== WebSocket.CONNECTING) {
      if (this.welcomed || this.token) return this.autoResync('resume');
      this.abandonSocket();
      this.connect();
      return;
    }
    if (this.state.status !== 'reconnecting' || this.ws) return;
    if (this.retryTimer) clearTimeout(this.retryTimer);
    this.retryTimer = null;
    this.connect();
  };

  /** Restored from the back/forward cache: whatever the page held is old. */
  private onPageShow = (ev: PageTransitionEvent): void => {
    if (ev.persisted) this.autoResync('pageshow');
  };

  private onOnline = (): void => this.autoResync('online');

  /**
   * Resume, pageshow and online often fire together (bfcache restore, then the radio comes back):
   * one fresh socket is enough, so a socket younger than FRESH_SOCKET_MS is kept.
   */
  private autoResync(reason: ResyncReason): void {
    if (this.ws && Date.now() - this.socketStartedAt < FRESH_SOCKET_MS) return;
    this.resync(reason);
  }

  private async checkGone(): Promise<void> {
    try {
      const res = await fetch(`/api/rooms/${this.code}`);
      if (res.status === 404) this.end('gone');
    } catch {
      /* offline: keep retrying */
    }
  }

  private end(reason: EndReason): void {
    if (this.state.ended) return;
    if (FORGET_SEAT.has(reason)) clearSession(this.code);
    this.clearTimers();
    this.outbox.dispose();
    this.set({ status: 'ended', ended: reason });
    const ws = this.ws;
    this.ws = null;
    ws?.close(1000, 'bye');
  }

  private clearTimers(): void {
    if (this.retryTimer) clearTimeout(this.retryTimer);
    if (this.pingTimer) clearTimeout(this.pingTimer);
    if (this.hbTimer) clearInterval(this.hbTimer);
    if (this.silenceTimer) clearTimeout(this.silenceTimer);
    this.retryTimer = this.pingTimer = this.hbTimer = this.silenceTimer = null;
  }

  private sendAction(id: string, payload: unknown): boolean {
    const ws = this.ws;
    if (!ws || ws.readyState !== WebSocket.OPEN) return false;
    try {
      ws.send(JSON.stringify({ type: 'action', id, payload }));
      return true;
    } catch {
      if (this.ws === ws) this.dropSocket('silent');
      return false;
    }
  }

  private send(msg: ClientMsgInput): void {
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(msg));
  }

  private set(patch: Partial<RoomState>): void {
    this.state = { ...this.state, ...patch };
    for (const fn of this.listeners) fn();
  }
}

function isTransientAction(payload: unknown): boolean {
  if (!payload || typeof payload !== 'object') return false;
  const type = (payload as { type?: unknown }).type;
  return type === 'live' || type === 'ink';
}
