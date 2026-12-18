// Court of Curses v2: roles and teams, each power, the trade minimum, Inspect, doubles, the Veto burn
// rules, the Illusionist feedback, new codes, unique relic names, and secret isolation.
import { describe, expect, it } from 'vitest';
import type { GameCtx } from '../src/core/game';
import { Rng } from '../src/core/rng';
import { findLeaks, recordViews } from '../src/core/testkit';
import game, {
  actionSchema,
  assignRoles,
  tradeTargetFor,
  usurperCountFor,
  vaultTargetsFor,
  type CourtState,
  type CourtView,
} from '../src/games/court-of-curses/logic';
import { RELIC_POOL, ROLES, type RoleId, type Team } from '../src/games/court-of-curses/relics';

// ---------------------------------------------------------------------------
// Direct-drive helpers: the real logic, a fake ctx, and state we may rig.
// ---------------------------------------------------------------------------

function fakeCtx(seed: number): GameCtx {
  return {
    rng: new Rng(seed),
    now: () => 0,
    setTimer() {},
    clearTimer() {},
    timerAt: () => null,
    putAsset: () => '',
    getAsset: () => null,
    broadcastEphemeral() {},
    log() {},
  };
}

type Game = ReturnType<typeof mk>;

/** n players p0..p(n-1) (the first `bots` are bots), standing in round 1's Promenade. */
function mk(n: number, seed = 1, bots = 0) {
  const ctx = fakeCtx(seed);
  const players = Array.from({ length: n }, (_, i) => ({ id: `p${i}`, name: `P${i}`, color: '#fff', isBot: i < bots }));
  const s = game.setup(ctx, players, game.defaultSettings) as CourtState;
  game.onTimer!(s, ctx, 'role');
  const act = (id: string, a: unknown) => game.onAction(s, ctx, id, actionSchema.parse(a));
  const timer = (key: string) => game.onTimer!(s, ctx, key);
  const view = (id: string) => game.view(s, { kind: 'player', id }) as CourtView;
  return { s, ctx, act, timer, view };
}

const CAST: Record<string, [RoleId, Team]> = {
  p0: ['prince', 'loyalists'],
  p1: ['pretender', 'usurpers'],
  p2: ['blesser', 'loyalists'],
  p3: ['appraiser', 'loyalists'],
  p4: ['defiler', 'usurpers'],
  p5: ['illusionist', 'usurpers'],
  p6: ['herald', 'loyalists'],
  p7: ['blesser', 'loyalists'],
  p8: ['blesser', 'loyalists'],
  p9: ['pretender', 'usurpers'],
};

/** Ten players with a known cast (p0 Prince ... p5 Illusionist, p6 Herald, p7 and p8 plain Loyalists, p9 plain Usurper). */
function cast(seed = 1): Game {
  const g = mk(10, seed);
  for (const [id, [role, team]] of Object.entries(CAST)) {
    g.s.roles[id] = role;
    g.s.teams[id] = team;
  }
  return g;
}

function rig(s: CourtState, pid: string, i: 0 | 1, pure: boolean, readAsPure = pure): void {
  const r = s.hands[pid][i];
  r.pure = pure;
  r.readAsPure = readAsPure;
  r.illusionistId = null;
}

type Power = 'bless' | 'curse';

function swap(g: Game, a: string, b: string, ia: 0 | 1 = 0, ib: 0 | 1 = 0, power: { a?: Power; b?: Power } = {}) {
  const { s, act } = g;
  act(a, { type: 'offerTrade', round: s.round, toId: b });
  const offer = s.pendingOffers.find((o) => o.fromId === a && o.toId === b)!;
  act(b, { type: 'respondTrade', round: s.round, offerId: offer.id, accept: true });
  const trade = s.activeTrades.find((t) => t.aId === a && t.bId === b)!;
  act(a, { type: 'pickTradeRelic', round: s.round, tradeId: trade.id, relicIndex: ia, ...(power.a ? { [power.a]: true } : {}) });
  act(b, { type: 'pickTradeRelic', round: s.round, tradeId: trade.id, relicIndex: ib, ...(power.b ? { [power.b]: true } : {}) });
}

/** The relic `pid` got in their last trade this round (still in hand). */
function lastReceived(s: CourtState, pid: string) {
  const t = s.roundTrades.filter((x) => x.aId === pid || x.bId === pid).at(-1)!;
  const uid = (t.aId === pid ? t.b : t.a).uid;
  return s.hands[pid].find((r) => r.uid === uid)!;
}

/** Everyone not yet chosen deposits relic 0, then the Offering ends. */
function finishRound(g: Game, picks: Record<string, unknown> = {}): void {
  const { s, act } = g;
  for (const id of s.playerIds) {
    if (id in s.offerChoices) continue;
    act(id, picks[id] ?? { type: 'deposit', round: s.round, choice: 0 });
  }
}

function toVeto(g: Game): void {
  g.s.phase = 'veto';
}

function voteAll(g: Game, target: string): void {
  for (const id of g.s.playerIds) g.act(id, { type: 'vetoVote', round: g.s.round, target });
}

// ---------------------------------------------------------------------------

describe('setup, roles and teams', () => {
  it('seats exactly one Prince and one Pretender, stores teams, and puts the Herald on either side', () => {
    const heraldSides = new Set<Team>();
    for (const n of [5, 6, 7, 8, 12, 25]) {
      for (let seed = 1; seed <= 60; seed++) {
        const ids = Array.from({ length: n }, (_, i) => `p${i}`);
        const { roles, teams } = assignRoles(ids, new Rng(seed));
        const list = Object.values(roles);
        expect(list.filter((r) => r === 'prince')).toHaveLength(1);
        expect(list.filter((r) => r === 'pretender')).toHaveLength(1);
        expect(list.filter((r) => r === 'herald').length).toBeLessThanOrEqual(1);
        expect(ids.filter((id) => teams[id] === 'usurpers')).toHaveLength(usurperCountFor(n));
        for (const id of ids) {
          if (roles[id] === 'prince') expect(teams[id]).toBe('loyalists');
          if (roles[id] === 'pretender') expect(teams[id]).toBe('usurpers');
          if (roles[id] === 'blesser' || roles[id] === 'appraiser') expect(teams[id]).toBe('loyalists');
          if (roles[id] === 'defiler' || roles[id] === 'illusionist') expect(teams[id]).toBe('usurpers');
          if (roles[id] === 'herald') {
            expect(n).toBeGreaterThanOrEqual(7);
            heraldSides.add(teams[id]);
          }
        }
      }
    }
    expect([...heraldSides].sort()).toEqual(['loyalists', 'usurpers']);
  });

  it('always deals a Defiler, and the Herald never takes the only one, the Prince or the Pretender', () => {
    for (let n = 5; n <= 25; n++) {
      const ids = Array.from({ length: n }, (_, i) => `p${i}`);
      let heralds = 0;
      for (let seed = 1; seed <= 40; seed++) {
        const { roles, teams } = assignRoles(ids, new Rng(seed * 31 + n));
        const list = Object.values(roles);
        expect(list.filter((r) => r === 'defiler').length).toBeGreaterThanOrEqual(1);
        expect(list.filter((r) => r === 'prince')).toHaveLength(1);
        expect(list.filter((r) => r === 'pretender')).toHaveLength(1);
        expect(ids.filter((id) => teams[id] === 'usurpers')).toHaveLength(usurperCountFor(n));
        if (n < 8) expect(list).not.toContain('illusionist'); // the Illusionist joins from 8 players
        heralds += list.filter((r) => r === 'herald').length;
      }
      expect(heralds > 0).toBe(n >= 7);
    }
  });

  it('deals each player one Pure and one Cursed relic, with 80+ unique names and the trade minimum by size', () => {
    expect(RELIC_POOL.length).toBeGreaterThanOrEqual(80);
    expect(new Set(RELIC_POOL.map((r) => r.name)).size).toBe(RELIC_POOL.length);
    expect(Object.keys(ROLES).sort()).toEqual(['appraiser', 'blesser', 'defiler', 'herald', 'illusionist', 'pretender', 'prince']);
    for (const n of [5, 7, 8, 25]) {
      const { s } = mk(n, n);
      expect(s.tradeTarget).toBe(n <= 7 ? 2 : 3);
      expect(s.tradeTarget).toBe(tradeTargetFor(n));
      expect({ pureTarget: s.pureTarget, cursedTarget: s.cursedTarget }).toEqual(vaultTargetsFor(n));
      for (const pid of s.playerIds) expect(Number(s.hands[pid][0].pure) + Number(s.hands[pid][1].pure)).toBe(1);
    }
  });

  it('rolls new codes each round for humans, keeps bot codes, and never repeats a code in the room', () => {
    const g = mk(8, 3, 3);
    g.s.pureTarget = g.s.cursedTarget = 999; // keep the game going whatever the offerings
    const first = { ...g.s.codes };
    expect(['p0', 'p1', 'p2'].map((id) => first[id])).toEqual(['B1', 'B2', 'B3']);
    for (let round = 2; round <= 4; round++) {
      const before = { ...g.s.codes };
      g.timer('promenade');
      finishRound(g);
      for (const id of g.s.playerIds) g.act(id, { type: 'audienceReady', round: g.s.round });
      voteAll(g, 'skip');
      g.timer('veto-reveal');
      expect(g.s.round).toBe(round);
      for (const id of g.s.playerIds) {
        if (g.s.bots.includes(id)) expect(g.s.codes[id]).toBe(before[id]);
        else {
          expect(g.s.codes[id]).toMatch(/^[A-Z]{2}$/);
          expect(g.s.codes[id]).not.toBe(before[id]);
        }
      }
      expect(new Set(Object.values(g.s.codes)).size).toBe(8);
    }
  });
});

describe('trading', () => {
  it('lets the Blesser bless once a round, and only the Blesser', () => {
    const g = cast();
    const { s } = g;
    rig(s, 'p2', 0, false);
    rig(s, 'p2', 1, false);
    expect(g.view('p2').you!.canBless).toBe(true);
    expect(g.view('p3').you!.canBless).toBe(false);

    swap(g, 'p2', 'p9', 0, 0, { a: 'bless' });
    expect(lastReceived(s, 'p9')).toMatchObject({ pure: true, readAsPure: true });
    expect(g.view('p2').you!.canBless).toBe(false);

    swap(g, 'p2', 'p8', 1, 0, { a: 'bless' }); // second bless in one round is ignored
    expect(lastReceived(s, 'p8')).toMatchObject({ pure: false, readAsPure: false });

    rig(s, 'p3', 0, false);
    swap(g, 'p3', 'p8', 0, 0, { a: 'bless' }); // a non-Blesser asking to bless changes nothing
    expect(lastReceived(s, 'p8').pure).toBe(false);
  });

  it('lets the Defiler curse once a round, only by choice, and only the Defiler', () => {
    const g = cast();
    const { s, act } = g;
    for (const i of [0, 1] as const) rig(s, 'p4', i, true);
    expect(g.view('p4').you!.canCurse).toBe(true);
    expect(g.view('p4').you!.canBless).toBe(false);
    expect(g.view('p2').you!.canCurse).toBe(false);

    swap(g, 'p4', 'p7', 0, 0); // no choice, no curse
    expect(lastReceived(s, 'p7')).toMatchObject({ pure: true, readAsPure: true });
    expect(g.view('p4').you!.canCurse).toBe(true);

    // A cancelled trade does not spend it.
    act('p4', { type: 'offerTrade', round: 1, toId: 'p8' });
    act('p8', { type: 'respondTrade', round: 1, offerId: s.pendingOffers[0].id, accept: true });
    const open = s.activeTrades[0];
    act('p4', { type: 'pickTradeRelic', round: 1, tradeId: open.id, relicIndex: 0, curse: true });
    act('p4', { type: 'cancelTrade', round: 1 });
    expect(g.view('p4').you!.canCurse).toBe(true);

    swap(g, 'p4', 'p9', 1, 0, { a: 'curse' });
    expect(lastReceived(s, 'p9')).toMatchObject({ pure: false, readAsPure: false, illusionistId: null });
    expect(s.stats.defiled.p4).toBe(1);
    expect(g.view('p4').you!.canCurse).toBe(false);

    rig(s, 'p4', 0, true);
    swap(g, 'p4', 'p3', 0, 0, { a: 'curse' }); // a second curse in one round is ignored
    expect(lastReceived(s, 'p3')).toMatchObject({ pure: true });

    rig(s, 'p7', 0, true);
    swap(g, 'p7', 'p8', 0, 0, { a: 'curse' }); // a non-Defiler asking to curse changes nothing
    expect(lastReceived(s, 'p8').pure).toBe(true);

    g.timer('promenade');
    finishRound(g);
    g.timer('audience');
    g.timer('veto');
    g.timer('veto-reveal');
    expect(g.view('p4').you!.canCurse).toBe(true); // a fresh round
  });

  it('curses a relic an Illusionist had marked, and the Illusionist hands over relics that read Pure', () => {
    const g = cast();
    const { s } = g;
    rig(s, 'p4', 0, false, true);
    s.hands.p4[0].illusionistId = 'p5';
    swap(g, 'p4', 'p7', 0, 0, { a: 'curse' });
    expect(lastReceived(s, 'p7')).toMatchObject({ pure: false, readAsPure: false, illusionistId: null });

    rig(s, 'p5', 0, false);
    swap(g, 'p5', 'p8', 0, 0);
    const fooled = lastReceived(s, 'p8');
    expect(fooled).toMatchObject({ pure: false, readAsPure: true, illusionistId: 'p5' });
  });

  it('tells the offerer about a decline or a partner who went elsewhere, and both traders about the result', () => {
    const g = cast();
    const { s, act } = g;
    act('p7', { type: 'offerTrade', round: 1, toId: 'p8' });
    act('p8', { type: 'respondTrade', round: 1, offerId: s.pendingOffers[0].id, accept: false });
    expect(g.view('p7').you!.notice?.text).toBe('P8 declined.');

    act('p7', { type: 'offerTrade', round: 1, toId: 'p8' });
    act('p9', { type: 'offerTrade', round: 1, toId: 'p8' });
    act('p3', { type: 'offerTrade', round: 1, toId: 'p4' });
    act('p4', { type: 'respondTrade', round: 1, offerId: s.pendingOffers.find((o) => o.fromId === 'p3')!.id, accept: true });
    act('p8', { type: 'respondTrade', round: 1, offerId: s.pendingOffers.find((o) => o.fromId === 'p7')!.id, accept: true });
    expect(g.view('p9').you!.notice?.text).toBe('P8 is trading with someone else.');

    const trade = s.activeTrades.find((t) => t.aId === 'p7')!;
    act('p7', { type: 'pickTradeRelic', round: 1, tradeId: trade.id, relicIndex: 0 });
    act('p8', { type: 'pickTradeRelic', round: 1, tradeId: trade.id, relicIndex: 1 });
    const mine = g.view('p7').you!.lastTrade!;
    const theirs = g.view('p8').you!.lastTrade!;
    expect(mine.partnerId).toBe('p8');
    expect(mine.got).toEqual(theirs.gave);
    expect(mine.gave).toEqual(theirs.got);
  });

  it('tells a trade partner when the trade is called off or the other side leaves', () => {
    const g = cast();
    const { s, act } = g;
    const open = (from: string, to: string) => {
      act(from, { type: 'offerTrade', round: 1, toId: to });
      act(to, { type: 'respondTrade', round: 1, offerId: s.pendingOffers.find((o) => o.fromId === from)!.id, accept: true });
    };
    open('p7', 'p8');
    act('p7', { type: 'cancelTrade', round: 1 });
    expect(s.activeTrades).toHaveLength(0);
    expect(g.view('p8').you!.notice?.text).toBe('P7 called off the trade.');

    open('p7', 'p8');
    game.onPlayerLeave!(s, g.ctx, 'p8');
    expect(g.view('p7').you!.notice?.text).toBe('P8 left the court.');

    act('p2', { type: 'offerTrade', round: 1, toId: 'p3' });
    game.onPlayerLeave!(s, g.ctx, 'p3');
    expect(g.view('p2').you!.notice?.text).toBe('P3 left the court.');
  });

  it('ignores stale rounds and refuses Ready below the trade minimum', () => {
    const g = cast();
    g.act('p7', { type: 'offerTrade', round: 9, toId: 'p8' });
    expect(g.s.pendingOffers).toHaveLength(0);
    swap(g, 'p7', 'p8');
    g.act('p7', { type: 'promenadeReady', round: 1 });
    expect(g.s.promenadeReady).toEqual([]);
  });
});

describe('the bell: end-of-Promenade information', () => {
  it('gives the Prince and the Pretender the same two-Pure and two-Cursed list, by how relics read', () => {
    const g = cast();
    const { s } = g;
    for (const p of ['p0', 'p1']) for (const q of ['p7', 'p8', 'p9']) swap(g, p, q);
    // Rig the hands the bell will read.
    for (const id of s.playerIds) {
      rig(s, id, 0, true);
      rig(s, id, 1, false);
    }
    rig(s, 'p7', 1, true); // p7: two Pure
    rig(s, 'p8', 0, false); // p8: two Cursed
    rig(s, 'p9', 1, false, true); // p9: Cursed that reads Pure -> two reading Pure
    rig(s, 'p9', 0, true);
    g.timer('promenade');

    const prince = s.roleClues.p0!;
    expect(prince).toEqual({ kind: 'list', twoPure: ['p7', 'p9'], twoCursed: ['p8'] });
    expect(s.roleClues.p1).toEqual(prince);
    expect(g.view('p0').you!.clue).toEqual(prince);
    expect(g.view('p7').you!.clue).toBeNull();
  });

  it('gates every bell power behind the trade minimum, and says so', () => {
    const g = cast();
    const { s } = g;
    for (const q of ['p7', 'p8', 'p9']) swap(g, 'p3', q); // Appraiser reaches 3
    swap(g, 'p0', 'p7');
    swap(g, 'p0', 'p8'); // Prince stops at 2
    swap(g, 'p5', 'p7'); // Illusionist: passive powers are not gated
    expect(g.view('p0').you!.powerLocked).toBe(true);
    expect(g.view('p3').you!.powerLocked).toBe(false);
    expect(g.view('p5').you!.powerLocked).toBe(false);
    g.timer('promenade');
    expect(s.roleClues.p0).toBeNull();
    expect(s.roleClues.p3).not.toBeNull();
    expect(g.view('p0').you!.clue).toBeNull();
  });

  it('shows the Appraiser how the last relic received reads', () => {
    const g = cast();
    const { s } = g;
    for (const q of ['p7', 'p8', 'p9']) swap(g, 'p3', q);
    const last = lastReceived(s, 'p3');
    last.pure = false;
    last.readAsPure = false;
    g.timer('promenade');
    expect(s.roleClues.p3).toEqual({ kind: 'appraiser', partnerId: 'p9', relic: { name: last.name, icon: last.icon }, readsPure: false });
    expect(s.knownReads.p3[last.uid]).toBe(false);
    expect(g.view('p3').you!.hand.some((r) => r.mark === 'cursed')).toBe(true);
  });

  it('checks one random Herald partner against their side, after the hand-over powers', () => {
    const expected: Record<string, boolean> = { p4: true, p7: false, p8: true };
    const seen = new Set<string>();
    for (let seed = 1; seed <= 12; seed++) {
      const g = cast(seed);
      const { s } = g;
      rig(s, 'p7', 0, false);
      rig(s, 'p7', 1, false); // a Loyalist handing over Cursed: not true to their side
      rig(s, 'p8', 0, true);
      rig(s, 'p8', 1, true); // a Loyalist handing over Pure: true
      rig(s, 'p4', 0, true);
      rig(s, 'p4', 1, true); // the Defiler hands over a Pure relic he curses: Cursed, true to a Usurper
      for (const q of ['p7', 'p4', 'p8']) swap(g, 'p6', q, 0, 0, q === 'p4' ? { b: 'curse' } : {});
      g.timer('promenade');
      const clue = s.roleClues.p6!;
      expect(clue.kind).toBe('herald');
      if (clue.kind !== 'herald') continue;
      seen.add(clue.partnerId);
      expect(clue.match).toBe(expected[clue.partnerId]);
    }
    expect(seen.size).toBeGreaterThan(1);
  });
});

describe('offering', () => {
  it('Inspect reads a relic, offers nothing, and a read can be fooled; marks follow what each side knows', () => {
    const g = cast();
    const { s } = g;
    for (const q of ['p7', 'p8', 'p9']) swap(g, 'p0', q); // everyone reaches the minimum below
    rig(s, 'p7', 0, false, true); // Cursed but reads Pure (Illusionist-made)
    s.hands.p7[0].illusionistId = 'p5';
    rig(s, 'p9', 0, false);
    g.timer('promenade');

    finishRound(g, {
      p7: { type: 'inspect', round: 1, relicIndex: 0 },
      p9: { type: 'inspect', round: 1, relicIndex: 0 }, // a Usurper may bluff
    });
    expect(s.phase).toBe('audience');
    expect(s.vaultHistory.some((e) => e.playerId === 'p7')).toBe(false);
    expect(s.vaultHistory.some((e) => e.playerId === 'p9')).toBe(false);
    const you7 = g.view('p7').you!;
    expect(you7.inspections).toEqual([{ round: 1, name: s.hands.p7[0].name, icon: s.hands.p7[0].icon, readsPure: true }]);
    expect(you7.hand[0].mark).toBe('pure'); // a known read, though the truth is Cursed
    expect(g.view('p9').you!.inspections[0].readsPure).toBe(false);
    expect(g.view('p9').you!.hand[0].mark).toBe('cursed'); // a Usurper sees the truth anyway
    expect(g.view('p8').you!.hand.every((r) => r.mark === null)).toBe(true);

    // The read is dropped as soon as the relic leaves the hand.
    const uid = s.hands.p7[0].uid;
    expect(s.knownReads.p7[uid]).toBe(true);
    for (const id of s.playerIds) g.act(id, { type: 'audienceReady', round: 1 });
    voteAll(g, 'skip');
    g.timer('veto-reveal');
    swap(g, 'p7', 'p8', 0, 0);
    expect(s.knownReads.p7[uid]).toBeUndefined();
  });

  it('counts the Prince Pure and the Pretender Cursed double, everyone else once, with a public tally of totals only', () => {
    const g = cast();
    const { s } = g;
    g.timer('promenade');
    for (const id of s.playerIds) {
      rig(s, id, 0, true);
      rig(s, id, 1, false);
    }
    s.pureTarget = s.cursedTarget = 999;
    rig(s, 'p9', 0, false); // the cast's second Pretender: Cursed counts 2
    finishRound(g, {
      p1: { type: 'deposit', round: 1, choice: 1 }, // Pretender offers Cursed: 2
      p4: { type: 'deposit', round: 1, choice: 1 }, // Defiler offers Cursed: 1
      p5: { type: 'deposit', round: 1, choice: 1 }, // Illusionist offers Cursed: 1
    });
    // The Prince offers Pure (2) and the five other Loyalists Pure (1 each); p9 offers Cursed (1).
    expect(s.vaultPure).toBe(2 + 5);
    expect(s.vaultCursed).toBe(2 + 1 + 1 + 2);
    expect(Object.keys(s.lastOffering!).sort()).toEqual(['cursedAdded', 'pureAdded', 'round', 'tradeCount']);
    expect(s.lastOffering).toMatchObject({ pureAdded: s.vaultPure, cursedAdded: s.vaultCursed });
    const v = g.view('p7') as unknown as Record<string, unknown>;
    expect('depositedCount' in (v.lastOffering as object)).toBe(false);
    expect('heldCount' in (v.lastOffering as object)).toBe(false);
  });

  it('does nothing for a player who chose nothing', () => {
    const g = cast();
    g.timer('promenade');
    for (const id of g.s.playerIds) if (id !== 'p7') g.act(id, { type: 'deposit', round: 1, choice: 0 });
    g.timer('offering');
    expect(g.s.vaultHistory.some((e) => e.playerId === 'p7')).toBe(false);
    expect(g.s.phase).toBe('audience');
  });
});

describe('Royal Veto', () => {
  /** Puts a past offering of each kind in the Vault, then opens the Veto. */
  function vaultWith(g: Game) {
    const { s } = g;
    const add = (playerId: string, pure: boolean, points: number) => {
      s.vaultHistory.push({ round: 1, playerId, uid: 900 + s.vaultHistory.length, name: 'x', icon: 'gem', pure, points, destroyedRound: null });
      if (pure) s.vaultPure += points;
      else s.vaultCursed += points;
    };
    add('p1', false, 2); // Pretender's doubled Cursed
    add('p1', true, 1);
    add('p7', true, 1);
    add('p7', false, 1);
    add('p0', true, 2);
    s.phase = 'veto';
  }

  it('burns a Usurper Cursed offerings (doubles too), keeps their Pure, and reveals the team', () => {
    const g = cast();
    vaultWith(g);
    const before = { pure: g.s.vaultPure, cursed: g.s.vaultCursed };
    voteAll(g, 'p1');
    expect(g.s.lastVeto).toMatchObject({ targetId: 'p1', targetTeam: 'usurpers', destroyedCursed: 2, destroyedPure: 0, princeCaught: false });
    expect(g.s.vaultCursed).toBe(before.cursed - 2);
    expect(g.s.vaultPure).toBe(before.pure);
    expect(Object.keys(g.view('p3').lastVeto!.votes)).toHaveLength(10);
  });

  it('burns a Loyalist Pure offerings and keeps their Cursed, then shields them next round', () => {
    const g = cast();
    vaultWith(g);
    const before = { pure: g.s.vaultPure, cursed: g.s.vaultCursed };
    voteAll(g, 'p7');
    expect(g.s.lastVeto).toMatchObject({ targetId: 'p7', targetTeam: 'loyalists', destroyedPure: 1, destroyedCursed: 0 });
    expect(g.s.vaultPure).toBe(before.pure - 1);
    expect(g.s.vaultCursed).toBe(before.cursed);

    g.timer('veto-reveal');
    g.s.phase = 'veto';
    g.act('p0', { type: 'vetoVote', round: g.s.round, target: 'p7' });
    expect(g.s.vetoVotes.p0).toBeUndefined(); // immune
  });

  it('a Vetoed Prince hands the Usurpers the win', () => {
    const g = cast();
    vaultWith(g);
    voteAll(g, 'p0');
    expect(g.s.lastVeto).toMatchObject({ targetId: 'p0', princeCaught: true });
    g.timer('veto-reveal');
    expect(g.s).toMatchObject({ phase: 'verdict', winner: 'usurpers', winReason: 'prince-vetoed' });
    g.timer('verdict');
    const result = game.result(g.s)!;
    expect(result.scores.p1).toBe(10);
    expect(result.scores.p7).toBe(0);
  });

  it('refuses to target a player who has gone, and ignores their votes against others', () => {
    const g = cast();
    vaultWith(g);
    game.onPlayerLeave!(g.s, g.ctx, 'p7');
    g.act('p0', { type: 'vetoVote', round: g.s.round, target: 'p7' });
    expect(g.s.vetoVotes.p0).toBeUndefined();
    g.act('p0', { type: 'vetoVote', round: g.s.round, target: 'skip' });
    expect(g.s.vetoVotes.p0).toBe('skip');
  });
});

describe('Illusionist feedback', () => {
  it('reports a fooled Prince list and a fooled Appraiser from the Audience on, never naming the Prince', () => {
    const g = cast();
    const { s } = g;
    for (const q of ['p7', 'p8', 'p9']) swap(g, 'p0', q);
    for (const q of ['p7', 'p8', 'p6']) swap(g, 'p3', q);
    rig(s, 'p5', 0, false);
    swap(g, 'p5', 'p8', 0, 0); // p8 now holds the Illusionist's Cursed relic, reading Pure
    rig(s, 'p5', 0, false); // (the first swap brought p8's relic into that hand)
    swap(g, 'p5', 'p3', 0, 0); // and the Appraiser's last relic is another of them
    const p8Relic = lastReceived(s, 'p8');
    const p3Relic = lastReceived(s, 'p3');
    expect(p8Relic.illusionistId).toBe('p5');
    expect(p3Relic.illusionistId).toBe('p5');
    // The Prince's own hand reads two Pure too, one of them fooled: his own hand is never reported.
    rig(s, 'p0', 0, true);
    rig(s, 'p0', 1, false, true);
    s.hands.p0[1].illusionistId = 'p5';
    // p8 reads two Pure because of the fooled relic.
    const other = s.hands.p8.find((r) => r.uid !== p8Relic.uid)!;
    other.pure = true;
    other.readAsPure = true;
    g.timer('promenade');

    expect(g.view('p5').you!.fooled).toEqual([]); // not before the Audience
    finishRound(g);
    const fooled = g.view('p5').you!.fooled;
    expect(fooled.map((f) => f.holderId).sort()).toEqual(['p3', 'p8']);
    expect(fooled.every((f) => f.round === 1 && Object.keys(f).sort().join() === 'holderId,icon,name,round')).toBe(true);
    expect(JSON.stringify(fooled)).not.toContain('"p0"');
    expect(g.view('p3').you!.fooled).toEqual([]);
    expect(g.view('p0').you!.fooled).toEqual([]);
  });
});

describe('relic names', () => {
  it('never put the same name in two hands, in a 25-player bot game, at every step', () => {
    const { records } = recordViews<CourtState>(game, { players: 25, seed: 4, screen: false });
    expect(records.length).toBeGreaterThan(50);
    for (const r of records) {
      const names = r.state.playerIds.flatMap((id) => r.state.hands[id].map((h) => h.name));
      expect(new Set(names).size).toBe(names.length);
    }
  }, 60_000);
});

describe('secrets', () => {
  const ROLE_WORDS = ['pretender', 'blesser', 'defiler', 'illusionist', 'appraiser', 'herald'];

  it('keeps roles, teams, reads, clues and codes private until the verdict', () => {
    const { records } = recordViews<CourtState>(game, { players: 10, seed: 7, screen: true });
    const pre = records.filter((r) => r.state.phase !== 'verdict' && r.state.phase !== 'done');
    const post = records.filter((r) => r.state.phase === 'verdict' || r.state.phase === 'done');
    expect(pre.length).toBeGreaterThan(20);

    for (const r of pre) {
      const v = r.view as CourtView;
      expect(v.revealedRoles).toBeNull();
      expect(v.revealedTeams).toBeNull();
      expect(v.story).toBeNull();
      if (r.viewer.kind === 'screen') {
        expect(v.you).toBeNull();
        continue;
      }
      const me = r.viewer.id;
      const you = v.you!;
      const role = r.state.roles[me];
      expect(you.role).toBe(role);
      expect(you.team).toBe(r.state.teams[me]);
      if (you.clue?.kind === 'list') expect(['prince', 'pretender']).toContain(role);
      if (you.clue?.kind === 'appraiser') expect(role).toBe('appraiser');
      if (you.clue?.kind === 'herald') expect(role).toBe('herald');
      if (you.fooled.length) expect(role).toBe('illusionist');
      if (you.canBless) expect(role).toBe('blesser');
      you.hand.forEach((relic, i) => {
        const real = r.state.hands[me][i];
        if (r.state.teams[me] === 'usurpers') expect(relic.mark).toBe(real.pure ? 'pure' : 'cursed');
        else if (relic.mark !== null) expect(r.state.knownReads[me][real.uid]).toBe(relic.mark === 'pure');
        expect('pure' in relic).toBe(false);
        expect('readAsPure' in relic).toBe(false);
      });
    }

    expect(findLeaks(pre.filter((r) => r.viewer.kind === 'screen'), () => ({ text: ROLE_WORDS }))).toEqual([]);
    // Nobody ever sees another player's trade code.
    expect(
      findLeaks(records, (r) => ({
        exact: r.state.playerIds.filter((id) => r.viewer.kind === 'screen' || id !== r.viewer.id).map((id) => r.state.codes[id]),
      })),
    ).toEqual([]);

    const verdict = post.filter((r) => r.viewer.kind === 'screen').map((r) => r.view as CourtView);
    expect(verdict.length).toBeGreaterThan(0);
    for (const v of verdict) {
      expect(v.revealedRoles).not.toBeNull();
      expect(v.revealedTeams).not.toBeNull();
      expect(v.story!.length).toBeLessThanOrEqual(4);
      for (const item of v.story!) expect(item.n).toBeGreaterThan(0);
    }
  });

  it('sends the Herald clue and the Prince list only to their owners', () => {
    const g = cast();
    for (const q of ['p7', 'p8', 'p9']) {
      swap(g, 'p6', q);
      swap(g, 'p0', q);
    }
    g.timer('promenade');
    for (const id of g.s.playerIds) {
      const clue = g.view(id).you!.clue;
      if (id === 'p0') expect(clue?.kind).toBe('list');
      else if (id === 'p6') expect(clue?.kind).toBe('herald');
      else expect(clue).toBeNull();
    }
    const screen = JSON.stringify(game.view(g.s, { kind: 'screen' }));
    expect(screen).not.toContain('twoPure');
    expect(screen).not.toContain('"match"');
  });
});

describe('settings', () => {
  it('lets the host pick 4 to 8 rounds, default 6', () => {
    const f = game.settingsFields!.find((x) => x.key === 'maxRounds')!;
    expect([f.min, f.max, f.step]).toEqual([4, 8, 1]);
    expect(game.defaultSettings.maxRounds).toBe(6);
  });
});
