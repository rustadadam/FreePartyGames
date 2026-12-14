// Royal Decree: the sceptre jumps from guest to guest, and whoever holds it obeys a chain of
// moves in time. Phones time their own moves (so network lag never costs anyone); the server
// picks the holders, checks the reports and enforces a generous hard deadline.
// Pure TypeScript: no DOM, no Cloudflare, no Math.random / Date.now.
import { z } from 'zod';
import { defineGame, type GameCtx } from '../../core/game';
import type { Rng } from '../../core/rng';
import type { SettingField } from '../../shared/types';
import {
  COUNTDOWN_MS,
  CROWN_MS,
  CURSE_COOLDOWN_MS,
  DUEL_HOLD_MS,
  DUEL_RESULT_MS,
  DUEL_REVEAL_MS,
  FREEZE_MS,
  GAP_MS,
  LEAD_MS,
  MAX_CHAIN,
  MAX_CURSES,
  MOVE_EXTRA_MS,
  REHEARSAL_MS,
  type Move,
} from './rules';

const TurnId = z.number().int().min(0).max(1_000_000);

export const actionSchema = z.discriminatedUnion('type', [
  /** End of rehearsal: which sensor moves this phone managed, and its ping. */
  z.object({ type: z.literal('ready'), shake: z.boolean(), shout: z.boolean(), rtt: z.number().int().min(0).max(10_000) }).strict(),
  /** A finished (or botched) chain: the phone's own time for each move it completed. */
  z
    .object({
      type: z.literal('turn'),
      turnId: TurnId,
      times: z.array(z.number().int().min(0).max(30_000)).max(MAX_CHAIN),
      failed: z.boolean(),
    })
    .strict(),
  /** Progress for the TV only: fire-and-forget (the client sends `live` outside the outbox). */
  z.object({ type: z.literal('live'), turnId: TurnId, n: z.number().int().min(0).max(MAX_CHAIN) }).strict(),
  /** A court jester adds a move to someone's next turn. */
  z.object({ type: z.literal('curse'), target: z.string().min(1).max(64) }).strict(),
]);
export type RDAction = z.infer<typeof actionSchema>;

export interface RDSettings {
  lives: number;
  playersPerSceptre: number;
  /** Index into PACE_SCALE. */
  pace: number;
}

const settingsFields: SettingField[] = [
  { key: 'lives', label: 'Lives', hint: 'Mistakes before you are out', min: 1, max: 5, step: 1 },
  { key: 'playersPerSceptre', label: 'Guests per sceptre', hint: 'Fewer means more sceptres', min: 3, max: 15, step: 1 },
  { key: 'pace', label: 'Pace', min: 0, max: 2, step: 1, options: ['Gentle', 'Standard', 'Frantic'] },
];

/** How fast the game clock runs, by pace setting. */
export const PACE_SCALE = [0.7, 1, 1.4] as const;

/** [game clock ms, time per move ms]. Never resets; the last value is the floor. */
const TIME_CURVE: ReadonlyArray<readonly [number, number]> = [
  [0, 3000],
  [120_000, 2000],
  [240_000, 1000],
  [360_000, 400],
];

export function timePerMove(clockMs: number): number {
  for (let i = 1; i < TIME_CURVE.length; i++) {
    const [t1, v1] = TIME_CURVE[i];
    if (clockMs < t1) {
      const [t0, v0] = TIME_CURVE[i - 1];
      return Math.round(v0 + ((v1 - v0) * (clockMs - t0)) / (t1 - t0));
    }
  }
  return TIME_CURVE[TIME_CURVE.length - 1][1];
}

export function windowFor(move: Move, clockMs: number): number {
  return move === 'freeze' ? FREEZE_MS : timePerMove(clockMs) + MOVE_EXTRA_MS[move];
}

/** Average moves in a turn: 1.5 at the start, one more every 30 s. */
export function meanChain(clockMs: number): number {
  return 1.5 + clockMs / 30_000;
}

/** Normally distributed around meanChain (spread 1), plus `extra`, held to 1..MAX_CHAIN. */
export function chainLength(rng: Rng, clockMs: number, extra: number): number {
  const normal = Math.sqrt(-2 * Math.log(1 - rng.next())) * Math.cos(2 * Math.PI * rng.next());
  const base = Math.max(1, Math.round(meanChain(clockMs) + normal));
  return Math.min(MAX_CHAIN, base + extra);
}

export interface Caps {
  shake: boolean;
  shout: boolean;
}

const TOUCH_MOVES: readonly Move[] = ['tap', 'double', 'triple', 'up', 'down', 'hold'];
const FREEZE_CHANCE = 1 / 8;

export function drawMoves(rng: Rng, length: number, caps: Caps, freeze: boolean): Move[] {
  const pool: Move[] = [...TOUCH_MOVES, ...(caps.shake ? (['shake'] as const) : []), ...(caps.shout ? (['shout'] as const) : [])];
  const out: Move[] = [];
  for (let i = 0; i < length; i++) {
    out.push(freeze && out[i - 1] !== 'freeze' && rng.chance(FREEZE_CHANCE) ? 'freeze' : rng.pick(pool));
  }
  return out;
}

/** Sceptres for a game that starts with `players`. */
export function sceptreCount(players: number, perSceptre: number): number {
  return Math.max(1, Math.ceil(players / perSceptre));
}

/** The longer since your last turn and the more spare lives you have, the likelier you are picked. */
export function lotteryWeight(handoffsSince: number, spareLives: number): number {
  return (1 + handoffsSince) ** 2 * (1 + 0.5 * spareLives);
}

function pickWeighted(rng: Rng, ids: readonly string[], weights: readonly number[]): string {
  let roll = rng.next() * weights.reduce((a, b) => a + b, 0);
  for (let i = 0; i < ids.length; i++) {
    roll -= weights[i];
    if (roll < 0) return ids[i];
  }
  return ids[ids.length - 1];
}

/** How long the server waits past the sum of windows: scales with the phone's ping. */
export function graceFor(rtt: number): number {
  return Math.min(3000, Math.max(1000, 2 * rtt + 800));
}

const chainMs = (windows: readonly number[]) => windows.reduce((sum, w) => sum + w + GAP_MS, 0);
/** Allowed rounding slack on a reported time. */
const SLACK_MS = 50;

export interface DuelReport {
  /** Moves completed. */
  done: number;
  /** Time spent on those moves. */
  ms: number;
  ok: boolean;
}

/** Who lost a duel exchange: 'a', 'b', or null for a dead tie. */
export function duelLoser(a: DuelReport, b: DuelReport): 'a' | 'b' | null {
  if (a.ok !== b.ok) return a.ok ? 'b' : 'a';
  if (a.done !== b.done) return a.done < b.done ? 'a' : 'b';
  if (a.ms !== b.ms) return a.ms > b.ms ? 'a' : 'b';
  return null;
}

const DEAD_TIES_TO_SHARE = 3;
/** A duellist's clock may run slightly ahead of the server's. */
const EARLY_REPORT_MS = 1000;
const DEFAULT_RTT = 300;

type Phase = 'rehearsal' | 'countdown' | 'play' | 'duelIntro' | 'duel' | 'duelResult' | 'crown' | 'done';

export interface Turn {
  id: number;
  holder: string;
  moves: Move[];
  windows: number[];
  /** Jester curses folded into this chain. */
  cursed: number;
}

interface Duel {
  id: number;
  a: string;
  b: string;
  moves: Move[];
  windows: number[];
  /** Server ms the reveal starts. */
  introAt: number;
  /** Server ms both duellists start. */
  goAt: number;
  deadline: number;
  reports: Record<string, DuelReport>;
  loser: string | null;
}

export interface RDState {
  phase: Phase;
  playerIds: string[];
  names: Record<string, string>;
  lives: Record<string, number>;
  startLives: number;
  maxSceptres: number;
  pace: number;
  caps: Record<string, Caps>;
  rtt: Record<string, number>;
  ready: string[];
  /** Left the game (and so were knocked out). */
  gone: string[];
  /** Eliminated, first out first. */
  outOrder: string[];
  turns: Turn[];
  nextTurnId: number;
  handoffs: number;
  lastHeld: Record<string, number>;
  curses: Record<string, number>;
  curseReadyAt: Record<string, number>;
  /** Server ms the game clock started. */
  playAt: number;
  /** Server ms the rehearsal or countdown ends. */
  deadline: number | null;
  duel: Duel | null;
  ties: number;
  /** The latest life lost. `n` counts them, so clients can react to each. */
  hit: { n: number; id: string; out: boolean } | null;
  winners: string[];
}

export interface RDView {
  phase: Phase;
  players: string[];
  lives: Record<string, number>;
  startLives: number;
  ready: string[];
  deadline: number | null;
  turns: Turn[];
  duel: (Omit<Duel, 'reports' | 'deadline'> & { reported: string[] }) | null;
  curses: Record<string, number>;
  hit: RDState['hit'];
  winners: string[];
  you: { caps: Caps | null; curseReadyAt: number } | null;
}

const alive = (s: RDState): string[] => s.playerIds.filter((id) => s.lives[id] > 0);
const capsOf = (s: RDState, id: string): Caps => s.caps[id] ?? { shake: false, shout: false };
const gameClock = (s: RDState, now: number): number => Math.max(0, now - s.playAt) * PACE_SCALE[s.pace];

function setDeadline(s: RDState, ctx: GameCtx, ms: number): void {
  ctx.setTimer('phase', ms);
  s.deadline = ctx.timerAt('phase');
}

function removeTurn(s: RDState, ctx: GameCtx, turn: Turn): void {
  s.turns = s.turns.filter((t) => t !== turn);
  ctx.clearTimer(`turn:${turn.id}`);
}

function loseLife(s: RDState, id: string): void {
  if (s.lives[id] <= 0) return;
  s.lives[id]--;
  const out = s.lives[id] === 0;
  if (out) s.outOrder.push(id);
  s.hit = { n: (s.hit?.n ?? 0) + 1, id, out };
}

/** Lottery over the players without a sceptre, skipping `passer` when anyone else can take it. */
export function pickHolder(s: RDState, rng: Rng, passer: string | null): string | null {
  const holding = new Set(s.turns.map((t) => t.holder));
  const free = alive(s).filter((id) => !holding.has(id));
  if (!free.length) return null;
  const others = free.filter((id) => id !== passer);
  const pool = others.length ? others : free;
  const fewest = Math.min(...alive(s).map((id) => s.lives[id]));
  return pickWeighted(
    rng,
    pool,
    pool.map((id) => lotteryWeight(s.handoffs - (s.lastHeld[id] ?? 0), s.lives[id] - fewest)),
  );
}

function handOff(s: RDState, ctx: GameCtx, passer: string | null): boolean {
  const holder = pickHolder(s, ctx.rng, passer);
  if (!holder) return false;
  const clock = gameClock(s, ctx.now());
  const fewest = Math.min(...alive(s).map((id) => s.lives[id]));
  const cursed = s.curses[holder] ?? 0;
  delete s.curses[holder];
  const length = chainLength(ctx.rng, clock, Math.min(2, s.lives[holder] - fewest) + cursed);
  const moves = drawMoves(ctx.rng, length, capsOf(s, holder), true);
  const windows = moves.map((m) => windowFor(m, clock));
  const turn: Turn = { id: s.nextTurnId++, holder, moves, windows, cursed };
  s.turns.push(turn);
  s.lastHeld[holder] = ++s.handoffs;
  ctx.setTimer(`turn:${turn.id}`, LEAD_MS + chainMs(windows) + graceFor(s.rtt[holder] ?? DEFAULT_RTT));
  return true;
}

function crown(s: RDState, ctx: GameCtx): void {
  for (const turn of [...s.turns]) removeTurn(s, ctx, turn);
  s.phase = 'crown';
  s.winners = alive(s);
  setDeadline(s, ctx, CROWN_MS);
}

function startDuel(s: RDState, ctx: GameCtx): void {
  for (const turn of [...s.turns]) removeTurn(s, ctx, turn);
  const [a, b] = alive(s);
  const clock = gameClock(s, ctx.now());
  const caps = { shake: capsOf(s, a).shake && capsOf(s, b).shake, shout: capsOf(s, a).shout && capsOf(s, b).shout };
  const moves = drawMoves(ctx.rng, MAX_CHAIN, caps, false);
  const windows = moves.map((m) => windowFor(m, clock));
  const introAt = ctx.now();
  const goAt = introAt + DUEL_REVEAL_MS + DUEL_HOLD_MS;
  const deadline = goAt + chainMs(windows) + graceFor(Math.max(s.rtt[a] ?? DEFAULT_RTT, s.rtt[b] ?? DEFAULT_RTT));
  s.duel = { id: s.nextTurnId++, a, b, moves, windows, introAt, goAt, deadline, reports: {}, loser: null };
  s.phase = 'duelIntro';
  s.curses = {};
  setDeadline(s, ctx, goAt - introAt);
}

/** After anything changed during play: end the game, start the duel, or hand out sceptres. */
function settle(s: RDState, ctx: GameCtx, passer: string | null): void {
  const left = alive(s).length;
  if (left <= 1) return crown(s, ctx);
  if (left === 2) return startDuel(s, ctx);
  const want = Math.min(s.maxSceptres, left - 1);
  while (s.turns.length > want) removeTurn(s, ctx, s.turns[s.turns.length - 1]);
  while (s.turns.length < want && handOff(s, ctx, passer)) {
    /* one sceptre per pass */
  }
}

function startPlay(s: RDState, ctx: GameCtx): void {
  s.phase = 'play';
  s.playAt = ctx.now();
  s.deadline = null;
  ctx.clearTimer('phase');
  settle(s, ctx, null);
}

function endRehearsal(s: RDState, ctx: GameCtx): void {
  // With two or fewer left there is nothing to count down to: the duel has its own reveal.
  if (alive(s).length <= 2) return startPlay(s, ctx);
  s.phase = 'countdown';
  setDeadline(s, ctx, COUNTDOWN_MS);
}

const allReady = (s: RDState) => alive(s).every((id) => s.ready.includes(id));

function judgeDuel(s: RDState, ctx: GameCtx): void {
  const duel = s.duel!;
  const none: DuelReport = { done: 0, ms: 0, ok: false };
  const side = duelLoser(duel.reports[duel.a] ?? none, duel.reports[duel.b] ?? none);
  duel.loser = side === null ? null : duel[side];
  if (duel.loser) {
    s.ties = 0;
    loseLife(s, duel.loser);
  } else {
    s.ties++;
  }
  s.phase = 'duelResult';
  setDeadline(s, ctx, DUEL_RESULT_MS);
}

function reportTurn(s: RDState, ctx: GameCtx, playerId: string, action: Extract<RDAction, { type: 'turn' }>): void {
  const clean = (windows: readonly number[]) => action.times.every((t, i) => i < windows.length && t <= windows[i] + SLACK_MS);
  const duel = s.duel;
  if (duel && duel.id === action.turnId) {
    const open = s.phase === 'duel' || (s.phase === 'duelIntro' && ctx.now() >= duel.goAt - EARLY_REPORT_MS);
    if (!open || (playerId !== duel.a && playerId !== duel.b) || duel.reports[playerId]) return;
    const valid = clean(duel.windows);
    duel.reports[playerId] = {
      done: valid ? action.times.length : 0,
      ms: valid ? action.times.reduce((a, b) => a + b, 0) : 0,
      ok: valid && !action.failed && action.times.length === duel.moves.length,
    };
    if (duel.reports[duel.a] && duel.reports[duel.b]) judgeDuel(s, ctx);
    return;
  }
  const turn = s.turns.find((t) => t.id === action.turnId);
  if (s.phase !== 'play' || !turn || turn.holder !== playerId) return;
  const ok = !action.failed && action.times.length === turn.moves.length && clean(turn.windows);
  removeTurn(s, ctx, turn);
  if (!ok) loseLife(s, playerId);
  settle(s, ctx, playerId);
}

export default defineGame<RDState, RDAction, RDSettings>({
  manifest: {
    id: 'royal-decree',
    title: 'Royal Decree',
    tagline: 'The sceptre is yours. Obey before time runs out!',
    minPlayers: 2,
    maxPlayers: 30,
    screen: 'optional',
    estMinutes: 5,
  },
  defaultSettings: { lives: 2, playersPerSceptre: 5, pace: 1 },
  settingsFields,
  actionSchema,

  setup(ctx, players, settings) {
    const s: RDState = {
      phase: 'rehearsal',
      playerIds: players.map((p) => p.id),
      names: Object.fromEntries(players.map((p) => [p.id, p.name])),
      lives: Object.fromEntries(players.map((p) => [p.id, settings.lives])),
      startLives: settings.lives,
      maxSceptres: sceptreCount(players.length, settings.playersPerSceptre),
      pace: settings.pace,
      caps: {},
      rtt: {},
      ready: [],
      gone: [],
      outOrder: [],
      turns: [],
      nextTurnId: 1,
      handoffs: 0,
      lastHeld: {},
      curses: {},
      curseReadyAt: {},
      playAt: ctx.now(),
      deadline: null,
      duel: null,
      ties: 0,
      hit: null,
      winners: [],
    };
    setDeadline(s, ctx, REHEARSAL_MS);
    return s;
  },

  onAction(s, ctx, playerId, action) {
    switch (action.type) {
      case 'ready':
        if (s.phase !== 'rehearsal' || s.ready.includes(playerId)) return;
        s.ready.push(playerId);
        s.caps[playerId] = { shake: action.shake, shout: action.shout };
        s.rtt[playerId] = action.rtt;
        if (allReady(s)) endRehearsal(s, ctx);
        return;
      case 'turn':
        return reportTurn(s, ctx, playerId, action);
      case 'live': {
        const mine =
          s.turns.some((t) => t.id === action.turnId && t.holder === playerId) ||
          (!!s.duel && s.duel.id === action.turnId && (s.duel.a === playerId || s.duel.b === playerId));
        if (mine) ctx.broadcastEphemeral({ kind: 'rd-step', turnId: action.turnId, id: playerId, n: action.n }, { except: playerId });
        return;
      }
      case 'curse': {
        const { target } = action;
        if (s.phase !== 'play' || s.lives[playerId] !== 0 || !(s.lives[target] > 0)) return;
        if (ctx.now() < (s.curseReadyAt[playerId] ?? 0) || (s.curses[target] ?? 0) >= MAX_CURSES) return;
        s.curses[target] = (s.curses[target] ?? 0) + 1;
        s.curseReadyAt[playerId] = ctx.now() + CURSE_COOLDOWN_MS;
        return;
      }
    }
  },

  onTimer(s, ctx, key) {
    if (key.startsWith('turn:')) {
      const turn = s.turns.find((t) => `turn:${t.id}` === key);
      if (s.phase !== 'play' || !turn) return;
      removeTurn(s, ctx, turn);
      loseLife(s, turn.holder);
      settle(s, ctx, turn.holder);
      return;
    }
    if (key !== 'phase') return;
    if (s.phase === 'rehearsal') endRehearsal(s, ctx);
    else if (s.phase === 'countdown') startPlay(s, ctx);
    else if (s.phase === 'duelIntro' && s.duel) {
      s.phase = 'duel';
      setDeadline(s, ctx, s.duel.deadline - ctx.now());
    } else if (s.phase === 'duel') judgeDuel(s, ctx);
    else if (s.phase === 'duelResult') {
      if (alive(s).length <= 1 || s.ties >= DEAD_TIES_TO_SHARE) crown(s, ctx);
      else startDuel(s, ctx);
    } else if (s.phase === 'crown') {
      s.phase = 'done';
      s.deadline = null;
    }
  },

  // Leaving knocks you out, so the game never waits on a phone that is gone.
  onPlayerLeave(s, ctx, playerId) {
    if (!(s.lives[playerId] > 0)) return;
    s.gone.push(playerId);
    s.lives[playerId] = 0;
    s.outOrder.push(playerId);
    if (s.phase === 'rehearsal') {
      if (allReady(s)) endRehearsal(s, ctx);
    } else if (s.phase === 'play') {
      for (const turn of s.turns.filter((t) => t.holder === playerId)) removeTurn(s, ctx, turn);
      settle(s, ctx, playerId);
    } else if ((s.phase === 'duelIntro' || s.phase === 'duel') && s.duel && (s.duel.a === playerId || s.duel.b === playerId)) {
      crown(s, ctx);
    }
  },

  // Back before the game got going: take your place again.
  onPlayerReturn(s, _ctx, playerId) {
    if ((s.phase !== 'rehearsal' && s.phase !== 'countdown') || !s.gone.includes(playerId)) return;
    s.gone = s.gone.filter((id) => id !== playerId);
    s.outOrder = s.outOrder.filter((id) => id !== playerId);
    s.lives[playerId] = s.startLives;
  },

  view(s, viewer): RDView {
    const duel = s.duel;
    return {
      phase: s.phase,
      players: s.playerIds,
      lives: s.lives,
      startLives: s.startLives,
      ready: s.ready,
      deadline: s.deadline,
      turns: s.turns,
      duel: duel && {
        id: duel.id,
        a: duel.a,
        b: duel.b,
        moves: duel.moves,
        windows: duel.windows,
        introAt: duel.introAt,
        goAt: duel.goAt,
        loser: duel.loser,
        reported: Object.keys(duel.reports),
      },
      curses: s.curses,
      hit: s.hit,
      winners: s.winners,
      you: viewer.kind === 'player' ? { caps: s.caps[viewer.id] ?? null, curseReadyAt: s.curseReadyAt[viewer.id] ?? 0 } : null,
    };
  },

  // Points: one, plus one for everyone you outlasted, so the last three fill the podium.
  result(s) {
    if (s.phase !== 'done') return null;
    const scores: Record<string, number> = {};
    s.outOrder.forEach((id, i) => (scores[id] = i + 1));
    for (const id of s.winners) scores[id] = s.outOrder.length + 1;
    const champs = s.winners.map((id) => s.names[id]);
    return { scores, summary: champs.length ? `${champs.join(' and ')} kept hold of the sceptre!` : 'The sceptre lies unclaimed.' };
  },

  bot: {
    act(view, rng, me) {
      const v = view as RDView;
      if (v.phase === 'rehearsal') {
        return v.ready.includes(me) ? null : { type: 'ready', shake: true, shout: true, rtt: 80 };
      }
      const duel = v.phase === 'duel' && v.duel && (v.duel.a === me || v.duel.b === me) && !v.duel.reported.includes(me) ? v.duel : null;
      const chain = duel ?? (v.phase === 'play' ? v.turns.find((t) => t.holder === me) : undefined);
      if (chain) {
        // Act on a later tick some of the time, so a turn lasts a moment on the TV.
        if (!rng.chance(0.5)) return null;
        const times: number[] = [];
        for (let i = 0; i < chain.moves.length; i++) {
          const t = chain.moves[i] === 'freeze' ? chain.windows[i] : rng.int(300, 1500);
          if (t > chain.windows[i] || rng.chance(0.02)) return { type: 'turn', turnId: chain.id, times, failed: true };
          times.push(t);
        }
        return { type: 'turn', turnId: chain.id, times, failed: false };
      }
      if (v.phase === 'play' && v.lives[me] === 0 && rng.chance(0.05)) {
        const targets = v.players.filter((id) => v.lives[id] > 0);
        if (targets.length) return { type: 'curse', target: rng.pick(targets) };
      }
      return null;
    },
  },
});
