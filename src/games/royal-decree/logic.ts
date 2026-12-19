// Royal Decree: the sceptre jumps from guest to guest, and whoever holds it obeys a chain of
// moves in time. Phones time their own moves (so network lag never costs anyone); the server
// picks the holders, checks the reports and enforces a generous hard deadline.
// Pure TypeScript: no DOM, no Cloudflare, no Math.random / Date.now.
import { z } from 'zod';
import { defineGame, type GameCtx } from '../../core/game';
import { disarmPhase, markReturned } from '../../core/phases';
import type { Rng } from '../../core/rng';
import type { SettingField } from '../../shared/types';
import { drawPuzzle, type Puzzle } from './puzzles';
import {
  COUNTDOWN_MS,
  CROWN_MS,
  DUEL_CLOCK_START_MS,
  DUEL_CLOCK_STEP_MS,
  DUEL_HOLD_MS,
  DUEL_RESULT_MS,
  DUEL_REVEAL_MS,
  FREEZE_MS,
  GAP_MS,
  GOLDEN_CHAIN,
  GOLDEN_DELAY_MS,
  GOLDEN_LEAD_MS,
  LEAD_MS,
  MAX_CHAIN,
  MAX_TOUCH_POINTS,
  MOVE_EXTRA_MS,
  REHEARSAL_MS,
  RESULT_MS,
  TAP_GAP_MS,
  type Move,
} from './rules';

const TurnId = z.number().int().min(0).max(1_000_000);

export const actionSchema = z.discriminatedUnion('type', [
  /** End of rehearsal: which sensor moves this phone managed, and its ping. */
  z.object({ type: z.literal('ready'), shake: z.boolean(), rtt: z.number().int().min(0).max(10_000) }).strict(),
  /** A finished (or botched) chain: the phone's own time for each move it completed. */
  z
    .object({
      type: z.literal('turn'),
      turnId: TurnId,
      times: z.array(z.number().int().min(0).max(30_000)).max(MAX_CHAIN),
      failed: z.boolean(),
    })
    .strict(),
  /**
   * Progress for the TV only: fire-and-forget (the client sends `live` outside the outbox). `n` is
   * the move being worked on. A touch adds where the finger is on the pad (`pts`, flat x,y pairs
   * on a 0..1000 grid of the pad, `aspect` its width / height * 1000, `start` for a new touch) or
   * which tile it tapped.
   */
  z
    .object({
      type: z.literal('live'),
      turnId: TurnId,
      n: z.number().int().min(0).max(MAX_CHAIN),
      start: z.boolean().optional(),
      pts: z.array(z.number().int().min(0).max(1000)).max(2 * MAX_TOUCH_POINTS).optional(),
      aspect: z.number().int().min(100).max(10_000).optional(),
      tile: z.number().int().min(0).max(8).optional(),
    })
    .strict(),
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

/** Time per move: 3 s for the first 15 s, then speeds up every 15 s, plateauing smoothly toward 0.3 s. */
export function timePerMove(clockMs: number): number {
  return Math.round(300 + 2700 * 0.75 ** Math.floor(clockMs / 15_000));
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
}

/** Every move any phone can do. */
const SCREEN_MOVES: readonly Move[] = ['tap', 'double', 'triple', 'up', 'down', 'hold', 'circle', 'triangle', 'square', 'pick', 'number', 'spell'];
const FREEZE_CHANCE = 1 / 8;

export function drawMoves(rng: Rng, length: number, caps: Caps, freeze: boolean): Move[] {
  const pool: Move[] = [...SCREEN_MOVES, ...(caps.shake ? (['shake'] as const) : [])];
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

const chainMs = (windows: readonly number[]) => windows.reduce((sum, w) => sum + w + GAP_MS + TAP_GAP_MS, 0);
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
  /** By move index: what a matching move shows. */
  puzzles: (Puzzle | null)[];
  windows: number[];
  /** A knocked-out guest's chance to win a life back. */
  golden: boolean;
  /** Set when the turn is over: it stays up for RESULT_MS so the room sees how it went. */
  result: { ok: boolean } | null;
}

interface Duel {
  id: number;
  a: string;
  b: string;
  moves: Move[];
  puzzles: (Puzzle | null)[];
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
  /** Knocked-out guests who have had their golden sceptre. */
  goldenUsed: string[];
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
  /** `finished`: how far each duellist got, once they have reported. */
  duel: (Omit<Duel, 'reports' | 'deadline'> & { finished: Record<string, { done: number; ok: boolean }> }) | null;
  hit: RDState['hit'];
  winners: string[];
  /** `golden`: knocked out, and the golden sceptre may still come your way. */
  you: { caps: Caps | null; golden: boolean } | null;
}

const alive = (s: RDState): string[] => s.playerIds.filter((id) => s.lives[id] > 0);
const capsOf = (s: RDState, id: string): Caps => s.caps[id] ?? { shake: false };
const gameClock = (s: RDState, now: number): number => Math.max(0, now - s.playAt) * PACE_SCALE[s.pace];

/** The sceptres that keep the game going: every turn but the golden one. */
const regular = (s: RDState): Turn[] => s.turns.filter((t) => !t.golden);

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

/** A turn is over: judge it now, and let it stand for RESULT_MS before the sceptre moves on. */
function finishTurn(s: RDState, ctx: GameCtx, turn: Turn, ok: boolean): void {
  turn.result = { ok };
  if (turn.golden) {
    // Back in the game with one life, and off the list of the knocked out.
    if (ok) {
      s.lives[turn.holder] = 1;
      s.outOrder = s.outOrder.filter((id) => id !== turn.holder);
    }
  } else if (!ok) loseLife(s, turn.holder);
  ctx.setTimer(`turn:${turn.id}`, RESULT_MS);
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
  const fewest = Math.min(...alive(s).map((id) => s.lives[id]));
  const length = chainLength(ctx.rng, gameClock(s, ctx.now()), Math.min(2, s.lives[holder] - fewest));
  dealTurn(s, ctx, holder, length, false);
  s.lastHeld[holder] = ++s.handoffs;
  return true;
}

function dealTurn(s: RDState, ctx: GameCtx, holder: string, length: number, golden: boolean): void {
  const clock = gameClock(s, ctx.now());
  const moves = drawMoves(ctx.rng, length, capsOf(s, holder), true);
  const puzzles = moves.map((m) => drawPuzzle(ctx.rng, m));
  const windows = moves.map((m) => windowFor(m, clock));
  const turn: Turn = { id: s.nextTurnId++, holder, moves, puzzles, windows, golden, result: null };
  s.turns.push(turn);
  const lead = golden ? GOLDEN_LEAD_MS : LEAD_MS;
  ctx.setTimer(`turn:${turn.id}`, lead + chainMs(windows) + graceFor(s.rtt[holder] ?? DEFAULT_RTT));
}

/** The next knocked-out guest owed a golden sceptre: first out, first served, once each. */
function goldenNext(s: RDState): string | undefined {
  return s.outOrder.find((id) => s.lives[id] === 0 && !s.gone.includes(id) && !s.goldenUsed.includes(id));
}

/** One golden sceptre at a time, a few seconds after a guest is out or the last one ended. */
function armGolden(s: RDState, ctx: GameCtx): void {
  if (s.phase !== 'play' || s.turns.some((t) => t.golden) || ctx.timerAt('golden') !== null || !goldenNext(s)) return;
  ctx.setTimer('golden', GOLDEN_DELAY_MS);
}

function landGolden(s: RDState, ctx: GameCtx): void {
  const holder = goldenNext(s);
  if (s.phase !== 'play' || !holder || s.turns.some((t) => t.golden) || alive(s).length < 3) return;
  s.goldenUsed.push(holder);
  dealTurn(s, ctx, holder, GOLDEN_CHAIN, true);
}

function crown(s: RDState, ctx: GameCtx): void {
  for (const turn of [...s.turns]) removeTurn(s, ctx, turn);
  ctx.clearTimer('golden');
  s.phase = 'crown';
  s.winners = alive(s);
  setDeadline(s, ctx, CROWN_MS);
}

/** The duel's windows: on its own clock, slow at first and faster with every move (scaled by pace). */
export function duelWindows(moves: readonly Move[], pace: number): number[] {
  return moves.map((m, i) => windowFor(m, (DUEL_CLOCK_START_MS + DUEL_CLOCK_STEP_MS * i) * PACE_SCALE[pace]));
}

function startDuel(s: RDState, ctx: GameCtx): void {
  for (const turn of [...s.turns]) removeTurn(s, ctx, turn);
  ctx.clearTimer('golden');
  const [a, b] = alive(s);
  const moves = drawMoves(ctx.rng, MAX_CHAIN, { shake: capsOf(s, a).shake && capsOf(s, b).shake }, false);
  const puzzles = moves.map((m) => drawPuzzle(ctx.rng, m));
  const windows = duelWindows(moves, s.pace);
  const introAt = ctx.now();
  const goAt = introAt + DUEL_REVEAL_MS + DUEL_HOLD_MS;
  const deadline = goAt + chainMs(windows) + graceFor(Math.max(s.rtt[a] ?? DEFAULT_RTT, s.rtt[b] ?? DEFAULT_RTT));
  s.duel = { id: s.nextTurnId++, a, b, moves, puzzles, windows, introAt, goAt, deadline, reports: {}, loser: null };
  s.phase = 'duelIntro';
  setDeadline(s, ctx, goAt - introAt);
}

/** After anything changed during play: end the game, start the duel, or hand out sceptres. */
function settle(s: RDState, ctx: GameCtx, passer: string | null): void {
  const left = alive(s).length;
  if (left <= 1) return crown(s, ctx);
  if (left === 2) return startDuel(s, ctx);
  const want = Math.min(s.maxSceptres, left - 1);
  for (let turns = regular(s); turns.length > want; turns = regular(s)) removeTurn(s, ctx, turns[turns.length - 1]);
  while (regular(s).length < want && handOff(s, ctx, passer)) {
    /* one sceptre per pass */
  }
  armGolden(s, ctx);
}

function startPlay(s: RDState, ctx: GameCtx): void {
  s.phase = 'play';
  s.playAt = ctx.now();
  disarmPhase(s, ctx, null);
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
  if (s.phase !== 'play' || !turn || turn.holder !== playerId || turn.result) return;
  finishTurn(s, ctx, turn, !action.failed && action.times.length === turn.moves.length && clean(turn.windows));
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
      goldenUsed: [],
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
        s.caps[playerId] = { shake: action.shake };
        s.rtt[playerId] = action.rtt;
        if (allReady(s)) endRehearsal(s, ctx);
        return;
      case 'turn':
        return reportTurn(s, ctx, playerId, action);
      case 'live': {
        const duel = s.duel;
        const mine =
          s.turns.some((t) => t.id === action.turnId && t.holder === playerId && !t.result) ||
          (!!duel && duel.id === action.turnId && (duel.a === playerId || duel.b === playerId) && !duel.reports[playerId]);
        // Only the TV and the other phones need it. Nothing is stored, so no view changes.
        const { type: _type, ...live } = action;
        if (mine) ctx.broadcastEphemeral({ kind: 'rd-step', ...live, id: playerId }, { except: playerId });
        return;
      }
    }
  },

  onTimer(s, ctx, key) {
    if (key.startsWith('turn:')) {
      const turn = s.turns.find((t) => `turn:${t.id}` === key);
      if (s.phase !== 'play' || !turn) return;
      // A silent holder runs out of time; a finished turn has stood long enough.
      if (!turn.result) return finishTurn(s, ctx, turn, false);
      removeTurn(s, ctx, turn);
      settle(s, ctx, turn.golden ? null : turn.holder);
      return;
    }
    if (key === 'golden') return landGolden(s, ctx);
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
    if (s.gone.includes(playerId)) return;
    if (!(s.lives[playerId] > 0)) {
      // Already knocked out: no golden sceptre for a phone that is gone.
      s.gone.push(playerId);
      const golden = s.turns.find((t) => t.golden && t.holder === playerId);
      if (golden && s.phase === 'play') {
        removeTurn(s, ctx, golden);
        settle(s, ctx, null);
      }
      return;
    }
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
    markReturned(s, playerId);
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
        puzzles: duel.puzzles,
        windows: duel.windows,
        introAt: duel.introAt,
        goAt: duel.goAt,
        loser: duel.loser,
        finished: Object.fromEntries(Object.entries(duel.reports).map(([id, r]) => [id, { done: r.done, ok: r.ok }])),
      },
      hit: s.hit,
      winners: s.winners,
      you:
        viewer.kind === 'player'
          ? { caps: s.caps[viewer.id] ?? null, golden: s.lives[viewer.id] === 0 && !s.goldenUsed.includes(viewer.id) }
          : null,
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
        return v.ready.includes(me) ? null : { type: 'ready', shake: true, rtt: 80 };
      }
      const duel = v.phase === 'duel' && v.duel && (v.duel.a === me || v.duel.b === me) && !v.duel.finished[me] ? v.duel : null;
      const chain = duel ?? (v.phase === 'play' ? v.turns.find((t) => t.holder === me && !t.result) : undefined);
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
      return null;
    },
  },
});
