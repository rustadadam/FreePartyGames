// Court of Curses: rules, scaling, role powers, Veto/Disgrace, and secret-leak tests.
import { describe, expect, it } from 'vitest';
import { createHarness, findLeaks, recordViews } from '../src/core/testkit';
import courtOfCurses, {
  drawReplacementPureChance,
  senseTargetFor,
  usurperCountFor,
  vaultTargetsFor,
  type CourtState,
  type CourtView,
} from '../src/games/court-of-curses/logic';
import { RELIC_POOL, ROLES, type RoleId } from '../src/games/court-of-curses/relics';

function startGame(n: number, seed = 1) {
  const h = createHarness({ seed });
  const screen = h.join('Screen', { role: 'screen' });
  const clients = Array.from({ length: n }, (_, i) => h.join(`P${i + 1}`));
  expect(h.room.runHostCommand({ type: 'selectGame', gameId: 'court-of-curses' })).toBeNull();
  expect(h.room.runHostCommand({ type: 'start' })).toBeNull();
  const st = () => h.room.snapshot().game!.state as CourtState;
  const act = (id: string, a: unknown) => h.room.runAction(id, a);
  return { h, screen, clients, st, act };
}

function advancePastRole(h: ReturnType<typeof createHarness>, st: () => CourtState) {
  h.runUntil(() => st().phase === 'promenade');
  expect(st().round).toBe(1);
}

function doSwap(
  st: () => CourtState,
  act: (id: string, a: unknown) => unknown,
  fromId: string,
  toId: string,
  fromIdx: 0 | 1 = 0,
  toIdx: 0 | 1 = 0,
) {
  const s = st();
  act(fromId, { type: 'offerTrade', round: s.round, toCode: s.codes[toId] });
  const offer = st().pendingOffers.find((o) => o.fromId === fromId && o.toId === toId)!;
  expect(offer).toBeTruthy();
  act(toId, { type: 'respondTrade', round: s.round, offerId: offer.id, accept: true });
  const trade = st().activeTrades.find((t) => t.aId === fromId && t.bId === toId)!;
  expect(trade).toBeTruthy();
  act(fromId, { type: 'pickTradeRelic', round: s.round, tradeId: trade.id, relicIndex: fromIdx });
  act(toId, { type: 'pickTradeRelic', round: s.round, tradeId: trade.id, relicIndex: toIdx });
}

describe('court-of-curses setup & scaling', () => {
  it('has clean unique relics and balanced starting hands (1 Pure + 1 Cursed each)', () => {
    expect(RELIC_POOL.length).toBeGreaterThanOrEqual(40);
    expect(new Set(RELIC_POOL.map((r) => r.name)).size).toBe(RELIC_POOL.length);

    for (const n of [5, 8, 13, 25]) {
      const { st } = startGame(n, n);
      const s = st();
      expect(s.senseTarget).toBe(senseTargetFor(n));
      expect(s.pureTarget).toBe(vaultTargetsFor(n).pureTarget);
      expect(s.cursedTarget).toBe(vaultTargetsFor(n).cursedTarget);
      expect(new Set(Object.values(s.codes)).size).toBe(n);

      const roles = Object.values(s.roles);
      expect(roles.filter((r) => r === 'prince')).toHaveLength(1);
      const usurpers = roles.filter((r) => ROLES[r].team === 'usurpers').length;
      expect(usurpers).toBe(usurperCountFor(n));
      expect(usurpers).toBeLessThan(n / 2);

      for (const pid of s.playerIds) {
        const hand = s.hands[pid];
        const pureCount = Number(hand[0].pure) + Number(hand[1].pure);
        expect(pureCount).toBe(1);
      }
    }
  });

  it('assigns B1, B2, B3 codes to bots and random 2-letter codes to humans', () => {
    const h = createHarness({ seed: 12, dev: true });
    h.join('Screen', { role: 'screen' });
    const human1 = h.join('Alice');
    const human2 = h.join('Bob');
    expect(h.room.runHostCommand({ type: 'addBots', count: 3 })).toBeNull();
    expect(h.room.runHostCommand({ type: 'selectGame', gameId: 'court-of-curses' })).toBeNull();
    expect(h.room.runHostCommand({ type: 'start' })).toBeNull();

    const s = h.room.snapshot().game!.state as CourtState;
    expect(s.codes[human1.id]).toMatch(/^[A-Z]{2}$/);
    expect(s.codes[human2.id]).toMatch(/^[A-Z]{2}$/);

    const bots = h.lobby().players.filter((p) => p.isBot);
    expect(bots.map((b) => s.codes[b.id])).toEqual(['B1', 'B2', 'B3']);
  });

  it('allows unlimited trades per round while enforcing max 1 trade per unique partner', () => {
    const { h, st, act } = startGame(5, 2);
    advancePastRole(h, st);
    const s = st();
    const [p0, p1, p2, p3, p4] = s.playerIds;

    doSwap(st, act, p0, p1);
    doSwap(st, act, p0, p2);
    doSwap(st, act, p0, p3);
    doSwap(st, act, p0, p4);
    expect(st().roundTrades.filter((t) => t.aId === p0 || t.bId === p0)).toHaveLength(4);

    act(p0, { type: 'offerTrade', round: st().round, toCode: s.codes[p1] });
    expect(st().pendingOffers).toHaveLength(0);
    const repeatView = courtOfCurses.view(st(), { kind: 'player', id: p0 }) as CourtView;
    expect(repeatView.you?.offerError?.text).toContain('Already traded with P2');

    act(p0, { type: 'offerTrade', round: st().round, toCode: 'ZZZ' });
    const badCodeView = courtOfCurses.view(st(), { kind: 'player', id: p0 }) as CourtView;
    expect(badCodeView.you?.offerError?.text).toContain('No guest has that code');
  });

  it('supports cancelling an accepted trade before both players pick', () => {
    const { h, st, act } = startGame(5, 8);
    advancePastRole(h, st);
    const s = st();
    const [p0, p1] = s.playerIds;

    act(p0, { type: 'offerTrade', round: s.round, toCode: s.codes[p1] });
    const offer = st().pendingOffers.find((o) => o.fromId === p0 && o.toId === p1)!;
    act(p1, { type: 'respondTrade', round: s.round, offerId: offer.id, accept: true });
    expect(st().activeTrades).toHaveLength(1);

    const trade = st().activeTrades[0];
    act(p0, { type: 'pickTradeRelic', round: s.round, tradeId: trade.id, relicIndex: 0 });
    act(p1, { type: 'cancelTrade', round: s.round });
    expect(st().activeTrades).toHaveLength(0);
    expect(st().roundTrades).toHaveLength(0);
  });
});

describe('court-of-curses role powers & vault rules', () => {
  it('Defiler curses traded relics, Illusionist fakes Pure reads & Clear shadow, Blesser cleanses 1 on Full Sense', () => {
    // 10 players guarantees all 9 distinct roles exist naturally.
    const { h, st, act } = startGame(10, 11);
    advancePastRole(h, st);
    const s = st();
    const byRole = (role: RoleId) => s.playerIds.find((id) => s.roles[id] === role)!;
    const blesser = byRole('blesser');
    const defiler = byRole('defiler');
    const illusionist = byRole('illusionist');
    const wizard = byRole('wizard');
    const appraiser = byRole('appraiser');
    const medium = byRole('medium');
    const prince = byRole('prince');
    const others = s.playerIds.filter((id) => ![blesser, defiler, illusionist, wizard, appraiser, medium, prince].includes(id));

    // Defiler trades their Pure relic -> recipient receives a Cursed relic (pure=false, readAsPure=false).
    const defPureIdx = st().hands[defiler].findIndex((r) => r.pure) as 0 | 1;
    doSwap(st, act, defiler, wizard, defPureIdx, 0);
    expect(st().hands[wizard][0].pure).toBe(false);
    expect(st().hands[wizard][0].readAsPure).toBe(false);

    // Illusionist trades their Cursed relic to wizard[1] -> stays Cursed, reads Pure!
    const illCursedIdx = st().hands[illusionist].findIndex((r) => !r.pure) as 0 | 1;
    doSwap(st, act, illusionist, wizard, illCursedIdx, 1);
    expect(st().hands[wizard][1].pure).toBe(false);
    expect(st().hands[wizard][1].readAsPure).toBe(true);

    // Wizard completes 3rd trade (Sense Target = 3 for 10 players) with a Clear Loyalist (medium).
    const medPureIdx = st().hands[medium].findIndex((r) => r.pure) as 0 | 1;
    doSwap(st, act, medium, wizard, medPureIdx, 0);

    // Blesser trades 3 times (Sense Target = 3) including at least their Cursed relic.
    const blCursedIdx = st().hands[blesser].findIndex((r) => !r.pure) as 0 | 1;
    const blOtherIdx = (blCursedIdx === 0 ? 1 : 0) as 0 | 1;
    doSwap(st, act, blesser, appraiser, blCursedIdx, 0);
    doSwap(st, act, blesser, prince, blOtherIdx, 0);
    doSwap(st, act, blesser, others[0], 0, 0);

    const preEndPure = [blesser, appraiser, prince, others[0]]
      .flatMap((id) => st().hands[id])
      .filter((r) => r.pure).length;

    // End Promenade via timer -> Blesser cleanses 1 Cursed relic traded away.
    h.runUntil(() => st().phase === 'offering');
    const after = st();

    const postEndPure = [blesser, appraiser, prince, others[0]]
      .flatMap((id) => after.hands[id])
      .filter((r) => r.pure).length;
    expect(postEndPure).toBe(preEndPure + 1);
    expect(after.roleClues[blesser]?.kind).toBe('blesser');

    // Wizard traded with defiler (Shadow), illusionist (Clear!), and medium (Clear) -> 1 Shadow.
    expect(after.shadowSense[wizard]).toBe(1);
    // Wizard received: Cursed (Defiler), fake-Pure (Illusionist), Pure (Medium) -> reads 2 Pure, 1 Cursed.
    expect(after.roleClues[wizard]?.text).toContain('2 Pure, 1 Cursed');

    // Appraiser only had 1 trade (< 3) -> no Sense Bar readout.
    expect(after.shadowSense[appraiser]).toBeNull();
    // Blesser traded with appraiser (Clear), prince (Shadow), others[0] -> at least 1 Shadow.
    expect(after.shadowSense[blesser]).toBeGreaterThanOrEqual(1);
  });

  it('Prince doubles Pure deposits, Vetoing non-Prince destroys past Vault relics & blocks repeat Veto, Vetoing Prince loses', () => {
    const { h, st, act } = startGame(5, 4);
    advancePastRole(h, st);
    h.runUntil(() => st().phase === 'offering');
    const s = st();
    const princeId = s.playerIds.find((id) => s.roles[id] === 'prince')!;
    const otherId = s.playerIds.find((id) => s.roles[id] !== 'prince')!;

    const princePureIdx = s.hands[princeId].findIndex((r) => r.pure) as 0 | 1;
    const otherCursedIdx = s.hands[otherId].findIndex((r) => !r.pure) as 0 | 1;

    for (const pid of s.playerIds) {
      if (pid === princeId) act(pid, { type: 'deposit', round: s.round, choice: princePureIdx });
      else if (pid === otherId) act(pid, { type: 'deposit', round: s.round, choice: otherCursedIdx });
      else act(pid, { type: 'deposit', round: s.round, choice: 'hold' });
    }

    expect(st().phase).toBe('audience');
    expect(st().vaultPure).toBe(2); // Crowned Prince ×2!
    expect(st().vaultCursed).toBe(1);

    for (const pid of st().playerIds) act(pid, { type: 'audienceReady', round: st().round });
    expect(st().phase).toBe('veto');

    // Majority Vetoes `otherId`.
    for (const pid of st().playerIds) act(pid, { type: 'vetoVote', round: st().round, target: otherId });
    expect(st().phase).toBe('veto-reveal');
    expect(st().lastVeto?.targetId).toBe(otherId);
    expect(st().lastVeto?.destroyedCursed).toBe(1);
    expect(st().vaultCursed).toBe(0);
    expect(st().lastDisgracedId).toBe(otherId);

    // Advance to Round 2 Veto and confirm `otherId` cannot be Vetoed twice in a row.
    h.runUntil(() => st().phase === 'offering');
    for (const pid of st().playerIds) act(pid, { type: 'deposit', round: st().round, choice: 'hold' });
    for (const pid of st().playerIds) act(pid, { type: 'audienceReady', round: st().round });
    expect(st().phase).toBe('veto');

    act(princeId, { type: 'vetoVote', round: st().round, target: otherId });
    expect(st().vetoVotes[princeId]).toBeUndefined(); // rejected!

    // Now Veto the Crowned Prince -> Usurpers win!
    for (const pid of st().playerIds) act(pid, { type: 'vetoVote', round: st().round, target: princeId });
    expect(st().lastVeto?.princeCaught).toBe(true);
    h.runUntil(() => st().phase === 'done');
    expect(st().winner).toBe('usurpers');
    expect(st().winReason).toBe('prince-vetoed');
  });

  it('rubber-bands replacement draw probability toward whoever is losing', () => {
    const { st } = startGame(5, 9);
    const s = st();
    expect(drawReplacementPureChance(s)).toBeCloseTo(0.5);

    s.vaultPure = s.pureTarget;
    s.vaultCursed = 0;
    expect(drawReplacementPureChance(s)).toBeCloseTo(0.25);

    s.vaultPure = 0;
    s.vaultCursed = s.cursedTarget;
    expect(drawReplacementPureChance(s)).toBeCloseTo(0.75);
  });

  it('retains per-round Shadow Sense, role clues, and hold records across rounds in player views', () => {
    const { h, st, act } = startGame(6, 5);
    advancePastRole(h, st);
    const s = st();
    const wizard = s.playerIds.find((id) => s.roles[id] === 'wizard')!;
    const others = s.playerIds.filter((id) => id !== wizard);

    // Wizard trades with 2 players (Sense Target = 2 for 6 players) in Round 1.
    doSwap(st, act, wizard, others[0], 0, 0);
    doSwap(st, act, wizard, others[1], 1, 0);
    h.runUntil(() => st().phase === 'offering');

    // Wizard holds in Round 1; others0 deposits.
    for (const pid of st().playerIds) {
      act(pid, { type: 'deposit', round: st().round, choice: pid === others[0] ? 0 : 'hold' });
    }
    expect(st().phase).toBe('audience');

    // Skip through veto into Round 2 promenade.
    for (const pid of st().playerIds) act(pid, { type: 'audienceReady', round: st().round });
    for (const pid of st().playerIds) act(pid, { type: 'vetoVote', round: st().round, target: 'skip' });
    h.runUntil(() => st().phase === 'promenade');
    expect(st().round).toBe(2);

    const viewWizard = courtOfCurses.view(st(), { kind: 'player', id: wizard }) as CourtView;
    expect(viewWizard.you?.roundClues).toHaveLength(1);
    expect(viewWizard.you?.roundClues[0].round).toBe(1);
    expect(viewWizard.you?.roundClues[0].shadowSense).not.toBeNull();
    expect(viewWizard.you?.roundClues[0].roleClue?.kind).toBe('wizard');
    expect(viewWizard.you?.heldRounds).toEqual([1]);
    expect(viewWizard.you?.tradeLog).toHaveLength(2);
  });
});

describe('court-of-curses secret isolation', () => {
  it('never leaks secret roles to screen or other players before verdict', () => {
    const { records } = recordViews<CourtState>(courtOfCurses, { players: 8, seed: 3, screen: true });

    const preVerdict = records.filter((r) => r.state.phase !== 'verdict' && r.state.phase !== 'done');
    for (const r of preVerdict) {
      const v = r.view as CourtView;
      expect(v.revealedRoles).toBeNull();
      if (r.viewer.kind === 'screen') {
        expect(v.you).toBeNull();
      } else {
        for (const relic of v.you!.hand) {
          expect('pure' in relic).toBe(false);
          expect('readAsPure' in relic).toBe(false);
        }
      }
    }

    const leaks = findLeaks(
      preVerdict.filter((r) => r.viewer.kind === 'screen'),
      () => ({ text: ['blesser', 'defiler', 'illusionist', 'hypnotist', 'appraiser'] }),
    );
    expect(leaks).toEqual([]);

    // Never expose other players' trade codes to any phone or screen view.
    for (const r of records) {
      const v = r.view as CourtView & { directory?: unknown };
      expect(v.directory).toBeUndefined();
    }
    const codeLeaks = findLeaks(records, (r) => {
      const otherCodes = r.state.playerIds
        .filter((id) => r.viewer.kind === 'screen' || id !== r.viewer.id)
        .map((id) => r.state.codes[id]);
      return { exact: otherCodes };
    });
    expect(codeLeaks).toEqual([]);
  });
});
