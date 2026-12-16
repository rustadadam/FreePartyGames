// Conspiracy Board invariants: content pack, planning, upload validation, secret leaks,
// draft autosave, stale action pinning, leaver handling, n=3 voting, shared scoring, and bot completion.
import { describe, expect, it } from 'vitest';
import game, { type CbState, type CbView } from '../src/games/conspiracy-board/logic';
import {
  BOT_LEAK_HEADLINES,
  BOT_MASTER_THEORIES,
  BOT_OP_NAMES,
  HOUSE_CARDS,
  OFFICIAL_REPORTS,
} from '../src/games/conspiracy-board/content';
import {
  LEAK_PTS_PER_VOTE,
  MARK_PTS_PER_VOTE,
  MASTER_PTS_PER_VOTE,
  MAX_DATA_URL_CHARS,
  MAX_LEAK_CHARS,
  MAX_MASTER_CHARS,
  MAX_OP_CHARS,
  planFiles,
  selectFeaturedIndices,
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

describe('conspiracy-board content and planners', () => {
  it('provides at least 36 unique House Evidence Cards, 30 Official Reports, and bounded bot lines', () => {
    expect(HOUSE_CARDS.length).toBeGreaterThanOrEqual(36);
    expect(new Set(HOUSE_CARDS.map((c) => c.id)).size).toBe(HOUSE_CARDS.length);
    expect(new Set(HOUSE_CARDS.map((c) => c.label)).size).toBe(HOUSE_CARDS.length);
    expect(OFFICIAL_REPORTS.length).toBeGreaterThanOrEqual(30);
    for (const h of BOT_LEAK_HEADLINES) expect(h.length).toBeLessThanOrEqual(MAX_LEAK_CHARS);
    for (const op of BOT_OP_NAMES) expect(op.length).toBeLessThanOrEqual(MAX_OP_CHARS);
    for (const th of BOT_MASTER_THEORIES) expect(th.length).toBeLessThanOrEqual(MAX_MASTER_CHARS);
  });

  it('plans at most 6 Case Files and features every player in <= 6 Round 2 boards for 3..12 players', () => {
    for (let n = 3; n <= 12; n++) {
      const files = planFiles(n);
      expect(files.length).toBeLessThanOrEqual(6);
      expect(files.reduce((a, b) => a + b, 0)).toBe(n);
      for (const size of files) {
        expect(size).toBeGreaterThanOrEqual(2);
        expect(size).toBeLessThanOrEqual(3);
      }

      const featured = selectFeaturedIndices(n);
      expect(featured.length).toBe(Math.min(n, 6));
      const covered = new Set<number>();
      for (const b of featured) {
        covered.add(b);
        covered.add((b + 1) % n);
      }
      expect(covered.size).toBe(n);
    }
  });
});

describe('conspiracy-board upload validation', () => {
  it('accepts valid webp/jpeg data URLs under 52KB, rejects bad prefixes and oversized payloads, and stores via assets', () => {
    const validWebp = 'data:image/webp;base64,UklGRh4AAABXRUJQVlA4TBEAAAAvAAAAAAfQ//73v/+BiOh/AAA=';
    const validJpeg = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAA==';

    expect(game.actionSchema.safeParse({ type: 'upload', round: 0, slot: 0, dataUrl: validWebp }).success).toBe(true);
    expect(game.actionSchema.safeParse({ type: 'upload', round: 0, slot: 1, dataUrl: validJpeg }).success).toBe(true);

    expect(game.actionSchema.safeParse({ type: 'upload', round: 0, slot: 0, dataUrl: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUg==' }).success).toBe(false);
    expect(game.actionSchema.safeParse({ type: 'upload', round: 0, slot: 0, dataUrl: 'https://example.com/photo.webp' }).success).toBe(false);
    expect(game.actionSchema.safeParse({ type: 'upload', round: 0, slot: 0, dataUrl: 'data:image/webp;base64,' }).success).toBe(false);
    expect(
      game.actionSchema.safeParse({
        type: 'upload',
        round: 0,
        slot: 0,
        dataUrl: `data:image/webp;base64,${'A'.repeat(MAX_DATA_URL_CHARS)}`,
      }).success,
    ).toBe(false);

    const f = fakeCtx();
    const s = game.setup(f.ctx, roster(3), game.defaultSettings);
    f.setState(s);
    game.onAction(s, f.ctx, 'p0', { type: 'upload', round: 0, slot: 0, dataUrl: validWebp });
    expect(s.slots.p0[0]?.kind).toBe('upload');
    const assetId = (s.slots.p0[0] as { kind: 'upload'; assetId: string }).assetId;
    expect(f.assets.get(assetId)).toBe(validWebp);
    // Raw dataUrl must never appear in state or any view.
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
            .filter(([pid]) => pid !== me)
            .flatMap(([, pair]) => pair.filter(Boolean).map((e) => (e!.kind === 'upload' ? e!.assetId : e!.cardId)));
          return otherAssets.length ? { exact: otherAssets } : null;
        }

        if (s.phase === 'leak-write') {
          const others = Object.entries(s.leakInbox)
            .filter(([pid]) => pid !== me)
            .map(([, txt]) => txt);
          return others.length ? { exact: others } : null;
        }

        if (s.phase === 'mark-draw') {
          const others = Object.entries(s.markInbox)
            .filter(([pid]) => pid !== me)
            .map(([, aid]) => aid)
            .filter((x): x is string => Boolean(x));
          return others.length ? { exact: others } : null;
        }

        if (s.phase === 'mark-name') {
          const others = Object.entries(s.nameInbox)
            .filter(([pid]) => pid !== me)
            .map(([, txt]) => txt);
          return others.length ? { exact: others } : null;
        }

        if (s.phase === 'master-write') {
          const others = Object.entries(s.masterInbox)
            .filter(([pid]) => pid !== me)
            .map(([, txt]) => txt);
          return others.length ? { exact: others } : null;
        }

        return null;
      });
      expect(leaks).toEqual([]);

      // Author identities stay hidden during leak-reveal vote, mark-reveal show/vote, and master-vote.
      for (const r of records) {
        const v = r.view as CbView;
        if (v.phase === 'leak-reveal' && v.sub === 'vote' && v.leak) {
          for (const h of v.leak.headlines) {
            expect(h.by).toBeNull();
            expect(h.voters).toBeNull();
            expect(v.players).not.toContain(h.id);
          }
          if (players >= 4 && v.you && !v.you.leakEligible) {
            expect(v.you.ownHeadlineId).toBeNull();
          }
        }
        if (v.phase === 'mark-reveal' && v.sub !== 'tally' && v.markReveal) {
          for (const b of v.markReveal.boards) {
            expect(b.drawer).toBeNull();
            expect(b.namer).toBeNull();
            expect(b.voters).toBeNull();
          }
        }
        if (v.phase === 'master-vote' && v.master?.theories) {
          for (const t of v.master.theories) {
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
  it('submits drafts on timer expiry across all 4 authoring phases, ignores post-submit/stale drafts, and hides drafts from views', () => {
    const f = fakeCtx();
    const s = game.setup(f.ctx, roster(3), game.defaultSettings);
    f.setState(s);

    // Complete drop
    for (const p of ids(3)) {
      game.onAction(s, f.ctx, p, { type: 'house', round: 0, slot: 0 });
      game.onAction(s, f.ctx, p, { type: 'house', round: 0, slot: 1 });
      game.onAction(s, f.ctx, p, { type: 'lockDrop', round: 0 });
    }
    expect(s.phase).toBe('leak-write');

    // p0 sends draft; p1 submits real then sends stale draft (ignored)
    game.onAction(s, f.ctx, 'p0', { type: 'draft', round: 1, phase: 'leak-write', text: 'SECRET LEAK DRAFT' });
    game.onAction(s, f.ctx, 'p1', { type: 'leakWrite', round: 1, file: 0, text: 'Real leak headline' });
    game.onAction(s, f.ctx, 'p1', { type: 'draft', round: 1, phase: 'leak-write', text: 'Should not overwrite' });
    // Draft must not appear in any view
    for (const p of ids(3)) {
      expect(JSON.stringify(game.view(s, { kind: 'player', id: p }))).not.toContain('SECRET LEAK DRAFT');
    }
    expect(JSON.stringify(game.view(s, { kind: 'screen' }))).not.toContain('SECRET LEAK DRAFT');
    expect(s.leakInbox.p0).toBeUndefined();

    // Timer expires: p0's draft becomes headline, p2 gets auto fallback
    f.fire('phase');
    expect(s.phase).toBe('leak-reveal');
    const headlines = s.files[0].headlines;
    expect(headlines.find((h) => h.id === 'p0')).toMatchObject({ text: 'SECRET LEAK DRAFT', auto: false });
    expect(headlines.find((h) => h.id === 'p1')).toMatchObject({ text: 'Real leak headline', auto: false });
    expect(headlines.find((h) => h.id === 'p2')?.auto).toBe(true);

    // Stale Round 1 action arriving in leak-reveal is ignored
    game.onAction(s, f.ctx, 'p2', { type: 'leakWrite', round: 1, file: 0, text: 'Too late!' });
    expect(s.files[0].headlines.find((h) => h.id === 'p2')?.text).not.toBe('Too late!');

    // Advance leak-reveal -> mark-draw
    f.fire('phase'); // vote -> tally
    f.fire('phase'); // tally -> mark-draw
    expect(s.phase).toBe('mark-draw');

    // p0 drafts strokes, p1 submits blank, p2 leaves unmarked
    game.onAction(s, f.ctx, 'p0', { type: 'draft', round: 2, phase: 'mark-draw', strokes: redStroke });
    game.onAction(s, f.ctx, 'p1', { type: 'markDraw', round: 2, strokes: [] });
    f.fire('phase');
    expect(s.phase).toBe('mark-name');
    expect(s.boards[0].markAsset).not.toBeNull();
    expect(s.boards[1].markAsset).toBeNull();

    // p0 drafts opName
    game.onAction(s, f.ctx, 'p0', { type: 'draft', round: 2, phase: 'mark-name', text: 'OP DRAFT NAME' });
    for (const p of ids(3)) {
      expect(JSON.stringify(game.view(s, { kind: 'player', id: p }))).not.toContain('OP DRAFT NAME');
    }
    f.fire('phase');
    expect(s.phase).toBe('mark-reveal');
    expect(s.boards.find((b) => b.namer === 'p0')).toMatchObject({ opName: 'OP DRAFT NAME', nameAuto: false });

    // Advance mark-reveal show -> vote -> tally -> master-write
    f.fire('phase'); // show -> vote
    f.fire('phase'); // vote -> tally
    f.fire('phase'); // tally -> master-write
    expect(s.phase).toBe('master-write');

    // p0 drafts master theory
    game.onAction(s, f.ctx, 'p0', { type: 'draft', round: 3, phase: 'master-write', text: 'SECRET MASTER DRAFT' });
    expect(JSON.stringify(game.view(s, { kind: 'screen' }))).not.toContain('SECRET MASTER DRAFT');
    f.fire('phase');
    expect(s.phase).toBe('master-vote');
    expect(s.masterTheories.find((t) => t.id === 'p0')).toMatchObject({ text: 'SECRET MASTER DRAFT', auto: false });

    // Draft schema enforces phase-specific char limits
    expect(game.actionSchema.safeParse({ type: 'draft', round: 1, phase: 'leak-write', text: 'x'.repeat(81) }).success).toBe(false);
    expect(game.actionSchema.safeParse({ type: 'draft', round: 2, phase: 'mark-name', text: 'x'.repeat(49) }).success).toBe(false);
    expect(game.actionSchema.safeParse({ type: 'draft', round: 3, phase: 'master-write', text: 'x'.repeat(101) }).success).toBe(false);
  });
});

describe('conspiracy-board n=3 voting, shared scoring, and leaver handling', () => {
  it('allows n=3 players to vote for any other headline/board while blocking own, and awards Round 1/2/3 points accurately', () => {
    const f = fakeCtx();
    const s = game.setup(f.ctx, roster(3), game.defaultSettings);
    f.setState(s);

    // Drop
    for (const p of ids(3)) {
      game.onAction(s, f.ctx, p, { type: 'house', round: 0, slot: 0 });
      game.onAction(s, f.ctx, p, { type: 'house', round: 0, slot: 1 });
      game.onAction(s, f.ctx, p, { type: 'lockDrop', round: 0 });
    }
    // Round 1 write
    ids(3).forEach((p, i) => game.onAction(s, f.ctx, p, { type: 'leakWrite', round: 1, file: 0, text: `Leak ${i}` }));
    expect(s.phase).toBe('leak-reveal');

    const v0 = game.view(s, { kind: 'player', id: 'p0' }) as CbView;
    expect(v0.you?.leakEligible).toBe(true);
    expect(v0.leak?.headlines.length).toBe(3);
    const ownH = v0.you!.ownHeadlineId!;
    const p1HIdx = v0.leak!.headlines.findIndex((h) => h.text === 'Leak 1');
    const p1HId = v0.leak!.headlines[p1HIdx].id;

    // Voting for own headline is blocked
    game.onAction(s, f.ctx, 'p0', { type: 'leakVote', round: 1, file: 0, choice: ownH });
    expect(s.files[0].votes.p0).toBeUndefined();

    // p0 and p2 vote for p1's headline; p1 votes for p0's
    const p0HId = v0.leak!.headlines.find((h) => h.text === 'Leak 0')!.id;
    game.onAction(s, f.ctx, 'p0', { type: 'leakVote', round: 1, file: 0, choice: p1HId });
    game.onAction(s, f.ctx, 'p2', { type: 'leakVote', round: 1, file: 0, choice: p1HId });
    game.onAction(s, f.ctx, 'p1', { type: 'leakVote', round: 1, file: 0, choice: p0HId });

    expect(s.sub).toBe('tally');
    expect(s.scores.p1).toBe(2 * LEAK_PTS_PER_VOTE);
    expect(s.scores.p0).toBe(1 * LEAK_PTS_PER_VOTE);
    expect((game.view(s, { kind: 'player', id: 'p1' }) as CbView).you?.earned[0].pts).toBe(200);

    // Advance to Round 2
    f.fire('phase');
    expect(s.phase).toBe('mark-draw');
    ids(3).forEach((p) => game.onAction(s, f.ctx, p, { type: 'markDraw', round: 2, strokes: redStroke }));
    expect(s.phase).toBe('mark-name');
    ids(3).forEach((p, i) => game.onAction(s, f.ctx, p, { type: 'markName', round: 2, text: `OP ${i}` }));
    expect(s.phase).toBe('mark-reveal');
    expect(s.sub).toBe('show');

    f.fire('phase');
    expect(s.sub).toBe('vote');
    const mv0 = game.view(s, { kind: 'player', id: 'p0' }) as CbView;
    // At n=3, p0 is banned only from board they drew (b0), leaving 2 options!
    expect(mv0.you?.bannedBoardIds).toEqual(['b0']);
    game.onAction(s, f.ctx, 'p0', { type: 'markVote', round: 2, board: 'b0' }); // blocked
    expect(s.markVotes.p0).toBeUndefined();

    // Everyone votes for a valid board not drawn by them:
    // b0 (drawer p0, namer p1) receives votes from p1 and p2!
    game.onAction(s, f.ctx, 'p1', { type: 'markVote', round: 2, board: 'b0' });
    game.onAction(s, f.ctx, 'p2', { type: 'markVote', round: 2, board: 'b0' });
    game.onAction(s, f.ctx, 'p0', { type: 'markVote', round: 2, board: 'b1' });
    expect(s.sub).toBe('tally');

    // b0 got 2 votes -> p0 (drawer) +200, p1 (namer) +200; b1 (drawer p1, namer p2) got 1 vote -> p1 +100, p2 +100
    expect(s.scores.p0).toBe(100 + 2 * MARK_PTS_PER_VOTE);
    expect(s.scores.p1).toBe(200 + 2 * MARK_PTS_PER_VOTE + 1 * MARK_PTS_PER_VOTE);
    expect(s.scores.p2).toBe(0 + 1 * MARK_PTS_PER_VOTE);

    // Advance to Round 3
    f.fire('phase');
    expect(s.phase).toBe('master-write');
    ids(3).forEach((p, i) => game.onAction(s, f.ctx, p, { type: 'masterWrite', round: 3, text: `Theory ${i}` }));
    expect(s.phase).toBe('master-vote');
    const tv0 = game.view(s, { kind: 'player', id: 'p0' }) as CbView;
    const t2Id = tv0.master!.theories!.find((t) => t.text === 'Theory 2')!.id;
    const t0Id = tv0.master!.theories!.find((t) => t.text === 'Theory 0')!.id;

    game.onAction(s, f.ctx, 'p0', { type: 'masterVote', round: 3, theory: t2Id });
    game.onAction(s, f.ctx, 'p1', { type: 'masterVote', round: 3, theory: t2Id });
    game.onAction(s, f.ctx, 'p2', { type: 'masterVote', round: 3, theory: t0Id });
    expect(s.phase).toBe('master-finale');
    expect(s.scores.p2).toBe(100 + 2 * MASTER_PTS_PER_VOTE);

    f.fire('phase');
    expect(s.phase).toBe('done');
    expect(game.result(s)).not.toBeNull();
  });

  it('never stalls when a player leaves immediately after setup or mid-round', () => {
    const f = fakeCtx();
    const s = game.setup(f.ctx, roster(4), game.defaultSettings);
    f.setState(s);

    // p3 leaves right after setup!
    game.onPlayerLeave!(s, f.ctx, 'p3');
    for (const p of ['p0', 'p1', 'p2']) {
      game.onAction(s, f.ctx, p, { type: 'house', round: 0, slot: 0 });
      game.onAction(s, f.ctx, p, { type: 'house', round: 0, slot: 1 });
      game.onAction(s, f.ctx, p, { type: 'lockDrop', round: 0 });
    }
    // Should advance immediately without waiting on p3
    expect(s.phase).toBe('leak-write');
    expect(s.pool).toHaveLength(8);

    // Also verify end-to-end bot simulation with a mid-game drop across 3..12 players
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

  it('resolves immediately when all eligible voters leave mid-vote, supports onPlayerReturn, and blocks invalid targets', () => {
    const f = fakeCtx();
    const s = game.setup(f.ctx, roster(4), game.defaultSettings);
    f.setState(s);

    // Incomplete lockDrop is ignored
    game.onAction(s, f.ctx, 'p0', { type: 'house', round: 0, slot: 0 });
    game.onAction(s, f.ctx, 'p0', { type: 'lockDrop', round: 0 });
    expect(s.dropLocked).toEqual([]);

    // p3 leaves during drop; p0..p2 lock in -> advances to leak-write
    game.onPlayerLeave!(s, f.ctx, 'p3');
    for (const p of ['p0', 'p1', 'p2']) {
      game.onAction(s, f.ctx, p, { type: 'house', round: 0, slot: 0 });
      game.onAction(s, f.ctx, p, { type: 'house', round: 0, slot: 1 });
      game.onAction(s, f.ctx, p, { type: 'lockDrop', round: 0 });
    }
    expect(s.phase).toBe('leak-write');

    // p3 returns during leak-write and can submit their headline
    game.onPlayerReturn!(s, f.ctx, 'p3');
    expect(s.gone).toEqual([]);
    for (const p of ids(4)) {
      const myFile = (game.view(s, { kind: 'player', id: p }) as CbView).you!.leakTask!.fileIdx;
      game.onAction(s, f.ctx, p, { type: 'leakWrite', round: 1, file: myFile, text: `Headline ${p}` });
    }
    expect(s.phase).toBe('leak-reveal');
    expect(s.sub).toBe('vote');

    // Ineligible writer cannot vote, and wrong file index is ignored
    const file0 = s.files[0];
    const writer0 = file0.writers[0];
    const voter0 = ids(4).find((id) => !file0.writers.includes(id))!;
    const voter1 = ids(4).find((id) => !file0.writers.includes(id) && id !== voter0)!;
    game.onAction(s, f.ctx, writer0, { type: 'leakVote', round: 1, file: 0, choice: 'h0' });
    game.onAction(s, f.ctx, voter0, { type: 'leakVote', round: 1, file: 1, choice: 'h0' });
    expect(file0.votes).toEqual({});

    // If all remaining eligible voters leave during leak-reveal vote, it resolves immediately to tally
    game.onPlayerLeave!(s, f.ctx, voter0);
    expect(s.sub).toBe('vote');
    game.onPlayerLeave!(s, f.ctx, voter1);
    expect(s.sub).toBe('tally');

    // Everyone leaves: timers advance cleanly to done without stalling
    for (const p of ids(4)) game.onPlayerLeave!(s, f.ctx, p);
    let guard = 0;
    while (s.phase !== 'done' && guard++ < 50) {
      f.fire('phase');
    }
    expect(s.phase).toBe('done');
    expect(game.result(s)).not.toBeNull();
  });

  it('rejects votes for banned boards and unknown/own master theories', () => {
    const f = fakeCtx();
    const s = game.setup(f.ctx, roster(8), game.defaultSettings);
    f.setState(s);

    for (const p of ids(8)) {
      game.onAction(s, f.ctx, p, { type: 'house', round: 0, slot: 0 });
      game.onAction(s, f.ctx, p, { type: 'house', round: 0, slot: 1 });
      game.onAction(s, f.ctx, p, { type: 'lockDrop', round: 0 });
    }
    for (const p of ids(8)) {
      const myFile = (game.view(s, { kind: 'player', id: p }) as CbView).you!.leakTask!.fileIdx;
      game.onAction(s, f.ctx, p, { type: 'leakWrite', round: 1, file: myFile, text: `Headline ${p}` });
    }
    // Skip through all leak-reveal files via timers
    while (s.phase === 'leak-reveal') f.fire('phase');
    expect(s.phase).toBe('mark-draw');

    for (const p of ids(8)) game.onAction(s, f.ctx, p, { type: 'markDraw', round: 2, strokes: redStroke });
    for (const p of ids(8)) game.onAction(s, f.ctx, p, { type: 'markName', round: 2, text: `OP ${p}` });
    expect(s.phase).toBe('mark-reveal');
    f.fire('phase'); // show -> vote
    expect(s.sub).toBe('vote');

    const v0 = game.view(s, { kind: 'player', id: 'p0' }) as CbView;
    const bannedId = v0.you!.bannedBoardIds[0];
    const unfeaturedId = s.boards.find((b) => !s.featuredOrder.includes(b.id))!.id;
    game.onAction(s, f.ctx, 'p0', { type: 'markVote', round: 2, board: bannedId });
    game.onAction(s, f.ctx, 'p0', { type: 'markVote', round: 2, board: unfeaturedId });
    expect(s.markVotes.p0).toBeUndefined();

    // Advance to master-vote
    f.fire('phase'); // vote -> tally
    f.fire('phase'); // tally -> master-write
    for (const p of ids(8)) game.onAction(s, f.ctx, p, { type: 'masterWrite', round: 3, text: `Theory ${p}` });
    expect(s.phase).toBe('master-vote');

    const mv0 = game.view(s, { kind: 'player', id: 'p0' }) as CbView;
    game.onAction(s, f.ctx, 'p0', { type: 'masterVote', round: 3, theory: mv0.you!.ownTheoryId! });
    game.onAction(s, f.ctx, 'p0', { type: 'masterVote', round: 3, theory: 't99' });
    expect(s.masterVotes.p0).toBeUndefined();
  });
});
