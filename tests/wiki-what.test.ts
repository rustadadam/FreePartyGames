import { describe, expect, it } from 'vitest';
import wikiWhat, { type WikiState, type WikiView } from '../src/games/wiki-what/logic';
import { QUESTIONS } from '../src/games/wiki-what/content';
import { MAX_EACH, bonusDelays, planQuestions } from '../src/games/wiki-what/rules';
import { createHarness, findLeaks, recordViews } from '../src/core/testkit';

describe('wiki-what content pack', () => {
  it('is a valid pack of at least 300 questions', () => {
    expect(QUESTIONS.length).toBeGreaterThanOrEqual(300);
    expect(new Set(QUESTIONS.map((q) => q.id)).size).toBe(QUESTIONS.length);
    expect(new Set(QUESTIONS.map((q) => q.question.trim().toLowerCase())).size).toBe(QUESTIONS.length);
    for (const q of QUESTIONS) {
      expect(q.article.trim(), q.id).not.toBe('');
      expect(q.question.trim(), q.id).not.toBe('');
      expect(q.choices, q.id).toHaveLength(4);
      expect(new Set(q.choices.map((c) => c.trim().toLowerCase())).size, q.id).toBe(4);
      expect(Number.isInteger(q.answer) && q.answer >= 0 && q.answer < 4, q.id).toBe(true);
      // Fakes are written having seen only the question.
      expect(q.question, q.id).not.toMatch(/which of these|of the following|\bNOT\b/);
    }
  });
});

describe('wiki-what question plan', () => {
  it('gives every player the same number of fakes, three writers a question, at most 2 house fakes', () => {
    for (let n = 3; n <= 20; n++) {
      for (let target = 3; target <= 12; target++) {
        const p = planQuestions(n, target);
        expect(p.each).toBeGreaterThanOrEqual(1);
        expect(p.each).toBeLessThanOrEqual(MAX_EACH);
        expect(3 * p.questions).toBe(n * p.each + p.house);
        expect(p.house).toBeLessThanOrEqual(2);
        // A count that needs no house fakes is always used when one is as close to the target.
        if (p.house) {
          for (let k = 1; k <= MAX_EACH; k++) {
            if ((n * k) % 3 === 0) expect(Math.abs((n * k) / 3 - target), `${n} players, target ${target}, ${k} each`).toBeGreaterThan(Math.abs(p.questions - target));
          }
        }
      }
    }
    expect(planQuestions(6, 6)).toEqual({ each: 3, questions: 6, house: 0 });
    expect(planQuestions(9, 6)).toEqual({ each: 2, questions: 6, house: 0 });
    expect(planQuestions(20, 6)).toEqual({ each: 1, questions: 7, house: 1 });
  });

  it('deals each question to distinct writers, the same count for everyone', () => {
    for (const players of [3, 4, 5, 8, 11, 20]) {
      const h = start(players, players);
      const s = h.st();
      expect(s.writers).toHaveLength(s.qids.length);
      for (const w of s.writers) {
        expect(new Set(w).size).toBe(w.length);
        expect(w.length).toBeGreaterThanOrEqual(2);
      }
      for (const id of h.ids) expect(s.writers.filter((w) => w.includes(id))).toHaveLength(s.each);
      expect(s.writers.filter((w) => w.length < 3).length).toBeLessThanOrEqual(2);
    }
  });
});

function start(n: number, seed: number) {
  const h = createHarness({ seed });
  const ids = Array.from({ length: n }, (_, i) => h.join(`P${i + 1}`).id);
  h.room.runHostCommand({ type: 'selectGame', gameId: 'wiki-what' });
  h.room.runHostCommand({ type: 'start' });
  const st = () => h.room.snapshot().game!.state as WikiState;
  const view = (id: string) => wikiWhat.view(st(), { kind: 'player', id }) as WikiView;
  /** Every player writes every fake as `${id}-q${q}`. */
  const writeAll = () => {
    for (const id of ids) {
      st().writers.forEach((w, q) => {
        if (w.includes(id)) h.room.runAction(id, { type: 'write', q, text: `${id}-q${q}` });
      });
    }
  };
  return { h, ids, st, view, writeAll };
}

describe('wiki-what secrets', () => {
  for (const players of [3, 6, 11]) {
    for (const seed of [1, 2, 3]) {
      it(`hides answers, authors and other fakes until their reveal (${players} players, seed ${seed})`, () => {
        const { records } = recordViews<WikiState>(wikiWhat, { players, seed, screen: true });
        const qOf = (s: WikiState, qi: number) => QUESTIONS.find((x) => x.id === s.qids[qi])!;

        // Write: no real answer, article or fact anywhere, and nobody else's fake.
        const writeLeaks = findLeaks(records, (r) => {
          if (r.state.phase !== 'write') return null;
          const mine = new Set(r.state.writers.flatMap((w, q) => (w.includes(r.viewerKey) ? [r.state.fakes[q][w.indexOf(r.viewerKey)]] : [])));
          const others = r.state.fakes.flat().filter((t): t is string => t !== null && !mine.has(t));
          const qs = r.state.qids.map((_, i) => qOf(r.state, i));
          return { exact: [...qs.map((x) => x.choices[x.answer]), ...qs.map((x) => x.article), ...others], text: qs.flatMap((x) => (x.fact ? [x.fact] : [])) };
        });
        expect(writeLeaks).toEqual([]);

        // Guess: which answer is real and who wrote what stay out of every view, as do the source and fact.
        const guessLeaks = findLeaks(records, (r) => {
          if (r.state.phase !== 'guess') return null;
          const x = qOf(r.state, r.state.qi);
          // Some articles are named in the question or are the answer itself, which is public among the options.
          const art = x.article.toLowerCase();
          const named = x.question.toLowerCase().includes(art) || r.state.opts[r.state.qi].some((o) => o.text.toLowerCase() === art);
          return { exact: ['truth', 'by', 'pickers', ...(named ? [] : [x.article])], text: x.fact ? [x.fact] : [] };
        });
        expect(guessLeaks).toEqual([]);

        // Each guess view is identical whoever else wrote which fake.
        let compared = 0;
        for (const r of records) {
          if (r.state.phase !== 'guess') continue;
          const opts = r.state.opts[r.state.qi];
          const others = opts.map((o, i) => (o.by && o.by !== r.viewerKey ? i : -1)).filter((i) => i >= 0);
          if (others.length < 2) continue;
          const alt: WikiState = structuredClone(r.state);
          const [a, b] = others;
          [alt.opts[alt.qi][a].by, alt.opts[alt.qi][b].by] = [opts[b].by, opts[a].by];
          expect(JSON.stringify(wikiWhat.view(alt, r.viewer)), `${r.viewerKey} at step ${r.step}`).toBe(r.json);
          compared++;
        }
        expect(compared).toBeGreaterThan(0);
      });
    }
  }
});

describe('wiki-what rules', () => {
  it('scores +1 to an author per player fooled, nothing for the real answer, and blocks picking your own', () => {
    const { h, ids, st, view, writeAll } = start(4, 5);
    writeAll();
    expect(st().phase).toBe('guess');
    const opts = st().opts[0];
    const truth = opts.findIndex((o) => o.truth);
    const fake = opts.findIndex((o) => o.by !== null);
    const author = opts[fake].by!;
    expect(view(author).you!.own).toBe(fake);
    h.room.runAction(author, { type: 'pick', q: st().qi, choice: fake }); // own fake: ignored
    expect(st().picks[author]).toBeUndefined();
    const others = ids.filter((id) => id !== author);
    for (const id of others) h.room.runAction(id, { type: 'pick', q: st().qi, choice: fake });
    h.room.runAction(author, { type: 'pick', q: st().qi, choice: truth });
    expect(st().phase).toBe('reveal');
    expect(st().points[author]).toBe(others.length);
    expect(st().right[author]).toBe(1);
    for (const id of others) expect(st().points[id] ?? 0).toBe(0);
    expect(view(author).you!.note).toEqual([{ pts: others.length, why: `your fake fooled ${others.length} players` }]);
    expect(view(others[0]).you!.note).toEqual([]);
  });

  it('ignores a pick that arrives after its question has closed', () => {
    const { h, ids, st, writeAll } = start(4, 5);
    writeAll();
    const [late] = ids;
    h.runUntil(() => st().phase === 'guess' && st().qi === 1);
    const open = st().opts[1].findIndex((o) => o.by !== late);
    // Tapped on question 1, delivered (or resent after a reconnect) during question 2.
    h.room.runAction(late, { type: 'pick', q: 0, choice: open });
    expect(st().picks[late]).toBeUndefined();
    h.room.runAction(late, { type: 'pick', q: 1, choice: open });
    expect(st().picks[late]).toBe(open);
  });

  it('keeps a fake that matches the real answer as its own, identical-looking option', () => {
    const { h, ids, st } = start(3, 9);
    const real = (q: number) => {
      const x = QUESTIONS.find((y) => y.id === st().qids[q])!;
      return x.choices[x.answer];
    };
    const [a] = ids;
    st().writers.forEach((w, q) => {
      for (const id of w) h.room.runAction(id, { type: 'write', q, text: id === a ? real(q) : `${id}-q${q}` });
    });
    const opts = st().opts[0];
    expect(opts.filter((o) => o.text === real(0))).toHaveLength(2);
    const copy = opts.findIndex((o) => o.by === a);
    for (const id of ids.slice(1)) h.room.runAction(id, { type: 'pick', q: st().qi, choice: copy });
    h.runUntil(() => st().phase === 'reveal');
    expect(st().points[a]).toBe(2);
    expect(st().right[ids[1]] ?? 0).toBe(0);
  });

  it('submits a half-typed fake at the deadline, never shows it to anyone else, and fills blanks with house fakes', () => {
    const { h, ids, st, view } = start(5, 4);
    const [a, b] = ids;
    const q = st().writers.findIndex((w) => w.includes(a));
    h.room.runAction(a, { type: 'draft', q, text: 'A draft about ducks' });
    expect(st().phase).toBe('write');
    expect(view(a).you!.write?.draft).toBe('A draft about ducks');
    for (const id of ids.slice(1)) expect(JSON.stringify(view(id))).not.toContain('ducks');
    expect(JSON.stringify(wikiWhat.view(st(), { kind: 'screen' }))).not.toContain('ducks');
    h.runUntil(() => st().phase === 'guess');
    expect(st().fakes[q][st().writers[q].indexOf(a)]).toBe('A draft about ducks');
    expect(st().opts[q].some((o) => o.by === a && o.text === 'A draft about ducks')).toBe(true);
    // Nobody else wrote anything: every other slot is a house fake, so every question still has four answers.
    for (const o of st().opts) expect(o).toHaveLength(4);
    expect(st().opts.flat().filter((o) => o.by === b)).toHaveLength(0);
  });

  it('a draft never counts as done and a leaver never stalls the writing', () => {
    const { h, ids, st } = start(4, 2);
    const [, , , last] = ids;
    const q = st().writers.findIndex((w) => w.includes(last));
    h.room.runAction(last, { type: 'draft', q, text: 'half' });
    for (const id of ids.slice(0, 3)) {
      st().writers.forEach((w, qi) => {
        if (w.includes(id)) h.room.runAction(id, { type: 'write', q: qi, text: `${id}-${qi}` });
      });
    }
    expect(st().phase).toBe('write');
    h.room.runHostCommand({ type: 'kick', playerId: last });
    expect(st().phase).toBe('guess');
  });

  it('gives 5/3/1 to the most right guesses, with ties sharing a place', () => {
    const { h, ids, st, view, writeAll } = start(5, 6);
    writeAll();
    // Right picks wanted per player over the game: 3, 3, 2, 1, 0 (as far as the questions allow).
    const want = [3, 3, 2, 1, 0].map((n) => Math.min(n, st().qids.length));
    let qi = 0;
    while (st().phase !== 'bonus') {
      if (st().phase === 'guess') {
        const opts = st().opts[st().qi];
        const truth = opts.findIndex((o) => o.truth);
        ids.forEach((id, i) => {
          const wrong = opts.findIndex((o, j) => j !== truth && o.by !== id);
          h.room.runAction(id, { type: 'pick', q: st().qi, choice: qi < want[i] ? truth : wrong });
        });
        qi++;
      }
      if (st().phase !== 'bonus') h.step();
    }
    const r = st().right;
    const levels = [...new Set(ids.map((id) => r[id] ?? 0).filter((n) => n > 0))].sort((a, b) => b - a);
    for (const id of ids) {
      const n = r[id] ?? 0;
      const expected = n > 0 ? ([5, 3, 1][levels.indexOf(n)] ?? 0) : 0;
      expect(st().bonus[id] ?? 0, id).toBe(expected);
      if (expected) expect(view(id).you!.note[0].pts).toBe(expected);
    }
    expect(st().bonus[ids[0]]).toBe(5);
    expect(st().bonus[ids[1]]).toBe(5);
    h.runUntil(() => st().phase === 'done');
    expect(wikiWhat.result(st())!.scores[ids[0]]).toBe(st().points[ids[0]]);
  });

  it('honors revealSeconds and schedules bonus rows with 1000ms/1500ms podium cadence', () => {
    const h = createHarness({ seed: 7 });
    const ids = [1, 2, 3].map((n) => h.join(`P${n}`).id);
    h.room.runHostCommand({ type: 'selectGame', gameId: 'wiki-what' });
    h.room.runHostCommand({ type: 'setSetting', key: 'revealSeconds', value: 18 });
    h.room.runHostCommand({ type: 'start' });
    const s = h.room.snapshot().game!.state as WikiState;
    for (const id of ids) {
      s.writers.forEach((w, q) => {
        if (w.includes(id)) h.room.runAction(id, { type: 'write', q, text: `${id}-${q}` });
      });
    }
    const cur = h.room.snapshot().game!.state as WikiState;
    for (const id of ids) {
      const own = cur.opts[0].findIndex((o) => o.by === id);
      const choice = cur.opts[0].findIndex((_, i) => i !== own);
      h.room.runAction(id, { type: 'pick', q: cur.qi, choice });
    }
    const v = wikiWhat.view(h.room.snapshot().game!.state as WikiState, { kind: 'screen' }) as WikiView;
    expect(v.phase).toBe('reveal');
    expect(v.revealMs).toBe(18_000);
    expect(bonusDelays(3)).toEqual([0, 1000, 2500]);
  });
});
