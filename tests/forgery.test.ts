// Forgery: rules, content invariants and the secret-leak tests (the word and the forger's
// identity must not reach anyone who shouldn't know them before the reveal).
import { describe, expect, it } from 'vitest';
import { createHarness, findLeaks, recordViews, type RoomHarness, type TestClient } from '../src/core/testkit';
import type { CustomPack } from '../src/shared/types';
import forgery, { type ForgeryState, type ForgeryView } from '../src/games/forgery/logic';
import { CATEGORIES } from '../src/games/forgery/content';
import { POINTS, QUEUE_CAP, ROLE_MS, turnQueue } from '../src/games/forgery/rules';
import { looseGuess, GUESS_WORDS, normalizeGuess, suggestWords } from '../src/games/forgery/words';

// ---------- content ----------

describe('forgery content', () => {
  // Strings that appear in views: a word hidden inside one would be a false leak.
  const viewLiterals = 'role draw vote guess reveal done artist forger escaped stolen caught void category';

  it('has enough categories and words', () => {
    expect(CATEGORIES.length).toBeGreaterThanOrEqual(30);
    for (const c of CATEGORIES) expect(c.words.length, c.title).toBeGreaterThanOrEqual(8);
  });

  it('keeps words clean, unique per category and out of the strings views carry', () => {
    for (const c of CATEGORIES) {
      expect(new Set(c.words).size, c.title).toBe(c.words.length);
      for (const w of c.words) {
        expect(w, w).toMatch(/^[a-z]+( [a-z]+)*$/);
        expect(w.length, w).toBeGreaterThanOrEqual(4);
        expect(c.title.toLowerCase(), `${w} in title`).not.toContain(w);
        expect(viewLiterals, w).not.toContain(w);
        // asset ids are hex: a word made only of a-f could appear inside one by chance
        expect(w.replace(/ /g, ''), w).not.toMatch(/^[a-f]+$/);
      }
    }
  });
});

describe('forgery guess list', () => {
  it('holds every secret word, so the right answer can always be typed', () => {
    for (const c of CATEGORIES) for (const w of c.words) expect(GUESS_WORDS, w).toContain(w);
  });

  it('is long, clean and unique', () => {
    expect(GUESS_WORDS.length).toBeGreaterThanOrEqual(1000);
    expect(new Set(GUESS_WORDS).size).toBe(GUESS_WORDS.length);
    for (const w of GUESS_WORDS) expect(w, w).toMatch(/^[a-z]+( [a-z]+)*$/);
  });

  it('suggests words that start with what was typed first, then words that contain it', () => {
    const got = suggestWords('Pan', 50);
    expect(got.length).toBeGreaterThan(1);
    const firstContaining = got.findIndex((w) => !w.startsWith('pan'));
    if (firstContaining >= 0) for (const w of got.slice(firstContaining)) expect(w).not.toMatch(/^pan/);
    expect(suggestWords('')).toEqual([]);
    expect(normalizeGuess('  Hot   DOG ')).toBe('hot dog');
  });
});

// ---------- manual rounds ----------

interface Rig {
  h: RoomHarness;
  clients: TestClient[];
  screen: TestClient;
  st(): ForgeryState;
  act(id: string, action: unknown): void;
}

function rig(n: number, seed = 1, pack?: CustomPack): Rig {
  const h = createHarness({ seed });
  const screen = h.join('Screen', { role: 'screen' });
  const clients = Array.from({ length: n }, (_, i) => h.join(`P${i + 1}`));
  expect(h.room.runHostCommand({ type: 'selectGame', gameId: 'forgery' })).toBeNull();
  if (pack) expect(h.room.runHostCommand({ type: 'setPack', gameId: 'forgery', pack })).toBeNull();
  expect(h.room.runHostCommand({ type: 'start' })).toBeNull();
  const st = () => h.room.snapshot().game!.state as ForgeryState;
  // Stamps the current round and turn, as a phone would; an action that carries its own keeps it.
  const stamp = (a: object) => {
    const { type } = a as { type: string };
    if (type === 'ink') return a;
    const { round, turn } = st();
    return { round, ...(type === 'stroke' && { turn }), ...a };
  };
  return { h, clients, screen, st, act: (id, a) => void h.room.runAction(id, stamp(a as object)) };
}

const STROKE = { type: 'stroke', stroke: { c: '#ffffff', w: 14, p: [10, 10, 200, 150] } };

/** Lets the role card run its 5 seconds. */
function toDraw(r: Rig): void {
  r.h.runUntil(() => r.st().phase !== 'role');
}

function drawAll(r: Rig): void {
  toDraw(r);
  while (r.st().phase === 'draw') r.act(r.st().turns[r.st().turn], STROKE);
}

function voteAll(r: Rig, pick: (voter: string) => string): void {
  for (const id of r.st().playerIds) r.act(id, { type: 'vote', target: pick(id) });
}

describe('forgery rules', () => {
  it('draws as many lines each as the host picks', () => {
    const h = createHarness();
    h.join('Screen', { role: 'screen' });
    for (let i = 1; i <= 4; i++) h.join(`P${i}`);
    expect(h.room.runHostCommand({ type: 'selectGame', gameId: 'forgery' })).toBeNull();
    expect(h.room.runHostCommand({ type: 'setSetting', key: 'laps', value: 1 })).toBeNull();
    expect(h.room.runHostCommand({ type: 'start' })).toBeNull();
    const { turns, playerIds } = h.room.snapshot().game!.state as ForgeryState;
    expect([...turns].sort()).toEqual([...playerIds].sort());
  });

  it('plays two laps of single strokes in the voter-visible seat colors', () => {
    const r = rig(4);
    const s0 = r.st();
    expect(s0.turns).toHaveLength(8);
    drawAll(r);
    const s = r.st();
    expect(s.phase).toBe('vote');
    expect(s.strokes).toHaveLength(8);
    const asset = r.h.room.getAsset(s.strokes[0].id!) as { strokes: Array<{ c: string }> };
    expect(asset.strokes).toHaveLength(1);
    expect(asset.strokes[0].c).toBe(s.colors[s.strokes[0].by]); // forced to the seat color, whatever the client sent
  });

  it('ignores strokes from anyone but the current drawer', () => {
    const r = rig(3);
    toDraw(r);
    const drawer = r.st().turns[0];
    const other = r.st().playerIds.find((id) => id !== drawer)!;
    r.act(other, STROKE);
    expect(r.st().turn).toBe(0);
    r.act(drawer, STROKE);
    expect(r.st().turn).toBe(1);
  });

  it('opens every round with a timed role phase in which nobody can draw', () => {
    const r = rig(4);
    const s = r.st();
    expect(s.phase).toBe('role');
    expect(s.deadline! - r.h.clock.now()).toBe(ROLE_MS);
    r.act(s.turns[0], STROKE);
    expect(r.st().strokes).toHaveLength(0);
    r.h.step();
    expect(r.st().phase).toBe('draw');
    expect(r.st().turn).toBe(0);
    // every round, not just the first
    r.h.runUntil(() => r.st().phase === 'reveal');
    r.h.runUntil(() => r.st().round === 2);
    expect(r.st().phase).toBe('role');
  });

  it('shows every phone its own role card: same shape for both roles, the word only to artists', () => {
    const r = rig(4);
    const { forger, word, playerIds } = r.st();
    const keys = (id: string) => Object.keys((r.clients.find((c) => c.id === id)!.view() as ForgeryView).you!).sort();
    for (const id of playerIds) {
      const v = r.clients.find((c) => c.id === id)!.view() as ForgeryView;
      expect(v.phase).toBe('role');
      expect(v.you!.role).toBe(id === forger ? 'forger' : 'artist');
      expect(v.you!.word).toBe(id === forger ? null : word);
      expect(keys(id)).toEqual(keys(forger));
    }
    const tv = r.screen.view() as ForgeryView;
    expect(tv.you).toBeNull();
    expect(JSON.stringify(tv).toLowerCase()).not.toContain(word);
  });

  it('skips a turn on timeout', () => {
    const r = rig(3);
    toDraw(r);
    r.h.step();
    expect(r.st().strokes).toEqual([{ by: r.st().turns[0], id: null }]);
    expect(r.st().turn).toBe(1);
  });

  it('escaped: a tie for first accuses nobody and the forger scores', () => {
    const r = rig(4);
    drawAll(r);
    const { forger, playerIds } = r.st();
    const [a0, a1, a2] = playerIds.filter((id) => id !== forger);
    const picks: Record<string, string> = { [forger]: a0, [a0]: a1, [a1]: a0, [a2]: a1 }; // a0: 2, a1: 2
    voteAll(r, (v) => picks[v]);
    const s = r.st();
    expect(s.accused).toBeNull();
    expect(s.outcome).toBe('escaped');
    expect(s.gain[forger]).toBe(POINTS.escaped);
  });

  it('caught and wrong guess: artists score, forger does not', () => {
    const r = rig(4);
    drawAll(r);
    const { forger, playerIds, category, word } = r.st();
    const artists = playerIds.filter((id) => id !== forger);
    voteAll(r, (v) => (v === forger ? artists[0] : forger));
    expect(r.st().phase).toBe('guess');
    const wrong = CATEGORIES[category].words.find((w) => w !== word)!;
    r.act(forger, { type: 'guess', word: wrong });
    const s = r.st();
    expect(s.outcome).toBe('caught');
    for (const a of artists) expect(s.gain[a]).toBe(POINTS.caught + POINTS.sharpEye);
    expect(s.gain[forger]).toBeUndefined();
  });

  it('caught but right guess steals the win', () => {
    const r = rig(4);
    drawAll(r);
    const { forger, playerIds, word } = r.st();
    const artists = playerIds.filter((id) => id !== forger);
    voteAll(r, (v) => (v === forger ? artists[0] : forger));
    r.act(forger, { type: 'guess', word });
    const s = r.st();
    expect(s.outcome).toBe('stolen');
    expect(s.gain[forger]).toBe(POINTS.stolen);
    for (const a of artists) expect(s.gain[a]).toBe(POINTS.sharpEye);
  });

  it('only the caught forger can guess; typing the word in any case and spacing still steals the win', () => {
    const r = rig(3);
    drawAll(r);
    const { forger, playerIds } = r.st();
    const artists = playerIds.filter((id) => id !== forger);
    voteAll(r, (v) => (v === forger ? artists[0] : forger));
    r.act(artists[0], { type: 'guess', word: r.st().word });
    expect(r.st().phase).toBe('guess');
    r.act(forger, { type: 'guess', word: '   ' });
    expect(r.st().phase).toBe('guess');
    r.act(forger, { type: 'guess', word: `  ${r.st().word.toUpperCase().replace(/ /g, '   ')} ` });
    expect(r.st().outcome).toBe('stolen');
  });

  it('rotates the forger and ends after min(players, 4) rounds', () => {
    const r = rig(3);
    const forgers: string[] = [];
    for (let i = 0; i < 3; i++) {
      forgers.push(r.st().forger);
      r.h.runUntil(() => r.st().phase === 'reveal' || r.h.lobby().phase === 'results');
      r.h.runUntil(() => r.st().round > i + 1 || r.h.lobby().phase === 'results');
    }
    expect(new Set(forgers).size).toBe(3);
    expect(r.h.lobby().phase).toBe('results');
  });

  it('voids the round when the forger leaves, and never stalls', () => {
    const r = rig(4);
    toDraw(r);
    const forger = r.st().forger;
    r.h.room.runHostCommand({ type: 'kick', playerId: forger });
    const s = r.st();
    expect(s.phase).toBe('reveal');
    expect(s.outcome).toBe('void');
    expect(Object.keys(s.gain)).toHaveLength(0);
    r.h.runUntil(() => r.h.lobby().phase === 'results');
  });

  it('deals the round again when the forger leaves before anything is drawn', () => {
    const r = rig(4);
    const forger = r.st().forger;
    r.h.room.runHostCommand({ type: 'kick', playerId: forger });
    expect(r.st()).toMatchObject({ round: 1, phase: 'role', outcome: null });
    expect(r.st().forger).not.toBe(forger);
    expect(r.st().turns).not.toContain(forger);
  });

  it('drops a stroke or a vote that arrives after its moment has passed', () => {
    const r = rig(4);
    toDraw(r);
    const { turns } = r.st();
    r.act(turns[0], STROKE);
    r.act(turns[1], { ...STROKE, turn: 0 }); // sent during the turn before theirs
    expect(r.st().turn).toBe(1);
    drawAll(r);
    r.act(turns[0], { type: 'vote', round: 0, target: turns[1] });
    expect(r.st().votes).toEqual({});
  });

  it('skips the drawer who leaves', () => {
    const r = rig(5);
    toDraw(r);
    const drawer = r.st().turns[0];
    if (drawer === r.st().forger) return; // forger leaving voids the round instead (covered above)
    r.h.room.runHostCommand({ type: 'kick', playerId: drawer });
    expect(r.st().strokes[0]).toEqual({ by: drawer, id: null });
    expect(r.st().turns[r.st().turn]).not.toBe(drawer);
  });

  it('gives each player their own points lines, with a reason per source, and nobody else\'s', () => {
    const r = rig(4);
    drawAll(r);
    const { forger, playerIds } = r.st();
    const artists = playerIds.filter((id) => id !== forger);
    voteAll(r, (v) => (v === forger ? artists[0] : forger));
    r.act(forger, { type: 'guess', word: CATEGORIES[r.st().category].words.find((w) => w !== r.st().word)! });
    expect(r.st().phase).toBe('reveal');
    const mine = (id: string) => (r.clients.find((c) => c.id === id)!.view() as ForgeryView).mine;
    for (const a of artists) {
      expect(mine(a)).toEqual([
        { pts: POINTS.sharpEye, why: 'you spotted the forger' },
        { pts: POINTS.caught, why: 'the forger was caught' },
      ]);
    }
    expect(mine(forger)).toEqual([]);
    expect((r.screen.view() as ForgeryView).mine).toEqual([]);
    // the lines add up to the points awarded
    for (const a of artists) expect(mine(a).reduce((n, l) => n + l.pts, 0)).toBe(r.st().gain[a]);
  });

  it('says the forger escaped, with the escape bonus line', () => {
    const r = rig(3);
    drawAll(r);
    const { forger, playerIds } = r.st();
    const artists = playerIds.filter((id) => id !== forger);
    voteAll(r, (v) => (v === artists[0] ? artists[1] : artists[0]));
    expect(r.st().outcome).toBe('escaped');
    expect((r.clients.find((c) => c.id === forger)!.view() as ForgeryView).mine).toEqual([{ pts: POINTS.escaped, why: 'you escaped' }]);
  });

  it('submits the forger\'s autosaved guess when time runs out, and never shows it', () => {
    const r = rig(4);
    drawAll(r);
    const { forger, playerIds, word } = r.st();
    const artists = playerIds.filter((id) => id !== forger);
    voteAll(r, (v) => (v === forger ? artists[0] : forger));
    r.act(forger, { type: 'draft', word });
    r.act(artists[0], { type: 'draft', word: 'something else' }); // not the forger: ignored
    expect(r.st().phase).toBe('guess'); // a draft never ends the phase
    for (const c of [r.screen, ...r.clients]) expect(JSON.stringify(c.view())).not.toContain('guessDraft');
    r.h.runUntil(() => r.st().phase === 'reveal');
    expect(r.st().outcome).toBe('stolen');
    expect(r.st().guess).toBe(word);
    // a draft that is not a real word is not submitted
    r.h.runUntil(() => r.st().round === 2);
    drawAll(r);
    const s2 = r.st();
    voteAll(r, (v) => (v === s2.forger ? s2.playerIds.find((id) => id !== s2.forger)! : s2.forger));
    r.act(s2.forger, { type: 'draft', word: 'zzzz not a word' });
    r.h.runUntil(() => r.st().phase === 'reveal');
    expect(r.st().guess).toBeNull();
    expect(r.st().outcome).toBe('caught');
  });

  it('ignores a stale draft after the guess is in', () => {
    const r = rig(3);
    drawAll(r);
    const { forger, playerIds } = r.st();
    const artists = playerIds.filter((id) => id !== forger);
    voteAll(r, (v) => (v === forger ? artists[0] : forger));
    const wrong = CATEGORIES[r.st().category].words.find((w) => w !== r.st().word)!;
    r.act(forger, { type: 'guess', word: wrong });
    r.act(forger, { type: 'draft', word: r.st().word });
    expect(r.st().guessDraft).toBeNull();
    expect(r.st().outcome).toBe('caught');
  });
});

// ---------- custom packs ----------

describe('forgery with a custom pack', () => {
  // Proper nouns, capitals, accents and hyphens: none of these are on the built-in list.
  const WORDS = ['Golden Gate', 'Crème Brûlée', 'Spider-Man', 'Route 66'];
  const pack: CustomPack = { v: 1, gameId: 'forgery', name: 'Ours', slots: { categories: Array.from({ length: 6 }, (_, i) => [`Group ${i + 1}`, ...WORDS]) } };

  /** A round where the forger has been caught and is about to guess. */
  function caught(seed: number) {
    const r = rig(4, seed, pack);
    drawAll(r);
    const { forger, playerIds, word } = r.st();
    const artist = playerIds.find((id) => id !== forger)!;
    voteAll(r, (v) => (v === forger ? artist : forger));
    const phone = r.clients.find((c) => c.id === forger)!;
    return { r, forger, word, phone, view: () => phone.view() as ForgeryView };
  }

  it('lets the caught forger win with the word typed any reasonable way', () => {
    const typed: Record<string, string> = { 'Golden Gate': 'golden gate', 'Crème Brûlée': 'creme  brulee', 'Spider-Man': ' spiderman ', 'Route 66': 'route 66' };
    for (const seed of [1, 2, 3, 4, 5]) {
      const { r, forger, word, view } = caught(seed);
      expect(view().freeGuess).toBe(true);
      r.act(forger, { type: 'guess', word: typed[word] });
      expect(r.st().outcome, word).toBe('stolen');
    }
    const wrong = caught(1);
    wrong.r.act(wrong.forger, { type: 'guess', word: 'Golden Retriever' });
    expect(wrong.r.st()).toMatchObject({ outcome: 'caught', guess: 'Golden Retriever' });
  });

  it('forgives accents, but not a different letter in scripts that write letters as marks', () => {
    for (const [a, b] of [['Café', 'CAFE'], ['İzmir', 'izmir'], ['كِتاب', 'كتاب']]) expect(looseGuess(a), a).toBe(looseGuess(b));
    for (const [a, b] of [['दिन', 'दान'], ['が', 'か'], ['ビール', 'ビル'], ['❤️', '🍕']]) expect(looseGuess(a), a).not.toBe(looseGuess(b));
  });

  it('submits the autosaved guess on time out, and shows the forger no word from the pack before the reveal', () => {
    const { r, forger, word, phone } = caught(1);
    r.act(forger, { type: 'draft', word: word.toUpperCase() });
    r.h.runUntil(() => r.st().phase === 'reveal');
    expect(r.st().outcome).toBe('stolen');
    const before = phone.all('view').map((m) => m.gameView as ForgeryView | null).filter((v) => v && v.phase !== 'reveal' && v.phase !== 'done') as ForgeryView[];
    expect(before.some((v) => v.phase === 'guess')).toBe(true);
    for (const v of before) {
      for (const w of WORDS) expect(JSON.stringify(v).toLowerCase()).not.toContain(w.toLowerCase());
    }
  });
});

// ---------- secrets ----------

const SEEDS = [1, 2, 3, 4, 5];
const COUNTS = [3, 5, 8];

describe('forgery secret leaks', () => {
  for (const players of COUNTS) {
    for (const seed of SEEDS) {
      it(`${players} players, seed ${seed}: word and forger stay hidden until they should not`, () => {
        const { records } = recordViews<ForgeryState>(forgery, { players, seed, screen: true });
        const prePhase = (r: { state: ForgeryState }) => r.state.phase === 'role' || r.state.phase === 'draw' || r.state.phase === 'vote';

        // 1. The forger never sees the word while drawing or voting.
        const forgerLeaks = findLeaks(records, (r) =>
          r.viewerKey === r.state.forger && prePhase(r) ? { text: [r.state.word] } : null,
        );
        expect(forgerLeaks).toEqual([]);

        // 2. The screen never shows the word before the reveal (the pick-list goes to the forger only).
        const screenLeaks = findLeaks(records, (r) =>
          r.viewerKey === 'screen' && r.state.phase !== 'reveal' && r.state.phase !== 'done' ? { text: [r.state.word] } : null,
        );
        expect(screenLeaks).toEqual([]);

        // 3. Nobody but the forger can tell who the forger is before the reveal:
        //    no view names the role, and each view is identical whoever the forger is.
        const roleLeaks = findLeaks(records, (r) =>
          r.viewerKey !== r.state.forger && prePhase(r) ? { exact: ['forger'] } : null,
        );
        expect(roleLeaks).toEqual([]);
        let compared = 0;
        for (const r of records) {
          if (r.viewerKey === r.state.forger || !prePhase(r)) continue;
          const swap = r.state.playerIds.find((id) => id !== r.state.forger && id !== r.viewerKey);
          if (!swap) continue;
          const alt: ForgeryState = { ...structuredClone(r.state), forger: swap };
          expect(JSON.stringify(forgery.view(alt, r.viewer)), `${r.viewerKey} at step ${r.step}`).toBe(r.json);
          compared++;
        }
        expect(compared).toBeGreaterThan(0);

        // 3b. The forger's autosaved guess is never in any view.
        for (const r of records) expect(r.json).not.toContain('guessDraft');

        // 4. No word list is ever sent: the guess is typed, so nothing in a view narrows it.
        for (const r of records) expect(r.view).not.toHaveProperty('options');
      });
    }
  }

  it('live ink carries no secrets and looks the same for every drawer', () => {
    const r = rig(4, 3);
    const word = r.st().word;
    const forger = r.st().forger;
    const all = [r.screen, ...r.clients];
    toDraw(r);
    while (r.st().phase === 'draw') {
      const drawer = r.st().turns[r.st().turn];
      r.act(drawer, { type: 'ink', pts: [10, 10, 40, 40, 80, 60] });
      r.act(drawer, STROKE);
    }
    const payloads = all.flatMap((c) => c.all('ephemeral').map((m) => m.payload as Record<string, unknown>));
    expect(payloads.length).toBeGreaterThan(0);
    for (const p of payloads) {
      expect(Object.keys(p).sort()).toEqual(['by', 'k', 'pts', 'round', 'turn']);
      expect(JSON.stringify(p).toLowerCase()).not.toContain(word.toLowerCase());
    }
    // the forger's ink is indistinguishable in shape from an artist's
    const forgerInk = payloads.find((p) => p.by === forger);
    const artistInk = payloads.find((p) => p.by !== forger);
    expect(Object.keys(forgerInk!).sort()).toEqual(Object.keys(artistInk!).sort());
    // the drawer does not get their own echo
    const drawerClient = r.clients.find((c) => c.id === forger)!;
    expect(drawerClient.all('ephemeral').every((m) => (m.payload as { by: string }).by !== forger)).toBe(true);
  });
});

describe('forgery turn queue', () => {
  it('shows the whole lap when every player fits, and a centered rotating window when there are too many', () => {
    const small = ['a', 'b', 'c', 'd'];
    const smallTurns = [...small, ...small];
    expect(turnQueue(smallTurns, 2, [{ id: '1' }, { id: '2' }], 2)).toEqual([
      { id: 'a', turnAt: 0, state: 'done', skipped: false },
      { id: 'b', turnAt: 1, state: 'done', skipped: false },
      { id: 'c', turnAt: 2, state: 'now', skipped: false },
      { id: 'd', turnAt: 3, state: 'next', skipped: false },
    ]);

    const big = Array.from({ length: 12 }, (_, i) => `p${i}`);
    const bigTurns = [...big, ...big];
    const atStart = turnQueue(bigTurns, 0, [], 2);
    expect(atStart).toHaveLength(QUEUE_CAP);
    expect(atStart.map((s) => s.id)).toEqual(['p9', 'p10', 'p11', 'p0', 'p1', 'p2', 'p3']);
    expect(atStart.map((s) => s.state)).toEqual(['next', 'next', 'next', 'now', 'next', 'next', 'next']);

    const mid = Math.floor(QUEUE_CAP / 2);
    const lap2 = turnQueue(bigTurns, 12, Array.from({ length: 12 }, () => ({ id: 'x' })), 2);
    expect(lap2[mid]).toEqual({ id: 'p0', turnAt: 12, state: 'now', skipped: false });
    expect(lap2.slice(0, mid).map((s) => `${s.id}:${s.state}`)).toEqual(['p9:done', 'p10:done', 'p11:done']);
    expect(lap2.slice(mid + 1).map((s) => `${s.id}:${s.state}`)).toEqual(['p1:next', 'p2:next', 'p3:next']);
  });
});
