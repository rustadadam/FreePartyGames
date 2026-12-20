// Put It Back: how the objects grow by round, that no secret reaches a view early, ring and dead-on
// scoring, drafts on timeout, stale rounds, leavers, the layout and the settings.
import { describe, expect, it } from 'vitest';
import type { GameCtx } from '../src/core/game';
import { Rng } from '../src/core/rng';
import { createHarness, recordViews, type RoomHarness, type TestClient } from '../src/core/testkit';
import { BACKGROUNDS } from '../src/games/put-it-back/content';
import putItBack, { lookalikePairs, objectCount, type PIBState, type PIBView } from '../src/games/put-it-back/logic';
import { INTRO_MS,
  BOARD_H,
  BOARD_W,
  MAGNIFIER,
  MAX_OBJECTS,
  MIN_LOOK_SECONDS,
  OBJECT_R,
  PLACE_MS,
  REVEAL_LEAD_MS,
  RINGS,
  revealStepMs,
  scoreMarker,
} from '../src/games/put-it-back/rules';

/** A ctx whose clock the test moves; `fire` runs the one phase timer. */
function setup(players: number, settings: Partial<typeof putItBack.defaultSettings> = {}, seed = 1) {
  let now = 1_000_000;
  const ctx: GameCtx = {
    rng: new Rng(seed),
    now: () => now,
    setTimer: () => undefined,
    clearTimer: () => undefined,
    timerAt: () => null,
    putAsset: () => 'a1',
    getAsset: () => null,
    broadcastEphemeral: () => undefined,
    log: () => undefined,
  };
  const infos = Array.from({ length: players }, (_, i) => ({ id: `p${i + 1}`, name: `P${i + 1}`, color: '#ff4d4d', isBot: false }));
  const s = putItBack.setup(ctx, infos, { ...putItBack.defaultSettings, ...settings });
  const fire = () => {
    now = s.deadline;
    putItBack.onTimer!(s, ctx, 'phase');
  };
  const act = (id: string, a: unknown) => putItBack.onAction(s, ctx, id, putItBack.actionSchema.parse(a));
  const view = (id?: string) => putItBack.view(s, id ? { kind: 'player', id } : { kind: 'screen' }) as PIBView;
  return { s, ctx, fire, act, view };
}

const truth = (s: PIBState, id: string) => s.objects[s.target[id]];

describe('put-it-back: objects', () => {
  it('counts grow by three a round, from min(players, 6) in round 1 up to 36', () => {
    expect([1, 2, 3, 8].map((r) => objectCount(2, r))).toEqual([2, 5, 8, 23]);
    expect([1, 2].map((r) => objectCount(4, r))).toEqual([4, 7]);
    expect([1, 2].map((r) => objectCount(8, r))).toEqual([6, 9]);
    expect([1, 8].map((r) => objectCount(30, r))).toEqual([6, 27]);
    expect(objectCount(30, 12)).toBe(MAX_OBJECTS);
    const { s, fire } = setup(2, { rounds: 4 });
    const counts: number[] = [];
    while (s.phase !== 'done') {
      if (s.phase === 'look') counts.push(s.objects.length);
      fire();
    }
    expect(counts).toEqual([2, 5, 8, 11]);
  });

  it('deals distinct objects, shares evenly when >6 in round 1, and expands unique targets later', () => {
    for (const players of [2, 8, 30]) {
      const { s, fire } = setup(players, { rounds: 8 }, players);
      while (s.phase !== 'done') {
        if (s.phase === 'look') {
          const looks = s.objects.map((o) => `${o.icon}/${o.color}`);
          expect(new Set(looks).size).toBe(looks.length); // every object is told apart by colour and name
          const wanted = new Set(Object.values(s.target));
          expect(wanted.size).toBe(Math.min(players, 16, 6 + (s.round - 1)));
          if (s.round === 1 && players > 6) expect(s.objects.length).toBe(6);
          const load = [...wanted].map((i) => Object.values(s.target).filter((t) => t === i).length);
          expect(Math.max(...load) - Math.min(...load)).toBeLessThanOrEqual(1);
        }
        fire();
      }
    }
  });

  it('lets no look-alike pair or single icon say who is wanted', () => {
    expect([1, 2, 3].map((r) => lookalikePairs(8, r).wanted)).toEqual([0, 0, 1]);
    for (const players of [2, 3, 8, 16, 17, 30]) {
      const { s, fire } = setup(players, { rounds: 8 }, players);
      while (s.phase !== 'done') {
        if (s.phase === 'look') {
          const wanted = new Set(Object.values(s.target));
          const groups = new Map<string, number[]>();
          s.objects.forEach((o, i) => groups.set(o.icon, [...(groups.get(o.icon) ?? []), i]));
          const count = (size: number, held: boolean) => [...groups.values()].filter((g) => g.length === size && g.some((i) => wanted.has(i)) === held).length;
          expect(Math.max(...[...groups.values()].map((g) => g.length))).toBeLessThanOrEqual(2);
          expect({ wanted: count(2, true), unwanted: count(2, false) }).toEqual(lookalikePairs(players, s.round));
          if (s.round >= 3) {
            expect(count(2, true)).toBeGreaterThan(0);
            expect(count(2, false)).toBeGreaterThanOrEqual(count(2, true));
            expect(count(1, true)).toBeGreaterThan(0);
            expect(count(1, false)).toBeGreaterThan(0);
          }
        }
        fire();
      }
    }
  });

  it('never lets two objects overlap, and keeps them on the board and clear of the magnifier', () => {
    for (let seed = 1; seed <= 40; seed++) {
      // Play to the last round of an 8-round game (27 objects).
      const big = setup(30, { rounds: 8 }, seed);
      while (big.s.round < 8 || big.s.phase !== 'look') big.fire();
      expect(big.s.objects).toHaveLength(objectCount(30, 8));
      for (const [i, a] of big.s.objects.entries()) {
        expect(a.x).toBeGreaterThanOrEqual(OBJECT_R);
        expect(a.x).toBeLessThanOrEqual(BOARD_W - OBJECT_R);
        expect(a.y).toBeGreaterThanOrEqual(OBJECT_R);
        expect(a.y).toBeLessThanOrEqual(BOARD_H - OBJECT_R);
        expect(a.x > BOARD_W - MAGNIFIER.w && a.y > BOARD_H - MAGNIFIER.h).toBe(false);
        for (const b of big.s.objects.slice(i + 1)) expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThanOrEqual(2 * OBJECT_R);
      }
    }
  });
});

describe('put-it-back: secrets', () => {
  it('shows nobody their object while looking, no positions while placing, and no marker but your own before the reveal', () => {
    for (const players of [2, 6, 20]) {
      const { records } = recordViews<PIBState>(putItBack, { players, seed: players, screen: true });
      const seen = new Set<string>();
      for (const r of records) {
        const v = r.view as PIBView;
        const me = r.viewer.kind === 'player' ? r.viewer.id : null;
        seen.add(v.phase);
        if (v.phase === 'look') {
          expect(v.you?.object ?? null).toBeNull();
          expect(v.objects.every((o) => !('unwanted' in o))).toBe(true);
          expect(r.json).not.toContain('"target"');
          expect(v.objects.length).toBe(r.state.objects.length);
        }
        if (v.phase === 'place') {
          // The only coordinates anywhere in the view are the viewer's own marker.
          const own = me ? r.state.markers[me] : undefined;
          expect(v.you?.marker ?? null).toEqual(own ?? null);
          expect(r.json.match(/"x":/g)?.length ?? 0).toBe(own ? 1 : 0);
          expect(v.objects).toEqual([]);
          expect(v.landings).toEqual([]);
          expect(v.you?.earned ?? []).toEqual([]);
          if (me) expect(v.you!.object).toEqual({ icon: truth(r.state, me).icon, color: truth(r.state, me).color });
        }
      }
      expect([...seen]).toEqual(expect.arrayContaining(['look', 'place', 'reveal']));
    }
  });

  it('keeps a draft out of every view but its author\'s', () => {
    const { s, fire, act, view } = setup(3);
    fire();
    act('p1', { type: 'draft', round: 1, x: 321, y: 123, ring: 'small' });
    expect(view('p1').you!.marker).toEqual({ x: 321, y: 123, ring: 'small' });
    expect(view('p1').you!.locked).toBe(false);
    for (const other of [view('p2'), view('p3'), view()]) expect(JSON.stringify(other)).not.toContain('321');
    expect(s.phase).toBe('place');
    expect(view().locked).toEqual([]);
  });
});

describe('put-it-back: scoring', () => {
  it('pays 5, 3 or 1 inside the ring, 2 more dead on, nothing outside, double in the last round', () => {
    const at = { x: 500, y: 300 };
    const pts = (dx: number, ring: 'small' | 'medium' | 'wide', mult = 1) => scoreMarker({ x: at.x + dx, y: at.y, ring }, at, mult).pts;
    expect([pts(RINGS.small.radius, 'small'), pts(RINGS.medium.radius, 'medium'), pts(RINGS.wide.radius, 'wide')]).toEqual([5, 3, 1]);
    expect([pts(RINGS.small.radius + 1, 'small'), pts(RINGS.medium.radius + 1, 'medium'), pts(RINGS.wide.radius + 1, 'wide')]).toEqual([0, 0, 0]);
    expect([pts(40, 'small'), pts(40, 'wide'), pts(41, 'wide')]).toEqual([7, 3, 1]);
    expect([pts(0, 'small', 2), pts(100, 'medium', 2), pts(300, 'wide', 2)]).toEqual([14, 6, 0]);
  });

  it('lands markers worst first and doubles the last round', () => {
    const { s, fire, act, view } = setup(3, { rounds: 2 });
    for (const [round, mult] of [
      [1, 1],
      [2, 2],
    ] as const) {
      fire(); // to place
      const off = (id: string, d: number) => {
        const t = truth(s, id);
        return { type: 'place', round, x: t.x > 500 ? t.x - d : t.x + d, y: t.y, ring: 'medium' };
      };
      const before = { ...s.scores };
      act('p1', off('p1', 0));
      act('p2', off('p2', 100));
      act('p3', off('p3', 400));
      expect(s.phase).toBe('reveal'); // everyone placed: no waiting for the clock
      expect(view().landings.map((l) => l.id)).toEqual(['p3', 'p2', 'p1']);
      expect(view().landings.map((l) => l.pts)).toEqual([0, 3 * mult, 5 * mult]);
      expect(s.scores.p1 - before.p1).toBe(5 * mult);
      expect(view('p1').you!.earned.reduce((n, e) => n + e.pts, 0)).toBe(5 * mult);
      expect(view('p3').you!.earned).toEqual([]); // a miss gets no "+0" line
      fire(); // end of reveal
    }
    expect(s.phase).toBe('done');
    expect(putItBack.result(s)!.scores).toEqual({ p1: 15, p2: 9, p3: 0 });
  });

  it('counts a drafted marker with the wide ring when time runs out, and nothing for no marker', () => {
    const { s, fire, act, view } = setup(3);
    fire();
    const t = truth(s, 'p1');
    act('p1', { type: 'draft', round: 1, x: t.x, y: t.y, ring: 'small' });
    fire();
    expect(s.phase).toBe('reveal');
    expect(s.landings).toEqual([{ id: 'p1', x: t.x, y: t.y, ring: 'wide', t: s.target.p1, pts: 3, dead: true }]);
    expect(s.scores).toEqual({ p1: 3, p2: 0, p3: 0 });
    expect(view('p2').you!.earned).toEqual([{ pts: 0, why: expect.stringContaining('never set down') }]);
  });

  it('ignores an action from another round, and a second marker', () => {
    const { s, fire, act } = setup(3);
    act('p1', { type: 'place', round: 1, x: 1, y: 1, ring: 'wide' }); // still looking
    expect(s.markers).toEqual({});
    fire();
    act('p1', { type: 'place', round: 2, x: 1, y: 1, ring: 'wide' });
    act('p1', { type: 'draft', round: 2, x: 1, y: 1, ring: 'wide' });
    expect([s.markers, s.drafts]).toEqual([{}, {}]);
    act('p1', { type: 'place', round: 1, x: 10, y: 10, ring: 'wide' });
    act('p1', { type: 'place', round: 1, x: 500, y: 500, ring: 'small' });
    expect(s.markers.p1).toEqual({ x: 10, y: 10, ring: 'wide' });
    expect(putItBack.actionSchema.safeParse({ type: 'place', round: 1, x: BOARD_W + 1, y: 0, ring: 'wide' }).success).toBe(false);
  });

  it('gives a brisk reveal to two players and a bearable one to thirty, ending after the last marker', () => {
    expect(revealStepMs(2)).toBeGreaterThan(revealStepMs(30));
    expect(2 * revealStepMs(2)).toBeLessThanOrEqual(4000);
    expect(10 * revealStepMs(10)).toBeLessThanOrEqual(14_000);
    expect(revealStepMs(30)).toBeGreaterThanOrEqual(700); // long enough to find your own
    for (const players of [2, 30]) {
      const { s, ctx, fire, view } = setup(players);
      fire();
      for (const id of s.playerIds) putItBack.onAction(s, ctx, id, { type: 'place', round: 1, x: 500, y: 375, ring: 'wide' });
      const v = view();
      expect(v.revealAt).toBe(ctx.now() + REVEAL_LEAD_MS);
      expect(v.stepMs).toBe(revealStepMs(players));
      expect(v.deadline!).toBeGreaterThan(v.revealAt + (v.landings.length - 1) * v.stepMs + 2000);
    }
  });
});

describe('put-it-back: the room', () => {
  function room(players: number): { h: RoomHarness; screen: TestClient; clients: TestClient[] } {
    const h = createHarness({ seed: 3 });
    const screen = h.join('TV', { role: 'screen' });
    const clients = Array.from({ length: players }, (_, i) => h.join(`P${i + 1}`));
    h.send(screen, { type: 'host', cmd: { type: 'selectGame', gameId: 'put-it-back' } });
    return { h, screen, clients };
  }
  const state = (h: RoomHarness) => h.room.snapshot().game!.state as PIBState;

  it('does not stall on a leaver, right after setup or mid-place, and lets them back in', () => {
    const { h, screen, clients } = room(3);
    h.send(screen, { type: 'host', cmd: { type: 'start' } });
    const [a, b, c] = clients;
    const token = c.welcome()!.token;
    h.send(c, { type: 'leave' }); // straight after setup
    h.step(); // to place
    expect(state(h).phase).toBe('place');
    h.send(a, { type: 'action', payload: { type: 'place', round: 1, x: 100, y: 100, ring: 'wide' } });
    const back = h.join('P3', { token });
    expect((back.view() as PIBView).you!.object).not.toBeNull();
    h.send(b, { type: 'action', payload: { type: 'place', round: 1, x: 100, y: 100, ring: 'wide' } });
    expect(state(h).phase).toBe('place'); // they are back, so they are waited for
    h.send(back, { type: 'leave' });
    expect(state(h).phase).toBe('reveal');
  });

  it('ends placing on its own clock', () => {
    const { h, screen } = room(2);
    h.send(screen, { type: 'host', cmd: { type: 'start' } });
    h.step();
    const at = h.clock.t;
    h.step();
    expect(state(h).phase).toBe('reveal');
    expect(h.clock.t - at).toBe(PLACE_MS);
  });

  it('sends the chosen picture, rounds and looking time to every view', () => {
    for (const [index, background] of BACKGROUNDS.entries()) {
      const { h, screen, clients } = room(2);
      h.send(screen, { type: 'host', cmd: { type: 'setSetting', key: 'background', value: index } });
      h.send(screen, { type: 'host', cmd: { type: 'setSetting', key: 'rounds', value: 2 } });
      h.send(screen, { type: 'host', cmd: { type: 'setSetting', key: 'lookSeconds', value: MIN_LOOK_SECONDS } });
      h.send(screen, { type: 'host', cmd: { type: 'start' } });
      for (const c of [screen, ...clients]) {
        const v = c.view() as PIBView;
        // The first look opens with the host's welcome; the looking time follows it.
        expect([v.background, v.rounds, v.total - v.introMs, v.introMs]).toEqual([background.id, 2, MIN_LOOK_SECONDS * 1000, INTRO_MS]);
      }
    }
  });
});
