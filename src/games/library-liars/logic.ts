// Library Liars: a talking bluff game. Three guests take the stand each round; one (the Scholar) has
// read a strange real Wikipedia article, the other two only know its title. The room questions them
// out loud (there is no question UI) and votes on their phones for the real reader.
// Pure TypeScript: no DOM, no Cloudflare, no Math.random / Date.now (use ctx.rng / ctx.now).
import { z } from 'zod';
import { defineGame, type GameCtx } from '../../core/game';
import type { SettingField } from '../../shared/types';
import { ARTICLES, type Article } from './content';
import {
  BLUFF_PTS_PER_FOOL,
  DEFAULT_ASK_SECONDS,
  DEFAULT_READ_SECONDS,
  DEFAULT_ROUNDS,
  FIND_PTS,
  REVEAL_MS,
  SCHOLAR_PTS_PER_FINDER,
  STAND_SIZE,
} from './rules';

/** The round an action was tapped in: one that arrives after it has passed is dropped (docs/LESSONS.md). */
export const actionSchema = z
  .object({ type: z.literal('vote'), round: z.number().int().min(1), pick: z.string().min(1).max(64) })
  .strict();
export type LLAction = z.infer<typeof actionSchema>;

export interface LLSettings {
  rounds: number;
  readSeconds: number;
  askSeconds: number;
}

const settingsFields: SettingField[] = [
  { key: 'rounds', label: 'Rounds', hint: 'Three guests take the stand each round', min: 3, max: 12, step: 1 },
  { key: 'readSeconds', label: 'Reading time', hint: 'The stand reads its cards', min: 15, max: 45, step: 5, unit: 's' },
  { key: 'askSeconds', label: 'Questioning time', hint: 'The room questions the stand', min: 45, max: 180, step: 15, unit: 's' },
];

export type Phase = 'brief' | 'ask' | 'reveal' | 'done';

/** One line of "where did my points come from" (same shape as the kit's PointsLine). */
export interface LLPointsLine {
  pts: number;
  why: string;
}

export interface LLState {
  playerIds: string[];
  names: Record<string, string>;
  /** Left the game (onPlayerLeave). The game never waits on them. */
  gone: string[];
  round: number;
  rounds: number;
  readMs: number;
  askMs: number;
  phase: Phase;
  /** Server ms when the current phase ends (also armed as the `phase` timer). */
  deadline: number | null;
  /** Length of the current phase, for the kit Timer ring. */
  phaseTotalMs: number;
  /** Article order for the whole game: no article twice (the pack has far more than 12). */
  deck: number[];
  /** The round's article, copied in so a snapshot never depends on the pack's order. */
  article: Article | null;
  /** The three on the stand, in the order everyone sees them (shuffled: position says nothing). */
  stand: string[];
  scholar: string | null;
  /** Times each player has taken the stand / been the Scholar. */
  standCount: Record<string, number>;
  scholarCount: Record<string, number>;
  /** voter id -> the stand member they picked (changeable until `ask` ends). */
  votes: Record<string, string>;
  /** Server ms when the reveal began (the shared clock for its steps). */
  revealAt: number | null;
  scores: Record<string, number>;
  /** This round's points per player, with reasons. Filled at the reveal. */
  earned: Record<string, LLPointsLine[]>;
  /** Voters fooled so far, per player, over the whole game (for the summary). */
  fooledTotal: Record<string, number>;
}

/** The private card a stand phone can show: same shape for both bluffers, so their views are identical. */
export type LLCard = { kind: 'read'; briefing: string; facts: string[] } | { kind: 'bluff' };

export interface LLYou {
  /** 'stand' for the three on the stand, 'voter' for everyone else. Public by the stand list anyway. */
  role: 'stand' | 'voter';
  /** Stand only, in `brief` and `ask`: the card behind "hold to peek". */
  card: LLCard | null;
  /** A voter's own pick. */
  vote: string | null;
  /** This round's points with reasons, once the reveal is on. */
  earned: LLPointsLine[];
}

export interface LLReveal {
  scholar: string;
  briefing: string;
  /** The source line ("Wikipedia, <article>"), or null for a story with none. */
  source: string | null;
  /** Who picked whom (a vote for someone who left still counts). */
  votes: Record<string, string>;
  /** Server ms when the reveal began. */
  startAt: number;
}

export interface LLView {
  phase: Phase;
  round: number;
  rounds: number;
  deadline: number | null;
  total: number;
  title: string;
  stand: string[];
  /** Present voters, in seat order (for the DoneWall). */
  voters: string[];
  /** Present voters who have voted (not for whom). */
  voted: string[];
  /** The screen and spectators have no `you`. */
  you: LLYou | null;
  /** Public only from the reveal on. */
  reveal: LLReveal | null;
}

const hasLeft = (s: LLState, id: string): boolean => s.gone.includes(id);
const voterIds = (s: LLState): string[] => s.playerIds.filter((id) => !s.stand.includes(id));
const presentVoters = (s: LLState): string[] => voterIds(s).filter((id) => !hasLeft(s, id));

/** Scholar turns count this much more than stand seats when judging how even a deal is. */
const SCHOLAR_WEIGHT = 3;
const squares = (ids: readonly string[], count: Record<string, number>): number => ids.reduce((sum, id) => sum + (count[id] ?? 0) ** 2, 0);

/**
 * The stand and its Scholar, dealt so seats and Scholar turns both stay as even as they can. Every possible
 * stand is tried, each with its Scholar as the member with the fewest Scholar turns so far; the deal that
 * leaves the stand counts closest together wins, then the Scholar counts, and ties fall by the seeded rng.
 * Guests who left are only seated when fewer than three remain. The seats are then shuffled, so a position
 * says nothing.
 */
function dealStand(s: LLState, ctx: GameCtx): { stand: string[]; scholar: string } {
  const here = s.playerIds.filter((id) => !hasLeft(s, id));
  const pool = here.length >= STAND_SIZE ? here : s.playerIds;
  let best: { cost: number; stand: string[]; scholar: string }[] = [];
  const pick = (from: number, chosen: string[]): void => {
    if (chosen.length === STAND_SIZE) {
      const fewest = Math.min(...chosen.map((id) => s.scholarCount[id] ?? 0));
      for (const scholar of chosen.filter((id) => (s.scholarCount[id] ?? 0) === fewest)) {
        const stood = { ...s.standCount };
        for (const id of chosen) stood[id] = (stood[id] ?? 0) + 1;
        const held = { ...s.scholarCount, [scholar]: (s.scholarCount[scholar] ?? 0) + 1 };
        const cost = squares(pool, stood) + SCHOLAR_WEIGHT * squares(pool, held);
        if (!best.length || cost < best[0].cost) best = [{ cost, stand: chosen.slice(), scholar }];
        else if (cost === best[0].cost) best.push({ cost, stand: chosen.slice(), scholar });
      }
      return;
    }
    for (let i = from; i < pool.length; i++) pick(i + 1, [...chosen, pool[i]]);
  };
  pick(0, []);
  const deal = ctx.rng.pick(best);
  return { stand: ctx.rng.shuffle(deal.stand), scholar: deal.scholar };
}

function enter(s: LLState, ctx: GameCtx, phase: Phase, ms: number): void {
  s.phase = phase;
  s.phaseTotalMs = ms;
  s.deadline = ctx.now() + ms;
  ctx.setTimer('phase', ms);
}

function startRound(s: LLState, ctx: GameCtx): void {
  s.round++;
  s.votes = {};
  s.earned = {};
  s.revealAt = null;
  const { stand, scholar } = dealStand(s, ctx);
  s.stand = stand;
  s.scholar = scholar;
  for (const id of s.stand) s.standCount[id] = (s.standCount[id] ?? 0) + 1;
  s.scholarCount[s.scholar] = (s.scholarCount[s.scholar] ?? 0) + 1;
  s.article = ARTICLES[s.deck[(s.round - 1) % s.deck.length]];
  enter(s, ctx, 'brief', s.readMs);
}

function addEarned(s: LLState, id: string, pts: number, why: string): void {
  if (pts <= 0 || !s.playerIds.includes(id)) return;
  s.scores[id] = (s.scores[id] ?? 0) + pts;
  (s.earned[id] ??= []).push({ pts, why });
}

/** Ends `ask`: scores every vote cast (a vote for someone who has since left still counts) and starts the reveal. */
function endAsk(s: LLState, ctx: GameCtx): void {
  const scholar = s.scholar as string;
  const finders: string[] = [];
  const fooled: Record<string, number> = {};
  for (const [voter, pick] of Object.entries(s.votes)) {
    if (pick === scholar) {
      finders.push(voter);
      addEarned(s, voter, FIND_PTS, 'found the Scholar');
    } else {
      fooled[pick] = (fooled[pick] ?? 0) + 1;
    }
  }
  addEarned(s, scholar, finders.length * SCHOLAR_PTS_PER_FINDER, finders.length === 1 ? 'a guest found you' : 'guests found you');
  for (const [bluffer, n] of Object.entries(fooled)) {
    addEarned(s, bluffer, n * BLUFF_PTS_PER_FOOL, n === 1 ? 'fooled a guest' : 'fooled guests');
    s.fooledTotal[bluffer] = (s.fooledTotal[bluffer] ?? 0) + n;
  }
  s.revealAt = ctx.now();
  enter(s, ctx, 'reveal', REVEAL_MS);
}

/** `ask` ends early once every present voter has voted. With nobody left to ask, it ends at once. */
function maybeEndAsk(s: LLState, ctx: GameCtx): void {
  if (s.phase !== 'ask') return;
  if (presentVoters(s).every((id) => s.votes[id] !== undefined)) endAsk(s, ctx);
}

function startAsk(s: LLState, ctx: GameCtx): void {
  enter(s, ctx, 'ask', s.askMs);
  maybeEndAsk(s, ctx);
}

export default defineGame<LLState, LLAction, LLSettings>({
  manifest: {
    id: 'library-liars',
    title: 'Library Liars',
    tagline: 'One guest read the article. Two are bluffing. Ask questions and find the real reader.',
    minPlayers: 4,
    maxPlayers: 16,
    screen: 'optional',
    estMinutes: 14,
  },
  defaultSettings: { rounds: DEFAULT_ROUNDS, readSeconds: DEFAULT_READ_SECONDS, askSeconds: DEFAULT_ASK_SECONDS },
  settingsFields,
  actionSchema,

  setup(ctx, players, settings) {
    const s: LLState = {
      playerIds: players.map((p) => p.id),
      names: Object.fromEntries(players.map((p) => [p.id, p.name])),
      gone: [],
      round: 0,
      rounds: Math.max(1, settings.rounds),
      readMs: Math.max(1, settings.readSeconds) * 1000,
      askMs: Math.max(1, settings.askSeconds) * 1000,
      phase: 'brief',
      deadline: null,
      phaseTotalMs: 0,
      deck: ctx.rng.shuffle(ARTICLES.map((_, i) => i)),
      article: null,
      stand: [],
      scholar: null,
      standCount: Object.fromEntries(players.map((p) => [p.id, 0])),
      scholarCount: Object.fromEntries(players.map((p) => [p.id, 0])),
      votes: {},
      revealAt: null,
      scores: Object.fromEntries(players.map((p) => [p.id, 0])),
      earned: {},
      fooledTotal: {},
    };
    startRound(s, ctx);
    return s;
  },

  onAction(s, ctx, playerId, action) {
    if (s.phase !== 'ask' || action.round !== s.round) return; // stale: a resend from an earlier round or phase
    if (!s.playerIds.includes(playerId) || s.stand.includes(playerId) || hasLeft(s, playerId)) return;
    if (!s.stand.includes(action.pick)) return;
    s.votes[playerId] = action.pick;
    maybeEndAsk(s, ctx);
  },

  onTimer(s, ctx, key) {
    if (key !== 'phase') return;
    if (s.phase === 'brief') startAsk(s, ctx);
    else if (s.phase === 'ask') endAsk(s, ctx);
    else if (s.phase === 'reveal') {
      if (s.round >= s.rounds) {
        s.phase = 'done';
        s.deadline = null;
      } else startRound(s, ctx);
    }
  },

  onPlayerLeave(s, ctx, playerId) {
    if (!s.gone.includes(playerId)) s.gone.push(playerId);
    maybeEndAsk(s, ctx); // a stand player who leaves keeps their seat for the round; a voter is simply not waited on
  },

  onPlayerReturn(s, _ctx, playerId) {
    s.gone = s.gone.filter((id) => id !== playerId);
  },

  view(s, viewer): LLView {
    const seated = viewer.kind === 'player' && s.playerIds.includes(viewer.id);
    const live = s.phase === 'brief' || s.phase === 'ask';
    const revealed = s.phase === 'reveal' || s.phase === 'done';
    const voters = presentVoters(s);
    let you: LLYou | null = null;
    if (viewer.kind === 'player' && seated) {
      const id = viewer.id;
      const onStand = s.stand.includes(id);
      // The only place the Scholar differs from a bluffer: the card behind "hold to peek".
      const card: LLCard | null = onStand && live && s.article ? (id === s.scholar ? { kind: 'read', briefing: s.article.briefing, facts: s.article.facts } : { kind: 'bluff' }) : null;
      you = {
        role: onStand ? 'stand' : 'voter',
        card,
        vote: s.votes[id] ?? null,
        earned: revealed ? (s.earned[id] ?? []) : [],
      };
    }
    return {
      phase: s.phase,
      round: s.round,
      rounds: s.rounds,
      deadline: s.deadline,
      total: s.phaseTotalMs,
      title: s.article?.title ?? '',
      stand: s.stand,
      voters,
      voted: voters.filter((id) => s.votes[id] !== undefined),
      you,
      reveal:
        revealed && s.article && s.scholar && s.revealAt !== null
          ? { scholar: s.scholar, briefing: s.article.briefing, source: s.article.source, votes: s.votes, startAt: s.revealAt }
          : null,
    };
  },

  result(s) {
    if (s.phase !== 'done') return null;
    const best = Math.max(0, ...Object.values(s.fooledTotal));
    const liars = s.playerIds.filter((id) => best > 0 && (s.fooledTotal[id] ?? 0) === best).map((id) => s.names[id]);
    const who = liars.length > 2 ? `${liars.slice(0, -1).join(', ')} and ${liars[liars.length - 1]}` : liars.join(' and ');
    const fooled = `${best} ${best === 1 ? 'guest' : 'guests'}`;
    return {
      scores: { ...s.scores },
      summary: liars.length ? `${who} fooled ${fooled}${liars.length > 1 ? ' each' : ''}, the most of anyone.` : 'Splendid sleuthing: every bluff was spotted.',
    };
  },

  bot: {
    act(view, rng) {
      const v = view as LLView;
      if (v.phase !== 'ask' || v.you?.role !== 'voter' || v.you.vote !== null || !v.stand.length) return null;
      if (!rng.chance(0.5)) return null;
      return { type: 'vote', round: v.round, pick: rng.pick(v.stand) };
    },
  },
});
