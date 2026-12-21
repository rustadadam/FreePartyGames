import { describe, expect, it } from 'vitest';
import secondWitness, { type SWState, type SWView } from '../src/games/second-witness/logic';
import { PROMPTS, PROMPT_SETS } from '../src/games/second-witness/content';
import { addBond, autoGroup, normalize, sameAnswer, twinRanking } from '../src/games/second-witness/match';
import { GROUP_MS, MATCH_POINTS, REVEAL_HOLD_MS, MAX_ANSWER_LEN, PROMPT_SET_LABELS, ROUNDS, TWINS_MS, TWINS_NEW_MS, TWIN_BONUS, WRITE_MS, revealStepMs } from '../src/games/second-witness/rules';
import { createHarness, findLeaks, recordViews, simulateGame, type RoomHarness, type TestClient } from '../src/core/testkit';

describe('second-witness normalization', () => {
  it('folds case, spacing, punctuation, diacritics, "&", leading articles and plurals', () => {
    const same = [
      ['Temple', 'temples', ' The  Temple! '],
      ['Doctrine & Covenants', 'doctrine and covenants', 'Doctrine and Covenant'],
      ['José', 'jose'],
      ['Ice-cream', 'ice cream', 'Ice  Cream.'],
      ['Cookie', 'cookies'],
      ['Family', 'families'],
      ['Joseph Smith’s', 'Joseph Smiths', "joseph smith's"],
      ['A Liahona', 'liahonas'],
      ['Potato', 'potatoes'],
    ];
    for (const group of same) expect(new Set(group.map(normalize)).size, group.join(' | ')).toBe(1);
  });

  it('keeps different answers apart', () => {
    expect(normalize('Jesus')).not.toBe(normalize('Jesse'));
    expect(normalize('Moses')).toBe(normalize('Mose'));
    expect(normalize('1 Nephi')).not.toBe(normalize('2 Nephi'));
    expect(normalize('The')).toBe('the');
    expect(normalize('!!!')).toBe('');
  });
});

describe('second-witness content pack', () => {
  it('defines General (default), Utah, Fantasy, Brandon Sanderson, and Christmas sets', () => {
    expect(PROMPT_SETS.map((s) => [s.id, s.label])).toEqual([
      ['general', 'General'],
      ['utah', 'Utah'],
      ['fantasy', 'Fantasy'],
      ['sanderson', 'Brandon Sanderson'],
      ['christmas', 'Christmas'],
    ]);
    expect(PROMPT_SETS.map((s) => s.label)).toEqual([...PROMPT_SET_LABELS]);
    expect(secondWitness.defaultSettings.set).toBe(0);
    expect(secondWitness.settingsFields!.find((f) => f.key === 'set')).toMatchObject({
      min: 0,
      max: PROMPT_SETS.length - 1,
      step: 1,
      options: [...PROMPT_SET_LABELS],
    });
    expect(new Set(PROMPTS.map((p) => p.id)).size).toBe(PROMPTS.length);
  });

  for (const set of PROMPT_SETS) {
    it(`${set.label} set has no duplicate prompts, enough prompts, and valid bot samples`, () => {
      const keys = set.prompts.map((p) => normalize(p.text));
      const dupes = keys.filter((k, i) => keys.indexOf(k) !== i);
      expect(dupes, set.id).toEqual([]);
      expect(new Set(set.prompts.map((p) => p.id)).size, set.id).toBe(set.prompts.length);

      expect(set.prompts.length, set.id).toBeGreaterThanOrEqual(120);
      const withSamples = set.prompts.filter((p) => p.samples.length > 0);
      expect(withSamples.length, set.id).toBeGreaterThanOrEqual(40);
      for (const p of set.prompts) {
        expect(p.text.trim(), p.id).not.toBe('');
        if (p.samples.length) {
          expect(p.samples.length, p.id).toBeGreaterThanOrEqual(3);
          expect(p.samples.length, p.id).toBeLessThanOrEqual(6);
          expect(new Set(p.samples.map(normalize)).size, p.id).toBe(p.samples.length);
          for (const t of p.samples) expect(t.length <= MAX_ANSWER_LEN && normalize(t) !== '', `${p.id}: ${t}`).toBe(true);
        }
      }
      expect(set.genericAnswers.length, set.id).toBeGreaterThanOrEqual(6);
      for (const t of set.genericAnswers) expect(t.length <= MAX_ANSWER_LEN && normalize(t) !== '', `${set.id}: ${t}`).toBe(true);
    });
  }
});

describe('second-witness matching helpers', () => {
  it('treats typos, spacing and plurals as the same answer, but never different numbers', () => {
    expect(sameAnswer('Brandon Sandersen', 'Brandon Sanderson')).toBe(true);
    expect(sameAnswer('ice cream', 'icecream')).toBe(true);
    expect(sameAnswer('Temples', 'the temple')).toBe(true);
    expect(sameAnswer('cat', 'car')).toBe(false); // too short to forgive a slip
    expect(sameAnswer('pie', 'apple pie')).toBe(false); // a near-miss is for the guests to move
    expect(sameAnswer('Area 51', 'Area 52')).toBe(false);
  });

  it('groups each answer with the first earlier one it matches', () => {
    expect(autoGroup(['Pie', 'cake', 'pies', 'Cake!', 'tart'])).toEqual([0, 1, 0, 1, 2]);
  });

  it('builds a whole point of bond for a pair alone on an answer, less for a crowd', () => {
    const seats = ['a', 'b', 'c', 'd'];
    const bonds: Record<string, number> = {};
    const only: Record<string, number> = {};
    addBond(bonds, only, ['a', 'b'], seats);
    addBond(bonds, only, ['b', 'a', 'c'], seats);
    expect(bonds).toEqual({ 'a|b': 1.5, 'a|c': 0.5, 'b|c': 0.5 });
    expect(only).toEqual({ 'a|b': 1 });
    addBond(bonds, only, ['d'], seats); // nobody to bond with
    expect(Object.keys(bonds)).toHaveLength(3);
  });

  it('ranks pairs strongest first, each guest in one pair, ties broken by answers shared alone', () => {
    const seats = ['a', 'b', 'c', 'd', 'e'];
    const board = twinRanking({ 'a|b': 3, 'a|c': 2.5, 'c|d': 2, 'd|e': 2, 'b|e': 1 }, { 'd|e': 2, 'c|d': 1 }, seats, 5);
    expect(board.map((t) => `${t.a}${t.b}`)).toEqual(['ab', 'de']); // a is taken, so a|c can't rank; d|e beats c|d on the tie
    expect(twinRanking({}, {}, seats, 5)).toEqual([]);
  });

  it('keeps a pair on the board until a rival is clearly stronger, so the board does not reshuffle', () => {
    const seats = ['a', 'b', 'c', 'd'];
    const prev = [{ a: 'a', b: 'b', bond: 2, only: 2 }, { a: 'c', b: 'd', bond: 1, only: 1 }];
    // a|c edges past both held pairs by a little: they stay together.
    const close = twinRanking({ 'a|b': 2, 'c|d': 1.5, 'a|c': 2.25 }, {}, seats, 5, prev);
    expect(close.map((t) => `${t.a}${t.b}`)).toEqual(['ab', 'cd']);
    // A clear lead breaks a pair up.
    const clear = twinRanking({ 'a|b': 2, 'c|d': 1.5, 'a|c': 3 }, {}, seats, 5, prev);
    expect(clear.map((t) => `${t.a}${t.b}`)).toEqual(['ac']);
  });
});

// ---- scenario helpers: real room, humans only, no bots ----

interface Env {
  h: RoomHarness;
  ids: string[];
  screen: TestClient;
  clients: TestClient[];
  st: () => SWState;
}

/** Most scenarios play a one-round game; the rounds tests pass `rounds`. */
function setup(n: number, seed = 1, rounds = 1): Env {
  const h = createHarness({ seed });
  const screen = h.join('Screen', { role: 'screen' });
  const clients = Array.from({ length: n }, (_, i) => h.join(`P${i + 1}`));
  expect(h.room.runHostCommand({ type: 'selectGame', gameId: 'second-witness' })).toBeNull();
  expect(h.room.runHostCommand({ type: 'setSetting', key: 'rounds', value: rounds })).toBeNull();
  expect(h.room.runHostCommand({ type: 'start' })).toBeNull();
  return { h, ids: clients.map((c) => c.id), screen, clients, st: () => h.room.snapshot().game!.state as SWState };
}

/** Stamps the current round, as a phone would; an action that carries its own `round` keeps it. */
const act = (e: Env, i: number, action: object) => e.h.room.runAction(e.ids[i], { round: e.st().round, ...action });
const submit = (e: Env, i: number, ...answers: string[]) => act(e, i, { type: 'submit', answers });
const join = (e: Env, i: number, answer: number, group: number | null) => act(e, i, { type: 'join', answer, group });
const done = (e: Env, i: number, on = true) => act(e, i, { type: 'done', on });
const viewOf = (e: Env, i: number) => secondWitness.view(e.st(), { kind: 'player', id: e.ids[i] }) as SWView;
const screenView = (e: Env) => secondWitness.view(e.st(), { kind: 'screen' }) as SWView;
const result = (e: Env) => secondWitness.result(e.st());
const groupOf = (e: Env, i: number, a = 0) => e.st().groupOf[`${e.ids[i]}#${a}`];
const pair = (e: Env, i: number, j: number) => `${e.ids[i]}|${e.ids[j]}`;

/** Everyone submits (index -> answers), which moves the game on to grouping. */
function toGroup(e: Env, answers: string[][]): void {
  expect(e.st().phase).toBe('write');
  answers.forEach((a, i) => submit(e, i, ...a));
  expect(e.st().phase).toBe('group');
}

/** Everyone checks off Done, then the reveal turns every step over: the mind-twins board is up. */
function toTwins(e: Env): void {
  e.ids.forEach((_, i) => done(e, i));
  expect(e.st().phase).toBe('reveal');
  while (e.st().phase === 'reveal') e.h.step();
  expect(e.st().phase).toBe('twins');
}

/** Plays a whole round from writing to the next round (or the end). */
function playRound(e: Env, answers: string[][]): void {
  toGroup(e, answers);
  toTwins(e);
  e.h.step();
}

describe('second-witness grouping', () => {
  it('groups the obvious matches itself and shows the answers, never who wrote them', () => {
    const e = setup(4);
    toGroup(e, [['Pie', 'cake'], ['pies'], ['apple pie'], ['tart', 'Cake!']]);
    expect(groupOf(e, 0)).toBe(groupOf(e, 1));
    expect(groupOf(e, 0, 1)).toBe(groupOf(e, 3, 1));
    const sv = screenView(e);
    expect(sv.groups.map((g) => [g.answers, g.count])).toEqual([
      [['Pie'], 2],
      [['cake'], 2],
      [['apple pie'], 1],
      [['tart'], 1],
    ]);
    expect(sv.groups.every((g) => g.members === null)).toBe(true);
    expect(viewOf(e, 3).you!.groups).toEqual([groupOf(e, 3), groupOf(e, 3, 1)]);
  });

  it('never puts two answers of one guest in the same group', () => {
    const e = setup(3);
    toGroup(e, [['Newton', 'Neuton'], ['Newton'], ['x']]);
    expect(groupOf(e, 0)).not.toBe(groupOf(e, 0, 1));
    join(e, 0, 1, groupOf(e, 0)); // moving it back in is refused
    expect(groupOf(e, 0)).not.toBe(groupOf(e, 0, 1));
  });

  it('lets a guest move only their own answers, and split one off only when it has company', () => {
    const e = setup(4);
    toGroup(e, [['pie'], ['pie'], ['apple pie'], ['cake']]);
    join(e, 2, 0, groupOf(e, 0)); // "apple pie" joins "pie"
    expect(groupOf(e, 2)).toBe(groupOf(e, 0));
    expect(screenView(e).groups[0].answers).toEqual(['pie', 'apple pie']);
    join(e, 3, 0, 99); // no such group
    join(e, 3, 0, null); // alone already: nothing to split from
    join(e, 3, 1, groupOf(e, 0)); // no second answer
    expect(e.st().nextGroup).toBe(3);
    join(e, 2, 0, null); // changed their mind
    expect(groupOf(e, 2)).toBe(3);
  });

  it('ends only when every guest with an answer is Done, or at the backstop timer', () => {
    const e = setup(3);
    toGroup(e, [['x'], ['x'], ['y']]);
    expect(screenView(e).deadline! - e.h.clock.now()).toBe(GROUP_MS);
    done(e, 0);
    done(e, 1);
    done(e, 1, false);
    done(e, 2);
    expect(e.st().phase).toBe('group');
    e.h.step();
    expect(e.st().phase).toBe('reveal');
  });

  it('a guest who left, or wrote nothing, never blocks', () => {
    const e = setup(4);
    submit(e, 0, 'a');
    submit(e, 1, 'a');
    submit(e, 2, 'b');
    expect(e.h.room.runHostCommand({ type: 'kick', playerId: e.ids[3] })).toBeNull();
    expect(e.st().phase).toBe('group');
    done(e, 0);
    done(e, 1);
    expect(e.h.room.runHostCommand({ type: 'kick', playerId: e.ids[2] })).toBeNull();
    expect(e.st().phase).toBe('reveal');
  });
});

describe('second-witness reveal and scoring', () => {
  it('scores every shared answer the same, however many wrote it', () => {
    const e = setup(5);
    toGroup(e, [['pie', 'tart'], ['pie'], ['pie', 'tart'], ['cake'], ['solo']]);
    toTwins(e);
    expect(Object.values(e.st().totals)).toEqual([2, 1, 2].map((n) => n * MATCH_POINTS));
    expect(e.st().totals[e.ids[3]]).toBeUndefined();
  });

  it('turns the shared groups over biggest first, then everything unshared in one go', () => {
    const e = setup(5);
    toGroup(e, [['pie', 'tart'], ['pie'], ['pie', 'tart'], ['cake'], ['solo']]);
    e.ids.forEach((_, i) => done(e, i));
    let sv = screenView(e);
    expect(sv.groups.map((g) => g.count)).toEqual([3, 2, 1, 1]);
    expect(sv.shown).toBe(0);
    expect(viewOf(e, 0).you).toMatchObject({ scored: 0, banked: 0 }); // held back until told
    e.h.step();
    sv = screenView(e);
    expect(sv.shown).toBe(1);
    expect(sv.groups[0].members).toEqual([e.ids[0], e.ids[1], e.ids[2]]);
    expect(sv.groups[1].members).toBeNull();
    e.h.step();
    e.h.step();
    sv = screenView(e);
    expect(sv.shown).toBe(4); // both unshared answers in one step
    expect(viewOf(e, 0).you).toMatchObject({ scored: 2 * MATCH_POINTS, banked: 0 });
    expect(e.st().phase).toBe('reveal'); // the last step stays up a moment
    const t0 = e.h.clock.now();
    e.h.step();
    expect(e.st().phase).toBe('twins');
    expect(e.h.clock.now() - t0).toBe(REVEAL_HOLD_MS);
  });

  it('shows the board after every round, longer when a new pair takes the lead', () => {
    const e = setup(4, 1, 3);
    toGroup(e, [['a'], ['a'], ['b'], ['c']]);
    toTwins(e);
    let sv = screenView(e);
    expect(sv.board.map((t) => [t.a, t.b, t.prev])).toEqual([[e.ids[0], e.ids[1], null]]);
    expect(sv.leaderNew).toBe(true);
    let t0 = e.h.clock.now();
    e.h.step();
    expect(e.h.clock.now() - t0).toBe(TWINS_NEW_MS);
    // Round 2: players 3 and 4 share two answers alone, so they overtake.
    toGroup(e, [['x'], ['y'], ['m', 'n'], ['m', 'n']]);
    toTwins(e);
    sv = screenView(e);
    expect(sv.board.map((t) => [t.a, t.b, t.prev])).toEqual([
      [e.ids[2], e.ids[3], null],
      [e.ids[0], e.ids[1], 0],
    ]);
    expect(sv.leaderNew).toBe(true);
    expect(viewOf(e, 1).you!.twin).toEqual({ rank: 1, with: e.ids[0], bond: 1 });
    e.h.step();
    // Round 3: nothing changes at the top.
    toGroup(e, [['q'], ['r'], ['s'], ['t']]);
    toTwins(e);
    expect(screenView(e).leaderNew).toBe(false);
    t0 = e.h.clock.now();
    e.h.step();
    expect(e.h.clock.now() - t0).toBe(TWINS_MS);
    expect(e.st().phase).toBe('done');
  });

  it('keeps each guest in one pair, and tells a guest off the board who is closest', () => {
    const e = setup(5);
    toGroup(e, [['a', 'b'], ['a'], ['b'], ['c'], ['c']]); // player 1 bonds with 2 and 3; 4 and 5 bond
    toTwins(e);
    const sv = screenView(e);
    expect(sv.board.map((t) => [t.a, t.b])).toEqual([
      [e.ids[0], e.ids[1]],
      [e.ids[3], e.ids[4]],
    ]);
    expect(viewOf(e, 2).you!.twin).toEqual({ rank: null, with: e.ids[0], bond: 1 });
  });

  it('weakens a bond when more guests shared the answer', () => {
    const e = setup(4);
    toGroup(e, [['a', 'z'], ['a', 'z'], ['a'], ['b']]);
    toTwins(e);
    expect(e.st().bonds[pair(e, 0, 1)]).toBeCloseTo(1.5);
    expect(e.st().bonds[pair(e, 0, 2)]).toBeCloseTo(0.5);
  });

  it('pays the top three pairs a bonus at the end, and nothing below them', () => {
    const e = setup(8);
    toGroup(e, [['a', 'b', 'c'], ['a', 'b', 'c'], ['d', 'e'], ['d', 'e'], ['f'], ['f'], ['g'], ['g']]);
    toTwins(e);
    const sv = screenView(e);
    expect(sv.final).toBe(true);
    expect(sv.board.map((t) => t.bonus)).toEqual([...TWIN_BONUS, 0]);
    e.h.step();
    const scores = Object.values(result(e)!.scores);
    expect(scores).toEqual([3 + TWIN_BONUS[0], 3 + TWIN_BONUS[0], 2 + TWIN_BONUS[1], 2 + TWIN_BONUS[1], 1 + TWIN_BONUS[2], 1 + TWIN_BONUS[2], 1, 1]);
    expect(result(e)!.summary).toBe('14 answers found a second witness');
  });
});

describe('second-witness phases', () => {
  it('writing ends early once everyone is in, and the host settings set the timers', () => {
    const e = setup(3);
    expect([WRITE_MS, GROUP_MS]).toEqual([30_000, 30_000]);
    expect(screenView(e).deadline! - e.h.clock.now()).toBe(WRITE_MS);
    submit(e, 0, 'x');
    submit(e, 1, 'x');
    expect(e.st().phase).toBe('write');
    submit(e, 2, 'y');
    expect(e.st().phase).toBe('group');
  });

  it('drops answers that arrive after their round, and ones that are only punctuation', () => {
    const e = setup(3, 1, 2);
    submit(e, 0, '!!!');
    expect(e.st().answers).toEqual({});
    playRound(e, [['river'], ['stone'], ['cloud']]);
    act(e, 0, { type: 'submit', round: 1, answers: ['late'] });
    act(e, 1, { type: 'draft', round: 1, answers: ['late'] });
    expect(e.st().answers).toEqual({});
    expect(e.st().drafts).toEqual({});
  });

  it('counts two answers that normalize the same as one', () => {
    const e = setup(3);
    submit(e, 0, 'Temple', 'temples', 'the temple');
    expect(e.st().answers[e.ids[0]]).toEqual(['Temple']);
  });

  it('nobody writing anything ends the game at the writing timer', () => {
    const e = setup(3);
    e.h.step();
    expect(e.st().phase).toBe('done');
    expect(Object.values(result(e)!.scores)).toEqual([0, 0, 0]);
  });
});

describe('second-witness rounds', () => {
  it('plays 5 rounds by default, each with a new prompt, and adds the points up', () => {
    expect(ROUNDS).toBe(5);
    expect(secondWitness.defaultSettings.rounds).toBe(5);
    const e = setup(3, 4, ROUNDS);
    const prompts: string[] = [];
    for (let r = 1; r <= ROUNDS; r++) {
      expect(screenView(e)).toMatchObject({ phase: 'write', round: r, rounds: ROUNDS });
      prompts.push(screenView(e).prompt.id);
      playRound(e, [['x'], ['x'], ['y']]);
    }
    expect(new Set(prompts).size).toBe(ROUNDS);
    expect(e.st().phase).toBe('done');
    expect(Object.values(result(e)!.scores)).toEqual([ROUNDS * MATCH_POINTS + TWIN_BONUS[0], ROUNDS * MATCH_POINTS + TWIN_BONUS[0], 0]);
  });

  it('starts each round clean but keeps the bonds', () => {
    const e = setup(3, 1, 2);
    toGroup(e, [['a'], ['a'], ['c']]);
    act(e, 2, { type: 'draft', answers: ['stale'] }); // a draft in the wrong phase is ignored
    toTwins(e);
    e.h.step();
    expect(e.st()).toMatchObject({ phase: 'write', round: 2, answers: {}, groupOf: {}, done: [], drafts: {}, order: [], shown: 0, scored: {} });
    expect(e.st().bonds[pair(e, 0, 1)]).toBe(1);
    expect(viewOf(e, 0).you).toMatchObject({ answers: null, draft: null, groups: [], banked: MATCH_POINTS, scored: 0, twin: null });
  });

  it('defaults to General and lets the host pick any prompt set', () => {
    const defEnv = setup(3, 1, 2);
    expect(defEnv.st().setId).toBe('general');
    expect(screenView(defEnv).set).toBe('General');
    expect(defEnv.st().promptIds.every((id) => id.startsWith('general:'))).toBe(true);

    for (const [idx, set] of PROMPT_SETS.entries()) {
      const h = createHarness({ seed: idx + 10 });
      h.join('Screen', { role: 'screen' });
      Array.from({ length: 3 }, (_, i) => h.join(`P${i + 1}`));
      expect(h.room.runHostCommand({ type: 'selectGame', gameId: 'second-witness' })).toBeNull();
      expect(h.room.runHostCommand({ type: 'setSetting', key: 'set', value: idx })).toBeNull();
      expect(h.room.runHostCommand({ type: 'start' })).toBeNull();
      const st = h.room.snapshot().game!.state as SWState;
      const sv = secondWitness.view(st, { kind: 'screen' }) as SWView;
      expect(st.setId).toBe(set.id);
      expect(sv.set).toBe(set.label);
      expect(st.promptIds.every((id) => id.startsWith(`${set.id}:`))).toBe(true);
    }
  });
});

describe('second-witness drafts', () => {
  it('submits half-typed answers when time runs out, and never counts a draft as locked in', () => {
    const e = setup(4);
    act(e, 0, { type: 'draft', answers: ['  half typed ', ''] });
    act(e, 0, { type: 'draft', answers: ['half typed', 'and more'] }); // latest wins
    act(e, 1, { type: 'draft', answers: ['', ''] }); // nothing to submit
    act(e, 3, { type: 'draft', answers: ['drafted'] });
    submit(e, 3, 'real'); // the real submit beats the draft
    submit(e, 2, 'y');
    expect(screenView(e).locked).toEqual([e.ids[3], e.ids[2]]);
    expect(viewOf(e, 0).you).toMatchObject({ answers: null, draft: ['half typed', 'and more'] });
    e.h.step();
    expect(e.st().phase).toBe('group');
    expect(e.st().answers[e.ids[0]]).toEqual(['half typed', 'and more']);
    expect(e.st().answers[e.ids[1]]).toBeUndefined();
    expect(e.st().answers[e.ids[3]]).toEqual(['real']);
  });

  it('refuses drafts and answers over the limits', () => {
    expect(secondWitness.actionSchema.safeParse({ type: 'draft', round: 1, answers: ['x'.repeat(MAX_ANSWER_LEN + 1)] }).success).toBe(false);
    expect(secondWitness.actionSchema.safeParse({ type: 'submit', round: 1, answers: ['a', 'b', 'c', 'd'] }).success).toBe(false);
    expect(secondWitness.actionSchema.safeParse({ type: 'draft', round: 1, answers: ['ok', '', ''] }).success).toBe(true);
  });

  it("keeps a draft in nobody else's view", () => {
    const e = setup(3);
    act(e, 0, { type: 'draft', answers: ['zzqx-draft'] });
    const seen = (c: TestClient) => JSON.stringify(c.view());
    expect(seen(e.clients[0])).toContain('zzqx-draft');
    expect(seen(e.screen)).not.toContain('zzqx');
    expect(seen(e.clients[1])).not.toContain('zzqx');
  });
});

describe('second-witness secrets', () => {
  for (const players of [3, 8, 20]) {
    for (const seed of [1, 2, 3]) {
      it(`no view shows another guest's answers or drafts while writing (${players} players, seed ${seed})`, () => {
        const { records } = recordViews<SWState>(secondWitness, { players, seed, screen: true });
        let checked = 0;
        const leaks = findLeaks(records, (r) => {
          const s = r.state;
          if (s.phase !== 'write') return { exact: [] };
          const prompt = (r.view as SWView).prompt.text.toLowerCase();
          const own = new Set([...(s.answers[r.viewerKey] ?? []), ...(s.drafts[r.viewerKey] ?? [])].map((t) => t.toLowerCase()));
          const others = Object.entries({ ...s.drafts, ...s.answers })
            .filter(([p]) => p !== r.viewerKey)
            .flatMap(([, a]) => a)
            .filter((t) => t && !own.has(t.toLowerCase()) && t.toLowerCase() !== prompt);
          if (others.length) checked++;
          return { exact: others };
        });
        expect(leaks).toEqual([]);
        expect(checked).toBeGreaterThan(0);
      });
    }
  }

  it('never names who wrote an answer before the reveal turns it over', () => {
    const e = setup(4);
    toGroup(e, [['a'], ['a'], ['b'], ['c']]);
    expect(screenView(e).groups.every((g) => g.members === null)).toBe(true);
    expect(viewOf(e, 0).groups.every((g) => g.members === null)).toBe(true);
  });
});

describe('second-witness play', () => {
  it('plays to a result with a leaving player, stale actions and idle bots', () => {
    const r = simulateGame(secondWitness, { players: 6, seed: 9, dropPlayerAtStep: 8, staleActions: true });
    expect(Object.keys(r.result.scores)).toHaveLength(6);
    const idle = simulateGame(secondWitness, { players: 4, seed: 2, idleBots: true });
    expect(Object.values(idle.result.scores).every((x) => x === 0)).toBe(true);
  });

  it('bots write and check off Done, with up to 20 players', () => {
    const r = simulateGame(secondWitness, { players: 20, seed: 3, screen: true });
    expect(Object.keys(r.result.scores)).toHaveLength(20);
    expect(Object.values(r.result.scores).some((x) => x > 0)).toBe(true);
  });
});
