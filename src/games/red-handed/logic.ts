// Red Handed: social push-your-luck chicken with mixed odds clues, shared rollover pot, and live bystander sabotage.
// Pure TypeScript: no DOM, no Cloudflare, no Math.random / Date.now (use ctx.rng / ctx.now).
import { z } from 'zod';
import { defineGame, type GameCtx } from '../../core/game';
import type { Rng } from '../../core/rng';
import type { SettingField } from '../../shared/types';
import {
  BAIL_CIRCLE_MS,
  BAIL_PAYOUT_HOLD_MS,
  DEFAULT_LEDGER_STEP_SECONDS,
  DEFAULT_ROUNDS,
  DEFAULT_STEP_SECONDS,
  LEDGER_LAST_EXTRA_MS,
  MAX_DEATH_PCT,
  MAX_MIN_CLUES,
  OUTCOME_REVEAL_MS,
  ROUND_END_MS,
  SABOTAGE_COST,
  SABOTAGE_GRACE_MS,
  SABOTAGE_STEP_PCT,
  TRIPLE_MIN_SPREAD,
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
  /** The real bust chance is one of these three numbers (sorted). */
  | { kind: 'triple'; values: number[] }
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

/** Inclusive whole-number range a bound or half clue allows, or null for clues that aren't a range. */
export function clueBounds(c: Clue): { lo: number; hi: number } | null {
  if (c.kind === 'bound') return c.op === 'min' ? { lo: c.pct, hi: MAX_DEATH_PCT } : { lo: 0, hi: c.pct - 1 };
  if (c.kind === 'half') {
    const mid = (c.lo + c.hi) / 2;
    return c.side === 'low' ? { lo: c.lo, hi: Math.ceil(mid) - 1 } : { lo: Math.floor(mid) + 1, hi: c.hi };
  }
  return null;
}

type TrendDir = 'higher' | 'lower' | null;

/** Which whole numbers 0..MAX a clue leaves possible. A trend clue counts as its worst case, as if last step were `truth` itself. */
function allowedBy(c: Clue, truth: number): boolean[] {
  return Array.from({ length: MAX_DEATH_PCT + 1 }, (_, v) => {
    if (c.kind === 'triple') return c.values.includes(v);
    if (c.kind === 'trend') return c.dir === 'higher' ? v >= truth : v <= truth;
    const b = clueBounds(c)!;
    return v >= b.lo && v <= b.hi;
  });
}

/**
 * True when the clues are all true, no two of them narrow the bust chance to one number, and all
 * the range and triple clues together narrow it to exactly the real number. Trend clues never help
 * the full set (players only know last step roughly), but they can't make a pair enough either.
 */
export function clueSetWorks(clues: Clue[], truth: number): boolean {
  const keys = new Set(clues.map((c) => JSON.stringify(c)));
  if (keys.size !== clues.length) return false;
  if (clues.filter((c) => c.kind === 'bound' && c.op === 'min').length > MAX_MIN_CLUES) return false;
  const allowed = clues.map((c) => allowedBy(c, truth));
  if (!allowed.every((a) => a[truth])) return false;
  for (const c of clues) {
    if (c.kind === 'triple' && Math.max(...c.values) - Math.min(...c.values) <= TRIPLE_MIN_SPREAD) return false;
  }
  if (clues.length < 3) return true;
  for (let i = 0; i < clues.length; i++) {
    for (let j = i + 1; j < clues.length; j++) {
      if (allowed[i].filter((a, v) => a && allowed[j][v]).length < 2) return false;
    }
  }
  const together = allowed.filter((_, i) => clues[i].kind !== 'trend').reduce((acc, a) => acc.map((ok, v) => ok && a[v]));
  return together.filter(Boolean).length === 1;
}

/** "Closer to the low end of lo–hi": the number is below the midpoint, so the effective ceiling is `edge`. */
function makeLowHalf(rng: Rng, edge: number, truth: number): Clue | null {
  for (const w of rng.shuffle(Array.from({ length: 41 }, (_, i) => i + 10))) {
    const lo = (2 * edge + (w % 2 === 0 ? 2 : 1) - w) / 2;
    if (lo >= 0 && lo <= truth && lo + w <= MAX_DEATH_PCT) return { kind: 'half', lo, hi: lo + w, side: 'low' };
  }
  return null;
}

/** "Closer to the high end of lo–hi": the number is above the midpoint, so the effective floor is `edge`. */
function makeHighHalf(rng: Rng, edge: number, truth: number): Clue | null {
  for (const w of rng.shuffle(Array.from({ length: 41 }, (_, i) => i + 10))) {
    const lo = (2 * edge - (w % 2 === 0 ? 2 : 1) - w) / 2;
    if (lo >= 0 && lo + w >= truth && lo + w <= MAX_DEATH_PCT) return { kind: 'half', lo, hi: lo + w, side: 'high' };
  }
  return null;
}

/** A true clue whose floor is exactly `floor` (the number is at least that). */
function makeFloor(rng: Rng, floor: number, truth: number, minLeft: boolean): Clue | null {
  if (floor < 1) return null;
  if (minLeft && rng.chance(0.5)) return { kind: 'bound', op: 'min', pct: floor };
  return makeHighHalf(rng, floor, truth) ?? (minLeft ? { kind: 'bound', op: 'min', pct: floor } : null);
}

/** A true clue whose ceiling is exactly `ceil` (the number is at most that). */
function makeCeiling(rng: Rng, ceil: number, truth: number): Clue | null {
  if (ceil >= MAX_DEATH_PCT) return null;
  if (rng.chance(0.5)) return { kind: 'bound', op: 'max', pct: ceil + 1 };
  return makeLowHalf(rng, ceil, truth) ?? { kind: 'bound', op: 'max', pct: ceil + 1 };
}

/** A true range clue that rules out `decoy`. */
function makeBoundAgainst(rng: Rng, truth: number, decoy: number, minLeft: boolean): Clue | null {
  return decoy > truth ? makeCeiling(rng, rng.int(truth, decoy - 1), truth) : makeFloor(rng, rng.int(decoy + 1, truth), truth, minLeft);
}

/**
 * A true range clue on a random side, with a floor or ceiling up to 45 points from the number.
 * `floorMax` and `ceilMin` keep it loose enough that every triple still has a decoy left.
 */
function makeLooseBound(rng: Rng, truth: number, minLeft: boolean, floorMax: number, ceilMin: number): Clue | null {
  const floorHi = Math.min(truth, floorMax);
  const ceilLo = Math.max(truth, ceilMin);
  const ceilHi = Math.min(truth + 45, MAX_DEATH_PCT - 1);
  const canFloor = floorHi >= Math.max(1, truth - 45);
  const canCeil = ceilLo <= ceilHi;
  if (!canFloor && !canCeil) return null;
  return canFloor && (!canCeil || rng.chance(0.5))
    ? makeFloor(rng, rng.int(Math.max(1, truth - 45), floorHi), truth, minLeft)
    : makeCeiling(rng, rng.int(ceilLo, ceilHi), truth);
}

/** True when `clue` and `other` still leave at least two numbers possible together. */
function pairLeavesTwo(clue: Clue, other: Clue, truth: number): boolean {
  const a = allowedBy(clue, truth);
  const b = allowedBy(other, truth);
  return a.filter((ok, v) => ok && b[v]).length >= 2;
}

/**
 * One try at a clue set. Every triple holds the real number, one decoy shared by all the triples
 * and one of its own. One range clue rules out the shared decoy and the own decoys are kept on its
 * safe side, so a triple and a range together never name the number. The other players get
 * looser ranges (or a trend), each checked against everything dealt so far.
 */
function proposeClueSet(rng: Rng, truth: number, n: number, trend: TrendDir): Clue[] {
  const drawFrom = (lo: number, hi: number, taken: number[], mustSpan: number[]): number | null => {
    for (let i = 0; i < 40 && lo <= hi; i++) {
      const v = rng.int(lo, hi);
      if (taken.includes(v)) continue;
      const all = [...mustSpan, v];
      if (Math.max(...all) - Math.min(...all) > TRIPLE_MIN_SPREAD) return v;
    }
    return null;
  };
  const triple = (...v: number[]): Clue => ({ kind: 'triple', values: v.sort((x, y) => x - y) });
  const nTriples = n < 3 ? n : rng.int(1, Math.ceil(n / 2));
  let minLeft = MAX_MIN_CLUES;
  const asRange = (c: Clue | null): Clue | null => {
    if (c?.kind === 'bound' && c.op === 'min') minLeft--;
    return c;
  };

  const shared = drawFrom(0, MAX_DEATH_PCT, [truth], [truth]) ?? (truth > 45 ? 0 : MAX_DEATH_PCT);
  const up = shared > truth;
  const cut = n >= 3 ? asRange(makeBoundAgainst(rng, truth, shared, minLeft > 0)) : null;
  if (n >= 3 && !cut) return [];
  const kept = cut ? clueBounds(cut)! : { lo: 0, hi: MAX_DEATH_PCT };

  const clues: Clue[] = [];
  const privates: number[] = [];
  for (let i = 0; i < nTriples; i++) {
    let region: [number, number];
    if (n < 3) region = [0, MAX_DEATH_PCT];
    else if (nTriples === 1) region = up ? [0, truth - 1] : [truth + 1, MAX_DEATH_PCT];
    else region = up ? [0, kept.hi] : [kept.lo, MAX_DEATH_PCT];
    const p = drawFrom(region[0], region[1], [truth, shared, ...privates], [truth, shared]);
    if (p === null) return [];
    privates.push(p);
    clues.push(triple(truth, shared, p));
  }
  if (n < 3) return clues;

  clues.push(cut!);
  if (nTriples === 1) {
    const other = asRange(makeBoundAgainst(rng, truth, privates[0], minLeft > 0));
    if (!other) return [];
    clues.push(other);
  }
  // When no loose range fits any more (near 0% or 90% there are few), another triple fills the seat.
  const addTriple = (): boolean => {
    for (let k = 0; k < 20; k++) {
      const p = drawFrom(up ? 0 : kept.lo, up ? kept.hi : MAX_DEATH_PCT, [truth, shared, ...privates], [truth, shared]);
      if (p === null) return false;
      const t = triple(truth, shared, p);
      if (clues.every((x) => x.kind === 'triple' || pairLeavesTwo(t, x, truth))) {
        privates.push(p);
        clues.push(t);
        return true;
      }
    }
    return false;
  };
  while (clues.length < n) {
    // Each triple must keep a decoy through any loose range: at most its top decoy for a floor, at least its bottom one for a ceiling.
    const decoys = privates.map((p) => [shared, p]);
    const floorMax = Math.min(...decoys.map((d) => Math.max(...d)));
    const ceilMin = Math.max(...decoys.map((d) => Math.min(...d)));
    let placed = false;
    for (let tries = 0; tries < 10 && !placed; tries++) {
      const c: Clue | null =
        trend && rng.chance(0.3) && !clues.some((x) => x.kind === 'trend')
          ? { kind: 'trend', dir: trend }
          : makeLooseBound(rng, truth, minLeft > 0, floorMax, ceilMin);
      const key = JSON.stringify(c);
      if (!c || clues.some((x) => JSON.stringify(x) === key || !pairLeavesTwo(c, x, truth))) continue;
      asRange(c);
      clues.push(c);
      placed = true;
    }
    if (!placed && !addTriple()) break;
  }
  return clues;
}

/**
 * Builds one clue per player: some get "it's one of these three numbers", the rest get a range or
 * a trend. Every clue is true and different, no two are enough to name the number, and all of them
 * together name it exactly.
 */
export function makeClueSet(rng: Rng, truth: number, n: number, trend: TrendDir): Clue[] {
  let last: Clue[] = [];
  for (let i = 0; i < 200; i++) {
    last = proposeClueSet(rng, truth, n, trend);
    if (last.length === n && clueSetWorks(last, truth)) return last;
  }
  return last;
}

function dealClues(s: RHState, rng: Rng): void {
  s.clues = {};
  const recipients = rng.shuffle(s.playerIds.filter((id) => s.status[id] === 'active'));
  const hasTrend = s.step >= 2 && s.prevBasePct !== null && s.basePct !== s.prevBasePct;
  const trend: TrendDir = hasTrend ? (s.basePct > s.prevBasePct! ? 'higher' : 'lower') : null;
  const set = makeClueSet(rng, s.basePct, recipients.length, trend);
  recipients.forEach((pid, i) => {
    s.clues[pid] = set[i];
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
          const range = you.clue?.kind === 'half' ? clueBounds(you.clue) : null;
          const guess = you.clue?.kind === 'triple' ? you.clue.values[1] : range ? (range.lo + range.hi) / 2 : null;
          if (guess !== null) {
            const mid = guess;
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
