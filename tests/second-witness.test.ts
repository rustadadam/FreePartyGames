import { describe, expect, it } from 'vitest';
import secondWitness, { type SWState, type SWView } from '../src/games/second-witness/logic';
import { PROMPTS, PROMPT_SETS } from '../src/games/second-witness/content';
import { autoGroup, herdOf, normalize, sameAnswer } from '../src/games/second-witness/match';
import { GROUP_MS, HERD_POINTS, MAX_ANSWER_LEN, PIE_NOTE, PROMPT_SET_LABELS, REVEAL_HOLD_MS, ROUNDS, WRITE_MS, revealStepMs } from '../src/games/second-witness/rules';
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

describe('second-witness grouping helpers', () => {
  it('treats typos, spacing and plurals as the same answer, but never different numbers', () => {
    expect(sameAnswer('Brandon Sandersen', 'Brandon Sanderson')).toBe(true);
    expect(sameAnswer('ice cream', 'icecream')).toBe(true);
    expect(sameAnswer('Temples', 'the temple')).toBe(true);
    expect(sameAnswer('Pizza', 'Pizzas')).toBe(true);
    expect(sameAnswer('cat', 'car')).toBe(false); // too short to forgive a slip
    expect(sameAnswer('pie', 'apple pie')).toBe(false); // a near-miss is for the guests to move
    expect(sameAnswer('Area 51', 'Area 52')).toBe(false);
    expect(sameAnswer('!!!', '!!!')).toBe(false);
  });

  it('groups each answer with the first earlier one it matches', () => {
    expect(autoGroup(['Pie', 'cake', 'pies', 'Cake!', 'tart'])).toEqual([0, 1, 0, 1, 2]);
  });

  it('scores every group tied for biggest, and only with two or more in it', () => {
    expect(herdOf({ a: 0, b: 0, c: 1, d: 1, e: 2 })).toMatchObject({ herd: [0, 1], lone: ['e'] });
    expect(herdOf({ a: 0, b: 1, c: 2 })).toMatchObject({ herd: [], lone: ['a', 'b', 'c'] });
    expect(herdOf({})).toMatchObject({ herd: [], lone: [] });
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
const submit = (e: Env, i: number, answer: string) => act(e, i, { type: 'submit', answer });
const join = (e: Env, i: number, group: number | null) => act(e, i, { type: 'join', group });
const done = (e: Env, i: number, on = true) => act(e, i, { type: 'done', on });
const viewOf = (e: Env, i: number) => secondWitness.view(e.st(), { kind: 'player', id: e.ids[i] }) as SWView;
const screenView = (e: Env) => secondWitness.view(e.st(), { kind: 'screen' }) as SWView;
const result = (e: Env) => secondWitness.result(e.st());
const groupOf = (e: Env, i: number) => e.st().groupOf[e.ids[i]];

/** Everyone submits (index -> answer), which moves the game on to grouping. */
function toGroup(e: Env, answers: string[]): void {
  expect(e.st().phase).toBe('write');
  answers.forEach((a, i) => submit(e, i, a));
  expect(e.st().phase).toBe('group');
}

/** Everyone checks off Done, then the reveal turns every group over (and is told). */
function toTold(e: Env): void {
  e.ids.forEach((_, i) => done(e, i));
  expect(e.st().phase).toBe('reveal');
  while (e.st().shown < e.st().order.length) e.h.step();
}

/** Plays a whole round from writing to the next round (or the end). */
function playRound(e: Env, answers: string[]): void {
  toGroup(e, answers);
  toTold(e);
  e.h.step();
}

describe('second-witness grouping', () => {
  it('groups the obvious matches itself and shows the answers, never who wrote them', () => {
    const e = setup(5);
    toGroup(e, ['Pie', 'pies', 'apple pie', 'cake', 'tart']);
    expect(groupOf(e, 0)).toBe(groupOf(e, 1));
    const sv = screenView(e);
    expect(sv.groups.map((g) => [g.answers, g.count])).toEqual([
      [['Pie'], 2],
      [['apple pie'], 1],
      [['cake'], 1],
      [['tart'], 1],
    ]);
    expect(sv.groups.every((g) => g.members === null)).toBe(true);
    expect(viewOf(e, 2).you!.group).toBe(groupOf(e, 2));
  });

  it('lets a guest move only their own answer, and split it off only when shared', () => {
    const e = setup(4);
    toGroup(e, ['pie', 'pie', 'apple pie', 'cake']);
    join(e, 2, groupOf(e, 0)); // "apple pie" joins "pie"
    expect(groupOf(e, 2)).toBe(groupOf(e, 0));
    expect(screenView(e).groups[0].answers).toEqual(['pie', 'apple pie']);
    join(e, 3, 99); // no such group
    join(e, 3, null); // alone already: nothing to split from
    expect(Object.values(e.st().groupOf).filter((g) => g === groupOf(e, 3))).toHaveLength(1);
    expect(e.st().nextGroup).toBe(3);
    join(e, 2, null); // changed their mind
    expect(groupOf(e, 2)).toBe(3);
    expect(e.st().nextGroup).toBe(4);
  });

  it('ends only when every guest with an answer is Done; Done can be undone until then', () => {
    const e = setup(3);
    toGroup(e, ['x', 'x', 'y']);
    done(e, 0);
    done(e, 1);
    done(e, 1, false);
    expect(screenView(e).done).toEqual([e.ids[0]]);
    done(e, 2);
    expect(e.st().phase).toBe('group');
    done(e, 1);
    expect(e.st().phase).toBe('reveal');
    join(e, 2, groupOf(e, 0)); // too late to move
    expect(e.st().groupOf[e.ids[2]]).not.toBe(groupOf(e, 0));
  });

  it('the backstop timer ends grouping when someone never taps Done', () => {
    const e = setup(3);
    toGroup(e, ['x', 'x', 'y']);
    expect(screenView(e).deadline! - e.h.clock.now()).toBe(GROUP_MS);
    done(e, 0);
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

    const f = setup(3);
    submit(f, 0, 'a');
    submit(f, 1, 'a');
    f.h.step(); // time is up; guest 3 wrote nothing
    expect(f.st().phase).toBe('group');
    expect(viewOf(f, 2).you).toMatchObject({ answer: null, group: null });
    expect(screenView(f).done).toEqual([f.ids[2]]);
  });
});

describe('second-witness reveal and scoring', () => {
  it('turns groups over smallest first, then tells the herd and the pie', () => {
    const e = setup(5);
    toGroup(e, ['pie', 'pie', 'pie', 'cake', 'cake']);
    e.ids.forEach((_, i) => done(e, i));
    let sv = screenView(e);
    expect(sv.groups.map((g) => g.count)).toEqual([2, 3]);
    expect(sv.shown).toBe(0);
    expect(sv.herd).toEqual([]);
    expect(viewOf(e, 0).you).toMatchObject({ scored: 0, banked: 0 }); // held back until told
    e.h.step();
    sv = screenView(e);
    expect(sv.shown).toBe(1);
    expect(sv.groups[0].members).toEqual([e.ids[3], e.ids[4]]);
    expect(sv.groups[1].members).toBeNull();
    e.h.step();
    sv = screenView(e);
    expect(sv.herd).toEqual([groupOf(e, 0)]);
    expect(sv.pie).toBeNull();
    expect(viewOf(e, 0).you).toMatchObject({ scored: HERD_POINTS, banked: 0 });
    expect(viewOf(e, 3).you).toMatchObject({ scored: 0 });
    e.h.step(); // the hold is over
    expect(e.st().phase).toBe('done');
    expect(Object.values(result(e)!.scores)).toEqual([1, 1, 1, 0, 0].map((n) => n * HERD_POINTS));
  });

  it('times the reveal by the number of groups, with a hold at the end', () => {
    expect(revealStepMs(3)).toBe(1_600);
    expect(revealStepMs(20)).toBe(600);
    expect(revealStepMs(0)).toBe(0);
    const e = setup(3);
    toGroup(e, ['a', 'b', 'c']);
    e.ids.forEach((_, i) => done(e, i));
    const t0 = e.h.clock.now();
    while (e.st().phase === 'reveal') e.h.step();
    expect(e.h.clock.now() - t0).toBe(3 * revealStepMs(3) + REVEAL_HOLD_MS);
  });

  it('every group tied for biggest scores; a pie goes only to a guest alone on their own', () => {
    const e = setup(5);
    toGroup(e, ['a', 'a', 'b', 'b', 'c']);
    toTold(e);
    const sv = screenView(e);
    expect(sv.herd).toHaveLength(2);
    expect(sv).toMatchObject({ lone: [e.ids[4]], pie: e.ids[4], pieNew: true });
    expect(viewOf(e, 4).you!.scored).toBe(0);
  });

  it('keeps the pie where it is when two or more guests are alone, or nobody is', () => {
    const e = setup(4, 1, 3);
    playRound(e, ['a', 'a', 'a', 'lonely']); // the pie goes to guest 4
    expect(e.st().pie).toBe(e.ids[3]);
    toGroup(e, ['a', 'a', 'b', 'c']); // two alone: it stays
    toTold(e);
    expect(screenView(e)).toMatchObject({ pie: e.ids[3], pieNew: false });
    e.h.step();
    playRound(e, ['a', 'a', 'b', 'b']); // nobody alone: it stays
    expect(e.st().pie).toBe(e.ids[3]);
    expect(e.st().phase).toBe('done');
  });

  it('shows the pie where it was until the reveal is told', () => {
    const e = setup(3, 1, 2);
    playRound(e, ['a', 'a', 'first']);
    toGroup(e, ['b', 'b', 'b']);
    // guest 3 is not alone this round, so the pie stays with them
    e.ids.forEach((_, i) => done(e, i));
    expect(screenView(e).pie).toBe(e.ids[2]);
  });

  it('bars the pie holder from the crown, whatever their points', () => {
    const e = setup(4, 1, 4);
    playRound(e, ['a', 'a', 'b', 'b']);
    playRound(e, ['c', 'e', 'd', 'e']);
    playRound(e, ['c', 'e', 'd', 'e']);
    playRound(e, ['f', 'f', 'f', 'solo']); // guest 4 gets the pie, with more points than guests 1 and 3
    expect(Object.values(result(e)!.scores)).toEqual([2, 4, 2, 3].map((n) => n * HERD_POINTS));
    expect(result(e)).toMatchObject({ barred: { ids: [e.ids[3]], note: PIE_NOTE } });
    // The room ranks the pie holder last and keeps the note for the results page.
    const last = e.h.room.snapshot().lastResult!;
    expect(last.ranking[last.ranking.length - 1]).toBe(e.ids[3]);
    expect(last.barred).toEqual({ ids: [e.ids[3]], note: PIE_NOTE });
    const g = setup(4, 1, 1);
    playRound(g, ['a', 'a', 'b', 'c']);
    expect(result(g)!.barred).toBeUndefined();
    expect(result(g)!.summary).toBe('Nobody got the soggy pie');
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

  it('drops an answer that arrives after its round has passed, and one that is only punctuation', () => {
    const e = setup(3, 1, 2);
    submit(e, 0, '!!!');
    expect(e.st().answers).toEqual({});
    playRound(e, ['river', 'stone', 'cloud']);
    act(e, 0, { type: 'submit', round: 1, answer: 'late' });
    act(e, 1, { type: 'draft', round: 1, answer: 'late' });
    expect(e.st().answers).toEqual({});
    expect(e.st().drafts).toEqual({});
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
      playRound(e, ['x', 'x', 'y']);
    }
    expect(new Set(prompts).size).toBe(ROUNDS);
    expect(e.st().phase).toBe('done');
    expect(Object.values(result(e)!.scores)).toEqual([ROUNDS, ROUNDS, 0].map((n) => n * HERD_POINTS));
    expect(result(e)!.summary).toBe(`The soggy pie was handed out ${ROUNDS} times`);
  });

  it('starts each round clean: no answers, groups, Done or drafts carry over', () => {
    const e = setup(3, 1, 2);
    toGroup(e, ['a', 'a', 'c']);
    act(e, 2, { type: 'draft', answer: 'stale' }); // a draft in the wrong phase is ignored
    toTold(e);
    e.h.step();
    expect(e.st()).toMatchObject({ phase: 'write', round: 2, answers: {}, groupOf: {}, done: [], drafts: {}, order: [], shown: 0 });
    expect(viewOf(e, 0).you).toMatchObject({ answer: null, draft: null, group: null, banked: HERD_POINTS, scored: 0 });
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
  it('submits a half-typed answer when time runs out, and never counts a draft as locked in', () => {
    const e = setup(4);
    act(e, 0, { type: 'draft', answer: '  half typed ' });
    act(e, 0, { type: 'draft', answer: 'half typed more' }); // latest wins
    act(e, 1, { type: 'draft', answer: '' }); // nothing to submit
    act(e, 3, { type: 'draft', answer: 'drafted' });
    submit(e, 3, 'real'); // the real submit beats the draft
    act(e, 3, { type: 'draft', answer: 'late draft' }); // stale
    submit(e, 2, 'y');
    expect(e.st().phase).toBe('write');
    expect(screenView(e).locked).toEqual([e.ids[3], e.ids[2]]);
    expect(viewOf(e, 0).you).toMatchObject({ answer: null, draft: 'half typed more' });
    e.h.step();
    expect(e.st().phase).toBe('group');
    expect(e.st().answers[e.ids[0]]).toBe('half typed more');
    expect(e.st().answers[e.ids[1]]).toBeUndefined();
    expect(e.st().answers[e.ids[3]]).toBe('real');
    expect(e.st().drafts).toEqual({});
  });

  it('refuses drafts and answers over the answer limit', () => {
    expect(secondWitness.actionSchema.safeParse({ type: 'draft', round: 1, answer: 'x'.repeat(MAX_ANSWER_LEN + 1) }).success).toBe(false);
    expect(secondWitness.actionSchema.safeParse({ type: 'submit', round: 1, answer: 'x'.repeat(MAX_ANSWER_LEN + 1) }).success).toBe(false);
    expect(secondWitness.actionSchema.safeParse({ type: 'draft', round: 1, answer: '' }).success).toBe(true);
    expect(secondWitness.actionSchema.safeParse({ type: 'submit', round: 1, answer: '  ' }).success).toBe(false);
  });

  it("keeps a draft in nobody else's view", () => {
    const e = setup(3);
    act(e, 0, { type: 'draft', answer: 'zzqx-draft' });
    const seen = (c: TestClient) => JSON.stringify(c.view());
    expect(seen(e.clients[0])).toContain('zzqx-draft');
    expect(seen(e.screen)).not.toContain('zzqx');
    expect(seen(e.clients[1])).not.toContain('zzqx');
  });
});

describe('second-witness secrets', () => {
  for (const players of [3, 8, 20]) {
    for (const seed of [1, 2, 3]) {
      it(`no view shows another guest's answer or draft while writing (${players} players, seed ${seed})`, () => {
        const { records } = recordViews<SWState>(secondWitness, { players, seed, screen: true });
        let checked = 0;
        const leaks = findLeaks(records, (r) => {
          const s = r.state;
          if (s.phase !== 'write') return { exact: [] };
          const prompt = (r.view as SWView).prompt.text.toLowerCase();
          const own = new Set([s.answers[r.viewerKey], s.drafts[r.viewerKey]].filter(Boolean).map((t) => t!.toLowerCase()));
          const others = Object.entries({ ...s.drafts, ...s.answers })
            .filter(([p]) => p !== r.viewerKey)
            .map(([, a]) => a)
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
    toGroup(e, ['a', 'a', 'b', 'c']);
    const seen = (c: TestClient) => JSON.stringify((c.view() as { view?: SWView }).view ?? c.view());
    expect(screenView(e).groups.every((g) => g.members === null)).toBe(true);
    expect(seen(e.clients[0])).not.toContain('"members":["');
  });
});

describe('second-witness play', () => {
  it('plays to a result with a leaving player, stale actions and idle bots', () => {
    const r = simulateGame(secondWitness, { players: 6, seed: 9, dropPlayerAtStep: 8, staleActions: true });
    expect(Object.keys(r.result.scores)).toHaveLength(6);
    const idle = simulateGame(secondWitness, { players: 4, seed: 2, idleBots: true });
    expect(Object.values(idle.result.scores).every((x) => x === 0)).toBe(true);
  });

  it('bots write, move answers and check off Done, with up to 20 players', () => {
    const r = simulateGame(secondWitness, { players: 20, seed: 3, screen: true });
    expect(Object.keys(r.result.scores)).toHaveLength(20);
    expect(Object.values(r.result.scores).some((x) => x > 0)).toBe(true);
  });
});
