// Red Handed: social push-your-luck chicken with mixed odds clues, shared rollover pot, and live bystander sabotage.
// Pure TypeScript: no DOM, no Cloudflare, no Math.random / Date.now (use ctx.rng / ctx.now).
import { z } from 'zod';
import { defineGame, type GameCtx } from '../../core/game';
import type { Rng } from '../../core/rng';
import type { SettingField } from '../../shared/types';
import {
  BAIL_CIRCLE_MS,
  BAIL_PAYOUT_HOLD_MS,
  BAND_WIDTH,
  DEFAULT_LEDGER_STEP_SECONDS,
  DEFAULT_ROUNDS,
  DEFAULT_STEP_SECONDS,
  LEDGER_LAST_EXTRA_MS,
  MAX_DEATH_PCT,
  OUTCOME_REVEAL_MS,
  ROUND_END_MS,
  SABOTAGE_COST,
  SABOTAGE_GRACE_MS,
  SABOTAGE_STEP_PCT,
} from './rules';

export const actionSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('pick'), choice: z.enum(['stay', 'bail']) }).strict(),
  z.object({ type: z.literal('sabotage') }).strict(),
  z.object({ type: z.literal('pass') }).strict(),
  z.object({ type: z.literal('ready') }).strict(),
]);

export type RHAction = z.infer<typeof actionSchema>;

export interface RHSettings {
  rounds: number;
  stepSeconds: number;
  ledgerStepSeconds: number;
}

const settingsFields: SettingField[] = [
  { key: 'rounds', label: 'Rounds', hint: 'Banked points carry across rounds', min: 2, max: 6, step: 1 },
  { key: 'stepSeconds', label: 'Step time', hint: 'Time to talk, bluff, and lock in', min: 10, max: 35, step: 5, unit: 's' },
  { key: 'ledgerStepSeconds', label: 'Odds reveal speed', hint: 'Seconds per step in round recap', min: 2, max: 10, step: 1, unit: 's' },
];

export type Phase = 'decide' | 'revealBail' | 'revealOutcome' | 'ledger' | 'roundEnd' | 'done';
export type PlayerRoundStatus = 'active' | 'bailed' | 'busted';

export type Clue =
  | { kind: 'band'; lo: number; hi: number }
  | { kind: 'vsPlayer'; targetId: string; dir: 'higher' | 'lower' }
  | { kind: 'trend'; dir: 'higher' | 'lower' }
  | { kind: 'bound'; op: 'min' | 'max'; pct: number }
  /** "Closer to lo than hi" (side 'low') or "closer to hi than lo" (side 'high'). */
  | { kind: 'half'; lo: number; hi: number; side: 'low' | 'high' };

export interface BailReveal {
  bailedIds: string[];
  potBeforeSplit: number;
  sharePerBailer: number;
  remainder: number;
}

export interface OutcomeReveal {
  busted: boolean;
  stayers: string[];
  potAfterStep: number;
  sabotaged: boolean;
}

export interface LedgerEntry {
  round: number;
  step: number;
  basePct: number;
  sabotagePct: number;
  totalPct: number;
  roll: number | null;
  busted: boolean;
  stayerCount: number;
  bailCount: number;
  bailedIds: string[];
}

export interface RHState {
  playerIds: string[];
  names: Record<string, string>;
  gone: string[];
  round: number;
  rounds: number;
  step: number;
  stepMs: number;
  ledgerStepMs: number;
  phase: Phase;
  deadline: number | null;
  phaseTotalMs: number;
  scores: Record<string, number>;
  pot: number;
  status: Record<string, PlayerRoundStatus>;
  choices: Record<string, 'stay' | 'bail'>;
  clues: Record<string, Clue>;
  basePct: number;
  prevBasePct: number | null;
  lastStepTotalPct: number;
  sabotagePct: number;
  sabotagedBy: string[];
  sabotagedThisStep: string[];
  bystanderPassed: string[];
  bailReveal: BailReveal | null;
  bailRevealStartAt: number | null;
  outcomeReveal: OutcomeReveal | null;
  /** Stored during revealBail/revealOutcome to apply roll outcome & next pot cleanly. */
  pendingRoll: {
    busted: boolean;
    roll: number | null;
    totalPct: number;
    stayers: string[];
    bailedNow: string[];
  } | null;
  history: LedgerEntry[];
  ledgerStartAt: number | null;
  ready: string[];
  roundStartScores: Record<string, number>;
}

export interface RHView {
  phase: Phase;
  round: number;
  rounds: number;
  step: number;
  deadline: number | null;
  phaseTotalMs: number;
  players: string[];
  gone: string[];
  status: Record<string, PlayerRoundStatus>;
  lockedIds: string[];
  pot: number;
  bailReveal: BailReveal | null;
  bailRevealStartAt: number | null;
  outcomeReveal: OutcomeReveal | null;
  /** Public scoreboard shown only between rounds (hidden mid-round so score clues require talking). */
  scores: Record<string, number> | null;
  readyIds: string[];
  /** Revealed at the end of each round for that round only ('ledger' phase), stacking top-down. */
  ledger: LedgerEntry[] | null;
  ledgerStartAt: number | null;
  ledgerStepMs: number;
  you: {
    status: PlayerRoundStatus;
    banked: number;
    locked: boolean;
    choice: 'stay' | 'bail' | null;
    clue: Clue | null;
    canSabotage: boolean;
    bystanderPassedThisStep: boolean;
    sabotagedThisRound: boolean;
    sabotagedThisStep: boolean;
    ready: boolean;
    roundDelta: number;
  } | null;
}

/**
 * Truly random death percentage in [0, 90]:
 * Step 1 median = 0%, rising +10% per step up to a 90% max median on Step 10+,
 * while still allowing rare high spikes up to 90% even on Step 1.
 */
export function rollBaseDeathPct(rng: Rng, step: number): number {
  const targetMedian = Math.min(MAX_DEATH_PCT, Math.max(0, (step - 1) * 10));
  const u = rng.next();

  if (targetMedian === 0) {
    if (u <= 0.5) return 0;
    const t = (u - 0.5) * 2;
    return Math.min(MAX_DEATH_PCT, Math.round(MAX_DEATH_PCT * Math.pow(t, 2.8)));
  }

  if (targetMedian >= MAX_DEATH_PCT) {
    if (u >= 0.5) return MAX_DEATH_PCT;
    const t = u * 2;
    return Math.max(0, Math.round(MAX_DEATH_PCT * Math.pow(t, 0.35)));
  }

  const m = targetMedian / MAX_DEATH_PCT;
  const k = Math.log(m) / Math.log(0.5);
  const raw = Math.round(MAX_DEATH_PCT * Math.pow(u, k));
  return Math.max(0, Math.min(MAX_DEATH_PCT, raw));
}

/** Initial pot on Step 1 so even a Step 1 bail earns points. */
export function calcStartingPot(activeCount: number): number {
  return Math.max(4, Math.min(12, activeCount));
}

/**
 * Amount added to the pot when stayers survive into `nextStep`:
 * escalates with step, correlates with the danger just survived (`prevTotalPct`),
 * and adds normal-distributed noise so players cannot invert exact odds from the pot jump.
 */
export function calcStepPotAdd(rng: Rng, nextStep: number, activeCount: number, prevTotalPct: number): number {
  const stepBase = 3 + nextStep * 2.5;
  const dangerBonus = (prevTotalPct / 100) * (6 + nextStep * 2.5);
  const scale = 0.75 + Math.min(12, activeCount) * 0.12;
  const mean = (stepBase + dangerBonus) * scale;
  const u1 = Math.max(1e-9, rng.next());
  const u2 = rng.next();
  const z = Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
  const stdDev = Math.max(2, mean * 0.25);
  return Math.max(nextStep + 2, Math.round(mean + z * stdDev));
}

function presentIds(s: RHState): string[] {
  return s.playerIds.filter((id) => !s.gone.includes(id));
}

function activePresentIds(s: RHState): string[] {
  return s.playerIds.filter((id) => !s.gone.includes(id) && s.status[id] === 'active');
}

function eligibleBystanderExists(s: RHState): boolean {
  return s.playerIds.some(
    (id) =>
      !s.gone.includes(id) &&
      s.status[id] === 'bailed' &&
      !s.sabotagedBy.includes(id) &&
      !s.bystanderPassed.includes(id) &&
      (s.scores[id] ?? 0) >= SABOTAGE_COST,
  );
}

function setPhaseTimer(s: RHState, ctx: GameCtx, ms: number): void {
  ctx.clearTimer('phase');
  ctx.setTimer('phase', ms);
  s.deadline = ctx.now() + ms;
  s.phaseTotalMs = ms;
}

/** Inclusive whole-number range a clue allows, or null when it says nothing about the number itself. */
export function clueBounds(c: Clue): { lo: number; hi: number } | null {
  if (c.kind === 'band') return { lo: c.lo, hi: c.hi };
  if (c.kind === 'bound') return c.op === 'min' ? { lo: c.pct, hi: MAX_DEATH_PCT } : { lo: 0, hi: c.pct - 1 };
  if (c.kind === 'half') {
    const mid = (c.lo + c.hi) / 2;
    return c.side === 'low' ? { lo: c.lo, hi: Math.ceil(mid) - 1 } : { lo: Math.floor(mid) + 1, hi: c.hi };
  }
  return null;
}

/** Most "at least" clues a step may hand out; the rest of the lower edges come from `half` clues. */
export const MAX_MIN_CLUES = 2;
/** The clues together pin the bust chance to this many whole numbers. */
const WINDOW_SIZE = 3;

/** A band clue of the usual width that holds the whole window. */
function makeBandClue(rng: Rng, wLo: number, wHi: number): Clue {
  const lo = rng.int(Math.max(0, wHi - BAND_WIDTH), Math.min(wLo, MAX_DEATH_PCT - BAND_WIDTH));
  return { kind: 'band', lo, hi: lo + BAND_WIDTH };
}

/** "Closer to the low end of lo–hi": the number is below the midpoint, so the effective ceiling is `edge`. */
function makeLowHalf(rng: Rng, edge: number, wLo: number): Clue | null {
  for (const w of rng.shuffle(Array.from({ length: 41 }, (_, i) => i + 10))) {
    const lo = (2 * edge + (w % 2 === 0 ? 2 : 1) - w) / 2;
    if (lo >= 0 && lo <= wLo && lo + w <= MAX_DEATH_PCT) return { kind: 'half', lo, hi: lo + w, side: 'low' };
  }
  return null;
}

/** "Closer to the high end of lo–hi": the number is above the midpoint, so the effective floor is `edge`. */
function makeHighHalf(rng: Rng, edge: number, wHi: number): Clue | null {
  for (const w of rng.shuffle(Array.from({ length: 41 }, (_, i) => i + 10))) {
    const lo = (2 * edge - (w % 2 === 0 ? 2 : 1) - w) / 2;
    if (lo >= 0 && lo + w >= wHi && lo + w <= MAX_DEATH_PCT) return { kind: 'half', lo, hi: lo + w, side: 'high' };
  }
  return null;
}

/** A clue whose floor is `edge` (every number from `edge` up stays possible). */
function makeFloorClue(rng: Rng, edge: number, wHi: number, minLeft: boolean): Clue | null {
  if (edge < 1) return null;
  if (minLeft && rng.chance(0.4)) return { kind: 'bound', op: 'min', pct: edge };
  return makeHighHalf(rng, edge, wHi) ?? (minLeft ? { kind: 'bound', op: 'min', pct: edge } : null);
}

/** A clue whose ceiling is `edge` (every number up to `edge` stays possible). */
function makeCeilingClue(rng: Rng, edge: number, wLo: number): Clue | null {
  if (edge >= MAX_DEATH_PCT) return null;
  if (rng.chance(0.4)) return { kind: 'bound', op: 'max', pct: edge + 1 };
  return makeLowHalf(rng, edge, wLo) ?? { kind: 'bound', op: 'max', pct: edge + 1 };
}

function makeVsPlayerClue(s: RHState, rng: Rng, recipientId: string, basePct: number): Clue | null {
  const valid = s.playerIds.filter((id) => {
    if (id === recipientId || s.gone.includes(id)) return false;
    const sc = s.scores[id] ?? 0;
    return sc >= 5 && sc <= 85 && sc !== basePct;
  });
  if (!valid.length) return null;
  const close = valid.filter((id) => Math.abs((s.scores[id] ?? 0) - basePct) <= 35);
  const targetId = rng.pick(close.length ? close : valid);
  const dir = basePct > (s.scores[targetId] ?? 0) ? 'higher' : 'lower';
  return { kind: 'vsPlayer', targetId, dir };
}

/**
 * Deals one clue per active player so that, put together, they pin the bust chance to a window of
 * WINDOW_SIZE whole numbers. One clue holds the window's floor and one its ceiling; the others
 * are looser, so everyone's clue matters and nobody's clue alone gives the answer away.
 */
function dealClues(s: RHState, rng: Rng): void {
  s.clues = {};
  const recipients = rng.shuffle(s.playerIds.filter((id) => s.status[id] === 'active'));
  const wLo = Math.min(Math.max(0, s.basePct - rng.int(0, WINDOW_SIZE - 1)), MAX_DEATH_PCT - (WINDOW_SIZE - 1));
  const wHi = wLo + WINDOW_SIZE - 1;
  const hasTrend = s.step >= 2 && s.prevBasePct !== null && s.basePct !== s.prevBasePct;
  let minCount = 0;

  const floor = (edge: number): Clue | null => {
    const c = makeFloorClue(rng, edge, wHi, minCount < MAX_MIN_CLUES);
    if (c?.kind === 'bound') minCount++;
    return c;
  };
  const filler = (pid: string): Clue | null => {
    const kinds = ['band', 'floor', 'ceiling', 'vsPlayer', ...(hasTrend ? ['trend'] : [])];
    switch (rng.pick(kinds)) {
      case 'floor':
        return floor(wLo - rng.int(2, 30));
      case 'ceiling':
        return makeCeilingClue(rng, wHi + rng.int(2, 30), wLo);
      case 'vsPlayer':
        return makeVsPlayerClue(s, rng, pid, s.basePct);
      case 'trend':
        return { kind: 'trend', dir: s.basePct > s.prevBasePct! ? 'higher' : 'lower' };
      default:
        return null;
    }
  };

  recipients.forEach((pid, idx) => {
    let clue: Clue | null = null;
    if (recipients.length >= 2 && idx === 0) clue = floor(wLo);
    else if (recipients.length >= 2 && idx === 1) clue = makeCeilingClue(rng, wHi, wLo);
    else if (recipients.length >= 2) clue = filler(pid);
    s.clues[pid] = clue ?? makeBandClue(rng, wLo, wHi);
  });
}

function startStep(s: RHState, ctx: GameCtx): void {
  s.step++;
  s.phase = 'decide';
  s.choices = {};
  s.sabotagePct = 0;
  s.sabotagedThisStep = [];
  s.bystanderPassed = [];
  s.bailReveal = null;
  s.bailRevealStartAt = null;
  s.outcomeReveal = null;
  s.pendingRoll = null;
  s.prevBasePct = s.step === 1 ? null : s.basePct;
  s.basePct = rollBaseDeathPct(ctx.rng, s.step);
  const activeCount = activePresentIds(s).length || s.playerIds.filter((id) => s.status[id] === 'active').length;
  if (s.step === 1) {
    s.pot = calcStartingPot(activeCount);
  } else {
    s.pot += calcStepPotAdd(ctx.rng, s.step, activeCount, s.lastStepTotalPct);
  }
  dealClues(s, ctx.rng);
  setPhaseTimer(s, ctx, s.stepMs);
}

function startRound(s: RHState, ctx: GameCtx): void {
  s.round++;
  s.step = 0;
  s.pot = 0;
  s.basePct = 0;
  s.prevBasePct = null;
  s.lastStepTotalPct = 0;
  s.sabotagedBy = [];
  s.ready = [];
  s.roundStartScores = { ...s.scores };
  for (const id of s.playerIds) {
    s.status[id] = s.gone.includes(id) ? 'bailed' : 'active';
  }
  startStep(s, ctx);
}

function enterLedger(s: RHState, ctx: GameCtx): void {
  const roundEntries = s.history.filter((h) => h.round === s.round);
  const totalMs = Math.max(s.ledgerStepMs, roundEntries.length * s.ledgerStepMs + LEDGER_LAST_EXTRA_MS);
  s.phase = 'ledger';
  s.ledgerStartAt = ctx.now();
  s.ready = [];
  setPhaseTimer(s, ctx, totalMs);
}

function enterOutcomeReveal(s: RHState, ctx: GameCtx): void {
  const p = s.pendingRoll;
  if (!p || p.stayers.length === 0) {
    enterLedger(s, ctx);
    return;
  }

  if (p.busted) {
    for (const id of p.stayers) {
      s.status[id] = 'busted';
    }
    s.pot = 0;
  }

  s.outcomeReveal = {
    busted: p.busted,
    stayers: p.stayers,
    potAfterStep: s.pot,
    sabotaged: s.sabotagePct > 0,
  };
  s.phase = 'revealOutcome';
  setPhaseTimer(s, ctx, OUTCOME_REVEAL_MS);
}

function resolveStep(s: RHState, ctx: GameCtx): void {
  if (s.phase !== 'decide') return;
  const stayers: string[] = [];
  const bailedNow: string[] = [];

  for (const id of s.playerIds) {
    if (s.status[id] !== 'active') continue;
    const pick = s.choices[id] ?? 'bail';
    if (pick === 'bail') {
      s.status[id] = 'bailed';
      bailedNow.push(id);
    } else {
      stayers.push(id);
    }
  }

  const potBeforeSplit = s.pot;
  let sharePerBailer = 0;
  let remainder = s.pot;
  if (bailedNow.length > 0) {
    sharePerBailer = Math.floor(potBeforeSplit / bailedNow.length);
    remainder = potBeforeSplit - sharePerBailer * bailedNow.length;
    for (const id of bailedNow) {
      s.scores[id] = (s.scores[id] ?? 0) + sharePerBailer;
    }
    s.pot = remainder;
  }

  const totalPct = Math.min(MAX_DEATH_PCT, s.basePct + s.sabotagePct);
  let busted = false;
  let roll: number | null = null;
  if (stayers.length > 0) {
    roll = ctx.rng.int(1, 100);
    busted = roll <= totalPct;
  }

  s.history.push({
    round: s.round,
    step: s.step,
    basePct: s.basePct,
    sabotagePct: s.sabotagePct,
    totalPct,
    roll,
    busted,
    stayerCount: stayers.length,
    bailCount: bailedNow.length,
    bailedIds: [...bailedNow],
  });

  s.lastStepTotalPct = totalPct;
  s.pendingRoll = { busted, roll, totalPct, stayers, bailedNow };

  if (bailedNow.length > 0) {
    s.bailReveal = {
      bailedIds: bailedNow,
      potBeforeSplit,
      sharePerBailer,
      remainder,
    };
    s.bailRevealStartAt = ctx.now();
    s.phase = 'revealBail';
    setPhaseTimer(s, ctx, bailedNow.length * BAIL_CIRCLE_MS + BAIL_PAYOUT_HOLD_MS);
  } else {
    s.bailReveal = null;
    s.bailRevealStartAt = null;
    enterOutcomeReveal(s, ctx);
  }
}

function advanceAfterOutcome(s: RHState, ctx: GameCtx): void {
  const anyActive = activePresentIds(s).length > 0;
  if (anyActive) {
    startStep(s, ctx);
    return;
  }
  enterLedger(s, ctx);
}

function maybeAdvanceDecide(s: RHState, ctx: GameCtx): void {
  if (s.phase !== 'decide') return;
  const active = activePresentIds(s);
  if (!active.every((id) => s.choices[id] !== undefined)) return;

  if (!eligibleBystanderExists(s)) {
    resolveStep(s, ctx);
    return;
  }
  if (s.deadline !== null) {
    const remaining = s.deadline - ctx.now();
    if (remaining > SABOTAGE_GRACE_MS) {
      setPhaseTimer(s, ctx, SABOTAGE_GRACE_MS);
    }
  }
}

export default defineGame<RHState, RHAction, RHSettings>({
  manifest: {
    id: 'red-handed',
    title: 'Red Handed',
    tagline: 'Share clues, push your luck, and leave the royal vault with your share before the trap springs.',
    minPlayers: 3,
    maxPlayers: 20,
    screen: 'optional',
    estMinutes: 6,
  },
  defaultSettings: {
    rounds: DEFAULT_ROUNDS,
    stepSeconds: DEFAULT_STEP_SECONDS,
    ledgerStepSeconds: DEFAULT_LEDGER_STEP_SECONDS,
  },
  settingsFields,
  actionSchema,

  setup(ctx, players, settings) {
    const s: RHState = {
      playerIds: players.map((p) => p.id),
      names: Object.fromEntries(players.map((p) => [p.id, p.name])),
      gone: [],
      round: 0,
      rounds: settings.rounds,
      step: 0,
      stepMs: settings.stepSeconds * 1000,
      ledgerStepMs: settings.ledgerStepSeconds * 1000,
      phase: 'decide',
      deadline: null,
      phaseTotalMs: settings.stepSeconds * 1000,
      scores: Object.fromEntries(players.map((p) => [p.id, 0])),
      pot: 0,
      status: Object.fromEntries(players.map((p) => [p.id, 'active'])),
      choices: {},
      clues: {},
      basePct: 0,
      prevBasePct: null,
      lastStepTotalPct: 0,
      sabotagePct: 0,
      sabotagedBy: [],
      sabotagedThisStep: [],
      bystanderPassed: [],
      bailReveal: null,
      bailRevealStartAt: null,
      outcomeReveal: null,
      pendingRoll: null,
      history: [],
      ledgerStartAt: null,
      ready: [],
      roundStartScores: Object.fromEntries(players.map((p) => [p.id, 0])),
    };
    startRound(s, ctx);
    return s;
  },

  onAction(s, ctx, playerId, action) {
    if (s.gone.includes(playerId)) return;

    if (action.type === 'pick') {
      if (s.phase !== 'decide' || s.status[playerId] !== 'active' || s.choices[playerId] !== undefined) return;
      s.choices[playerId] = action.choice;
      maybeAdvanceDecide(s, ctx);
      return;
    }

    if (action.type === 'sabotage') {
      if (s.phase !== 'decide') return;
      if (s.status[playerId] !== 'bailed') return;
      if (s.sabotagedBy.includes(playerId) || s.bystanderPassed.includes(playerId)) return;
      if ((s.scores[playerId] ?? 0) < SABOTAGE_COST) return;
      s.scores[playerId] -= SABOTAGE_COST;
      s.sabotagedBy.push(playerId);
      s.sabotagedThisStep.push(playerId);
      s.sabotagePct += SABOTAGE_STEP_PCT;
      maybeAdvanceDecide(s, ctx);
      return;
    }

    if (action.type === 'pass') {
      if (s.phase !== 'decide') return;
      if (s.status[playerId] !== 'bailed') return;
      if (s.sabotagedBy.includes(playerId) || s.bystanderPassed.includes(playerId)) return;
      if ((s.scores[playerId] ?? 0) < SABOTAGE_COST) return;
      s.bystanderPassed.push(playerId);
      maybeAdvanceDecide(s, ctx);
      return;
    }

    if (action.type === 'ready') {
      if (s.phase !== 'roundEnd') return;
      if (!s.ready.includes(playerId)) s.ready.push(playerId);
      if (presentIds(s).every((id) => s.ready.includes(id))) {
        startRound(s, ctx);
      }
    }
  },

  onTimer(s, ctx, key) {
    if (key !== 'phase') return;
    if (s.phase === 'decide') {
      resolveStep(s, ctx);
    } else if (s.phase === 'revealBail') {
      enterOutcomeReveal(s, ctx);
    } else if (s.phase === 'revealOutcome') {
      advanceAfterOutcome(s, ctx);
    } else if (s.phase === 'ledger') {
      if (s.round >= s.rounds) {
        s.phase = 'done';
        s.deadline = null;
        ctx.clearTimer('phase');
      } else {
        s.phase = 'roundEnd';
        s.ready = [];
        setPhaseTimer(s, ctx, ROUND_END_MS);
      }
    } else if (s.phase === 'roundEnd') {
      startRound(s, ctx);
    }
  },

  onPlayerLeave(s, ctx, playerId) {
    if (!s.gone.includes(playerId)) s.gone.push(playerId);
    if (s.phase === 'decide') {
      if (s.status[playerId] === 'active' && s.choices[playerId] === undefined) {
        s.choices[playerId] = 'bail';
      }
      maybeAdvanceDecide(s, ctx);
    } else if (s.phase === 'roundEnd' && presentIds(s).every((id) => s.ready.includes(id))) {
      startRound(s, ctx);
    }
  },

  onPlayerReturn(s, _ctx, playerId) {
    s.gone = s.gone.filter((id) => id !== playerId);
  },

  view(s, viewer): RHView {
    const showPublicScores = s.phase === 'roundEnd' || s.phase === 'done';
    const me = viewer.kind === 'player' ? viewer.id : null;
    return {
      phase: s.phase,
      round: s.round,
      rounds: s.rounds,
      step: s.step,
      deadline: s.deadline,
      phaseTotalMs: s.phaseTotalMs,
      players: s.playerIds,
      gone: s.gone,
      status: s.status,
      lockedIds: s.phase === 'decide' ? Object.keys(s.choices) : [],
      pot: s.pot,
      bailReveal: s.phase === 'revealBail' ? s.bailReveal : null,
      bailRevealStartAt: s.phase === 'revealBail' ? s.bailRevealStartAt : null,
      outcomeReveal: s.phase === 'revealOutcome' ? s.outcomeReveal : null,
      scores: showPublicScores ? { ...s.scores } : null,
      readyIds: s.phase === 'roundEnd' ? s.ready : [],
      ledger: s.phase === 'ledger' ? s.history.filter((h) => h.round === s.round) : null,
      ledgerStartAt: s.phase === 'ledger' ? s.ledgerStartAt : null,
      ledgerStepMs: s.ledgerStepMs,
      you:
        me && s.status[me]
          ? {
              status: s.status[me],
              banked: s.scores[me] ?? 0,
              locked: s.choices[me] !== undefined,
              choice: s.choices[me] ?? null,
              clue: s.phase === 'decide' && s.status[me] === 'active' ? (s.clues[me] ?? null) : null,
              canSabotage:
                s.phase === 'decide' &&
                s.status[me] === 'bailed' &&
                !s.sabotagedBy.includes(me) &&
                !s.bystanderPassed.includes(me) &&
                (s.scores[me] ?? 0) >= SABOTAGE_COST,
              bystanderPassedThisStep: s.bystanderPassed.includes(me),
              sabotagedThisRound: s.sabotagedBy.includes(me),
              sabotagedThisStep: s.sabotagedThisStep.includes(me),
              ready: s.ready.includes(me),
              roundDelta: (s.scores[me] ?? 0) - (s.roundStartScores[me] ?? 0),
            }
          : null,
    };
  },

  result(s) {
    if (s.phase !== 'done') return null;
    const best = Math.max(...Object.values(s.scores));
    const champs = s.playerIds.filter((id) => s.scores[id] === best && best > 0).map((id) => s.names[id]);
    const busts = s.history.filter((h) => h.busted).length;
    const summary = champs.length
      ? `${champs.join(' & ')} walked away cleanest across ${busts} room bust${busts === 1 ? '' : 's'}.`
      : 'Nobody risked enough to keep a single coin!';
    return { scores: { ...s.scores }, summary };
  },

  bot: {
    act(view, rng) {
      const v = view as RHView;
      const you = v.you;
      if (!you) return null;

      if (v.phase === 'decide') {
        if (you.status === 'active' && !you.locked) {
          let stayProb = Math.max(0.15, 0.85 - (v.step - 1) * 0.12);
          const range = you.clue?.kind === 'band' || you.clue?.kind === 'half' ? clueBounds(you.clue) : null;
          if (range) {
            const mid = (range.lo + range.hi) / 2;
            stayProb = mid >= 55 ? 0.2 : mid <= 25 ? 0.86 : 0.56;
          } else if (you.clue?.kind === 'bound') {
            if (you.clue.op === 'min' && you.clue.pct >= 50) stayProb = 0.2;
            if (you.clue.op === 'max' && you.clue.pct <= 35) stayProb = 0.84;
          }
          if (v.step === 1 && rng.chance(0.7)) stayProb = Math.max(stayProb, 0.72);
          // When alone with a juicy pot or very deep in steps, lean toward cashing out.
          const activeCount = v.players.filter((id) => !v.gone.includes(id) && v.status[id] === 'active').length;
          if (activeCount === 1 && v.pot >= 12) stayProb = Math.min(stayProb, 0.35);
          if (v.step >= 8) stayProb = Math.min(stayProb, 0.2);
          return { type: 'pick', choice: rng.chance(stayProb) ? 'stay' : 'bail' };
        }
        if (you.canSabotage) {
          return rng.chance(0.45) ? { type: 'sabotage' } : { type: 'pass' };
        }
        return null;
      }

      if (v.phase === 'roundEnd' && !you.ready && rng.chance(0.6)) {
        return { type: 'ready' };
      }

      return null;
    },
  },
});
