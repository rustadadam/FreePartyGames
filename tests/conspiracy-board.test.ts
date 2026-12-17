// Conspiracy Board invariants: content pack, uploads, Lead Suspect derangement, distinct item pairs,
// labelled strings, name and zero-edge drafts, write-before-mark order, the Mastermind cast pick,
// secret leaks, ranked Top-3 voting, non-advancing board discard, show->vote pacing, leavers, bots.
import { describe, expect, it } from 'vitest';
import game, { castOf, type CbState, type CbView } from '../src/games/conspiracy-board/logic';
import {
  BOT_GRAND_STORIES,
  BOT_LEAK_HEADLINES,
  HOUSE_CARDS,
  ITEM_CARDS,
  PERSON_CARDS,
} from '../src/games/conspiracy-board/content';
import {
  EDGE_LABELS,
  GRAND_PTS_PER_VOTE,
  MAX_DATA_URL_CHARS,
  MAX_LABEL_CHARS,
  MAX_MARK_STROKES,
  MAX_STORY_CHARS,
  MAX_TOP_CASES,
  SUSPECT_NODE,
  boardShowMs,
  controlSpots,
  grandShowMs,
  isConnectedToSuspect,
  placeEdgeTags,
  tagLines,
} from '../src/games/conspiracy-board/rules';
import { contentId } from '../src/core/hash';
import { Rng } from '../src/core/rng';
import type { GameCtx } from '../src/core/game';
import { findLeaks, recordViews, simulateGame } from '../src/core/testkit';

function fakeCtx(seed = 7) {
  const timers = new Map<string, number>();
  const assets = new Map<string, unknown>();
  let t = 10_000;
  let cur: CbState;
  const ctx: GameCtx = {
    rng: new Rng(seed),
    now: () => t,
    setTimer: (k, ms) => void timers.set(k, t + ms),
    clearTimer: (k) => void timers.delete(k),
    timerAt: (k) => timers.get(k) ?? null,
    putAsset: (d) => {
      const id = contentId(d);
      assets.set(id, d);
      return id;
    },
    getAsset: (id) => assets.get(id),
    broadcastEphemeral() {},
    log() {},
  };
  return {
    ctx,
    timers,
    assets,
    setState: (s: CbState) => (cur = s),
    fire: (key: string) => {
      const due = timers.get(key);
      if (due !== undefined) t = Math.max(t, due);
      game.onTimer!(cur, ctx, key);
    },
  };
}

const ids = (n: number) => Array.from({ length: n }, (_, i) => `p${i}`);
const roster = (n: number) => ids(n).map((id) => ({ id, name: id.toUpperCase(), color: '#ffffff', isBot: false }));
const redStroke = [{ c: '#c81e32', w: 12, p: [120, 120, 420, 420, 620, 220] }];

/** Everyone snaps a suspect and a clue (house cards), which lands the room in `connect`. */
function toConnect(f: ReturnType<typeof fakeCtx>, s: CbState, n: number) {
  for (const p of ids(n)) {
    game.onAction(s, f.ctx, p, { type: 'house', round: 0, step: 'person' });
    game.onAction(s, f.ctx, p, { type: 'lockClue', round: 0, step: 'person', label: `P-${p}` });
  }
  for (const p of ids(n)) {
    game.onAction(s, f.ctx, p, { type: 'house', round: 0, step: 'item' });
    game.onAction(s, f.ctx, p, { type: 'lockClue', round: 0, step: 'item', label: `I-${p}` });
  }
}

const twoClues = (label = 0) => ({
  placed: [
    { idx: 0, x: 250, y: 700, s: 1, r: -4 },
    { idx: 1, x: 750, y: 700, s: 1, r: 4 },
  ],
  edges: [
    [SUSPECT_NODE, 0, label],
    [0, 1, label],
  ] as Array<[number, number, number]>,
});

describe('conspiracy-board content and timing', () => {
  it('has enough cards, bot lines up to the limit (some 140+), 16 distinct string phrases and a 4-player minimum', () => {
    expect(game.manifest.minPlayers).toBe(4);
    expect(PERSON_CARDS.length).toBeGreaterThanOrEqual(12);
    expect(ITEM_CARDS.length).toBeGreaterThanOrEqual(24);
    expect(new Set(HOUSE_CARDS.map((c) => c.id)).size).toBe(HOUSE_CARDS.length);
    expect(new Set(HOUSE_CARDS.map((c) => c.label)).size).toBe(HOUSE_CARDS.length);
    for (const lines of [BOT_LEAK_HEADLINES, BOT_GRAND_STORIES]) {
      for (const l of lines) expect(l.length).toBeLessThanOrEqual(MAX_STORY_CHARS);
      expect(lines.filter((l) => l.length >= 140).length).toBeGreaterThanOrEqual(5);
    }
    expect(EDGE_LABELS).toHaveLength(16);
    expect(new Set(EDGE_LABELS).size).toBe(16);
    for (const l of EDGE_LABELS) {
      expect(l.length).toBeLessThanOrEqual(MAX_LABEL_CHARS);
      expect(tagLines(l).length).toBeLessThanOrEqual(2); // a tag is one or two lines, wrapped between words
    }
  });

  it('paces showcases: boards 9 s up to 6 players easing to 7 s at 12, Masterminds 8 s easing to 6 s', () => {
    expect(boardShowMs(4)).toBe(9_000);
    expect(boardShowMs(6)).toBe(9_000);
    expect(boardShowMs(12)).toBe(7_000);
    expect(grandShowMs(6)).toBe(8_000);
    expect(grandShowMs(12)).toBe(6_000);
    for (let n = 4; n < 12; n++) {
      expect(boardShowMs(n + 1)).toBeLessThanOrEqual(boardShowMs(n));
      expect(grandShowMs(n + 1)).toBeLessThanOrEqual(grandShowMs(n));
    }
  });

  it('places the tags of strings leaving one card apart from each other', () => {
    const at: Record<number, { x: number; y: number }> = { [-1]: { x: 500, y: 195 }, 0: { x: 195, y: 655 }, 1: { x: 500, y: 725 }, 2: { x: 805, y: 655 } };
    const spots = placeEdgeTags([[-1, 0, 8], [-1, 1, 14], [-1, 2, 15]], (n) => at[n] ?? null);
    for (let i = 0; i < 3; i++)
      for (let j = i + 1; j < 3; j++) expect(Math.hypot(spots[i]!.x - spots[j]!.x, spots[i]!.y - spots[j]!.y)).toBeGreaterThan(120);
    expect(placeEdgeTags([[-1, 5, 0]], () => null)).toEqual([null]);
  });

  it('keeps a selected card\'s three buttons apart, off the card and inside the board', () => {
    for (const [x, y, s, r] of [[500, 500, 1, 0], [100, 100, 0.9, -4], [900, 900, 1.4, 20], [500, 80, 1, 0], [920, 500, 2, 45]]) {
      const c = controlSpots({ x, y, s, r });
      const spots = [c.grip, c.remove, c.link];
      for (const a of spots) {
        expect(a.left).toBeGreaterThanOrEqual(0);
        expect(a.left).toBeLessThanOrEqual(100);
        expect(a.top).toBeGreaterThanOrEqual(0);
        expect(a.top).toBeLessThanOrEqual(100);
      }
      for (let i = 0; i < 3; i++)
        for (let j = i + 1; j < 3; j++) expect(Math.hypot(spots[i].left - spots[j].left, spots[i].top - spots[j].top)).toBeGreaterThan(10);
    }
  });
});

describe('conspiracy-board upload validation and hand dealing', () => {
  it('validates webp/jpeg uploads for people and clues only, and keeps raw dataUrls out of state/views', () => {
    const validWebp = 'data:image/webp;base64,UklGRh4AAABXRUJQVlA4TBEAAAAvAAAAAAfQ//73v/+BiOh/AAA=';
    const validJpeg = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAA==';

    expect(game.actionSchema.safeParse({ type: 'upload', round: 0, step: 'person', dataUrl: validWebp }).success).toBe(true);
    expect(game.actionSchema.safeParse({ type: 'upload', round: 0, step: 'item', dataUrl: validJpeg }).success).toBe(true);
    // The Mastermind is picked from the cast now: no third upload.
    expect(game.actionSchema.safeParse({ type: 'upload', round: 2, step: 'grand', dataUrl: validWebp }).success).toBe(false);
    expect(game.actionSchema.safeParse({ type: 'house', round: 0, step: 'grand' }).success).toBe(false);

    expect(game.actionSchema.safeParse({ type: 'upload', round: 0, step: 'person', dataUrl: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUg==' }).success).toBe(false);
    expect(game.actionSchema.safeParse({ type: 'upload', round: 0, step: 'person', dataUrl: 'https://example.com/photo.webp' }).success).toBe(false);
    expect(
      game.actionSchema.safeParse({
        type: 'upload',
        round: 0,
        step: 'person',
        dataUrl: `data:image/webp;base64,${'A'.repeat(MAX_DATA_URL_CHARS)}`,
      }).success,
    ).toBe(false);

    const f = fakeCtx();
    const s = game.setup(f.ctx, roster(4), game.defaultSettings);
    f.setState(s);
    game.onAction(s, f.ctx, 'p0', { type: 'upload', round: 0, step: 'person', dataUrl: validWebp });
    expect(s.slots.p0?.kind).toBe('upload');
    const assetId = (s.slots.p0 as { kind: 'upload'; assetId: string }).assetId;
    expect(f.assets.get(assetId)).toBe(validWebp);
    expect(JSON.stringify(s)).not.toContain(validWebp);
    expect(JSON.stringify(game.view(s, { kind: 'player', id: 'p0' }))).not.toContain(validWebp);
    expect(JSON.stringify(game.view(s, { kind: 'player', id: 'p1' }))).not.toContain(assetId);
  });

  for (const n of [4, 5, 8, 12]) {
    it(`deals a distinct other Lead Suspect, 1 other Person and 2 Items, no two boards sharing an item pair (${n} players)`, () => {
      const f = fakeCtx(19 + n);
      const s = game.setup(f.ctx, roster(n), game.defaultSettings);
      f.setState(s);
      toConnect(f, s, n);
      expect(s.phase).toBe('connect');

      expect(new Set(s.cases.map((c) => c.lead.label)).size).toBe(n);
      const pairs = new Set<string>();
      const uses = new Map<string, number>();
      for (const c of s.cases) {
        expect(c.lead.label).not.toBe(`P-${c.builder}`);
        expect(c.hand).toHaveLength(3);
        expect(c.hand[0].kind).toBe('person');
        expect(c.hand[0].label).not.toBe(c.lead.label);
        expect(c.hand[1].kind).toBe('item');
        expect(c.hand[2].kind).toBe('item');
        pairs.add([c.hand[1].label, c.hand[2].label].sort().join('|'));
        for (const it of [c.hand[1], c.hand[2]]) uses.set(it.label, (uses.get(it.label) ?? 0) + 1);
      }
      expect(pairs.size).toBe(n);
      expect(uses.size).toBe(n);
      for (const k of uses.values()) expect(k).toBe(2);
    });
  }
});

describe('conspiracy-board secrets and views', () => {
  for (const players of [4, 6, 12]) {
    it(`hides unpublished submissions, drafts, and author identities before reveal (${players} players)`, () => {
      const { records } = recordViews<CbState>(game, { players, seed: players, screen: true });

      const leaks = findLeaks(records, (r) => {
        const s = r.state;
        const me = r.viewer.kind === 'player' ? r.viewer.id : null;

        if (s.phase === 'drop-person' || s.phase === 'drop-item') {
          const otherAssets = Object.entries(s.slots)
            .filter(([pid]) => pid !== me && s.slots[pid])
            .map(([, e]) => (e!.kind === 'upload' ? e!.assetId : e!.cardId));
          return otherAssets.length ? { exact: otherAssets } : null;
        }

        if (s.phase === 'write') {
          const others = Object.entries(s.writeInbox)
            .filter(([pid]) => pid !== me)
            .map(([, txt]) => txt);
          return others.length ? { exact: others } : null;
        }

        if (s.phase === 'mark') {
          const others = Object.entries(s.markInbox)
            .filter(([pid]) => pid !== me)
            .map(([, aid]) => aid)
            .filter((x): x is string => Boolean(x));
          // Every story is fixed by now, but only its writer reads it back.
          const mine = s.cases.find((c) => c.annotator === me)?.story;
          const stories = s.cases.filter((c) => c.annotator !== me && c.story !== mine).map((c) => c.story);
          return others.length || stories.length ? { exact: [...others, ...stories] } : null;
        }

        if (s.phase === 'grand-write') {
          const others = Object.entries(s.grandInbox)
            .filter(([pid]) => pid !== me)
            .map(([, txt]) => txt);
          return others.length ? { exact: others } : null;
        }

        return null;
      });
      expect(leaks).toEqual([]);

      for (const r of records) {
        const v = r.view as CbView;
        if (v.phase === 'case-vote' && v.sub !== 'tally' && v.caseVote) {
          for (const c of v.caseVote.cases) {
            expect(c.builder).toBeNull();
            expect(c.annotator).toBeNull();
            expect(c.voters).toBeNull();
          }
        }
        if (v.phase === 'grand-vote' && v.grand?.theories) {
          for (const t of v.grand.theories) {
            expect(t.by).toBeNull();
            expect(t.voters).toBeNull();
            expect(v.players).not.toContain(t.id);
          }
        }
      }
    });
  }
});

describe('conspiracy-board strings, drafts and phase order', () => {
  it('gives every string a validated label index', () => {
    const base = { type: 'connectBoard', round: 1, placed: twoClues().placed };
    expect(game.actionSchema.safeParse({ ...base, edges: [[SUSPECT_NODE, 0, 15], [0, 1, 0]] }).success).toBe(true);
    expect(game.actionSchema.safeParse({ ...base, edges: [[SUSPECT_NODE, 0, 16], [0, 1, 0]] }).success).toBe(false);
    expect(game.actionSchema.safeParse({ ...base, edges: [[SUSPECT_NODE, 0, -1], [0, 1, 0]] }).success).toBe(false);
    expect(game.actionSchema.safeParse({ ...base, edges: [[SUSPECT_NODE, 0], [0, 1]] }).success).toBe(false);
    // Linking the same two cards twice is not a second string.
    expect(game.actionSchema.safeParse({ ...base, edges: [[SUSPECT_NODE, 0, 1], [0, SUSPECT_NODE, 2], [0, 1, 0]] }).success).toBe(false);
  });

  it('accepts a zero-edge connect draft and repairs it; a final submit still needs one string', () => {
    const placed = twoClues().placed;
    expect(game.actionSchema.safeParse({ type: 'draft', round: 1, phase: 'connect', placed, edges: [] }).success).toBe(true);
    expect(game.actionSchema.safeParse({ type: 'connectBoard', round: 1, placed, edges: [] }).success).toBe(false);

    const f = fakeCtx();
    const s = game.setup(f.ctx, roster(4), game.defaultSettings);
    f.setState(s);
    toConnect(f, s, 4);
    game.onAction(s, f.ctx, 'p0', { type: 'draft', round: 1, phase: 'connect', placed, edges: [] });
    f.fire('phase');
    const c = s.cases.find((x) => x.builder === 'p0')!;
    expect(c.placedAuto).toBe(false);
    expect(c.placed).toHaveLength(2);
    expect(isConnectedToSuspect([0, 1], c.edges)).toBe(true);
    for (const e of c.edges) expect(e[2]).toBeGreaterThanOrEqual(0);
    for (const e of c.edges) expect(e[2]).toBeLessThan(EDGE_LABELS.length);
    // The untouched boards were auto-built with labelled strings too.
    const auto = s.cases.find((x) => x.builder === 'p1')!;
    expect(auto.placedAuto).toBe(true);
    expect(auto.edges.every((e) => e[2] >= 0 && e[2] < EDGE_LABELS.length)).toBe(true);
  });

  it('keeps a typed but unlocked name when a drop timer ends, and never shows drafts', () => {
    const f = fakeCtx();
    const s = game.setup(f.ctx, roster(4), game.defaultSettings);
    f.setState(s);
    expect(f.timers.get('phase')! - s.deadline!).toBe(2_500); // the timer outlives the visible deadline by the grace

    game.onAction(s, f.ctx, 'p0', { type: 'house', round: 0, step: 'person' });
    game.onAction(s, f.ctx, 'p0', { type: 'draft', round: 0, phase: 'drop-person', text: 'Sir Typed-Not-Locked' });
    game.onAction(s, f.ctx, 'p1', { type: 'draft', round: 0, phase: 'drop-item', text: 'wrong phase' });
    game.onAction(s, f.ctx, 'p2', { type: 'lockClue', round: 0, step: 'person', label: 'ignored without photo' });
    expect(s.locked).toEqual([]);
    expect(JSON.stringify(game.view(s, { kind: 'screen' }))).not.toContain('Sir Typed-Not-Locked');
    expect(JSON.stringify(game.view(s, { kind: 'player', id: 'p1' }))).not.toContain('Sir Typed-Not-Locked');
    expect(game.actionSchema.safeParse({ type: 'draft', round: 0, phase: 'drop-person', text: 'x'.repeat(MAX_LABEL_CHARS + 1) }).success).toBe(false);
    expect(game.actionSchema.safeParse({ type: 'draft', round: 0, phase: 'drop-person', text: '   ' }).success).toBe(false);

    f.fire('phase');
    expect(s.phase).toBe('drop-item');
    game.onAction(s, f.ctx, 'p3', { type: 'draft', round: 0, phase: 'drop-item', text: 'Typed Clue' });
    f.fire('phase');
    expect(s.phase).toBe('connect');
    const names = s.cases.flatMap((c) => [c.lead.label, c.hand[0].label]);
    expect(names).toContain('Sir Typed-Not-Locked');
    expect(s.cases.flatMap((c) => [c.hand[1].label, c.hand[2].label])).toContain('Typed Clue');
  });

  it('writes before marking: the story is fixed at the end of write and the same player marks it', () => {
    const f = fakeCtx();
    const s = game.setup(f.ctx, roster(4), game.defaultSettings);
    f.setState(s);
    toConnect(f, s, 4);
    for (const p of ids(4)) game.onAction(s, f.ctx, p, { type: 'connectBoard', round: 1, ...twoClues(3) });
    expect(s.phase).toBe('write');
    expect(s.cases[0].edges[0]).toEqual([SUSPECT_NODE, 0, 3]);

    const v0 = game.view(s, { kind: 'player', id: 'p0' }) as CbView;
    expect(v0.you?.writeTask).not.toBeNull();
    expect(v0.you?.markTask).toBeNull();
    expect(game.actionSchema.safeParse({ type: 'draft', round: 1, phase: 'mark', strokes: redStroke }).success).toBe(true);

    // p0 drafts, p1 submits, p2 and p3 leave nothing (fallback lines).
    game.onAction(s, f.ctx, 'p0', { type: 'draft', round: 1, phase: 'write', text: 'SECRET CONSPIRACY DRAFT' });
    game.onAction(s, f.ctx, 'p1', { type: 'writeStory', round: 1, text: 'Real two-sentence story.' });
    game.onAction(s, f.ctx, 'p1', { type: 'markDraw', round: 1, strokes: redStroke }); // too early: ignored
    expect(s.markInbox).toEqual({});
    expect(JSON.stringify(game.view(s, { kind: 'screen' }))).not.toContain('SECRET CONSPIRACY DRAFT');
    f.fire('phase'); // write -> mark
    expect(s.phase).toBe('mark');
    const byAnnotator = (id: string) => s.cases.find((c) => c.annotator === id)!;
    expect(byAnnotator('p0')).toMatchObject({ story: 'SECRET CONSPIRACY DRAFT', storyAuto: false });
    expect(byAnnotator('p1')).toMatchObject({ story: 'Real two-sentence story.', storyAuto: false });
    expect(byAnnotator('p2').storyAuto).toBe(true);
    expect(byAnnotator('p2').story).not.toBe('');

    const m0 = game.view(s, { kind: 'player', id: 'p0' }) as CbView;
    expect(m0.you?.markTask?.story).toBe('SECRET CONSPIRACY DRAFT');
    expect(m0.you?.writeTask).toBeNull();
    const m1 = game.view(s, { kind: 'player', id: 'p1' }) as CbView;
    expect(JSON.stringify(m1)).not.toContain('SECRET CONSPIRACY DRAFT');
    // A stale write after the story is fixed changes nothing.
    game.onAction(s, f.ctx, 'p2', { type: 'writeStory', round: 1, text: 'Too late!' });
    expect(byAnnotator('p2').story).not.toBe('Too late!');

    // p0 drafts strokes, p1 submits blank; p2 and p3 leave it unmarked.
    game.onAction(s, f.ctx, 'p0', { type: 'draft', round: 1, phase: 'mark', strokes: redStroke });
    game.onAction(s, f.ctx, 'p1', { type: 'markDraw', round: 1, strokes: [] });
    f.fire('phase'); // mark -> case-vote
    expect(s.phase).toBe('case-vote');
    expect(s.sub).toBe('show');
    expect(byAnnotator('p0').markAsset).not.toBeNull();
    expect(byAnnotator('p1').markAsset).toBeNull();

    expect(
      game.actionSchema.safeParse({
        type: 'markDraw',
        round: 1,
        strokes: Array.from({ length: MAX_MARK_STROKES + 1 }, () => redStroke[0]),
      }).success,
    ).toBe(false);
    expect(game.actionSchema.safeParse({ type: 'draft', round: 1, phase: 'write', text: 'x'.repeat(MAX_STORY_CHARS + 1) }).success).toBe(false);
  });
});

describe('conspiracy-board cast pick, ranked voting, Top-3 discard and the Mastermind vote', () => {
  it('builds the cast from unique people on the Top 3 boards, deduplicated by photo', () => {
    const card = (label: string, id: string, kind: 'person' | 'item' = 'person') => ({ photo: { kind: 'house' as const, cardId: id }, label, kind });
    const board = (lead: ReturnType<typeof card>, hand: Array<ReturnType<typeof card>>, idxs: number[]) => ({
      lead,
      hand,
      placed: idxs.map((idx) => ({ idx, x: 0, y: 0, s: 1, r: 0 })),
    });
    const ann = card('Ann', 'a');
    const bob = card('Bob', 'b');
    const hat = card('Hat', 'h', 'item');
    const cast = castOf([board(ann, [bob, hat, hat], [0, 1]), board(bob, [ann, hat, hat], [0, 2]), board(card('Cy', 'c'), [card('Ann again', 'a'), hat, hat], [0])]);
    expect(cast.map((m) => m.label)).toEqual(['Ann', 'Bob', 'Cy']);
    expect(new Set(cast.map((m) => m.id)).size).toBe(3);
    // Unplaced person clues are not on the board, so they are not in the cast.
    expect(castOf([board(ann, [bob, hat, hat], [1])]).map((m) => m.label)).toEqual(['Ann']);
  });

  it('plays the whole flow, picks the Mastermind (duplicates allowed, random on timeout) and scores accurately', () => {
    const f = fakeCtx();
    const s = game.setup(f.ctx, roster(5), game.defaultSettings);
    f.setState(s);
    toConnect(f, s, 5);
    for (const p of ids(5)) game.onAction(s, f.ctx, p, { type: 'connectBoard', round: 1, ...twoClues() });
    ids(5).forEach((p, i) => game.onAction(s, f.ctx, p, { type: 'writeStory', round: 1, text: `Case ${i}` }));
    expect(s.phase).toBe('mark');
    for (const p of ids(5)) game.onAction(s, f.ctx, p, { type: 'markDraw', round: 1, strokes: redStroke });

    expect(s.phase).toBe('case-vote');
    expect(s.sub).toBe('show');
    f.fire('phase'); // show -> vote
    expect(s.sub).toBe('vote');

    const v0 = game.view(s, { kind: 'player', id: 'p0' }) as CbView;
    expect(v0.you?.bannedCaseIds).toHaveLength(2);
    expect(v0.you?.ranksNeeded).toBe(3);

    for (const p of ids(5)) {
      const vp = game.view(s, { kind: 'player', id: p }) as CbView;
      const banned = new Set(vp.you!.bannedCaseIds);
      const eligible = vp.caseVote!.cases.filter((c) => !banned.has(c.id)).map((c) => c.id);
      const preferred = ['c1', 'c2', 'c3', 'c0', 'c4'].filter((id) => eligible.includes(id)).slice(0, 3);
      game.onAction(s, f.ctx, p, { type: 'caseVote', round: 1, ranking: preferred });
    }
    expect(s.sub).toBe('tally');
    const tallyView = game.view(s, { kind: 'screen' }) as CbView;
    expect(tallyView.caseVote!.cases.filter((c) => c.topRank !== null).map((c) => c.topRank)).toEqual([1, 2, 3]);

    f.fire('phase'); // tally -> grand-pick
    expect(s.phase).toBe('grand-pick');
    expect(s.cases).toEqual([]);
    expect(s.topCases).toHaveLength(MAX_TOP_CASES);

    const pv = game.view(s, { kind: 'player', id: 'p0' }) as CbView;
    expect(pv.cast.length).toBeGreaterThanOrEqual(1);
    const castIds = pv.cast.map((m) => m.id);
    expect(JSON.stringify(game.view(s, { kind: 'screen' }))).not.toContain('"picks"');
    // An unknown person is ignored; two players may pick the same person.
    game.onAction(s, f.ctx, 'p0', { type: 'grandPick', round: 2, choice: 'nobody' });
    expect(s.picks.p0).toBeUndefined();
    game.onAction(s, f.ctx, 'p0', { type: 'grandPick', round: 2, choice: castIds[0] });
    game.onAction(s, f.ctx, 'p1', { type: 'grandPick', round: 2, choice: castIds[0] });
    game.onAction(s, f.ctx, 'p0', { type: 'grandPick', round: 2, choice: castIds[castIds.length - 1] }); // one confirm only
    expect(s.picks).toEqual({ p0: castIds[0], p1: castIds[0] });
    expect(((game.view(s, { kind: 'player', id: 'p1' }) as CbView).you?.pick as { id: string }).id).toBe(castIds[0]);
    expect((game.view(s, { kind: 'player', id: 'p2' }) as CbView).you?.pick).toBeNull();

    f.fire('phase'); // timeout: the other three get a random member of the cast
    expect(s.phase).toBe('grand-write');
    for (const p of ids(5)) expect(castIds).toContain(s.picks[p]);
    game.onAction(s, f.ctx, 'p3', { type: 'grandPick', round: 2, choice: castIds[0] }); // stale: ignored
    expect(s.phase).toBe('grand-write');

    ids(5).forEach((p, i) => game.onAction(s, f.ctx, p, { type: 'grandWrite', round: 2, text: `Grand Story ${i}` }));
    expect(s.phase).toBe('grand-vote');
    expect(s.sub).toBe('show');
    const t0 = s.grandTheories.find((t) => t.id === 'p0')!;
    expect(t0.label).toBe(pv.cast[0].label);
    expect(t0.photo).toEqual(pv.cast[0].photo);

    const showGv0 = game.view(s, { kind: 'player', id: 'p0' }) as CbView;
    const p2Opt = showGv0.grand!.theories!.find((t) => t.text === 'Grand Story 2')!.id;
    game.onAction(s, f.ctx, 'p0', { type: 'grandVote', round: 2, choice: p2Opt });
    expect(s.grandVotes.p0).toBeUndefined(); // voting opens after the showcase

    f.fire('phase'); // show -> vote
    const gv0 = game.view(s, { kind: 'player', id: 'p0' }) as CbView;
    expect(gv0.grand!.theories!.map((t) => t.num)).toEqual([1, 2, 3, 4, 5]);
    expect(gv0.grand!.theories!.every((t) => t.label && t.text)).toBe(true);
    game.onAction(s, f.ctx, 'p0', { type: 'grandVote', round: 2, choice: gv0.you!.ownTheoryId! });
    expect(s.grandVotes.p0).toBeUndefined();

    const p2ScoreBefore = s.scores.p2;
    const p0Opt = gv0.grand!.theories!.find((t) => t.text === 'Grand Story 0')!.id;
    for (const p of ['p0', 'p1', 'p3', 'p4']) game.onAction(s, f.ctx, p, { type: 'grandVote', round: 2, choice: p2Opt });
    game.onAction(s, f.ctx, 'p2', { type: 'grandVote', round: 2, choice: p0Opt });

    expect(s.phase).toBe('finale');
    expect(s.scores.p2).toBe(p2ScoreBefore + 4 * GRAND_PTS_PER_VOTE);
    expect(s.canonTheoryId).toBe('p2');
    f.fire('phase');
    expect(s.phase).toBe('done');
    expect(game.result(s)?.summary).toContain('Grand Story 2');
  });

  it('submits a Grand Conspiracy draft when grand-write times out', () => {
    const f = fakeCtx();
    const s = game.setup(f.ctx, roster(4), game.defaultSettings);
    f.setState(s);
    let guard = 0;
    while (s.phase !== 'grand-write' && guard++ < 20) f.fire('phase');
    expect(s.phase).toBe('grand-write');
    game.onAction(s, f.ctx, 'p0', { type: 'draft', round: 2, phase: 'grand-write', text: 'SECRET GRAND DRAFT' });
    expect(JSON.stringify(game.view(s, { kind: 'screen' }))).not.toContain('SECRET GRAND DRAFT');
    f.fire('phase');
    expect(s.phase).toBe('grand-vote');
    expect(s.grandTheories.find((t) => t.id === 'p0')).toMatchObject({ text: 'SECRET GRAND DRAFT', auto: false });
  });

  it('never stalls when players leave mid-game or return, and bots finish at 4 to 12 players', () => {
    const f = fakeCtx();
    const s = game.setup(f.ctx, roster(4), game.defaultSettings);
    f.setState(s);

    game.onPlayerLeave!(s, f.ctx, 'p3');
    for (const p of ['p0', 'p1', 'p2']) {
      game.onAction(s, f.ctx, p, { type: 'house', round: 0, step: 'person' });
      game.onAction(s, f.ctx, p, { type: 'lockClue', round: 0, step: 'person', label: `P-${p}` });
    }
    expect(s.phase).toBe('drop-item');

    game.onPlayerReturn!(s, f.ctx, 'p3');
    expect(s.gone).toEqual([]);

    for (const p of ids(4)) game.onPlayerLeave!(s, f.ctx, p);
    let guard = 0;
    while (s.phase !== 'done' && guard++ < 60) f.fire('phase');
    expect(s.phase).toBe('done');
    expect(game.result(s)).not.toBeNull();

    for (const n of [4, 5, 7, 12]) {
      const report = simulateGame(game, { players: n, seed: n * 17, screen: true, dropPlayerAtStep: 2 });
      expect(report.result).not.toBeNull();
    }
  });
});
