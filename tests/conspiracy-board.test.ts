// Conspiracy Board invariants: content pack, upload validation, secret leaks, draft autosave,
// stale action pinning, ranked Top-3 voting, discarding non-advancing boards, leaver handling, and bot completion.
import { describe, expect, it } from 'vitest';
import game, { type CbState, type CbView } from '../src/games/conspiracy-board/logic';
import {
  BOT_LEAK_HEADLINES,
  BOT_MASTER_THEORIES,
  HOUSE_CARDS,
} from '../src/games/conspiracy-board/content';
import {
  CASE_RANK_PTS,
  GRAND_PTS_PER_VOTE,
  MAX_DATA_URL_CHARS,
  MAX_GRAND_CHARS,
  MAX_HEADLINE_CHARS,
  MAX_TOP_CASES,
  caseShowMs,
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
const redStroke = [{ c: '#c81e32', w: 10, p: [120, 120, 420, 420, 620, 220] }];

describe('conspiracy-board content and timing', () => {
  it('provides at least 36 unique House Evidence Cards and bounded bot lines', () => {
    expect(HOUSE_CARDS.length).toBeGreaterThanOrEqual(36);
    expect(new Set(HOUSE_CARDS.map((c) => c.id)).size).toBe(HOUSE_CARDS.length);
    expect(new Set(HOUSE_CARDS.map((c) => c.label)).size).toBe(HOUSE_CARDS.length);
    for (const h of BOT_LEAK_HEADLINES) expect(h.length).toBeLessThanOrEqual(MAX_HEADLINE_CHARS);
    for (const th of BOT_MASTER_THEORIES) expect(th.length).toBeLessThanOrEqual(MAX_GRAND_CHARS);
    for (let n = 3; n <= 12; n++) {
      expect(caseShowMs(n) * n).toBeLessThanOrEqual(22_000);
    }
  });
});

describe('conspiracy-board upload validation', () => {
  it('accepts valid webp/jpeg data URLs under 52KB in drop and grand-photo, rejects invalid inputs, and hides ids from others', () => {
    const validWebp = 'data:image/webp;base64,UklGRh4AAABXRUJQVlA4TBEAAAAvAAAAAAfQ//73v/+BiOh/AAA=';
    const validJpeg = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAA==';

    expect(game.actionSchema.safeParse({ type: 'upload', round: 0, dataUrl: validWebp }).success).toBe(true);
    expect(game.actionSchema.safeParse({ type: 'upload', round: 2, dataUrl: validJpeg }).success).toBe(true);

    expect(game.actionSchema.safeParse({ type: 'upload', round: 0, dataUrl: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUg==' }).success).toBe(false);
    expect(game.actionSchema.safeParse({ type: 'upload', round: 0, dataUrl: 'https://example.com/photo.webp' }).success).toBe(false);
    expect(game.actionSchema.safeParse({ type: 'upload', round: 0, dataUrl: 'data:image/webp;base64,' }).success).toBe(false);
    expect(
      game.actionSchema.safeParse({
        type: 'upload',
        round: 0,
        dataUrl: `data:image/webp;base64,${'A'.repeat(MAX_DATA_URL_CHARS)}`,
      }).success,
    ).toBe(false);

    const f = fakeCtx();
    const s = game.setup(f.ctx, roster(3), game.defaultSettings);
    f.setState(s);
    game.onAction(s, f.ctx, 'p0', { type: 'upload', round: 0, dataUrl: validWebp });
    expect(s.slots.p0?.kind).toBe('upload');
    const assetId = (s.slots.p0 as { kind: 'upload'; assetId: string }).assetId;
    expect(f.assets.get(assetId)).toBe(validWebp);
    expect(JSON.stringify(s)).not.toContain(validWebp);
    expect(JSON.stringify(game.view(s, { kind: 'player', id: 'p0' }))).not.toContain(validWebp);
    expect(JSON.stringify(game.view(s, { kind: 'player', id: 'p1' }))).not.toContain(assetId);
  });
});

describe('conspiracy-board secrets and views', () => {
  for (const players of [3, 6, 12]) {
    it(`hides unpublished submissions, drafts, and author identities before reveal (${players} players)`, () => {
      const { records } = recordViews<CbState>(game, { players, seed: players, screen: true });

      const leaks = findLeaks(records, (r) => {
        const s = r.state;
        const me = r.viewer.kind === 'player' ? r.viewer.id : null;

        if (s.phase === 'drop') {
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

        if (s.phase === 'headline') {
          const others = Object.entries(s.headlineInbox)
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
            expect(c.marker).toBeNull();
            expect(c.writer).toBeNull();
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
  it('submits drafts on timer expiry across mark, headline, and grand-write, ignores stale actions, and enforces char limits', () => {
    const f = fakeCtx();
    const s = game.setup(f.ctx, roster(3), game.defaultSettings);
    f.setState(s);

    for (const p of ids(3)) {
      game.onAction(s, f.ctx, p, { type: 'house', round: 0 });
      game.onAction(s, f.ctx, p, { type: 'lockClue', round: 0 });
    }
    expect(s.phase).toBe('mark');

    // p0 drafts red strokes, p1 submits empty, p2 leaves unmarked
    game.onAction(s, f.ctx, 'p0', { type: 'draft', round: 1, phase: 'mark', strokes: redStroke });
    game.onAction(s, f.ctx, 'p1', { type: 'markDraw', round: 1, strokes: [] });
    game.onAction(s, f.ctx, 'p1', { type: 'draft', round: 1, phase: 'mark', strokes: redStroke }); // ignored post-submit
    expect(JSON.stringify(game.view(s, { kind: 'screen' }))).not.toContain('markAsset');

    f.fire('phase'); // mark -> headline
    expect(s.phase).toBe('headline');
    expect(s.cases[0].markAsset).not.toBeNull();
    expect(s.cases[1].markAsset).toBeNull();

    // p0 drafts headline; p1 submits real; p2 leaves blank
    game.onAction(s, f.ctx, 'p0', { type: 'draft', round: 1, phase: 'headline', text: 'SECRET HEADLINE DRAFT' });
    game.onAction(s, f.ctx, 'p1', { type: 'writeHeadline', round: 1, text: 'Real headline' });
    game.onAction(s, f.ctx, 'p1', { type: 'draft', round: 1, phase: 'headline', text: 'Should not overwrite' });
    for (const p of ids(3)) {
      expect(JSON.stringify(game.view(s, { kind: 'player', id: p }))).not.toContain('SECRET HEADLINE DRAFT');
    }
    expect(JSON.stringify(game.view(s, { kind: 'screen' }))).not.toContain('SECRET HEADLINE DRAFT');

    f.fire('phase'); // headline -> case-vote:show
    expect(s.phase).toBe('case-vote');
    expect(s.sub).toBe('show');
    expect(s.cases.find((c) => c.writer === 'p0')).toMatchObject({ headline: 'SECRET HEADLINE DRAFT', headlineAuto: false });
    expect(s.cases.find((c) => c.writer === 'p1')).toMatchObject({ headline: 'Real headline', headlineAuto: false });
    expect(s.cases.find((c) => c.writer === 'p2')?.headlineAuto).toBe(true);

    // Stale Round 1 headline action in case-vote is ignored
    game.onAction(s, f.ctx, 'p2', { type: 'writeHeadline', round: 1, text: 'Too late!' });
    expect(s.cases.find((c) => c.writer === 'p2')?.headline).not.toBe('Too late!');

    f.fire('phase'); // show -> vote
    f.fire('phase'); // vote -> tally
    f.fire('phase'); // tally -> grand-photo
    expect(s.phase).toBe('grand-photo');

    // Stale Round 0 lockClue is ignored in grand-photo
    game.onAction(s, f.ctx, 'p0', { type: 'house', round: 2 });
    game.onAction(s, f.ctx, 'p0', { type: 'lockClue', round: 0 });
    expect(s.grandLocked).toEqual([]);

    f.fire('phase'); // grand-photo -> grand-write
    expect(s.phase).toBe('grand-write');

    // p0 drafts grand story
    game.onAction(s, f.ctx, 'p0', { type: 'draft', round: 2, phase: 'grand-write', text: 'SECRET GRAND DRAFT' });
    expect(JSON.stringify(game.view(s, { kind: 'screen' }))).not.toContain('SECRET GRAND DRAFT');
    f.fire('phase'); // grand-write -> grand-vote
    expect(s.phase).toBe('grand-vote');
    expect(s.grandTheories.find((t) => t.id === 'p0')).toMatchObject({ text: 'SECRET GRAND DRAFT', auto: false });

    // Char bounds in draft schema
    expect(game.actionSchema.safeParse({ type: 'draft', round: 1, phase: 'headline', text: 'x'.repeat(MAX_HEADLINE_CHARS + 1) }).success).toBe(false);
    expect(game.actionSchema.safeParse({ type: 'draft', round: 2, phase: 'grand-write', text: 'x'.repeat(MAX_GRAND_CHARS + 1) }).success).toBe(false);
  });
});

describe('conspiracy-board ranked voting, Top-3 discard, scoring, and leaver handling', () => {
  it('connects all clues into Round 1, ranks Top 3, discards non-advancing boards before Round 2, and scores accurately', () => {
    const f = fakeCtx();
    const s = game.setup(f.ctx, roster(5), game.defaultSettings);
    f.setState(s);

    // Setup: upload 1 unique photo for p4, House cards for others
    const p4DataUrl = 'data:image/webp;base64,UklGRh4AAABXRUJQVlA4TBEAAAAvAAAAAAfQ//73v/+BiOh/AAA=';
    game.onAction(s, f.ctx, 'p4', { type: 'upload', round: 0, dataUrl: p4DataUrl });
    game.onAction(s, f.ctx, 'p4', { type: 'lockClue', round: 0 });
    for (const p of ['p0', 'p1', 'p2', 'p3']) {
      game.onAction(s, f.ctx, p, { type: 'house', round: 0 });
      game.onAction(s, f.ctx, p, { type: 'lockClue', round: 0 });
    }
    expect(s.phase).toBe('mark');
    expect(s.cases).toHaveLength(5);
    expect(s.slots).toEqual({});

    // Round 1A: all mark
    for (const p of ids(5)) game.onAction(s, f.ctx, p, { type: 'markDraw', round: 1, strokes: redStroke });
    expect(s.phase).toBe('headline');

    // Round 1B: all write headline
    ids(5).forEach((p, i) => game.onAction(s, f.ctx, p, { type: 'writeHeadline', round: 1, text: `Case ${i}` }));
    expect(s.phase).toBe('case-vote');
    expect(s.sub).toBe('show');

    f.fire('phase'); // show -> vote
    expect(s.sub).toBe('vote');

    // At n=5, each player worked on 2 cases -> 3 eligible -> ranksNeeded === 3
    const v0 = game.view(s, { kind: 'player', id: 'p0' }) as CbView;
    expect(v0.you?.bannedCaseIds).toHaveLength(2);
    expect(v0.you?.ranksNeeded).toBe(3);

    // Banned or duplicate rankings are rejected
    game.onAction(s, f.ctx, 'p0', { type: 'caseVote', round: 1, ranking: [v0.you!.bannedCaseIds[0], 'c1', 'c2'] });
    expect(s.caseVotes.p0).toBeUndefined();
    game.onAction(s, f.ctx, 'p0', { type: 'caseVote', round: 1, ranking: ['c1', 'c1', 'c2'] });
    expect(s.caseVotes.p0).toBeUndefined();

    // Everyone casts legal ranked votes
    for (const p of ids(5)) {
      const vp = game.view(s, { kind: 'player', id: p }) as CbView;
      const banned = new Set(vp.you!.bannedCaseIds);
      const eligible = vp.caseVote!.cases.filter((c) => !banned.has(c.id)).map((c) => c.id);
      // Prioritize c1, c2, c3 when eligible so they clearly win Top 3
      const preferred = ['c1', 'c2', 'c3', 'c0', 'c4'].filter((id) => eligible.includes(id)).slice(0, 3);
      game.onAction(s, f.ctx, p, { type: 'caseVote', round: 1, ranking: preferred });
    }
    expect(s.sub).toBe('tally');

    // Verify Top 3 marked in tally view and points awarded
    const tallyView = game.view(s, { kind: 'screen' }) as CbView;
    const advancing = tallyView.caseVote!.cases.filter((c) => c.topRank !== null);
    expect(advancing).toHaveLength(MAX_TOP_CASES);
    expect(advancing.map((c) => c.topRank)).toEqual([1, 2, 3]);
    expect(s.scores.p1).toBeGreaterThan(0);

    // Advance to Round 2 (grand-photo): ONLY Top 3 survive; non-top boards discarded!
    f.fire('phase');
    expect(s.phase).toBe('grand-photo');
    expect(s.cases).toEqual([]);
    expect(s.caseVotes).toEqual({});
    expect(s.topCases).toHaveLength(MAX_TOP_CASES);
    expect(s.topCases.map((c) => c.id)).toEqual(['c1', 'c2', 'c3']);

    // Players upload/deal new Round 2 Mastermind photo
    for (const p of ids(5)) {
      game.onAction(s, f.ctx, p, { type: 'house', round: 2 });
      game.onAction(s, f.ctx, p, { type: 'lockClue', round: 2 });
    }
    expect(s.phase).toBe('grand-write');

    ids(5).forEach((p, i) => game.onAction(s, f.ctx, p, { type: 'grandWrite', round: 2, text: `Grand Story ${i}` }));
    expect(s.phase).toBe('grand-vote');

    // Own theory vote blocked
    const gv0 = game.view(s, { kind: 'player', id: 'p0' }) as CbView;
    game.onAction(s, f.ctx, 'p0', { type: 'grandVote', round: 2, choice: gv0.you!.ownTheoryId! });
    expect(s.grandVotes.p0).toBeUndefined();

    // All vote for p2's Grand Story (except p2 who votes for p0)
    const p2ScoreBefore = s.scores.p2;
    const p2Opt = gv0.grand!.theories!.find((t) => t.text === 'Grand Story 2')!.id;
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
      game.onAction(s, f.ctx, p, { type: 'house', round: 0 });
      game.onAction(s, f.ctx, p, { type: 'lockClue', round: 0 });
    }
    for (const p of ids(3)) game.onAction(s, f.ctx, p, { type: 'markDraw', round: 1, strokes: redStroke });
    ids(3).forEach((p, i) => game.onAction(s, f.ctx, p, { type: 'writeHeadline', round: 1, text: `H${i}` }));
    f.fire('phase'); // show -> vote
    expect(s.sub).toBe('vote');

    for (const p of ids(3)) {
      const vp = game.view(s, { kind: 'player', id: p }) as CbView;
      expect(vp.you?.ranksNeeded).toBe(1);
      const choice = vp.caseVote!.cases.find((c) => !vp.you!.bannedCaseIds.includes(c.id))!.id;
      game.onAction(s, f.ctx, p, { type: 'caseVote', round: 1, ranking: [choice] });
    }
    expect(s.sub).toBe('tally');
    // Each case got 1st-place vote from the 1 player not on it -> every player marked 1 & wrote 1 -> 300 pts each
    for (const p of ids(3)) expect(s.scores[p]).toBe(2 * CASE_RANK_PTS[0]);
  });

  it('never stalls when players leave mid-game or return, across 3..12 players', () => {
    const f = fakeCtx();
    const s = game.setup(f.ctx, roster(4), game.defaultSettings);
    f.setState(s);

    game.onPlayerLeave!(s, f.ctx, 'p3');
    for (const p of ['p0', 'p1', 'p2']) {
      game.onAction(s, f.ctx, p, { type: 'house', round: 0 });
      game.onAction(s, f.ctx, p, { type: 'lockClue', round: 0 });
    }
    expect(s.phase).toBe('mark');

    game.onPlayerReturn!(s, f.ctx, 'p3');
    expect(s.gone).toEqual([]);

    for (const p of ids(4)) game.onPlayerLeave!(s, f.ctx, p);
    let guard = 0;
    while (s.phase !== 'done' && guard++ < 50) {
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
