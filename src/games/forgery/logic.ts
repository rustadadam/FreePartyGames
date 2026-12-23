// Forgery: a hidden-impostor drawing game. Pure TypeScript (no DOM, no Cloudflare, no
// Math.random / Date.now).
//
// A round opens with a 5 s `role` phase: every phone shows its private role card before anyone can
// draw. Then: everyone but the forger gets a category and a secret word; the forger gets only the
// category. Players take turns (the host picks how many laps, fixed shuffled order), one continuous stroke each on a
// shared canvas, in their seat color. Then everyone votes for the forger. A forger who is
// caught gets one typed guess at the word (the UI offers type-ahead from a long word list; a custom
// pack's words are not on it, so those rounds take any text).
//
// Secrets: the word lives only in `state.word` and in the views of the artists. The forger's
// identity lives only in `state.forger` and in the forger's own view; it is projected to
// everyone else only once the vote is in (phases guess / reveal / done). No word list is ever
// sent: the guess is free text, checked against the word here. Live ink (ephemeral)
// carries just {turn, by, pts}, the same for every drawer.
import { z } from 'zod';
import { defineGame, type GameCtx } from '../../core/game';
import { addTo, allPresent, armPhase, isPresent, markGone, markReturned, presentIds } from '../../core/phases';
import { MAX_ID_LENGTH } from '../../shared/limits';
import { makeDrawing, STROKE_UNITS, strokeBoxHeight, type Stroke } from '../../shared/strokes';
import { StrokeSchema } from '../../shared/strokeSchema';
import type { PackSlot, SettingField } from '../../shared/types';
import { CATEGORIES, type Category } from './content';
import { GUESS_WORDS, looseGuess, normalizeGuess } from './words';
import { ASPECT, GUESS_MS, LAPS, MAX_PLAYERS, MAX_ROUNDS, MIN_PLAYERS, POINTS, REVEAL_MS, ROLE_MS, STROKE_W, TURN_MS, VOTE_MS } from './rules';

const MAX_Y = strokeBoxHeight(ASPECT);
/** Live-ink batches are small: the canvas flushes about every 50 ms. */
const MAX_INK_NUMBERS = 240;

const Pts = z
  .array(z.number().int().min(0).max(STROKE_UNITS))
  .min(2)
  .max(MAX_INK_NUMBERS)
  .refine((p) => p.length % 2 === 0, 'points must be x,y pairs');

/** The round an action was tapped in: one that arrives in a later round is dropped. */
const Round = z.number().int().min(1);

export const actionSchema = z.discriminatedUnion('type', [
  /** Live points of the stroke being drawn. Relayed, never stored. */
  z.object({ type: z.literal('ink'), pts: Pts }).strict(),
  /** The finished stroke: ends the drawer's turn. */
  z.object({ type: z.literal('stroke'), round: Round, turn: z.number().int().min(0), stroke: StrokeSchema }).strict(),
  z.object({ type: z.literal('vote'), round: Round, target: z.string().min(1).max(MAX_ID_LENGTH) }).strict(),
  z.object({ type: z.literal('guess'), round: Round, word: z.string().min(1).max(60) }).strict(),
  /** The forger's half-typed guess (autosave, same limits as `guess`). Submitted if time runs out. */
  z.object({ type: z.literal('draft'), round: Round, word: z.string().min(1).max(60) }).strict(),
]);
export type ForgeryAction = z.infer<typeof actionSchema>;

export interface ForgerySettings {
  /** Upper bound on rounds; the game plays min(players, rounds). */
  rounds: number;
  /** Seconds each player gets for their line. */
  turnSeconds: number;
  /** Lines each player draws in a round: fewer makes a big table harder on the artists. */
  laps: number;
}

const settingsFields: SettingField[] = [
  { key: 'rounds', label: 'Rounds', hint: 'One sneaky Forger per round', min: 1, max: 6, step: 1 },
  { key: 'turnSeconds', label: 'Drawing turn', hint: 'For each brushstroke', min: 10, max: 60, step: 5, unit: 's' },
  { key: 'laps', label: 'Drawing laps', hint: 'Lines each player draws', min: 1, max: 3, step: 1 },
];

/**
 * The host's own categories replace the built-in ones. Each group is a category title, then its words. At
 * least 6 groups (the most rounds a host can pick), so even the longest game never runs short of categories.
 */
const packSlots: PackSlot[] = [
  {
    key: 'categories',
    label: 'Categories',
    hint: 'Played instead of the built-in ones. A title, then 4 to 12 things to draw, one per line',
    minEntries: 6,
    maxEntries: 30,
    itemsPerEntry: { min: 5, max: 13 },
    maxItemLength: 30,
    itemLabels: ['Category', 'Word'],
  },
];

export type Phase = 'role' | 'draw' | 'vote' | 'guess' | 'reveal' | 'done';
/** escaped: not accused. stolen: caught, guessed right. caught: caught, guessed wrong. void: round abandoned. */
export type Outcome = 'escaped' | 'stolen' | 'caught' | 'void';

/** One source of points, in plain words ("you escaped"). Shown to the player who earned it. */
export interface PointsLine {
  pts: number;
  why: string;
}

export interface TurnRecord {
  by: string;
  /** Asset id of the stroke's Drawing, or null when the turn was skipped. */
  id: string | null;
}

export interface ForgeryState {
  playerIds: string[];
  names: Record<string, string>;
  colors: Record<string, string>;
  /** Left the game (onPlayerLeave). The game never waits on them. */
  gone: string[];
  rounds: number;
  /** Length of one drawing turn, in ms. */
  turnMs: number;
  laps: number;
  round: number;
  phase: Phase;
  /** Server ms the current phase ends at. */
  deadline: number | null;
  forgerOrder: string[];
  scores: Record<string, number>;
  usedCategories: number[];
  /** The host's own categories when a custom pack is in use (they replace the built-in ones), else null. */
  custom: Category[] | null;
  // --- the round ---
  category: number;
  word: string;
  forger: string;
  /** Turn order across all laps. */
  turns: string[];
  turn: number;
  strokes: TurnRecord[];
  votes: Record<string, string>;
  accused: string | null;
  tally: Record<string, number>;
  guess: string | null;
  outcome: Outcome | null;
  /** Points awarded this round, per player id. */
  gain: Record<string, number>;
  /** Where each player's points came from this round (a player only ever sees their own). */
  lines: Record<string, PointsLine[]>;
  /** The forger's autosaved guess while the guess phase runs. Never in a view. */
  guessDraft: string | null;
}

export interface ForgeryView {
  phase: Phase;
  round: number;
  rounds: number;
  /** Length of one drawing turn, for the timer ring. */
  turnMs: number;
  /** Lines each player draws this game. */
  laps: number;
  deadline: number | null;
  /** A custom pack is in use: the forger's guess is any text, with no list to pick from. */
  freeGuess: boolean;
  /** Public: everyone, forger included, knows the category. */
  category: string;
  /** Seated players in seat order (for vote options and bots). */
  players: string[];
  gone: string[];
  scores: Record<string, number>;
  turns: string[];
  turn: number;
  drawer: string | null;
  strokes: TurnRecord[];
  /** Who has voted (not for whom) while voting is open. */
  voted: string[];
  myVote: string | null;
  /** Only the viewing player's own card. Null for the screen and spectators. */
  you: { role: 'artist' | 'forger'; word: string | null } | null;
  /** From the end of the vote on (the forger is known by then, or the round is over). */
  result: {
    votes: Record<string, string>;
    tally: Record<string, number>;
    accused: string | null;
  } | null;
  /** The viewing player's own points this round, one line per source. Reveal only. */
  mine: PointsLine[];
  /** Reveal and done only. */
  reveal: {
    forger: string;
    word: string;
    guess: string | null;
    outcome: Outcome;
    gain: Record<string, number>;
  } | null;
}

function clearRoundTimers(ctx: GameCtx): void {
  for (const k of ['role', 'turn', 'vote', 'guess', 'next']) ctx.clearTimer(k);
}

function finishGame(s: ForgeryState, ctx: GameCtx): void {
  clearRoundTimers(ctx);
  s.phase = 'done';
  s.deadline = null;
}

const categoriesOf = (s: ForgeryState): readonly Category[] => s.custom ?? CATEGORIES;

function startRound(s: ForgeryState, ctx: GameCtx): void {
  const here = presentIds(s);
  if (here.length < MIN_PLAYERS) return finishGame(s, ctx);
  s.round++;
  // The forger rotates through the shuffled order, skipping players who left.
  const n = s.forgerOrder.length;
  for (let i = 0; i < n; i++) {
    const cand = s.forgerOrder[(s.round - 1 + i) % n];
    if (here.includes(cand)) {
      s.forger = cand;
      break;
    }
  }
  let pool = categoriesOf(s).map((_, i) => i).filter((i) => !s.usedCategories.includes(i));
  if (!pool.length) {
    s.usedCategories = [];
    pool = categoriesOf(s).map((_, i) => i);
  }
  s.category = ctx.rng.pick(pool);
  s.usedCategories.push(s.category);
  s.word = ctx.rng.pick(categoriesOf(s)[s.category].words);
  const order = ctx.rng.shuffle(here);
  s.turns = Array.from({ length: s.laps }, () => order).flat();
  s.turn = 0;
  s.strokes = [];
  s.votes = {};
  s.accused = null;
  s.tally = {};
  s.guess = null;
  s.outcome = null;
  s.gain = {};
  s.lines = {};
  s.guessDraft = null;
  s.phase = 'role';
  armPhase(s, ctx, ROLE_MS, { key: 'role' });
}

/** The role card is done: the first turn begins. */
function startDrawing(s: ForgeryState, ctx: GameCtx): void {
  s.phase = 'draw';
  beginTurn(s, ctx);
}

/** Skips players who left, then arms the turn timer (or moves on to the vote after the last turn). */
function beginTurn(s: ForgeryState, ctx: GameCtx): void {
  while (s.turn < s.turns.length && s.gone.includes(s.turns[s.turn])) {
    s.strokes.push({ by: s.turns[s.turn], id: null });
    s.turn++;
  }
  if (s.turn >= s.turns.length) return startVote(s, ctx);
  armPhase(s, ctx, s.turnMs, { key: 'turn' });
}

function startVote(s: ForgeryState, ctx: GameCtx): void {
  ctx.clearTimer('turn');
  s.phase = 'vote';
  s.votes = {};
  armPhase(s, ctx, VOTE_MS, { key: 'vote' });
}

function allVoted(s: ForgeryState): boolean {
  return allPresent(s, (id) => s.votes[id] !== undefined);
}

/** Plurality accuses; a tie for first accuses nobody. */
function resolveVote(s: ForgeryState, ctx: GameCtx): void {
  ctx.clearTimer('vote');
  const tally: Record<string, number> = {};
  for (const target of Object.values(s.votes)) addTo(tally, target, 1);
  const top = Math.max(0, ...Object.values(tally));
  const leaders = Object.keys(tally).filter((id) => tally[id] === top);
  s.tally = tally;
  s.accused = top > 0 && leaders.length === 1 ? leaders[0] : null;
  if (s.accused !== s.forger) return endRound(s, ctx, 'escaped');
  if (s.gone.includes(s.forger)) return endRound(s, ctx, 'caught');
  s.phase = 'guess';
  s.guessDraft = null;
  armPhase(s, ctx, GUESS_MS, { key: 'guess' });
}

function endRound(s: ForgeryState, ctx: GameCtx, outcome: Outcome): void {
  clearRoundTimers(ctx);
  const gain: Record<string, number> = {};
  const lines: Record<string, PointsLine[]> = {};
  const give = (id: string, pts: number, why: string) => {
    if (pts <= 0 || s.gone.includes(id)) return;
    addTo(gain, id, pts);
    (lines[id] ??= []).push({ pts, why });
  };
  if (outcome !== 'void') {
    const artists = s.playerIds.filter((id) => id !== s.forger);
    for (const id of artists) if (s.votes[id] === s.forger) give(id, POINTS.sharpEye, 'you spotted the forger');
    if (outcome === 'escaped') give(s.forger, POINTS.escaped, 'you escaped');
    else if (outcome === 'stolen') give(s.forger, POINTS.stolen, 'you guessed the word');
    else for (const id of artists) give(id, POINTS.caught, 'the forger was caught');
  }
  for (const [id, pts] of Object.entries(gain)) addTo(s.scores, id, pts);
  s.gain = gain;
  s.lines = lines;
  s.outcome = outcome;
  s.phase = 'reveal';
  armPhase(s, ctx, REVEAL_MS, { key: 'next' });
}

/** A typed guess in the form it is kept and shown, or '' for nothing typed. */
function cleanGuess(s: ForgeryState, raw: string): string {
  return s.custom ? raw.trim().replace(/\s+/g, ' ') : normalizeGuess(raw);
}

/** The forger's one guess is in. */
function takeGuess(s: ForgeryState, ctx: GameCtx, guess: string): void {
  const right = s.custom ? looseGuess(guess) === looseGuess(s.word) : guess === s.word;
  s.guess = guess;
  endRound(s, ctx, right ? 'stolen' : 'caught');
}

function clampPts(p: number[]): number[] {
  return p.map((v, i) => Math.min(v, i % 2 ? MAX_Y : STROKE_UNITS));
}

export default defineGame<ForgeryState, ForgeryAction, ForgerySettings>({
  manifest: {
    id: 'forgery',
    title: 'Forgery',
    tagline: 'Paint a masterpiece together—and spot the charming impostor in the room.',
    minPlayers: MIN_PLAYERS,
    maxPlayers: MAX_PLAYERS,
    screen: 'optional',
    estMinutes: 12,
    classic: true,
  },
  defaultSettings: { rounds: MAX_ROUNDS, turnSeconds: TURN_MS / 1000, laps: LAPS },
  settingsFields,
  actionSchema,

  packSlots,
  setup(ctx, players, settings, pack) {
    const ids = players.map((p) => p.id);
    const s: ForgeryState = {
      playerIds: ids,
      names: Object.fromEntries(players.map((p) => [p.id, p.name])),
      colors: Object.fromEntries(players.map((p) => [p.id, p.color])),
      gone: [],
      rounds: Math.max(1, Math.min(settings.rounds, ids.length)),
      turnMs: settings.turnSeconds * 1000,
      laps: settings.laps,
      round: 0,
      phase: 'draw',
      deadline: null,
      forgerOrder: ctx.rng.shuffle(ids),
      scores: Object.fromEntries(ids.map((id) => [id, 0])),
      usedCategories: [],
      custom: pack?.categories?.length ? pack.categories.map(([title, ...words]) => ({ title, words })) : null,
      category: 0,
      word: '',
      forger: '',
      turns: [],
      turn: 0,
      strokes: [],
      votes: {},
      accused: null,
      tally: {},
      guess: null,
      outcome: null,
      gain: {},
      lines: {},
      guessDraft: null,
    };
    startRound(s, ctx);
    return s;
  },

  onAction(s, ctx, playerId, action) {
    if (!isPresent(s, playerId)) return;
    if (action.type !== 'ink' && action.round !== s.round) return; // live ink is relayed now or never
    switch (action.type) {
      case 'ink': {
        if (s.phase !== 'draw' || s.turns[s.turn] !== playerId) return;
        // Same shape for every drawer: nothing here depends on the secret or the role.
        ctx.broadcastEphemeral({ k: 'ink', round: s.round, turn: s.turn, by: playerId, pts: clampPts(action.pts) }, { except: playerId });
        return;
      }
      case 'stroke': {
        if (s.phase !== 'draw' || s.turns[s.turn] !== playerId || action.turn !== s.turn) return;
        const stroke: Stroke = { c: s.colors[playerId], w: STROKE_W, p: clampPts(action.stroke.p) };
        s.strokes.push({ by: playerId, id: ctx.putAsset(makeDrawing([stroke], ASPECT)) });
        s.turn++;
        beginTurn(s, ctx);
        return;
      }
      case 'vote': {
        if (s.phase !== 'vote') return;
        if (action.target === playerId || !s.playerIds.includes(action.target) || s.gone.includes(action.target)) return;
        s.votes[playerId] = action.target;
        if (allVoted(s)) resolveVote(s, ctx);
        return;
      }
      case 'guess': {
        if (s.phase !== 'guess' || playerId !== s.forger) return;
        const guess = cleanGuess(s, action.word);
        if (guess) takeGuess(s, ctx, guess);
        return;
      }
      case 'draft': {
        // Autosave only: never ends the phase, never in a view. Latest wins.
        if (s.phase !== 'guess' || playerId !== s.forger) return;
        s.guessDraft = action.word;
        return;
      }
    }
  },

  onTimer(s, ctx, key) {
    if (key === 'role' && s.phase === 'role') {
      startDrawing(s, ctx);
    } else if (key === 'turn' && s.phase === 'draw') {
      s.strokes.push({ by: s.turns[s.turn], id: null });
      s.turn++;
      beginTurn(s, ctx);
    } else if (key === 'vote' && s.phase === 'vote') {
      resolveVote(s, ctx);
    } else if (key === 'guess' && s.phase === 'guess') {
      // Time is up: submit the forger's autosaved guess if it could have been sent, else no guess.
      const draft = s.guessDraft ? cleanGuess(s, s.guessDraft) : '';
      if (draft && (s.custom || GUESS_WORDS.includes(draft))) takeGuess(s, ctx, draft);
      else endRound(s, ctx, 'caught');
    } else if (key === 'next' && s.phase === 'reveal') {
      if (s.round >= s.rounds) finishGame(s, ctx);
      else startRound(s, ctx);
    }
  },

  onPlayerLeave(s, ctx, playerId) {
    if (!s.playerIds.includes(playerId) || !markGone(s, playerId)) return;
    if (s.phase === 'reveal' || s.phase === 'done') return; // the reveal timer moves on, startRound checks who is left
    // Nothing is drawn yet, so deal the round again rather than throw it away. The leaver goes to
    // the back of the forger queue, which also covers a forger whose phone was asleep at Start.
    if (s.phase === 'role' && playerId === s.forger && presentIds(s).length >= MIN_PLAYERS) {
      s.forgerOrder = [...s.forgerOrder.filter((id) => id !== playerId), playerId];
      s.round--;
      return startRound(s, ctx);
    }
    const inRound = s.phase === 'role' || s.phase === 'draw' || s.phase === 'vote' || s.phase === 'guess';
    if (inRound && (playerId === s.forger || presentIds(s).length < MIN_PLAYERS)) return endRound(s, ctx, s.phase === 'guess' && playerId === s.forger ? 'caught' : 'void');
    if (s.phase === 'draw' && s.turns[s.turn] === playerId) {
      s.strokes.push({ by: playerId, id: null });
      s.turn++;
      beginTurn(s, ctx);
    } else if (s.phase === 'vote' && allVoted(s)) {
      resolveVote(s, ctx);
    }
  },

  onPlayerReturn(s, _ctx, playerId) {
    markReturned(s, playerId);
  },

  view(s, viewer): ForgeryView {
    const me = viewer.kind === 'player' && s.playerIds.includes(viewer.id) ? viewer.id : null;
    const isForger = me !== null && me === s.forger;
    // The vote is over: the forger is caught (guess) or the round is being shown (reveal).
    const voteOver = s.phase === 'guess' || s.phase === 'reveal' || s.phase === 'done';
    const showReveal = s.phase === 'reveal' || s.phase === 'done';
    return {
      phase: s.phase,
      round: s.round,
      rounds: s.rounds,
      turnMs: s.turnMs,
      laps: s.laps,
      deadline: s.deadline,
      freeGuess: !!s.custom,
      category: categoriesOf(s)[s.category].title,
      players: s.playerIds,
      gone: s.gone,
      scores: s.scores,
      turns: s.turns,
      turn: s.turn,
      drawer: s.phase === 'draw' ? (s.turns[s.turn] ?? null) : null,
      strokes: s.strokes,
      voted: s.phase === 'vote' ? Object.keys(s.votes) : [],
      myVote: me && s.phase === 'vote' ? (s.votes[me] ?? null) : null,
      you: me ? { role: isForger ? 'forger' : 'artist', word: isForger ? null : s.word } : null,
      result: voteOver ? { votes: s.votes, tally: s.tally, accused: s.accused } : null,
      mine: s.phase === 'reveal' && me ? (s.lines[me] ?? []) : [],
      reveal: showReveal && s.outcome ? { forger: s.forger, word: s.word, guess: s.guess, outcome: s.outcome, gain: s.gain } : null,
    };
  },

  result(s) {
    if (s.phase !== 'done') return null;
    const best = Math.max(0, ...Object.values(s.scores));
    const top = s.playerIds.filter((id) => s.scores[id] === best && best > 0).map((id) => s.names[id]);
    return {
      scores: { ...s.scores },
      summary:
        top.length === 1
          ? `${top[0]} takes the gallery crown with ${best}!`
          : top.length > 1
            ? `${top.length} guests tied at ${best} points!`
            : 'No points scored—we’ll call it avant-garde!',
    };
  },

  bot: {
    act(raw, rng, me) {
      const v = raw as ForgeryView;
      if (v.phase === 'draw' && v.drawer === me) {
        // A meandering line: legal, harmless, and unrelated to any secret.
        let x = rng.int(100, 900);
        let y = rng.int(100, 650);
        const p: number[] = [x, y];
        for (let i = rng.int(12, 30); i > 0; i--) {
          x = Math.max(0, Math.min(STROKE_UNITS, x + rng.int(-70, 70)));
          y = Math.max(0, Math.min(MAX_Y, y + rng.int(-60, 60)));
          p.push(x, y);
        }
        return { type: 'stroke', round: v.round, turn: v.turn, stroke: { c: '#ffffff', w: STROKE_W, p } };
      }
      if (v.phase === 'vote' && !v.myVote) {
        const others = v.players.filter((id) => id !== me && !v.gone.includes(id));
        return others.length ? { type: 'vote', round: v.round, target: rng.pick(others) } : null;
      }
      if (v.phase === 'guess' && v.you?.role === 'forger') return { type: 'guess', round: v.round, word: rng.pick(GUESS_WORDS) };
      return null;
    },
  },
});
