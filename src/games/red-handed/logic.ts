// Red Handed: social push-your-luck chicken with mixed odds clues and live bystander sabotage.
// Pure TypeScript: no DOM, no Cloudflare, no Math.random / Date.now (use ctx.rng / ctx.now).
import { z } from 'zod';
import { defineGame, type GameCtx } from '../../core/game';
import type { Rng } from '../../core/rng';
import type { SettingField } from '../../shared/types';
import {
  BAND_WIDTH,
  DEFAULT_MAX_STEPS,
  DEFAULT_ROUNDS,
  DEFAULT_STEP_SECONDS,
  LEDGER_MS,
  MAX_DEATH_PCT,
  REVEAL_MS,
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
  maxSteps: number;
}

const settingsFields: SettingField[] = [
  { key: 'rounds', label: 'Rounds', hint: 'Banked points carry across rounds', min: 2, max: 6, step: 1 },
  { key: 'stepSeconds', label: 'Step time', hint: 'Time to talk, bluff, and lock in', min: 10, max: 35, step: 5, unit: 's' },
  { key: 'maxSteps', label: 'Steps per round', hint: 'Survive them all to bank automatically', min: 4, max: 8, step: 1 },
];

export type Phase = 'decide' | 'reveal' | 'roundEnd' | 'ledger' | 'done';
export type PlayerRoundStatus = 'active' | 'bailed' | 'busted';

export type Clue =
  | { kind: 'band'; lo: number; hi: number }
  | { kind: 'vsPlayer'; targetId: string; dir: 'higher' | 'lower' }
  | { kind: 'trend'; dir: 'higher' | 'lower' }
  | { kind: 'bound'; op: 'min' | 'max'; pct: number };

export interface StepOutcome {
  busted: boolean;
  stayers: string[];
  bailedNow: string[];
  gainPerSurvivor: number;
  bankedThisStep: Record<string, number>;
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
}

export interface RHState {
  playerIds: string[];
  names: Record<string, string>;
  gone: string[];
  round: number;
  rounds: number;
  step: number;
  maxSteps: number;
  stepMs: number;
  phase: Phase;
  deadline: number | null;
  phaseTotalMs: number;
  scores: Record<string, number>;
  stash: Record<string, number>;
  status: Record<string, PlayerRoundStatus>;
  choices: Record<string, 'stay' | 'bail'>;
  clues: Record<string, Clue>;
  basePct: number;
  prevBasePct: number | null;
  sabotagePct: number;
  sabotagedBy: string[];
  sabotagedThisStep: string[];
  bystanderPassed: string[];
  stepPot: number;
  lastOutcome: StepOutcome | null;
  history: LedgerEntry[];
  ready: string[];
  roundStartScores: Record<string, number>;
}

export interface RHView {
  phase: Phase;
  round: number;
  rounds: number;
  step: number;
  maxSteps: number;
  deadline: number | null;
  phaseTotalMs: number;
  players: string[];
  gone: string[];
  status: Record<string, PlayerRoundStatus>;
  lockedIds: string[];
  stepPot: number;
  lastOutcome: StepOutcome | null;
  /** Public scoreboard shown only between rounds and in the final ledger (hidden mid-round so score clues require talking). */
  scores: Record<string, number> | null;
  readyIds: string[];
  /** Revealed only at the very end of the game ('ledger' phase). */
  ledger: LedgerEntry[] | null;
  you: {
    status: PlayerRoundStatus;
    banked: number;
    stash: number;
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
 * Truly random death percentage in [1, 90] whose median rises by ~10% per step
 * (Step 1 median 10%, Step 2 median 20%, ...), while still allowing rare spikes up to 90% on Step 1.
 */
export function rollBaseDeathPct(rng: Rng, step: number): number {
  const targetMedian = Math.min(75, Math.max(10, step * 10));
  const m = targetMedian / MAX_DEATH_PCT;
  const k = Math.log(m) / Math.log(0.5);
  const u = rng.next();
  const raw = Math.round(1 + (MAX_DEATH_PCT - 1) * Math.pow(u, k));
  return Math.max(1, Math.min(MAX_DEATH_PCT, raw));
}

/**
 * Step payout per surviving stayer. Scales smoothly for 3..20 players and rewards staying when others bail.
 */
export function calcStepPot(step: number, enteringCount: number): number {
  return Math.max(2, enteringCount) * (step + 1);
}

export function calcStepShare(step: number, enteringCount: number, stayerCount: number): number {
  if (stayerCount <= 0) return 0;
  const pot = calcStepPot(step, enteringCount);
  const maxPerPlayer = step * 4 + 4;
  return Math.min(maxPerPlayer, Math.max(step, Math.round(pot / stayerCount)));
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

function makeBandClue(rng: Rng, basePct: number): Clue {
  const minLo = Math.max(0, basePct - BAND_WIDTH);
  const maxLo = Math.min(MAX_DEATH_PCT - BAND_WIDTH, basePct);
  const lo = rng.int(minLo, maxLo);
  return { kind: 'band', lo, hi: lo + BAND_WIDTH };
}

function makeBoundClue(rng: Rng, basePct: number): Clue | null {
  const minCandidates: number[] = [];
  for (let p = 10; p <= 75; p += 5) {
    if (p <= basePct - 5 && basePct - p <= 35) minCandidates.push(p);
  }
  const maxCandidates: number[] = [];
  for (let p = 20; p <= 85; p += 5) {
    if (p >= basePct + 5 && p - basePct <= 35) maxCandidates.push(p);
  }
  const pickMin = minCandidates.length > 0 && (maxCandidates.length === 0 || rng.chance(0.5));
  if (pickMin) return { kind: 'bound', op: 'min', pct: rng.pick(minCandidates) };
  if (maxCandidates.length > 0) return { kind: 'bound', op: 'max', pct: rng.pick(maxCandidates) };
  return null;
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

function dealClues(s: RHState, rng: Rng): void {
  s.clues = {};
  const recipients = rng.shuffle(s.playerIds.filter((id) => s.status[id] === 'active'));
  const hasTrend = s.step >= 2 && s.prevBasePct !== null && s.basePct !== s.prevBasePct;
  const poolOrder: Array<'band' | 'vsPlayer' | 'trend' | 'bound'> = hasTrend
    ? ['band', 'vsPlayer', 'trend', 'bound']
    : ['band', 'vsPlayer', 'bound'];

  recipients.forEach((pid, idx) => {
    const preferred = poolOrder[idx % poolOrder.length];
    let clue: Clue | null = null;
    if (preferred === 'vsPlayer') clue = makeVsPlayerClue(s, rng, pid, s.basePct);
    else if (preferred === 'trend' && hasTrend && s.prevBasePct !== null) {
      clue = { kind: 'trend', dir: s.basePct > s.prevBasePct ? 'higher' : 'lower' };
    } else if (preferred === 'bound') {
      clue = makeBoundClue(rng, s.basePct);
    }
    if (!clue) {
      // Balanced fallback: try bound or band so no player gets scooped or empty.
      clue = rng.chance(0.45) ? makeBoundClue(rng, s.basePct) : null;
      if (!clue) clue = makeBandClue(rng, s.basePct);
    }
    s.clues[pid] = clue;
  });
}

function startStep(s: RHState, ctx: GameCtx): void {
  s.step++;
  s.phase = 'decide';
  s.choices = {};
  s.sabotagePct = 0;
  s.sabotagedThisStep = [];
  s.bystanderPassed = [];
  s.lastOutcome = null;
  s.prevBasePct = s.step === 1 ? null : s.basePct;
  s.basePct = rollBaseDeathPct(ctx.rng, s.step);
  const entering = activePresentIds(s).length || s.playerIds.filter((id) => s.status[id] === 'active').length;
  s.stepPot = calcStepPot(s.step, entering);
  dealClues(s, ctx.rng);
  setPhaseTimer(s, ctx, s.stepMs);
}

function startRound(s: RHState, ctx: GameCtx): void {
  s.round++;
  s.step = 0;
  s.basePct = 0;
  s.prevBasePct = null;
  s.sabotagedBy = [];
  s.ready = [];
  s.roundStartScores = { ...s.scores };
  for (const id of s.playerIds) {
    s.stash[id] = 0;
    s.status[id] = s.gone.includes(id) ? 'bailed' : 'active';
  }
  startStep(s, ctx);
}

function resolveStep(s: RHState, ctx: GameCtx): void {
  if (s.phase !== 'decide') return;
  const stayers: string[] = [];
  const bailedNow: string[] = [];
  const bankedThisStep: Record<string, number> = {};
  const enteringCount = s.playerIds.filter((id) => s.status[id] === 'active').length;

  for (const id of s.playerIds) {
    if (s.status[id] !== 'active') continue;
    const pick = s.choices[id] ?? 'bail';
    if (pick === 'bail') {
      s.status[id] = 'bailed';
      const banked = s.stash[id] ?? 0;
      s.scores[id] = (s.scores[id] ?? 0) + banked;
      s.stash[id] = 0;
      bailedNow.push(id);
      bankedThisStep[id] = banked;
    } else {
      stayers.push(id);
    }
  }

  const totalPct = Math.min(MAX_DEATH_PCT, s.basePct + s.sabotagePct);
  let busted = false;
  let roll: number | null = null;
  let gainPerSurvivor = 0;

  if (stayers.length > 0) {
    roll = ctx.rng.int(1, 100);
    busted = roll <= totalPct;
    if (busted) {
      for (const id of stayers) {
        s.status[id] = 'busted';
        s.stash[id] = 0;
      }
    } else {
      gainPerSurvivor = calcStepShare(s.step, enteringCount, stayers.length);
      for (const id of stayers) {
        s.stash[id] = (s.stash[id] ?? 0) + gainPerSurvivor;
      }
      // On the final step of the round, surviving stayers automatically bank their full stash.
      if (s.step >= s.maxSteps) {
        for (const id of stayers) {
          const totalStash = s.stash[id] ?? 0;
          s.scores[id] = (s.scores[id] ?? 0) + totalStash;
          s.stash[id] = 0;
          s.status[id] = 'bailed';
          bankedThisStep[id] = totalStash;
        }
      }
    }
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
  });

  s.lastOutcome = {
    busted,
    stayers,
    bailedNow,
    gainPerSurvivor,
    bankedThisStep,
    sabotaged: s.sabotagePct > 0,
  };
  s.phase = 'reveal';
  setPhaseTimer(s, ctx, REVEAL_MS);
}

function advanceAfterReveal(s: RHState, ctx: GameCtx): void {
  const anyActive = activePresentIds(s).length > 0;
  if (anyActive && s.step < s.maxSteps) {
    startStep(s, ctx);
    return;
  }
  // Bank any remaining active players (e.g. if an active player disconnected cleanly) just in case.
  for (const id of s.playerIds) {
    if (s.status[id] === 'active') {
      s.scores[id] = (s.scores[id] ?? 0) + (s.stash[id] ?? 0);
      s.stash[id] = 0;
      s.status[id] = 'bailed';
    }
  }
  if (s.round >= s.rounds) {
    s.phase = 'ledger';
    s.ready = [];
    setPhaseTimer(s, ctx, LEDGER_MS);
  } else {
    s.phase = 'roundEnd';
    s.ready = [];
    setPhaseTimer(s, ctx, ROUND_END_MS);
  }
}

function maybeAdvanceDecide(s: RHState, ctx: GameCtx): void {
  if (s.phase !== 'decide') return;
  const active = activePresentIds(s);
  if (!active.every((id) => s.choices[id] !== undefined)) return;

  // If nobody left in the room can sabotage, resolve immediately; otherwise give bystanders a brief live window.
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
    tagline: 'Push your luck, decode the room’s odds, and rig the table once you bail.',
    minPlayers: 3,
    maxPlayers: 20,
    screen: 'optional',
    estMinutes: 6,
  },
  defaultSettings: {
    rounds: DEFAULT_ROUNDS,
    stepSeconds: DEFAULT_STEP_SECONDS,
    maxSteps: DEFAULT_MAX_STEPS,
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
      maxSteps: settings.maxSteps,
      stepMs: settings.stepSeconds * 1000,
      phase: 'decide',
      deadline: null,
      phaseTotalMs: settings.stepSeconds * 1000,
      scores: Object.fromEntries(players.map((p) => [p.id, 0])),
      stash: Object.fromEntries(players.map((p) => [p.id, 0])),
      status: Object.fromEntries(players.map((p) => [p.id, 'active'])),
      choices: {},
      clues: {},
      basePct: 0,
      prevBasePct: null,
      sabotagePct: 0,
      sabotagedBy: [],
      sabotagedThisStep: [],
      bystanderPassed: [],
      stepPot: 0,
      lastOutcome: null,
      history: [],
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
      // If all active players already locked in and no eligible bystanders remain, resolve right away.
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
      if (s.phase !== 'roundEnd' && s.phase !== 'ledger') return;
      if (!s.ready.includes(playerId)) s.ready.push(playerId);
      if (presentIds(s).every((id) => s.ready.includes(id))) {
        if (s.phase === 'roundEnd') startRound(s, ctx);
        else {
          s.phase = 'done';
          s.deadline = null;
          ctx.clearTimer('phase');
        }
      }
    }
  },

  onTimer(s, ctx, key) {
    if (key !== 'phase') return;
    if (s.phase === 'decide') {
      resolveStep(s, ctx);
    } else if (s.phase === 'reveal') {
      advanceAfterReveal(s, ctx);
    } else if (s.phase === 'roundEnd') {
      startRound(s, ctx);
    } else if (s.phase === 'ledger') {
      s.phase = 'done';
      s.deadline = null;
      ctx.clearTimer('phase');
    }
  },

  onPlayerLeave(s, ctx, playerId) {
    if (!s.gone.includes(playerId)) s.gone.push(playerId);
    if (s.phase === 'decide') {
      if (s.status[playerId] === 'active' && s.choices[playerId] === undefined) {
        s.choices[playerId] = 'bail';
      }
      maybeAdvanceDecide(s, ctx);
    } else if ((s.phase === 'roundEnd' || s.phase === 'ledger') && presentIds(s).every((id) => s.ready.includes(id))) {
      if (s.phase === 'roundEnd') startRound(s, ctx);
      else {
        s.phase = 'done';
        s.deadline = null;
        ctx.clearTimer('phase');
      }
    }
  },

  onPlayerReturn(s, _ctx, playerId) {
    s.gone = s.gone.filter((id) => id !== playerId);
  },

  view(s, viewer): RHView {
    const showPublicScores = s.phase === 'roundEnd' || s.phase === 'ledger' || s.phase === 'done';
    const me = viewer.kind === 'player' ? viewer.id : null;
    return {
      phase: s.phase,
      round: s.round,
      rounds: s.rounds,
      step: s.step,
      maxSteps: s.maxSteps,
      deadline: s.deadline,
      phaseTotalMs: s.phaseTotalMs,
      players: s.playerIds,
      gone: s.gone,
      status: s.status,
      lockedIds: s.phase === 'decide' ? Object.keys(s.choices) : [],
      stepPot: s.stepPot,
      lastOutcome: s.phase === 'reveal' ? s.lastOutcome : null,
      scores: showPublicScores ? { ...s.scores } : null,
      readyIds: s.phase === 'roundEnd' || s.phase === 'ledger' ? s.ready : [],
      ledger: s.phase === 'ledger' ? s.history : null,
      you:
        me && s.status[me]
          ? {
              status: s.status[me],
              banked: s.scores[me] ?? 0,
              stash: s.stash[me] ?? 0,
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
          let stayProb = Math.max(0.25, 0.85 - (v.step - 1) * 0.14);
          if (you.clue?.kind === 'band') {
            const mid = (you.clue.lo + you.clue.hi) / 2;
            stayProb = mid >= 55 ? 0.25 : mid <= 25 ? 0.88 : 0.6;
          } else if (you.clue?.kind === 'bound') {
            if (you.clue.op === 'min' && you.clue.pct >= 50) stayProb = 0.25;
            if (you.clue.op === 'max' && you.clue.pct <= 35) stayProb = 0.85;
          }
          // Step 1: lean slightly more toward staying so games reliably accumulate points before bailing.
          if (v.step === 1 && you.stash === 0 && rng.chance(0.75)) stayProb = Math.max(stayProb, 0.72);
          return { type: 'pick', choice: rng.chance(stayProb) ? 'stay' : 'bail' };
        }
        if (you.canSabotage) {
          return rng.chance(0.45) ? { type: 'sabotage' } : { type: 'pass' };
        }
        return null;
      }

      if ((v.phase === 'roundEnd' || v.phase === 'ledger') && !you.ready && rng.chance(0.6)) {
        return { type: 'ready' };
      }

      return null;
    },
  },
});
