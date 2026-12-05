// Field telemetry (plan/ROBUSTNESS.md step 7). In-memory counters only; it never touches gameplay.
// Nothing is sent during play: one navigator.sendBeacon('/api/t') per game per device, when the game
// reaches results, or when the page is unloaded (pagehide) or hidden between games with something
// to report. Counters reset after each send. Payload and fields: src/shared/telemetry.ts and
// docs/ANALYTICS.md.
import type { Lobby, Phase, Role } from '../../shared/types';
import type { TelemetryPayload } from '../../shared/telemetry';
import type { ResyncReason } from './room';

type Counts = Omit<TelemetryPayload, 'v' | 'g' | 'd' | 'r' | 't'>;
type Trigger = TelemetryPayload['t'];

const ZERO: Counts = {
  manual: 0,
  resume: 0,
  pageshow: 0,
  online: 0,
  silent: 0,
  ackOverdue: 0,
  staleMs: 0,
  catchUpMs: 0,
  reloads: 0,
  snags: 0,
  timeouts: 0,
};
/** The Worker's bounds (src/shared/telemetry.ts). */
const MAX_MS = 3_600_000;
const MAX_COUNT = 10_000;

/** Reasons where the page was in front of someone, so the silence before them was a stale screen. */
const VISIBLE_REASONS: ReadonlySet<ResyncReason> = new Set(['manual', 'silent', 'ackOverdue']);

class Telemetry {
  private c: Counts = { ...ZERO };
  private role: Role = 'player';
  private installed = false;
  /** The page opened straight into a saved seat (a reload or reopened link); judged on the first lobby. */
  private restoredAtLoad = false;
  private seenLobby = false;
  private phase: Phase | null = null;
  /** Game runs this page has seen start; the summary is sent at most once per run. */
  private run = 0;
  private sentRun = -1;
  private gameId: string | null = null;

  /** Called by each RoomClient. Listeners are added once per page. */
  install(role: Role): void {
    this.role = role;
    if (this.installed || typeof addEventListener !== 'function') return;
    this.installed = true;
    addEventListener('pagehide', () => this.flush('pagehide'));
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') this.flush('hidden');
    });
  }

  /** App: the first route rejoined a saved seat from storage (not a fresh join). */
  markRestoredAtLoad(): void {
    this.restoredAtLoad = true;
  }

  /** `staleMs`: time since the room was last heard from on the dropped socket. */
  resync(reason: ResyncReason, staleMs: number): void {
    this.c[reason]++;
    if (VISIBLE_REASONS.has(reason)) this.c.staleMs = Math.max(this.c.staleMs, clampMs(staleMs));
  }

  caughtUp(ms: number): void {
    this.c.catchUpMs = Math.max(this.c.catchUpMs, clampMs(ms));
  }

  snag(): void {
    this.c.snags++;
  }

  actionTimeout(): void {
    this.c.timeouts++;
  }

  /** Every lobby message: tracks game runs, counts a mid-game reload, sends at results. */
  lobby(lobby: Lobby): void {
    const was = this.phase;
    this.phase = lobby.phase;
    if (!this.seenLobby) {
      this.seenLobby = true;
      if (this.restoredAtLoad && lobby.phase === 'playing') this.c.reloads++;
    }
    if (lobby.phase === 'playing' && (was !== 'playing' || lobby.currentGameId !== this.gameId)) this.run++;
    if (lobby.currentGameId) this.gameId = lobby.currentGameId;
    if (lobby.phase === 'results' && was === 'playing') this.flush('results');
  }

  private flush(t: Trigger): void {
    if (this.sentRun === this.run) return; // once per game per device; later counts ride the next game
    const interesting = Object.values(this.c).some((n) => n > 0);
    if (t !== 'results' && !interesting) return; // results always report, so rates have a denominator
    // A phone locking mid-game is routine and usually comes back: results or pagehide will report.
    if (t === 'hidden' && this.phase === 'playing') return;
    // flush('results') runs inside the room message handler: nothing here may throw into it.
    try {
      const counts = Object.fromEntries(Object.entries(this.c).map(([k, n]) => [k, Math.min(n, MAX_COUNT)])) as Counts;
      const payload: TelemetryPayload = { v: 1, g: this.gameId ?? 'lobby', d: deviceClass(), r: this.role, t, ...counts };
      if (!navigator.sendBeacon?.('/api/t', JSON.stringify(payload))) return;
    } catch {
      return;
    }
    this.sentRun = this.run;
    this.c = { ...ZERO };
  }
}

function clampMs(ms: number): number {
  return Math.min(MAX_MS, Math.max(0, Math.round(ms)));
}

/** Coarse: touch + short side under 600 px is a phone, larger touch a tablet; a big screen without a fine pointer is a TV. */
function deviceClass(): TelemetryPayload['d'] {
  const short = Math.min(innerWidth, innerHeight);
  const long = Math.max(innerWidth, innerHeight);
  const has = (q: string) => typeof matchMedia === 'function' && matchMedia(q).matches;
  if (has('(pointer: coarse)')) return short < 600 ? 'phone' : long >= 1600 ? 'tv' : 'tablet';
  if (!has('(any-pointer: fine)') && long >= 1200) return 'tv';
  return 'desktop';
}

export const telemetry = new Telemetry();
