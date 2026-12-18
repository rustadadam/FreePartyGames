// Red Handed: probability curve, clue truthfulness, shared rollover pot, sabotage rules, two-stage reveal, secret leaks, and ledger.
import { describe, expect, it } from 'vitest';
import type { GameCtx } from '../src/core/game';
import { Rng } from '../src/core/rng';
import { createHarness, recordViews } from '../src/core/testkit';
import redHanded, { calcStepBaseAdd, calcStepPotAdd, clueSetWorks, makeClueSet, rollBaseDeathPct, type RHState, type RHView } from '../src/games/red-handed/logic';
import {
  BAIL_CIRCLE_MS,
  BAIL_PAYOUT_HOLD_MS,
  DEFAULT_LEDGER_STEP_SECONDS,
  LEDGER_LAST_EXTRA_MS,
  MAX_DEATH_PCT,
  MAX_MIN_CLUES,
  MAX_UNIQUE_CLUES,
  SABOTAGE_COST,
  SABOTAGE_GRACE_MS,
  SABOTAGE_STEP_PCT,
  TRIPLE_MIN_SPREAD,
  clueBounds,
} from '../src/games/red-handed/rules';

function median(nums: number[]): number {
  const sorted = [...nums].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
}

function makeCtx(seed = 1): GameCtx {
  let now = 1_000_000;
  const rng = new Rng(seed);
  const timers = new Map<string, number>();
  return {
    rng,
    now: () => now,
    setTimer: (k, ms) => void timers.set(k, now + ms),
    clearTimer: (k) => void timers.delete(k),
    timerAt: (k) => timers.get(k) ?? null,
    putAsset: () => 'a1',
    getAsset: () => null,
    broadcastEphemeral: () => undefined,
    log: () => undefined,
  };
}

describe('red-handed probability curve and pot scaling', () => {
  it('starts at median 0% on step 1, climbs +10% per step up to 90% max median, and allows step 1 spikes', () => {
    const rng = new Rng(42);
    const s1: number[] = [];
    const s2: number[] = [];
    const s3: number[] = [];
    const s10: number[] = [];
    const s12: number[] = [];
    for (let i = 0; i < 1500; i++) {
      const v1 = rollBaseDeathPct(rng, 1);
      const v2 = rollBaseDeathPct(rng, 2);
      const v3 = rollBaseDeathPct(rng, 3);
      const v10 = rollBaseDeathPct(rng, 10);
      const v12 = rollBaseDeathPct(rng, 12);
      expect(v1).toBeGreaterThanOrEqual(0);
      expect(v1).toBeLessThanOrEqual(MAX_DEATH_PCT);
      expect(v12).toBeGreaterThanOrEqual(0);
      expect(v12).toBeLessThanOrEqual(MAX_DEATH_PCT);
      s1.push(v1);
      s2.push(v2);
      s3.push(v3);
      s10.push(v10);
      s12.push(v12);
    }
    expect(median(s1)).toBe(0);
    expect(median(s2)).toBeGreaterThanOrEqual(7);
    expect(median(s2)).toBeLessThanOrEqual(13);
    expect(median(s3)).toBeGreaterThanOrEqual(17);
    expect(median(s3)).toBeLessThanOrEqual(24);
    expect(median(s10)).toBe(90);
    expect(median(s12)).toBe(90);
    expect(Math.max(...s1)).toBeGreaterThanOrEqual(80);
    expect(Math.max(...s2)).toBeGreaterThanOrEqual(85);
  });

  it('grows pot additions deeper in a round and correlates with danger survived with noisy spread', () => {
    const rng = new Rng(77);
    let lowSum = 0;
    let highSum = 0;
    let deepSum = 0;
    const samples = new Set<number>();
    const n = 500;
    for (let i = 0; i < n; i++) {
      const low = calcStepPotAdd(rng, 2, 4, 5);
      const high = calcStepPotAdd(rng, 2, 4, 85);
      const deep = calcStepPotAdd(rng, 6, 4, 40);
      lowSum += low;
      highSum += high;
      deepSum += deep;
      samples.add(high);
    }
    expect(highSum / n).toBeGreaterThan(lowSum / n + 4);
    expect(deepSum / n).toBeGreaterThan(lowSum / n + 6);
    expect(samples.size).toBeGreaterThan(5);
  });

  it('adds a per-step base bonus of (step - 1) * (totalPlayers / 2) on top of the difficulty curve', () => {
    expect([1, 2, 3, 4].map((step) => calcStepBaseAdd(step, 6))).toEqual([0, 3, 6, 9]);
    expect([1, 2, 3, 4].map((step) => calcStepBaseAdd(step, 8))).toEqual([0, 4, 8, 12]);
    // Same rng & activeCount, higher totalPlayers adds exact base bonus difference on top.
    for (const step of [2, 3, 4]) {
      const baseOnly = calcStepPotAdd(new Rng(17), step, 2, 30, 0);
      const withSix = calcStepPotAdd(new Rng(17), step, 2, 30, 6);
      expect(withSix - baseOnly).toBe(calcStepBaseAdd(step, 6));
    }
  });
});

describe('red-handed clues, secrets, and ledger', () => {
  it('deals true clues where no two name the number but all together name it exactly, copying only past 8 players', () => {
    const rng = new Rng(5);
    for (let truth = 0; truth <= MAX_DEATH_PCT; truth++) {
      for (const n of [3, 4, 5, 6, 8, 9, 12, 20]) {
        const trend = truth % 2 ? 'higher' : null;
        const clues = makeClueSet(rng, truth, n, trend);
        expect(clues.length, `truth ${truth}, ${n} players`).toBe(n);
        const unique = clues.slice(0, MAX_UNIQUE_CLUES);
        expect(clueSetWorks(unique, truth), `truth ${truth}, ${n} players: ${JSON.stringify(clues)}`).toBe(true);
        // Seats past the eighth repeat earlier clues, starting with the three triples.
        clues.slice(MAX_UNIQUE_CLUES).forEach((c) => expect(unique).toContain(c));
        clues.slice(MAX_UNIQUE_CLUES, MAX_UNIQUE_CLUES + 3).forEach((c) => expect(c.kind).toBe('triple'));
        expect(clues.filter((c) => c.kind === 'bound' && c.op === 'min').length).toBeLessThanOrEqual(MAX_MIN_CLUES);
        expect(unique.filter((c) => c.kind === 'triple').length).toBe(3);
      }
      for (const n of [1, 2]) expect(makeClueSet(rng, truth, n, null).length).toBe(n);
    }
  });

  it('never leaks basePct, sabotagePct, public scores, or others clues mid-round, and shows each round ledger at the end of that round', () => {
    const { records } = recordViews<RHState>(redHanded, { players: 6, seed: 9, screen: true });
    const ledgerRounds = new Set<number>();

    for (const r of records) {
      const s = r.state;
      const v = r.view as RHView;
      const viewerId = r.viewerKey === 'screen' ? null : r.viewerKey;

      if (s.phase === 'decide' || s.phase === 'revealBail' || s.phase === 'revealOutcome') {
        expect(v.scores).toBeNull();
        expect(v.ledger).toBeNull();
        expect(v.ledgerStartAt).toBeNull();
        expect(r.json).not.toContain('basePct');
        expect(r.json).not.toContain('sabotagePct');
        expect(r.json).not.toContain('totalPct');
      }

      if (s.phase === 'decide' && viewerId && v.you?.clue) {
        const c = v.you.clue;
        expect(c).toEqual(s.clues[viewerId]);
        if (c.kind === 'triple') {
          expect(c.values).toContain(s.basePct);
          expect(Math.max(...c.values) - Math.min(...c.values)).toBeGreaterThan(TRIPLE_MIN_SPREAD);
        } else if (c.kind === 'trend') {
          expect(s.prevBasePct).not.toBeNull();
          expect(c.dir === 'higher' ? s.basePct > s.prevBasePct! : s.basePct < s.prevBasePct!).toBe(true);
        } else if (c.kind === 'bound' || c.kind === 'half') {
          const b = clueBounds(c)!;
          expect(s.basePct >= b.lo && s.basePct <= b.hi).toBe(true);
        }
      }

      if (s.phase === 'ledger') {
        ledgerRounds.add(s.round);
        const expected = s.history.filter((h) => h.round === s.round);
        expect(v.ledger).toEqual(expected);
        expect(v.ledgerStartAt).not.toBeNull();
        expect(v.ledgerStepMs).toBe(DEFAULT_LEDGER_STEP_SECONDS * 1000);
        expect(s.phaseTotalMs).toBe(expected.length * (DEFAULT_LEDGER_STEP_SECONDS * 1000) + LEDGER_LAST_EXTRA_MS);
        expect(v.ledger!.length).toBeGreaterThan(0);
        for (const entry of v.ledger!) {
          expect(entry.round).toBe(s.round);
          expect(entry.basePct).toBeGreaterThanOrEqual(0);
          expect(entry.totalPct).toBeLessThanOrEqual(MAX_DEATH_PCT);
          expect(Array.isArray(entry.bailedIds)).toBe(true);
        }
      }
    }

    expect(ledgerRounds.size).toBe(redHanded.defaultSettings.rounds);
  });

  it('plays cleanly through RoomHarness end-to-end and exposes round 1 ledger with who bailed before roundEnd', () => {
    const h = createHarness({ seed: 11 });
    h.join('Screen', { role: 'screen' });
    const clients = [h.join('A'), h.join('B'), h.join('C')];
    expect(h.room.runHostCommand({ type: 'selectGame', gameId: 'red-handed' })).toBeNull();
    expect(h.room.runHostCommand({ type: 'start' })).toBeNull();

    // Step 1 starts with a non-zero pot so bailing on step 1 awards points.
    const st = () => h.room.snapshot().game!.state as RHState;
    expect(st().pot).toBeGreaterThan(0);

    // Everyone times out on step 1 -> all bail -> revealBail (1s per bailer + 2s hold) -> ledger.
    h.runUntil(() => st().phase === 'revealBail');
    expect(st().phaseTotalMs).toBe(3 * BAIL_CIRCLE_MS + BAIL_PAYOUT_HOLD_MS);

    h.runUntil(() => st().phase === 'ledger');
    const viewA = clients[0].view() as RHView;
    expect(viewA.round).toBe(1);
    expect(viewA.phase).toBe('ledger');
    expect(viewA.ledger?.length).toBe(1);
    expect(viewA.ledger?.[0].bailedIds).toHaveLength(3);
    h.runUntil(() => st().phase === 'roundEnd');
    h.runUntil(() => h.lobby().phase === 'results');
  });
});

describe('red-handed sabotage, pot split, and bust rules', () => {
  it('starts step 1 with a pot, reveals bailers one by one, and enforces sabotage cap and unchanged clues', () => {
    const ctx = makeCtx(12);
    const players = [
      { id: 'p1', name: 'Alice', color: '#ff0000', isBot: false },
      { id: 'p2', name: 'Bob', color: '#00ff00', isBot: false },
      { id: 'p3', name: 'Cara', color: '#0000ff', isBot: false },
    ];
    const s = redHanded.setup(ctx, players, { rounds: 3, stepSeconds: 20, ledgerStepSeconds: 4 });
    expect(s.pot).toBe(4);
    s.scores.p1 = 10;
    s.scores.p2 = 10;
    s.scores.p3 = 10;
    // Force step 1 survival so we advance to step 2.
    s.basePct = 0;

    redHanded.onAction(s, ctx, 'p1', { type: 'pick', round: s.round, step: s.step, choice: 'bail' });
    redHanded.onAction(s, ctx, 'p2', { type: 'pick', round: s.round, step: s.step, choice: 'stay' });
    redHanded.onAction(s, ctx, 'p3', { type: 'pick', round: s.round, step: s.step, choice: 'stay' });

    // First stage: revealBail (1 bailer -> 1000ms + 2000ms hold; p1 gets entire 4 pot)
    expect(s.phase).toBe('revealBail');
    expect(s.phaseTotalMs).toBe(1 * BAIL_CIRCLE_MS + BAIL_PAYOUT_HOLD_MS);
    expect(s.bailReveal?.potBeforeSplit).toBe(4);
    expect(s.bailReveal?.sharePerBailer).toBe(4);
    expect(s.scores.p1).toBe(14);

    // Second stage: revealOutcome (SAFE) -> step 2
    redHanded.onTimer!(s, ctx, 'phase');
    expect(s.phase).toBe('revealOutcome');
    expect(s.outcomeReveal?.busted).toBe(false);
    redHanded.onTimer!(s, ctx, 'phase');

    expect(s.phase).toBe('decide');
    expect(s.step).toBe(2);
    expect(s.status.p1).toBe('bailed');

    const p2ClueBefore = JSON.stringify((redHanded.view(s, { kind: 'player', id: 'p2' }) as RHView).you?.clue);
    s.basePct = 88;

    // p1 spends 1 pt -> +3%, capped at 90% on resolution; bystander view never reveals current %
    redHanded.onAction(s, ctx, 'p1', { type: 'sabotage', round: s.round, step: s.step });
    expect(s.scores.p1).toBe(14 - SABOTAGE_COST);
    expect(s.sabotagePct).toBe(SABOTAGE_STEP_PCT);

    // Second sabotage attempt by p1 in the same round is ignored
    redHanded.onAction(s, ctx, 'p1', { type: 'sabotage', round: s.round, step: s.step });
    expect(s.scores.p1).toBe(14 - SABOTAGE_COST);
    expect(s.sabotagePct).toBe(SABOTAGE_STEP_PCT);

    // Stayers' clues must NOT update when bystander sabotages
    expect(JSON.stringify((redHanded.view(s, { kind: 'player', id: 'p2' }) as RHView).you?.clue)).toBe(p2ClueBefore);

    redHanded.onAction(s, ctx, 'p2', { type: 'pick', round: s.round, step: s.step, choice: 'stay' });
    redHanded.onAction(s, ctx, 'p3', { type: 'pick', round: s.round, step: s.step, choice: 'stay' });
    // Nobody bailed on step 2 -> skips revealBail straight to revealOutcome
    expect(s.phase).toBe('revealOutcome');
    const last = s.history[s.history.length - 1];
    expect(last.basePct).toBe(88);
    expect(last.sabotagePct).toBe(3);
    expect(last.totalPct).toBe(MAX_DEATH_PCT);
  });

  it('drops a tap that arrives after its step has passed', () => {
    const players = ['p1', 'p2', 'p3'].map((id) => ({ id, name: id, color: '#ff0000', isBot: false }));
    const s = redHanded.setup(makeCtx(), players, { rounds: 3, stepSeconds: 20, ledgerStepSeconds: 4 });
    redHanded.onAction(s, makeCtx(), 'p1', { type: 'pick', round: s.round, step: s.step + 1, choice: 'bail' });
    redHanded.onAction(s, makeCtx(), 'p2', { type: 'pick', round: s.round + 1, step: s.step, choice: 'bail' });
    expect(s.choices).toEqual({});
  });

  it('gives +0 points on bust while preserving previously banked points', () => {
    const ctx = makeCtx(7);
    const players = [
      { id: 'p1', name: 'Alice', color: '#ff0000', isBot: false },
      { id: 'p2', name: 'Bob', color: '#00ff00', isBot: false },
      { id: 'p3', name: 'Cara', color: '#0000ff', isBot: false },
    ];
    const s = redHanded.setup(ctx, players, { rounds: 3, stepSeconds: 20, ledgerStepSeconds: 4 });
    s.scores.p1 = 15;
    s.basePct = 90;

    redHanded.onAction(s, ctx, 'p2', { type: 'pick', round: s.round, step: s.step, choice: 'bail' });
    redHanded.onAction(s, ctx, 'p3', { type: 'pick', round: s.round, step: s.step, choice: 'bail' });
    redHanded.onAction(s, ctx, 'p1', { type: 'pick', round: s.round, step: s.step, choice: 'stay' });

    expect(s.phase).toBe('revealBail');
    redHanded.onTimer!(s, ctx, 'phase');
    expect(s.phase).toBe('revealOutcome');
    if (s.outcomeReveal?.busted) {
      expect(s.scores.p1).toBe(15);
      expect(s.pot).toBe(0);
      redHanded.onTimer!(s, ctx, 'phase');
      expect((redHanded.view(s, { kind: 'player', id: 'p1' }) as RHView).you?.canSabotage).toBe(false);
    } else {
      expect(s.scores.p1).toBe(15);
    }
  });

  it('locks active choices during the 4s bystander window and resolves once bystanders choose pass or sabotage', () => {
    const ctx = makeCtx(15);
    const players = [
      { id: 'p1', name: 'Alice', color: '#ff0000', isBot: false },
      { id: 'p2', name: 'Bob', color: '#00ff00', isBot: false },
      { id: 'p3', name: 'Cara', color: '#0000ff', isBot: false },
    ];
    const s = redHanded.setup(ctx, players, { rounds: 3, stepSeconds: 20, ledgerStepSeconds: 4 });
    s.scores.p1 = 5;
    s.basePct = 0;

    redHanded.onAction(s, ctx, 'p1', { type: 'pick', round: s.round, step: s.step, choice: 'bail' });
    redHanded.onAction(s, ctx, 'p2', { type: 'pick', round: s.round, step: s.step, choice: 'stay' });
    redHanded.onAction(s, ctx, 'p3', { type: 'pick', round: s.round, step: s.step, choice: 'stay' });
    redHanded.onTimer!(s, ctx, 'phase'); // revealBail -> revealOutcome
    redHanded.onTimer!(s, ctx, 'phase'); // revealOutcome -> step 2 decide

    expect(s.phase).toBe('decide');
    expect(s.step).toBe(2);

    // Active players lock in; p1 still has not chosen sabotage or pass, so timer clamps to 4s grace.
    redHanded.onAction(s, ctx, 'p2', { type: 'pick', round: s.round, step: s.step, choice: 'stay' });
    redHanded.onAction(s, ctx, 'p3', { type: 'pick', round: s.round, step: s.step, choice: 'stay' });
    expect(s.phase).toBe('decide');
    expect(s.phaseTotalMs).toBe(SABOTAGE_GRACE_MS);

    // Active players cannot change their locked choice during the 4s window.
    redHanded.onAction(s, ctx, 'p2', { type: 'pick', round: s.round, step: s.step, choice: 'bail' });
    expect(s.choices.p2).toBe('stay');

    // Bystander taps Hold fire ('pass') -> resolves immediately to revealOutcome with 0 sabotage added.
    redHanded.onAction(s, ctx, 'p1', { type: 'pass', round: s.round, step: s.step });
    expect(s.phase).toBe('revealOutcome');
    expect(s.scores.p1).toBe(9); // 5 + 4 from step 1 bail
    expect(s.outcomeReveal?.sabotaged).toBe(false);
  });

  it('has no step cap per round when survivors keep pushing', () => {
    const ctx = makeCtx(21);
    const players = [
      { id: 'p1', name: 'Alice', color: '#ff0000', isBot: false },
      { id: 'p2', name: 'Bob', color: '#00ff00', isBot: false },
      { id: 'p3', name: 'Cara', color: '#0000ff', isBot: false },
    ];
    const s = redHanded.setup(ctx, players, { rounds: 2, stepSeconds: 20, ledgerStepSeconds: 4 });
    for (let step = 1; step <= 7; step++) {
      expect(s.phase).toBe('decide');
      expect(s.step).toBe(step);
      s.basePct = 0; // force survival across 7 steps (> old 5-step cap)
      redHanded.onAction(s, ctx, 'p1', { type: 'pick', round: s.round, step: s.step, choice: 'stay' });
      redHanded.onAction(s, ctx, 'p2', { type: 'pick', round: s.round, step: s.step, choice: 'stay' });
      redHanded.onAction(s, ctx, 'p3', { type: 'pick', round: s.round, step: s.step, choice: 'stay' });
      expect(s.phase).toBe('revealOutcome');
      redHanded.onTimer!(s, ctx, 'phase');
    }
    expect(s.phase).toBe('decide');
    expect(s.step).toBe(8);
  });
});
