// Library Liars: stand and Scholar turns dealt evenly, the Scholar secret (swap-invariant views, no leaks),
// scoring, stale rounds, early end, leavers, and the article pack.
import { describe, expect, it } from 'vitest';
import type { GameCtx } from '../src/core/game';
import { Rng } from '../src/core/rng';
import { findLeaks, recordViews } from '../src/core/testkit';
import { ARTICLES } from '../src/games/library-liars/content';
import libraryLiars, { type LLState, type LLView } from '../src/games/library-liars/logic';
import { REVEAL_MS } from '../src/games/library-liars/rules';

/** A ctx whose clock the test moves; `fire` runs the one phase timer. */
function setup(players: number, settings: Partial<typeof libraryLiars.defaultSettings> = {}, seed = 1) {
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
  const s = libraryLiars.setup(ctx, infos, { ...libraryLiars.defaultSettings, ...settings });
  const fire = () => {
    now = s.deadline as number;
    libraryLiars.onTimer!(s, ctx, 'phase');
  };
  const vote = (id: string, pick: string, round = s.round) => libraryLiars.onAction(s, ctx, id, libraryLiars.actionSchema.parse({ type: 'vote', round, pick }));
  const view = (id?: string, state: LLState = s) => libraryLiars.view(state, id ? { kind: 'player', id } : { kind: 'screen' }) as LLView;
  const leave = (id: string) => libraryLiars.onPlayerLeave!(s, ctx, id);
  const voters = () => s.playerIds.filter((id) => !s.stand.includes(id));
  const bluffers = () => s.stand.filter((id) => id !== s.scholar);
  return { s, ctx, fire, vote, view, leave, voters, bluffers };
}

const spread = (counts: Record<string, number>) => Math.max(...Object.values(counts)) - Math.min(...Object.values(counts));

describe('library-liars: the pack', () => {
  it('has at least 60 distinct articles with 2-3 short sentences each', () => {
    expect(ARTICLES.length).toBeGreaterThanOrEqual(60);
    expect(new Set(ARTICLES.map((a) => a.article)).size).toBe(ARTICLES.length);
    expect(new Set(ARTICLES.map((a) => a.title)).size).toBe(ARTICLES.length);
    for (const a of ARTICLES) {
      // A sentence ends in . ! or ? that is not an initial ("B. F. Skinner").
      const sentences = a.briefing.match(/(?<![A-Z])[.!?](?=\s|$)/g) ?? [];
      expect(sentences.length, a.article).toBeGreaterThanOrEqual(2);
      expect(sentences.length, a.article).toBeLessThanOrEqual(3);
      const words = a.briefing.split(/\s+/).length;
      expect(words, a.article).toBeLessThanOrEqual(55);
      expect(a.title.length, a.article).toBeGreaterThan(2);
      expect(a.title, a.article).not.toMatch(/\(/);
    }
  });
});

describe('library-liars: the Scholar facts', () => {
  it('gives every article 4-6 short, distinct, non-empty facts', () => {
    for (const a of ARTICLES) {
      expect(a.facts.length, a.article).toBeGreaterThanOrEqual(4);
      expect(a.facts.length, a.article).toBeLessThanOrEqual(6);
      for (const f of a.facts) {
        expect(f.trim().length, a.article).toBeGreaterThan(0);
        expect(f.length, `${a.article}: ${f}`).toBeLessThanOrEqual(100);
      }
      expect(new Set(a.facts).size, a.article).toBe(a.facts.length);
    }
  });

  it('gives a Wikipedia source line to first-shelf stories only', () => {
    const wiki = ARTICLES.filter((a) => a.source !== null);
    expect(wiki.length).toBeGreaterThanOrEqual(100);
    for (const a of wiki) expect(a.source).toBe(`Wikipedia, ${a.article}`);
    expect(ARTICLES.length - wiki.length).toBeGreaterThanOrEqual(100);
  });

  it('leaves out the rows that were too thin', () => {
    const names = ARTICLES.map((a) => a.article);
    expect(names).not.toContain('Omsk Metro');
    expect(names).not.toContain('Kingdom of Elleore');
  });

  it('puts the facts on the Scholar card only, and never in the reveal', () => {
    const { s, fire, view, voters, bluffers } = setup(8, {}, 4);
    const card = view(s.scholar!).you!.card;
    expect(card).toEqual({ kind: 'read', briefing: s.article!.briefing, facts: s.article!.facts });
    for (const id of [...voters(), ...bluffers()]) for (const f of s.article!.facts) expect(JSON.stringify(view(id))).not.toContain(JSON.stringify(f));
    for (const f of s.article!.facts) expect(JSON.stringify(view())).not.toContain(JSON.stringify(f));
    fire();
    fire();
    expect(s.phase).toBe('reveal');
    for (const id of [s.scholar!, ...voters(), ...bluffers(), undefined]) for (const f of s.article!.facts) expect(JSON.stringify(view(id))).not.toContain(JSON.stringify(f));
  });
});

describe('library-liars: dealing', () => {
  it('seats everyone on the stand evenly, and deals Scholar turns to the fewest-so-far', () => {
    for (const players of [4, 5, 6, 8, 11, 16]) {
      for (const seed of [1, 2, 3]) {
        const { s, fire } = setup(players, { rounds: 12 }, seed);
        const articles = new Set<string>();
        while (s.phase !== 'done') {
          if (s.phase === 'brief') {
            expect(s.stand).toHaveLength(3);
            expect(new Set(s.stand).size).toBe(3);
            expect(s.stand).toContain(s.scholar);
            articles.add(s.article!.article);
            // The Scholar had the fewest Scholar turns among the three (their count now includes this round).
            const others = s.stand.filter((id) => id !== s.scholar).map((id) => s.scholarCount[id]);
            expect(s.scholarCount[s.scholar!] - 1).toBeLessThanOrEqual(Math.min(...others));
          }
          fire();
        }
        expect(articles.size).toBe(12); // no article twice
        expect(spread(s.standCount), `stand ${players}p seed ${seed}`).toBeLessThanOrEqual(2);
        expect(spread(s.scholarCount), `scholar ${players}p seed ${seed}`).toBeLessThanOrEqual(1);
      }
    }
  });

  it('gives every guest a Scholar turn before anyone gets a second, when rounds equal players', () => {
    const { s, fire } = setup(6, { rounds: 6 }, 7);
    while (s.phase !== 'done') fire();
    expect(Object.values(s.scholarCount)).toEqual([1, 1, 1, 1, 1, 1]);
    expect(spread(s.standCount)).toBeLessThanOrEqual(2); // the deal's own bound (plan/LEDGER.md); the seed shifts with the pack size
  });

  it('shuffles the seat order, so a position says nothing about the Scholar', () => {
    const seen = new Set<number>();
    for (let seed = 1; seed <= 30; seed++) {
      const { s } = setup(8, {}, seed);
      seen.add(s.stand.indexOf(s.scholar!));
    }
    expect([...seen].sort()).toEqual([0, 1, 2]);
  });
});

describe('library-liars: the Scholar secret', () => {
  it('shows voters and the screen the same page whichever stand member is the Scholar, and both bluffers the same page', () => {
    for (const phase of ['brief', 'ask'] as const) {
      const { s, ctx, fire, voters } = setup(8, {}, 4);
      if (phase === 'ask') fire();
      expect(s.phase).toBe(phase);
      const [a, b, c] = s.stand;
      const asScholar = (who: string): LLState => ({ ...structuredClone(s), scholar: who });
      const views = (state: LLState) => ({
        screen: JSON.stringify(libraryLiars.view(state, { kind: 'screen' })),
        voters: voters().map((id) => JSON.stringify(libraryLiars.view(state, { kind: 'player', id }))),
        bluffers: state.stand.filter((id) => id !== state.scholar).map((id) => JSON.stringify(libraryLiars.view(state, { kind: 'player', id }))),
        scholar: JSON.stringify(libraryLiars.view(state, { kind: 'player', id: state.scholar! })),
      });
      const [va, vb, vc] = [asScholar(a), asScholar(b), asScholar(c)].map(views);
      expect(ctx).toBeTruthy();
      for (const v of [vb, vc]) {
        expect(v.screen).toBe(va.screen);
        expect(v.voters).toEqual(va.voters);
      }
      for (const v of [va, vb, vc]) expect(v.bluffers[0]).toBe(v.bluffers[1]); // the two bluffers' pages are identical
      expect(vb.bluffers[0]).toBe(va.bluffers[0]);
      expect(vc.bluffers[0]).toBe(va.bluffers[0]);
      expect(va.scholar).not.toBe(va.bluffers[0]); // and the Scholar's own page is the only one that carries the briefing
      expect(va.scholar).toContain(s.article!.briefing);
    }
  });

  it('never puts the briefing or the Scholar in any other view before the reveal', () => {
    for (const screen of [true, false]) {
      const { records } = recordViews<LLState>(libraryLiars, { players: 8, seed: 3, screen });
      const leaks = findLeaks(records, (r) => {
        if (r.state.phase !== 'brief' && r.state.phase !== 'ask') return null;
        if (r.viewerKey === r.state.scholar) return null;
        return { text: [r.state.article!.briefing, ...r.state.article!.facts, r.state.article!.title.toLowerCase().includes(r.state.article!.article.toLowerCase()) ? '' : r.state.article!.article], exact: ['scholar', 'briefing', 'source'] };
      });
      expect(leaks).toEqual([]);
      // Before the reveal, no view names who voted for whom.
      for (const r of records) {
        if (r.state.phase === 'brief' || r.state.phase === 'ask') expect((r.view as LLView).reveal).toBeNull();
      }
    }
  });

  it('shows the whole truth once the reveal begins', () => {
    const { s, fire, voters, view } = setup(6, {}, 2);
    fire();
    fire(); // brief -> ask -> reveal on the timer
    expect(s.phase).toBe('reveal');
    const v = view(voters()[0]);
    expect(v.reveal?.scholar).toBe(s.scholar);
    expect(v.reveal?.briefing).toBe(s.article!.briefing);
    expect(v.reveal?.source).toBe(s.article!.source);
    expect(view().reveal?.scholar).toBe(s.scholar);
  });
});

describe('library-liars: voting and scoring', () => {
  it('pays +2 to a guest who finds the Scholar, +1 per finder to the Scholar and +1 per fool to a bluffer, with reasons', () => {
    const { s, fire, vote, voters, bluffers, view } = setup(8, {}, 5);
    fire(); // ask
    const [v1, v2, v3, v4, v5] = voters();
    const [b1, b2] = bluffers();
    vote(v1, s.scholar!);
    vote(v2, s.scholar!);
    vote(v3, b1);
    vote(v4, b1);
    expect(s.phase).toBe('ask');
    vote(v5, b2);
    expect(s.phase).toBe('reveal'); // the last voter ended it early
    expect(s.scores[v1]).toBe(2);
    expect(s.scores[v2]).toBe(2);
    expect(s.scores[v3]).toBe(0);
    expect(s.scores[s.scholar!]).toBe(2);
    expect(s.scores[b1]).toBe(2);
    expect(s.scores[b2]).toBe(1);
    expect(view(v1).you?.earned).toEqual([{ pts: 2, why: 'found the Scholar' }]);
    expect(view(s.scholar!).you?.earned).toEqual([{ pts: 2, why: 'guests found you' }]);
    expect(view(b1).you?.earned).toEqual([{ pts: 2, why: 'fooled guests' }]);
    expect(view(v3).you?.earned).toEqual([]);
    const reveal = view().reveal!;
    expect(reveal.votes[v3]).toBe(b1);
  });

  it('lets a vote change until the stand is questioned out, and counts the last pick', () => {
    const { s, fire, vote, voters, bluffers } = setup(6, {}, 3);
    fire();
    const [v1, v2] = voters();
    vote(v1, bluffers()[0]);
    vote(v1, s.scholar!);
    vote(v2, s.scholar!);
    fire(); // the third voter never votes, so the timer ends ask
    expect(s.scores[v1]).toBe(2);
  });

  it('counts a vote for a stand guest who left, and ignores picks outside the stand', () => {
    const { s, fire, vote, voters, bluffers, leave } = setup(6, {}, 6);
    fire();
    const [v1, v2, v3] = voters();
    const b = bluffers()[0];
    vote(v1, 'p99');
    expect(s.votes[v1]).toBeUndefined();
    vote(v1, b);
    leave(b); // a stand guest who leaves keeps their seat
    expect(s.stand).toContain(b);
    vote(v2, s.scholar!);
    vote(v3, b);
    expect(s.phase).toBe('reveal');
    expect(s.scores[b]).toBe(2);
  });

  it('ignores votes from the stand, from strangers, outside `ask` and from another round', () => {
    const { s, fire, vote, voters } = setup(6, { rounds: 3 }, 8);
    const voter = voters()[0];
    vote(voter, s.scholar!); // brief
    expect(s.votes).toEqual({});
    fire(); // ask
    vote(s.stand[0], s.scholar!);
    vote('stranger', s.scholar!);
    vote(voter, s.scholar!, s.round + 1);
    expect(s.votes).toEqual({});
    const round1 = s.round;
    fire();
    fire(); // reveal -> round 2 brief
    expect(s.round).toBe(2);
    fire(); // round 2 ask
    for (const id of s.playerIds) if (!s.stand.includes(id)) vote(id, s.scholar!, round1); // late resends from round 1
    expect(s.votes).toEqual({});
    expect(s.phase).toBe('ask');
  });
});

describe('library-liars: timing and leavers', () => {
  it('gives every phase a deadline and finishes on its timers alone', () => {
    const { s, fire } = setup(4, { rounds: 3, readSeconds: 15, askSeconds: 45 });
    const phases: string[] = [];
    while (s.phase !== 'done') {
      expect(s.deadline).not.toBeNull();
      phases.push(s.phase);
      fire();
    }
    expect(phases).toEqual(['brief', 'ask', 'reveal', 'brief', 'ask', 'reveal', 'brief', 'ask', 'reveal']);
    expect(libraryLiars.result(s)?.scores).toBeTruthy();
    expect(s.phaseTotalMs).toBe(REVEAL_MS);
  });

  it('does not wait for a voter who leaves, and ends at once when the last one who has not voted leaves', () => {
    const { s, fire, vote, voters, leave } = setup(7, {}, 9);
    fire();
    const vs = voters();
    for (const id of vs.slice(0, -1)) vote(id, s.scholar!);
    expect(s.phase).toBe('ask');
    leave(vs[vs.length - 1]);
    expect(s.phase).toBe('reveal');
  });

  it('keeps going when everyone left and fewer than three remain', () => {
    const { s, fire, leave } = setup(4, { rounds: 3 });
    for (const id of ['p2', 'p3', 'p4']) leave(id);
    let guard = 0;
    while (s.phase !== 'done' && guard++ < 50) fire();
    expect(s.phase).toBe('done');
    expect(s.stand).toHaveLength(3);
  });

  it('seats a guest who left only when too few remain', () => {
    const { s, fire, leave } = setup(8, { rounds: 8 }, 11);
    leave('p1');
    while (s.phase !== 'done') {
      if (s.phase === 'brief' && s.round > 1) expect(s.stand).not.toContain('p1');
      fire();
    }
  });

  it('puts a view of every phase within the size cap and plain JSON', () => {
    const { s, fire, view } = setup(16, {}, 1);
    while (s.phase !== 'done') {
      for (const id of [undefined, ...s.playerIds]) expect(JSON.stringify(view(id)).length).toBeLessThan(8_000);
      fire();
    }
  });
});
