import { describe, expect, it } from 'vitest';
import wikiWhat, { BOT_FIBS, type WikiState, type WikiView } from '../src/games/wiki-what/logic';
import { QUESTIONS, type Question } from '../src/games/wiki-what/content';
import { BLANK, MAX_WRITERS, display, normalize } from '../src/games/wiki-what/rules';
import { createHarness, findLeaks, recordViews } from '../src/core/testkit';

/**
 * Articles of the old pack's "Wars, feuds and history's odd moments", "Hoaxes, forgeries and tricks"
 * and "2026-11-29 additions, round 2" sections (git show HEAD:src/games/wiki-what/content.ts before
 * the 2026-12-18 rework). Library Liars uses them; this pack must not.
 */
const LIBRARY_LIARS_ARTICLES = [
  'Great Emu War',
  'Defenestrations of Prague',
  'Pig War (1859)',
  "War of Jenkins' Ear",
  'War of the Bucket',
  'Cadaver Synod',
  'Dancing plague of 1518',
  'Tanganyika laughter epidemic',
  'Toledo War',
  'Emperor Norton',
  'Operation Mincemeat',
  'Project Habakkuk',
  'Project Pigeon',
  'Bat bomb',
  'Acoustic Kitty',
  'Ghost Army',
  'Great Stink',
  'Great Molasses Flood',
  'London Beer Flood',
  'Year Without a Summer',
  'Carrington Event',
  'Roanoke Colony',
  'Oak Island mystery',
  'D. B. Cooper',
  'Hiroo Onoda',
  'Ping-pong diplomacy',
  'Football War',
  'Great Moon Hoax',
  'Vespasian',
  'Incitatus',
  'Animal trial',
  'Fred Lorz',
  'Art competitions at the Summer Olympics',
  'Wojtek (bear)',
  'Mechanical Turk',
  'Vasa (ship)',
  'Tsar Bell',
  'Cottingley Fairies',
  'Piltdown Man',
  'Cardiff Giant',
  'Fiji mermaid',
  'Spaghetti-tree hoax',
  "Surgeon's Photograph",
  'Pierre Brassau',
  'Dihydrogen monoxide hoax',
  'Atari video game burial',
  'Fictitious entry',
  'Trap street',
  'Sandy Island (New Caledonia)',
  'Bookland',
  'Pizza farm',
  'Gravity hill',
  'Goat tower',
  'Spite house',
  'Blue Desert',
  'Lake Retba',
  'Mauritania Railway',
  'Oklo',
  'Villa Las Estrellas',
  'Mawson Peak',
  'McMurdo Dry Valleys',
  'Marie Byrd Land',
  'Gate Tower Building',
  'Robot Building',
  'Masuleh',
  'Japan National Route 339',
  'Aoshima, Ehime',
  'Diomede Islands',
  'Immovable Ladder',
  'Karni Mata Temple',
  'Living root bridge',
  'Om Banna',
  'Omsk Metro',
  'Porcelain Palace',
  'Rednaxela Terrace',
  'San Serriffe',
  'Shani Shingnapur',
  'Thames Town',
  'X-Seed 4000',
  'Valeriepieris circle',
  'Complaint tablet to Ea-nāṣir',
  'Pope Benedict IX',
  'Kottabos',
  'Silbannacus',
  'Phantom time conspiracy theory',
  'Wise Men of Gotham',
  'Glass delusion',
  'Yasuke',
  'Makassan contact with Australia',
  'Louis Antoine, Duke of Angoulême',
  'Heinrich Schliemann',
  'Self-propelled barge T-36',
  'Mathias Rust',
  'Seattle windshield pitting epidemic',
  'Great Canadian Maple Syrup Heist',
  'Straw Hat Riot',
  'Puyi',
  'Emilio Palma',
  "Andrew Johnson's drunken vice-presidential inaugural address",
  'Aurê–Aurá language',
  'Cia-Cia language',
  'E-Prime',
  'Ubykh language',
  'Taito (kanji)',
  'Mamihlapinatapai',
  'Dze',
  'Toynbee tiles',
  'Yuri Knorozov',
  'Scots Wikipedia',
  'Tsundoku',
  'Ugly Gerry',
  'Squamish language',
  'Yerkish',
  'Legend of the Octopus',
  'Haru Urara',
  'Bottle-kicking',
  'Fierljeppen',
  'Welly wanging',
  'Teddy bear toss',
  'Eton wall game',
  'Scorigami',
  'Yukigassen',
  'Steven Bradbury',
  'Eddie Gaedel',
  'Sidd Finch',
  'Shizo Kanakuri',
  'JamesOn Curry',
  'Margaret Abbott',
  'Taro Tsujimoto',
  'Oorang Indians',
  'Steagles',
  'Washington Generals',
  'Ali Dia',
  'Stoolball',
  'Eric Moussambani',
];

const words = (t: string) => normalize(t).split(' ').filter(Boolean);
/** Is `needle` (as whole words) somewhere in `hay`? Plural endings are ignored. */
function mentions(hay: string, needle: string): boolean {
  const stem = (w: string) => w.replace(/s$/, '');
  const h = hay.toLowerCase().normalize('NFD').replace(/\p{M}+/gu, '').replace(/[^\p{L}\p{N}]+/gu, ' ').split(' ').filter(Boolean).map(stem);
  const n = needle.toLowerCase().normalize('NFD').replace(/\p{M}+/gu, '').replace(/[^\p{L}\p{N}]+/gu, ' ').split(' ').filter(Boolean).map(stem);
  if (!n.length) return false;
  for (let i = 0; i + n.length <= h.length; i++) if (n.every((w, j) => h[i + j] === w)) return true;
  return false;
}

describe('wiki-what content pack', () => {
  it('is a valid pack of at least 150 fill-in-the-blank rows', () => {
    expect(QUESTIONS.length).toBeGreaterThanOrEqual(150);
    expect(new Set(QUESTIONS.map((q) => q.id)).size).toBe(QUESTIONS.length);
    expect(new Set(QUESTIONS.map((q) => q.prompt.trim().toLowerCase())).size).toBe(QUESTIONS.length);
    for (const q of QUESTIONS) {
      expect(q.article.trim(), q.id).not.toBe('');
      // One blank, so the prompt makes sense on its own to someone who writes a fib.
      expect(q.prompt.split(BLANK), q.id).toHaveLength(2);
      expect(q.prompt, q.id).not.toMatch(/which of these|of the following|\bNOT\b/);
      // The answer is short, and not named in the prompt.
      expect(words(q.answer).length, q.id).toBeGreaterThanOrEqual(1);
      expect(q.answer.trim().split(/\s+/).length, q.id).toBeLessThanOrEqual(5);
      expect(mentions(q.prompt.replace(BLANK, ' '), q.answer), `${q.id}: answer named in the prompt`).toBe(false);
      // Four distinct answers: the truth and three house fibs, none of them the truth by another spelling.
      expect(q.fibs, q.id).toHaveLength(3);
      const truth = new Set([q.answer, ...q.alts].map(normalize));
      const fibs = q.fibs.map(normalize);
      expect(new Set(fibs).size, q.id).toBe(3);
      for (const f of fibs) expect(truth.has(f), `${q.id}: house fib reads like the truth`).toBe(false);
      for (const f of q.fibs) expect(f.length, q.id).toBeLessThanOrEqual(40);
      expect(q.alts.every((a) => a.trim()), q.id).toBe(true);
    }
  });

  it('uses no article that Library Liars takes', () => {
    expect(LIBRARY_LIARS_ARTICLES.length).toBeGreaterThanOrEqual(100);
    const mine = new Set(QUESTIONS.map((q) => q.article));
    for (const a of LIBRARY_LIARS_ARTICLES) expect(mine.has(a), a).toBe(false);
  });

  it('never has a bot fib that reads like a real answer', () => {
    for (const q of QUESTIONS) for (const f of BOT_FIBS) expect([q.answer, ...q.alts].map(normalize), `${q.id} ${f}`).not.toContain(normalize(f));
  });
});

describe('wiki-what text rules', () => {
  it('normalizes case, accents, punctuation, spaces, a leading article and a trailing s', () => {
    expect(normalize('the emus.')).toBe(normalize('Emu'));
    expect(normalize('  A   Pig!! ')).toBe(normalize('pigs'));
    expect(normalize('Buñol')).toBe(normalize('bunol'));
    expect(normalize('Fred & Ginger')).toBe(normalize('fred and ginger'));
    expect(normalize('Emus')).not.toBe(normalize('Emu war'));
  });

  it('shows every answer trimmed, single-spaced, capitalized and without one final full stop', () => {
    expect(display('  tall   tale. ')).toBe('Tall tale');
    expect(display('the Emus')).toBe('The Emus');
    expect(display('Done...')).toBe('Done..');
  });
});

function start(n: number, seed: number, settings: Record<string, number> = {}) {
  const h = createHarness({ seed });
  const ids = Array.from({ length: n }, (_, i) => h.join(`P${i + 1}`).id);
  h.room.runHostCommand({ type: 'selectGame', gameId: 'wiki-what' });
  for (const [key, value] of Object.entries(settings)) h.room.runHostCommand({ type: 'setSetting', key, value });
  h.room.runHostCommand({ type: 'start' });
  const st = () => h.room.snapshot().game!.state as WikiState;
  const view = (id: string) => wikiWhat.view(st(), { kind: 'player', id }) as WikiView;
  const screen = () => wikiWhat.view(st(), { kind: 'screen' }) as WikiView;
  const row = (): Question => QUESTIONS.find((x) => x.id === st().qids[st().qi])!;
  const write = (id: string, text: string) => h.room.runAction(id, { type: 'write', q: st().qi, text });
  /** Every writer sends `${id} fib` (different for each writer). */
  const writeAll = () => {
    for (const id of [...st().writers]) write(id, `${id} fib`);
  };
  return { h, ids, st, view, screen, row, write, writeAll };
}

describe('wiki-what truth check', () => {
  it('refuses the real answer and near-matches, and says so only to that writer', () => {
    const { ids, st, view, screen, row, write } = start(4, 3);
    const x = row();
    const [a, b] = ids;
    const tries = [x.answer, x.answer.toUpperCase(), `the ${x.answer.toLowerCase()}.`, `  ${x.answer}  `, ...x.alts];
    for (const t of tries) {
      write(a, t);
      expect(st().fibs[a], t).toBeUndefined();
      expect(view(a).you!.refused, t).toBe(true);
      expect(view(a).you!.sent).toBe(false);
    }
    // Only the writer's own view carries the flag, and no view carries the answer.
    expect(view(b).you!.refused).toBe(false);
    for (const v of [view(a), view(b), screen()]) {
      // As a whole word, so a short answer ("pi") doesn't match inside another word ("pick").
      const answerWord = new RegExp(`\\b${x.answer.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`);
      expect(JSON.stringify(v).toLowerCase()).not.toMatch(answerWord);
      if (!x.prompt.includes(x.article)) expect(JSON.stringify(v)).not.toContain(x.article);
    }
    expect(st().phase).toBe('write');
    write(a, 'A perfectly good fib');
    expect(st().fibs[a]).toBe('A perfectly good fib');
    expect(view(a).you!.refused).toBe(false);
    expect(view(a).you!.sent).toBe(true);
  });

  it('drops a draft that matches the truth at the deadline and submits any other', () => {
    const { h, ids, st, row } = start(4, 4);
    const x = row();
    const [a, b, c] = ids;
    h.room.runAction(a, { type: 'draft', q: st().qi, text: x.answer });
    h.room.runAction(b, { type: 'draft', q: st().qi, text: 'A draft about ducks' });
    expect(st().phase).toBe('write');
    h.runUntil(() => st().phase === 'guess');
    expect(st().opts.flat().some((o) => o.by.includes(a))).toBe(false);
    expect(st().opts.some((o) => o.by.includes(b) && o.text === 'A draft about ducks')).toBe(true);
    expect(st().opts.some((o) => o.by.includes(c))).toBe(false);
    // Nobody wrote the others, so house fibs fill the list up to four.
    expect(st().opts.length).toBeGreaterThanOrEqual(4);
  });

  it('keeps a draft out of every other view and never counts it as done', () => {
    const { ids, st, view, screen, h } = start(3, 8);
    const [a, ...rest] = ids;
    h.room.runAction(a, { type: 'draft', q: st().qi, text: 'ducks in a row' });
    expect(view(a).you!.draft).toBe('ducks in a row');
    for (const id of rest) expect(JSON.stringify(view(id))).not.toContain('ducks');
    expect(JSON.stringify(screen())).not.toContain('ducks');
    expect(screen().voted).toEqual([]);
    expect(st().phase).toBe('write');
  });
});

describe('wiki-what answers', () => {
  it('merges fibs that read the same into one answer credited to every author', () => {
    const { h, ids, st, view, write } = start(5, 5);
    const [a, b, c, d, e] = ids;
    write(a, 'Seven swans');
    write(b, 'the seven swans.');
    write(c, 'Another fib');
    write(d, 'SEVEN   SWAN');
    write(e, 'Yet another');
    expect(st().phase).toBe('guess');
    const merged = st().opts.filter((o) => o.by.length > 1);
    expect(merged).toHaveLength(1);
    expect(merged[0].by.sort()).toEqual([a, b, d].sort());
    expect(merged[0].text).toBe('Seven swans');
    // Truth + 3 distinct fibs, no house fibs needed.
    expect(st().opts).toHaveLength(4);
    const i = st().opts.findIndex((o) => o.by.length > 1);
    for (const id of [a, b, d]) expect(view(id).you!.own).toBe(i);
    // No author of the shared answer can pick it.
    h.room.runAction(b, { type: 'pick', q: st().qi, choice: i });
    expect(st().picks[b]).toBeUndefined();
    h.room.runAction(c, { type: 'pick', q: st().qi, choice: i });
    h.room.runAction(e, { type: 'pick', q: st().qi, choice: i });
    const truth = st().opts.findIndex((o) => o.truth);
    for (const id of [a, b, d]) h.room.runAction(id, { type: 'pick', q: st().qi, choice: truth });
    expect(st().phase).toBe('reveal');
    for (const id of [a, b, d]) expect(st().points[id]).toBe(2 + 2);
    expect(view(a).you!.note).toEqual([
      { pts: 2, why: 'you found the truth' },
      { pts: 2, why: 'your fib fooled 2 guests' },
    ]);
  });

  it('lets a fib that matches a house fib stand in for it', () => {
    const { h, st, row, write } = start(3, 6);
    const x = row();
    const [a, b] = st().writers;
    write(a, x.fibs[0].toUpperCase());
    write(b, 'Something else');
    h.runUntil(() => st().phase === 'guess');
    const texts = st().opts.map((o) => normalize(o.text));
    expect(new Set(texts).size).toBe(texts.length);
    expect(texts).toHaveLength(4);
    expect(st().opts.filter((o) => o.by.includes(a))).toHaveLength(1);
  });

  it('tops up to four answers with house fibs when nobody writes', () => {
    const { h, st, row } = start(3, 7);
    h.runUntil(() => st().phase === 'guess');
    const x = row();
    expect(st().opts).toHaveLength(4);
    expect(st().opts.filter((o) => o.truth)).toHaveLength(1);
    expect(st().opts.filter((o) => !o.truth).map((o) => o.text.toLowerCase()).sort()).toEqual(x.fibs.map((f) => display(f).toLowerCase()).sort());
  });

  it('shows the truth and the fibs in one style', () => {
    const { st, view, write, ids, row } = start(3, 10);
    const x = row();
    write(ids[0], '  a   weird   fib. ');
    write(ids[1], 'lower case fib');
    write(ids[2], 'Another one');
    const shown = view(ids[0]).options!;
    expect(shown).toContain('A weird fib');
    expect(shown).toContain('Lower case fib');
    expect(shown).toContain(display(x.answer));
    for (const t of shown) {
      expect(t).toBe(t.trim());
      expect(t).not.toMatch(/\s{2}|\.$/);
      expect(t[0]).toBe(t[0].toUpperCase());
    }
    void st;
  });
});

describe('wiki-what rules', () => {
  it('scores +2 for the truth and +1 per other guest to a fib, and blocks picking your own', () => {
    const { h, ids, st, view, writeAll } = start(4, 11);
    writeAll();
    expect(st().phase).toBe('guess');
    const truth = st().opts.findIndex((o) => o.truth);
    const fib = st().opts.findIndex((o) => o.by.length === 1);
    const author = st().opts[fib].by[0];
    expect(view(author).you!.own).toBe(fib);
    h.room.runAction(author, { type: 'pick', q: st().qi, choice: fib });
    expect(st().picks[author]).toBeUndefined();
    const others = ids.filter((id) => id !== author);
    for (const id of others.slice(0, 2)) h.room.runAction(id, { type: 'pick', q: st().qi, choice: fib });
    h.room.runAction(others[2], { type: 'pick', q: st().qi, choice: truth });
    h.room.runAction(author, { type: 'pick', q: st().qi, choice: truth });
    expect(st().phase).toBe('reveal');
    expect(st().points[author]).toBe(2 + 2);
    expect(st().points[others[2]]).toBe(2);
    expect(st().points[others[0]] ?? 0).toBe(0);
    expect(view(author).you!.note).toEqual([
      { pts: 2, why: 'you found the truth' },
      { pts: 2, why: 'your fib fooled 2 guests' },
    ]);
    expect(view(others[0]).you!.note).toEqual([]);
  });

  it('plays write, guess and reveal for each question, then ends with no bonus phase', () => {
    const { h, st } = start(3, 12, { questions: 3 });
    const seen: string[] = [];
    h.runUntil(() => {
      const key = `${st().phase}${st().qi}`;
      if (seen[seen.length - 1] !== key) seen.push(key);
      return st().phase === 'done';
    });
    expect(seen).toEqual(['write0', 'guess0', 'reveal0', 'write1', 'guess1', 'reveal1', 'write2', 'guess2', 'reveal2', 'done2']);
    expect(wikiWhat.result(st())).not.toBeNull();
  });

  it('ignores actions made on another question', () => {
    const { h, ids, st } = start(3, 13, { questions: 3 });
    const [late] = ids;
    h.room.runAction(late, { type: 'write', q: 1, text: 'too early' });
    expect(st().fibs[late]).toBeUndefined();
    h.runUntil(() => st().phase === 'guess' && st().qi === 1);
    const open = st().opts.findIndex((o) => !o.by.includes(late));
    // Tapped on question 1, delivered (or resent after a reconnect) during question 2.
    h.room.runAction(late, { type: 'pick', q: 0, choice: open });
    expect(st().picks[late]).toBeUndefined();
    h.room.runAction(late, { type: 'write', q: 0, text: 'too late' });
    expect(st().fibs[late]).toBeUndefined();
    h.room.runAction(late, { type: 'pick', q: 1, choice: open });
    expect(st().picks[late]).toBe(open);
  });

  it('ends the write phase early when every writer has sent, and the guess phase when every guest has picked', () => {
    const { h, ids, st, writeAll } = start(3, 14);
    writeAll();
    expect(st().phase).toBe('guess');
    for (const id of ids) {
      const open = st().opts.findIndex((o) => !o.by.includes(id));
      h.room.runAction(id, { type: 'pick', q: st().qi, choice: open });
    }
    expect(st().phase).toBe('reveal');
  });

  it('never waits on a guest who left', () => {
    const { h, ids, st, write } = start(4, 2);
    const [a, b, c, last] = ids;
    write(a, 'one');
    write(b, 'two');
    write(c, 'three');
    expect(st().phase).toBe('write');
    h.room.runHostCommand({ type: 'kick', playerId: last });
    expect(st().phase).toBe('guess');
    for (const id of [a, b]) h.room.runAction(id, { type: 'pick', q: st().qi, choice: st().opts.findIndex((o) => !o.by.includes(id)) });
    expect(st().phase).toBe('guess');
    h.room.runHostCommand({ type: 'kick', playerId: c });
    expect(st().phase).toBe('reveal');
  });

  it('gives each question up to 8 writers and rotates them evenly', () => {
    const { h, ids, st, view } = start(12, 15, { questions: 6 });
    const count: Record<string, number> = Object.fromEntries(ids.map((id) => [id, 0]));
    for (let q = 0; q < 6; q++) {
      h.runUntil(() => st().phase === 'write' && st().qi === q);
      expect(st().writers).toHaveLength(MAX_WRITERS);
      expect(new Set(st().writers).size).toBe(MAX_WRITERS);
      for (const id of st().writers) count[id]++;
      const idle = ids.find((id) => !st().writers.includes(id))!;
      expect(view(idle).you!.writer).toBe(false);
      // Only the writers are waited on.
      for (const id of st().writers) h.room.runAction(id, { type: 'write', q, text: `${id} fib` });
      expect(st().phase).toBe('guess');
      expect(st().opts).toHaveLength(MAX_WRITERS + 1);
    }
    expect(Math.max(...Object.values(count)) - Math.min(...Object.values(count))).toBeLessThanOrEqual(1);
  });

  it('honors the settings', () => {
    const { st, screen } = start(3, 16, { questions: 4, revealSeconds: 18, writeSeconds: 30, guessSeconds: 15 });
    expect(st().qids).toHaveLength(4);
    expect(st().writeMs).toBe(30_000);
    expect(screen().guessMs).toBe(15_000);
    expect(screen().revealMs).toBe(18_000);
  });
});

describe('wiki-what secrets', () => {
  for (const players of [3, 6, 11]) {
    for (const seed of [1, 2, 3]) {
      it(`hides answers, authors and other fibs until their phase (${players} players, seed ${seed})`, () => {
        const { records } = recordViews<WikiState>(wikiWhat, { players, seed, screen: true });
        const qOf = (s: WikiState) => QUESTIONS.find((x) => x.id === s.qids[s.qi])!;

        // Write: no real answer, accepted spelling, article or fact anywhere, and nobody else's fib.
        const writeLeaks = findLeaks(records, (r) => {
          if (r.state.phase !== 'write') return null;
          const x = qOf(r.state);
          const others = Object.entries(r.state.fibs).filter(([id]) => id !== r.viewerKey).map(([, t]) => t);
          return { exact: [x.answer, ...x.alts, x.article, ...others], text: x.fact ? [x.fact] : [] };
        });
        expect(writeLeaks).toEqual([]);

        // Guess: which answer is real and who wrote what stay out of every view, as do the source and fact.
        const guessLeaks = findLeaks(records, (r) => {
          if (r.state.phase !== 'guess') return null;
          const x = qOf(r.state);
          // Some articles are named in the prompt or are the answer itself, which is public among the options.
          const art = x.article.toLowerCase();
          const named = x.prompt.toLowerCase().includes(art) || r.state.opts.some((o) => o.text.toLowerCase() === art);
          return { exact: ['truth', 'by', 'pickers', ...(named ? [] : [x.article])], text: x.fact ? [x.fact] : [] };
        });
        expect(guessLeaks).toEqual([]);

        // Each guess view is identical whoever else wrote which fib.
        let compared = 0;
        for (const r of records) {
          if (r.state.phase !== 'guess') continue;
          const opts = r.state.opts;
          const others = opts.map((o, i) => (o.by.length && !o.by.includes(r.viewerKey) ? i : -1)).filter((i) => i >= 0);
          if (others.length < 2) continue;
          const alt: WikiState = structuredClone(r.state);
          const [a, b] = others;
          [alt.opts[a].by, alt.opts[b].by] = [opts[b].by, opts[a].by];
          expect(JSON.stringify(wikiWhat.view(alt, r.viewer)), `${r.viewerKey} at step ${r.step}`).toBe(r.json);
          compared++;
        }
        expect(compared).toBeGreaterThan(0);

        // Nobody's view names the truth before the reveal, in the options or in `you`.
        for (const r of records) {
          if (r.state.phase !== 'guess' && r.state.phase !== 'write') continue;
          const v = r.view as WikiView;
          expect(v.reveal).toBeNull();
        }
      });
    }
  }
});
