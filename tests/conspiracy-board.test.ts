// Conspiracy Board invariants: content pack, Person/Item uploads, Lead Suspect derangement,
// Cracked-Cookbook connect drafts, ZoomMark stroke limits, secret leaks, ranked Top-3 voting,
// non-advancing board discard, Grandmaster show->vote, leaver handling, and bot completion.
import { describe, expect, it } from 'vitest';
import game, { type CbState, type CbView } from '../src/games/conspiracy-board/logic';
import {
  BOT_LEAK_HEADLINES,
  BOT_MASTER_THEORIES,
  HOUSE_CARDS,
  ITEM_CARDS,
  PERSON_CARDS,
} from '../src/games/conspiracy-board/content';
import {
  CASE_RANK_PTS,
  GRAND_PTS_PER_VOTE,
  MAX_DATA_URL_CHARS,
  MAX_MARK_STROKES,
  MAX_STORY_CHARS,
  MAX_TOP_CASES,
  SUSPECT_NODE,
  isConnectedToSuspect,
  showStepMs,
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

describe('conspiracy-board content and timing', () => {
  it('provides enough unique Suspect and Item House Cards for 12-player rooms and bounded bot lines', () => {
    expect(PERSON_CARDS.length).toBeGreaterThanOrEqual(12);
    expect(ITEM_CARDS.length).toBeGreaterThanOrEqual(24);
    expect(new Set(HOUSE_CARDS.map((c) => c.id)).size).toBe(HOUSE_CARDS.length);
    expect(new Set(HOUSE_CARDS.map((c) => c.label)).size).toBe(HOUSE_CARDS.length);
    for (const h of BOT_LEAK_HEADLINES) expect(h.length).toBeLessThanOrEqual(MAX_STORY_CHARS);
    for (const th of BOT_MASTER_THEORIES) expect(th.length).toBeLessThanOrEqual(MAX_STORY_CHARS);
    for (let n = 3; n <= 12; n++) {
      expect(showStepMs(n) * n).toBeLessThanOrEqual(24_000);
    }
  });
});

describe('conspiracy-board upload validation and hand dealing', () => {
  it('validates webp/jpeg uploads across person/item/grand steps and keeps raw dataUrls out of state/views', () => {
    const validWebp = 'data:image/webp;base64,UklGRh4AAABXRUJQVlA4TBEAAAAvAAAAAAfQ//73v/+BiOh/AAA=';
    const validJpeg = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAA==';

    expect(game.actionSchema.safeParse({ type: 'upload', round: 0, step: 'person', dataUrl: validWebp }).success).toBe(true);
    expect(game.actionSchema.safeParse({ type: 'upload', round: 0, step: 'item', dataUrl: validJpeg }).success).toBe(true);
    expect(game.actionSchema.safeParse({ type: 'upload', round: 2, step: 'grand', dataUrl: validWebp }).success).toBe(true);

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
    const s = game.setup(f.ctx, roster(3), game.defaultSettings);
    f.setState(s);
    game.onAction(s, f.ctx, 'p0', { type: 'upload', round: 0, step: 'person', dataUrl: validWebp });
    expect(s.slots.p0?.kind).toBe('upload');
    const assetId = (s.slots.p0 as { kind: 'upload'; assetId: string }).assetId;
    expect(f.assets.get(assetId)).toBe(validWebp);
    expect(JSON.stringify(s)).not.toContain(validWebp);
    expect(JSON.stringify(game.view(s, { kind: 'player', id: 'p0' }))).not.toContain(validWebp);
    expect(JSON.stringify(game.view(s, { kind: 'player', id: 'p1' }))).not.toContain(assetId);
  });

  it('deals every player a distinct other Lead Suspect plus 1 other Person and 2 Items in connect', () => {
    const f = fakeCtx(19);
    const s = game.setup(f.ctx, roster(5), game.defaultSettings);
    f.setState(s);

    for (const p of ids(5)) {
      game.onAction(s, f.ctx, p, { type: 'house', round: 0, step: 'person' });
      game.onAction(s, f.ctx, p, { type: 'lockClue', round: 0, step: 'person', label: `Person ${p}` });
    }
    expect(s.phase).toBe('drop-item');

    for (const p of ids(5)) {
      game.onAction(s, f.ctx, p, { type: 'house', round: 0, step: 'item' });
      game.onAction(s, f.ctx, p, { type: 'lockClue', round: 0, step: 'item', label: `Item ${p}` });
    }
    expect(s.phase).toBe('connect');

    const leads = s.cases.map((c) => c.lead.label);
    expect(new Set(leads).size).toBe(5);
    for (const c of s.cases) {
      expect(c.lead.label).not.toBe(`Person ${c.builder}`);
      expect(c.hand).toHaveLength(3);
      expect(c.hand[0].kind).toBe('person');
      expect(c.hand[0].label).not.toBe(c.lead.label);
      expect(c.hand[1].kind).toBe('item');
      expect(c.hand[2].kind).toBe('item');
      expect(c.hand[1].label).not.toBe(c.hand[2].label);
    }
  });
});

describe('conspiracy-board secrets and views', () => {
  for (const players of [3, 6, 12]) {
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

        if (s.phase === 'mark') {
          const others = Object.entries(s.markInbox)
            .filter(([pid]) => pid !== me)
            .map(([, aid]) => aid)
            .filter((x): x is string => Boolean(x));
          return others.length ? { exact: others } : null;
        }

        if (s.phase === 'write') {
          const others = Object.entries(s.writeInbox)
            .filter(([pid]) => pid !== me)
            .map(([, txt]) => txt);
          return others.length ? { exact: others } : null;
        }

        if (s.phase === 'grand-photo') {
          const others = Object.entries(s.grandSlots)
            .filter(([pid]) => pid !== me && s.grandSlots[pid])
            .map(([, e]) => (e!.kind === 'upload' ? e!.assetId : e!.cardId));
          return others.length ? { exact: others } : null;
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

describe('conspiracy-board drafts and stale actions', () => {
  it('submits drafts on timer expiry across connect, mark, write, and grand-write, and enforces bounds', () => {
    const f = fakeCtx();
    const s = game.setup(f.ctx, roster(3), game.defaultSettings);
    f.setState(s);

    for (const p of ids(3)) {
      game.onAction(s, f.ctx, p, { type: 'house', round: 0, step: 'person' });
      game.onAction(s, f.ctx, p, { type: 'lockClue', round: 0, step: 'person', label: `S-${p}` });
    }
    for (const p of ids(3)) {
      game.onAction(s, f.ctx, p, { type: 'house', round: 0, step: 'item' });
      game.onAction(s, f.ctx, p, { type: 'lockClue', round: 0, step: 'item', label: `I-${p}` });
    }
    expect(s.phase).toBe('connect');

    // Graph connectivity helper: direct, multi-hop chain, and disconnected
    expect(isConnectedToSuspect([0, 1, 2], [[-1, 0], [0, 1], [1, 2]])).toBe(true);
    expect(isConnectedToSuspect([0, 1, 2], [[-1, 0], [1, 2]])).toBe(false);
    expect(isConnectedToSuspect([], [[-1, 0]])).toBe(false);
    expect(
      game.actionSchema.safeParse({
        type: 'connectBoard',
        round: 1,
        placed: [
          { idx: 0, x: 200, y: 700, s: 0.9, r: 0 },
          { idx: 1, x: 800, y: 700, s: 0.9, r: 0 },
          { idx: 2, x: 500, y: 760, s: 0.9, r: 0 },
        ],
        edges: [[SUSPECT_NODE, 0], [1, 2]], // 1 & 2 lack a path back to suspect
      }).success,
    ).toBe(false);
    expect(
      game.actionSchema.safeParse({
        type: 'connectBoard',
        round: 1,
        placed: [
          { idx: 0, x: 200, y: 700, s: 0.9, r: 0 },
          { idx: 1, x: 800, y: 700, s: 0.9, r: 0 },
        ],
        edges: [[SUSPECT_NODE, 0], [0, 1]], // 1 connects via 0 -> suspect
      }).success,
    ).toBe(true);

    // p0 drafts 1 placed clue without edges (auto-bridged on expiry); p1 submits chain; p2 leaves empty -> fallback places 2
    game.onAction(s, f.ctx, 'p0', { type: 'draft', round: 1, phase: 'connect', placed: [{ idx: 2, x: 500, y: 720, s: 1.1, r: -4 }] });
    game.onAction(s, f.ctx, 'p1', {
      type: 'connectBoard',
      round: 1,
      placed: [
        { idx: 0, x: 250, y: 700, s: 1, r: 0 },
        { idx: 1, x: 750, y: 700, s: 1, r: 5 },
      ],
      edges: [[SUSPECT_NODE, 0], [0, 1]],
    });
    f.fire('phase'); // connect -> mark
    expect(s.phase).toBe('mark');
    expect(s.cases[0]).toMatchObject({
      placedAuto: false,
      placed: [{ idx: 2, x: 500, y: 720, s: 1.1, r: -4 }],
      edges: [[SUSPECT_NODE, 2]],
    });
    expect(s.cases[1].placedAuto).toBe(false);
    expect(s.cases[1].edges).toEqual([[SUSPECT_NODE, 0], [0, 1]]);
    expect(s.cases[2].placedAuto).toBe(true);

    // p0 drafts strokes, p1 submits blank, p2 leaves unmarked
    game.onAction(s, f.ctx, 'p0', { type: 'draft', round: 1, phase: 'mark', strokes: redStroke });
    game.onAction(s, f.ctx, 'p1', { type: 'markDraw', round: 1, strokes: [] });
    f.fire('phase'); // mark -> write
    expect(s.phase).toBe('write');
    expect(s.cases.find((c) => c.annotator === 'p0')?.markAsset).not.toBeNull();
    expect(s.cases.find((c) => c.annotator === 'p1')?.markAsset).toBeNull();

    // p0 drafts story, p1 submits real, p2 gets auto fallback
    game.onAction(s, f.ctx, 'p0', { type: 'draft', round: 1, phase: 'write', text: 'SECRET CONSPIRACY DRAFT' });
    game.onAction(s, f.ctx, 'p1', { type: 'writeStory', round: 1, text: 'Real two-sentence story.' });
    expect(JSON.stringify(game.view(s, { kind: 'screen' }))).not.toContain('SECRET CONSPIRACY DRAFT');

    f.fire('phase'); // write -> case-vote:show
    expect(s.phase).toBe('case-vote');
    expect(s.cases.find((c) => c.annotator === 'p0')).toMatchObject({ story: 'SECRET CONSPIRACY DRAFT', storyAuto: false });
    expect(s.cases.find((c) => c.annotator === 'p1')).toMatchObject({ story: 'Real two-sentence story.', storyAuto: false });
    expect(s.cases.find((c) => c.annotator === 'p2')?.storyAuto).toBe(true);

    // Stale Round 1 writeStory in case-vote is ignored
    game.onAction(s, f.ctx, 'p2', { type: 'writeStory', round: 1, text: 'Too late!' });
    expect(s.cases.find((c) => c.annotator === 'p2')?.story).not.toBe('Too late!');

    f.fire('phase'); // show -> vote
    f.fire('phase'); // vote -> tally
    f.fire('phase'); // tally -> grand-photo
    expect(s.phase).toBe('grand-photo');

    // Stale drop-person action ignored in grand-photo
    game.onAction(s, f.ctx, 'p0', { type: 'house', round: 0, step: 'person' });
    expect(s.grandSlots.p0).toBeNull();

    f.fire('phase'); // grand-photo -> grand-write
    expect(s.phase).toBe('grand-write');

    game.onAction(s, f.ctx, 'p0', { type: 'draft', round: 2, phase: 'grand-write', text: 'SECRET GRAND DRAFT' });
    f.fire('phase'); // grand-write -> grand-vote:show
    expect(s.phase).toBe('grand-vote');
    expect(s.sub).toBe('show');
    expect(s.grandTheories.find((t) => t.id === 'p0')).toMatchObject({ text: 'SECRET GRAND DRAFT', auto: false });

    // Bounds checks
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

describe('conspiracy-board ranked voting, Top-3 discard, Grandmaster show->vote, and leavers', () => {
  it('ranks Top 3, discards non-advancing boards before Round 2, showcases Grandmasters 1-by-1, and scores accurately', () => {
    const f = fakeCtx();
    const s = game.setup(f.ctx, roster(5), game.defaultSettings);
    f.setState(s);

    for (const p of ids(5)) {
      game.onAction(s, f.ctx, p, { type: 'house', round: 0, step: 'person' });
      game.onAction(s, f.ctx, p, { type: 'lockClue', round: 0, step: 'person', label: `P-${p}` });
    }
    for (const p of ids(5)) {
      game.onAction(s, f.ctx, p, { type: 'house', round: 0, step: 'item' });
      game.onAction(s, f.ctx, p, { type: 'lockClue', round: 0, step: 'item', label: `I-${p}` });
    }
    for (const p of ids(5)) {
      game.onAction(s, f.ctx, p, {
        type: 'connectBoard',
        round: 1,
        placed: [
          { idx: 0, x: 250, y: 700, s: 1, r: -4 },
          { idx: 1, x: 750, y: 700, s: 1, r: 4 },
        ],
        edges: [[SUSPECT_NODE, 0], [0, 1]],
      });
    }
    for (const p of ids(5)) game.onAction(s, f.ctx, p, { type: 'markDraw', round: 1, strokes: redStroke });
    ids(5).forEach((p, i) => game.onAction(s, f.ctx, p, { type: 'writeStory', round: 1, text: `Case ${i}` }));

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
    const advancing = tallyView.caseVote!.cases.filter((c) => c.topRank !== null);
    expect(advancing).toHaveLength(MAX_TOP_CASES);
    expect(advancing.map((c) => c.topRank)).toEqual([1, 2, 3]);

    // Advance to Round 2: ONLY Top 3 survive
    f.fire('phase');
    expect(s.phase).toBe('grand-photo');
    expect(s.cases).toEqual([]);
    expect(s.caseVotes).toEqual({});
    expect(s.topCases).toHaveLength(MAX_TOP_CASES);

    for (const p of ids(5)) {
      game.onAction(s, f.ctx, p, { type: 'house', round: 2, step: 'grand' });
      game.onAction(s, f.ctx, p, { type: 'lockClue', round: 2, step: 'grand' });
    }
    expect(s.phase).toBe('grand-write');

    ids(5).forEach((p, i) => game.onAction(s, f.ctx, p, { type: 'grandWrite', round: 2, text: `Grand Story ${i}` }));
    expect(s.phase).toBe('grand-vote');
    expect(s.sub).toBe('show');

    // Voting during 'show' is blocked until showcase ends
    const showGv0 = game.view(s, { kind: 'player', id: 'p0' }) as CbView;
    const p2Opt = showGv0.grand!.theories!.find((t) => t.text === 'Grand Story 2')!.id;
    game.onAction(s, f.ctx, 'p0', { type: 'grandVote', round: 2, choice: p2Opt });
    expect(s.grandVotes.p0).toBeUndefined();

    f.fire('phase'); // show -> vote
    expect(s.sub).toBe('vote');

    const gv0 = game.view(s, { kind: 'player', id: 'p0' }) as CbView;
    expect(gv0.grand!.theories!.map((t) => t.num)).toEqual([1, 2, 3, 4, 5]);
    game.onAction(s, f.ctx, 'p0', { type: 'grandVote', round: 2, choice: gv0.you!.ownTheoryId! });
    expect(s.grandVotes.p0).toBeUndefined();

    const p2ScoreBefore = s.scores.p2;
    const p0Opt = gv0.grand!.theories!.find((t) => t.text === 'Grand Story 0')!.id;
    for (const p of ['p0', 'p1', 'p3', 'p4']) {
      game.onAction(s, f.ctx, p, { type: 'grandVote', round: 2, choice: p2Opt });
    }
    game.onAction(s, f.ctx, 'p2', { type: 'grandVote', round: 2, choice: p0Opt });

    expect(s.phase).toBe('finale');
    expect(s.scores.p2).toBe(p2ScoreBefore + 4 * GRAND_PTS_PER_VOTE);
    expect(s.canonTheoryId).toBe('p2');

    f.fire('phase');
    expect(s.phase).toBe('done');
    expect(game.result(s)?.summary).toContain('Grand Story 2');
  });

  it('handles n=3 ranked vote (1 eligible choice each -> +150 pts each) and leavers cleanly', () => {
    const f = fakeCtx();
    const s = game.setup(f.ctx, roster(3), game.defaultSettings);
    f.setState(s);

    for (const p of ids(3)) {
      game.onAction(s, f.ctx, p, { type: 'house', round: 0, step: 'person' });
      game.onAction(s, f.ctx, p, { type: 'lockClue', round: 0, step: 'person', label: `P-${p}` });
    }
    for (const p of ids(3)) {
      game.onAction(s, f.ctx, p, { type: 'house', round: 0, step: 'item' });
      game.onAction(s, f.ctx, p, { type: 'lockClue', round: 0, step: 'item', label: `I-${p}` });
    }
    for (const p of ids(3)) {
      game.onAction(s, f.ctx, p, {
        type: 'connectBoard',
        round: 1,
        placed: [{ idx: 0, x: 260, y: 700, s: 1, r: 0 }],
        edges: [[SUSPECT_NODE, 0]],
      });
    }
    for (const p of ids(3)) game.onAction(s, f.ctx, p, { type: 'markDraw', round: 1, strokes: redStroke });
    ids(3).forEach((p, i) => game.onAction(s, f.ctx, p, { type: 'writeStory', round: 1, text: `S${i}` }));
    f.fire('phase'); // show -> vote

    for (const p of ids(3)) {
      const vp = game.view(s, { kind: 'player', id: p }) as CbView;
      expect(vp.you?.ranksNeeded).toBe(1);
      const choice = vp.caseVote!.cases.find((c) => !vp.you!.bannedCaseIds.includes(c.id))!.id;
      game.onAction(s, f.ctx, p, { type: 'caseVote', round: 1, ranking: [choice] });
    }
    expect(s.sub).toBe('tally');
    for (const p of ids(3)) expect(s.scores[p]).toBe(2 * CASE_RANK_PTS[0]);
  });

  it('never stalls when players leave mid-game or return, across 3..12 players', () => {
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
    while (s.phase !== 'done' && guard++ < 60) {
      f.fire('phase');
    }
    expect(s.phase).toBe('done');
    expect(game.result(s)).not.toBeNull();

    for (const n of [3, 4, 7, 12]) {
      const report = simulateGame(game, {
        players: n,
        seed: n * 17,
        screen: true,
        dropPlayerAtStep: 2,
      });
      expect(report.result).not.toBeNull();
    }
  });
});
