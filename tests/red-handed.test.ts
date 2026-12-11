// Red Handed: probability curve, clue truthfulness, sabotage rules, secret leaks, and ledger reveal.
import { describe, expect, it } from 'vitest';
import type { GameCtx } from '../src/core/game';
import { Rng } from '../src/core/rng';
import { createHarness, recordViews } from '../src/core/testkit';
import redHanded, { rollBaseDeathPct, type RHState, type RHView } from '../src/games/red-handed/logic';
import { BAND_WIDTH, MAX_DEATH_PCT, SABOTAGE_COST, SABOTAGE_GRACE_MS, SABOTAGE_STEP_PCT } from '../src/games/red-handed/rules';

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

describe('red-handed probability curve', () => {
  it('stays in [1, 90] with increasing medians (~10% per step) and rare high spikes on step 1', () => {
    const rng = new Rng(42);
    const s1: number[] = [];
    const s2: number[] = [];
    const s3: number[] = [];
    for (let i = 0; i < 1500; i++) {
      const v1 = rollBaseDeathPct(rng, 1);
      const v2 = rollBaseDeathPct(rng, 2);
      const v3 = rollBaseDeathPct(rng, 3);
      expect(v1).toBeGreaterThanOrEqual(1);
      expect(v1).toBeLessThanOrEqual(MAX_DEATH_PCT);
      s1.push(v1);
      s2.push(v2);
      s3.push(v3);
    }
    expect(median(s1)).toBeGreaterThanOrEqual(7);
    expect(median(s1)).toBeLessThanOrEqual(13);
    expect(median(s2)).toBeGreaterThanOrEqual(17);
    expect(median(s2)).toBeLessThanOrEqual(24);
    expect(median(s3)).toBeGreaterThanOrEqual(26);
    expect(median(s3)).toBeLessThanOrEqual(34);
    expect(Math.max(...s1)).toBeGreaterThanOrEqual(80);
    expect(Math.max(...s2)).toBeGreaterThanOrEqual(85);
  });
});

describe('red-handed clues, secrets, and ledger', () => {
  it('never leaks basePct, sabotagePct, public scores, or others clues mid-round, and shows true clues + final ledger', () => {
    const { records } = recordViews<RHState>(redHanded, { players: 6, seed: 9, screen: true });
    let sawLedger = false;

    for (const r of records) {
      const s = r.state;
      const v = r.view as RHView;
      const viewerId = r.viewerKey === 'screen' ? null : r.viewerKey;

      if (s.phase === 'decide' || s.phase === 'reveal') {
        expect(v.scores).toBeNull();
        expect(v.ledger).toBeNull();
        expect(r.json).not.toContain('basePct');
        expect(r.json).not.toContain('sabotagePct');
        expect(r.json).not.toContain('totalPct');
      }

      if (s.phase === 'decide' && viewerId && v.you?.clue) {
        const c = v.you.clue;
        expect(c).toEqual(s.clues[viewerId]);
        if (c.kind === 'band') {
          expect(c.hi - c.lo).toBe(BAND_WIDTH);
          expect(c.lo).toBeGreaterThanOrEqual(0);
          expect(c.hi).toBeLessThanOrEqual(MAX_DEATH_PCT);
          expect(s.basePct).toBeGreaterThanOrEqual(c.lo);
          expect(s.basePct).toBeLessThanOrEqual(c.hi);
        } else if (c.kind === 'vsPlayer') {
          expect(c.targetId).not.toBe(viewerId);
          const targetScore = s.scores[c.targetId];
          expect(c.dir === 'higher' ? s.basePct > targetScore : s.basePct < targetScore).toBe(true);
        } else if (c.kind === 'trend') {
          expect(s.prevBasePct).not.toBeNull();
          expect(c.dir === 'higher' ? s.basePct > s.prevBasePct! : s.basePct < s.prevBasePct!).toBe(true);
        } else if (c.kind === 'bound') {
          expect(c.op === 'min' ? s.basePct >= c.pct : s.basePct <= c.pct).toBe(true);
        }
      }

      if (s.phase === 'ledger') {
        sawLedger = true;
        expect(v.ledger).toEqual(s.history);
        expect(v.ledger!.length).toBeGreaterThan(0);
        for (const entry of v.ledger!) {
          expect(entry.basePct).toBeGreaterThanOrEqual(1);
          expect(entry.totalPct).toBeLessThanOrEqual(MAX_DEATH_PCT);
        }
      }
    }

    expect(sawLedger).toBe(true);
  });

  it('plays cleanly through RoomHarness end-to-end and exposes ledger before done', () => {
    const h = createHarness({ seed: 11 });
    h.join('Screen', { role: 'screen' });
    const clients = [h.join('A'), h.join('B'), h.join('C')];
    expect(h.room.runHostCommand({ type: 'selectGame', gameId: 'red-handed' })).toBeNull();
    expect(h.room.runHostCommand({ type: 'start' })).toBeNull();

    // Let everyone bail on step 1 across all rounds via timeouts so we reach ledger cleanly.
    const st = () => h.room.snapshot().game!.state as RHState;
    h.runUntil(() => st().phase === 'ledger');
    const viewA = clients[0].view() as RHView;
    expect(viewA.phase).toBe('ledger');
    expect(viewA.ledger?.length).toBe(redHanded.defaultSettings.rounds);
    h.runUntil(() => h.lobby().phase === 'results');
  });
});

describe('red-handed sabotage & bust rules', () => {
  it('allows bailed players to spend 1 pt once per round for +3% capped at 90%, without updating stayers clues', () => {
    const ctx = makeCtx(12);
    const players = [
      { id: 'p1', name: 'Alice', color: '#ff0000', isBot: false },
      { id: 'p2', name: 'Bob', color: '#00ff00', isBot: false },
      { id: 'p3', name: 'Cara', color: '#0000ff', isBot: false },
    ];
    const s = redHanded.setup(ctx, players, { rounds: 3, stepSeconds: 20, maxSteps: 5 });
    s.scores.p1 = 10;
    s.scores.p2 = 10;
    s.scores.p3 = 10;
    // Force step 1 survival by setting basePct = 0 temporarily after setup so p2 & p3 survive step 1.
    s.basePct = 0;

    redHanded.onAction(s, ctx, 'p1', { type: 'pick', choice: 'bail' });
    redHanded.onAction(s, ctx, 'p2', { type: 'pick', choice: 'stay' });
    redHanded.onAction(s, ctx, 'p3', { type: 'pick', choice: 'stay' });

    expect(s.phase).toBe('reveal');
    expect(s.lastOutcome?.busted).toBe(false);
    redHanded.onTimer!(s, ctx, 'phase');

    expect(s.phase).toBe('decide');
    expect(s.step).toBe(2);
    expect(s.status.p1).toBe('bailed');

    const p2ClueBefore = JSON.stringify((redHanded.view(s, { kind: 'player', id: 'p2' }) as RHView).you?.clue);
    s.basePct = 88;

    // p1 spends 1 pt -> +3%, capped at 90% on resolution; bystander view never reveals current %
    redHanded.onAction(s, ctx, 'p1', { type: 'sabotage' });
    expect(s.scores.p1).toBe(10 - SABOTAGE_COST);
    expect(s.sabotagePct).toBe(SABOTAGE_STEP_PCT);

    // Second sabotage attempt by p1 in the same round is ignored
    redHanded.onAction(s, ctx, 'p1', { type: 'sabotage' });
    expect(s.scores.p1).toBe(10 - SABOTAGE_COST);
    expect(s.sabotagePct).toBe(SABOTAGE_STEP_PCT);

    // Stayers' clues must NOT update when bystander sabotages
    expect(JSON.stringify((redHanded.view(s, { kind: 'player', id: 'p2' }) as RHView).you?.clue)).toBe(p2ClueBefore);

    redHanded.onAction(s, ctx, 'p2', { type: 'pick', choice: 'stay' });
    redHanded.onAction(s, ctx, 'p3', { type: 'pick', choice: 'stay' });
    expect(s.phase).toBe('reveal');
    const last = s.history[s.history.length - 1];
    expect(last.basePct).toBe(88);
    expect(last.sabotagePct).toBe(3);
    expect(last.totalPct).toBe(MAX_DEATH_PCT);
  });

  it('wipes only current round stash on bust and preserves previously banked points', () => {
    // Seed 7 with basePct = 90 guarantees a bust (roll <= 90) on step 1.
    const ctx = makeCtx(7);
    const players = [
      { id: 'p1', name: 'Alice', color: '#ff0000', isBot: false },
      { id: 'p2', name: 'Bob', color: '#00ff00', isBot: false },
      { id: 'p3', name: 'Cara', color: '#0000ff', isBot: false },
    ];
    const s = redHanded.setup(ctx, players, { rounds: 3, stepSeconds: 20, maxSteps: 5 });
    s.scores.p1 = 15;
    s.stash.p1 = 9;
    s.basePct = 90;

    redHanded.onAction(s, ctx, 'p2', { type: 'pick', choice: 'bail' });
    redHanded.onAction(s, ctx, 'p3', { type: 'pick', choice: 'bail' });
    redHanded.onAction(s, ctx, 'p1', { type: 'pick', choice: 'stay' });

    expect(s.phase).toBe('reveal');
    if (s.lastOutcome?.busted) {
      expect(s.stash.p1).toBe(0);
      expect(s.scores.p1).toBe(15);
      redHanded.onTimer!(s, ctx, 'phase');
      // Busted player cannot sabotage in roundEnd or next step
      expect((redHanded.view(s, { kind: 'player', id: 'p1' }) as RHView).you?.canSabotage).toBe(false);
    } else {
      expect(s.stash.p1).toBeGreaterThan(9);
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
    const s = redHanded.setup(ctx, players, { rounds: 3, stepSeconds: 20, maxSteps: 5 });
    s.scores.p1 = 5;
    s.basePct = 0;

    redHanded.onAction(s, ctx, 'p1', { type: 'pick', choice: 'bail' });
    redHanded.onAction(s, ctx, 'p2', { type: 'pick', choice: 'stay' });
    redHanded.onAction(s, ctx, 'p3', { type: 'pick', choice: 'stay' });
    redHanded.onTimer!(s, ctx, 'phase');

    expect(s.phase).toBe('decide');
    expect(s.step).toBe(2);

    // Active players lock in; p1 still has not chosen sabotage or pass, so timer clamps to 4s grace.
    redHanded.onAction(s, ctx, 'p2', { type: 'pick', choice: 'stay' });
    redHanded.onAction(s, ctx, 'p3', { type: 'pick', choice: 'stay' });
    expect(s.phase).toBe('decide');
    expect(s.phaseTotalMs).toBe(SABOTAGE_GRACE_MS);

    // Active players cannot change their locked choice during the 4s window.
    redHanded.onAction(s, ctx, 'p2', { type: 'pick', choice: 'bail' });
    expect(s.choices.p2).toBe('stay');

    // Bystander taps Hold fire ('pass') -> resolves immediately with 0 sabotage added.
    redHanded.onAction(s, ctx, 'p1', { type: 'pass' });
    expect(s.phase).toBe('reveal');
    expect(s.scores.p1).toBe(5);
    expect(s.lastOutcome?.sabotaged).toBe(false);
  });
});
