// Wiki-what: invent believable fibs for a strange-but-true fill-in-the-blank, then spot the real answer.
// Pure TypeScript: no DOM, no Cloudflare, no Math.random / Date.now.
//
// Rules (also shown in the Rules text of ui.tsx):
//  - The game plays a number of questions, one at a time: write, guess, reveal, then the next.
//  - Write: every present guest writes one fib for the prompt (up to 8 writers a question; with more
//    guests the writers rotate in a shuffled cycle so everyone writes about equally). Writers never
//    see the real answer. A fib that matches the real answer (or one of its accepted spellings,
//    see `normalize` in rules.ts) is refused: only that writer's view says so, never what the answer is.
//    A half-typed fib is drafted and submitted at the deadline, unless it matches the real answer.
//  - Guess: the real answer, one answer per distinct fib, and house fibs from the pack when fewer
//    than four. Fibs that read the same are one answer with every author credited. Every answer is
//    shown trimmed, single-spaced, capitalized and without a final full stop, so style gives nothing
//    away. Your own fib is marked and can't be picked. Picks can change until the phase ends.
//  - Reveal: each fib is unmasked, fewest fooled first, with its authors and who fell for it,
//    then the real answer with its source article and fun fact.
//  - Points: +2 for picking the truth; +1 to each author of a fib for every other guest who picks it.
//  - The game ends on the shell's podium: there is no final-standings page here.
//  - The real answer, article and fun fact stay out of every view before the reveal, and so does
//    who wrote which fib; nobody sees another guest's fib before the guessing.
import { z } from 'zod';
import { defineGame, type GameCtx } from '../../core/game';
import type { SettingField } from '../../shared/types';
import { QUESTIONS, type Question } from './content';
import { FOOL_PTS, GUESS_MS, MAX_FIB_LEN, MAX_OPTIONS, MAX_WRITERS, MIN_OPTIONS, REVEAL_MS, TRUTH_PTS, WRITE_MS, display, normalize } from './rules';

const Fib = z.string().max(MAX_FIB_LEN).refine((t) => t.trim().length > 0, 'empty');
const QIndex = z.number().int().min(0).max(99);

export const actionSchema = z.discriminatedUnion('type', [
  // `q` pins every action to the question it was made on: a late or resent one must not land on the next.
  z.object({ type: z.literal('write'), q: QIndex, text: Fib }).strict(),
  z.object({ type: z.literal('draft'), q: QIndex, text: Fib }).strict(),
  z.object({ type: z.literal('pick'), q: QIndex, choice: z.number().int().min(0).max(MAX_OPTIONS - 1) }).strict(),
]);
export type WikiAction = z.infer<typeof actionSchema>;

export interface WikiSettings {
  /** How many questions the game plays. */
  questions: number;
  /** Seconds to write the fib for a question. */
  writeSeconds: number;
  /** Seconds to guess a question. */
  guessSeconds: number;
  /** Seconds to reveal a question's answers. */
  revealSeconds: number;
}

const settingsFields: SettingField[] = [
  { key: 'questions', label: 'Questions', hint: 'How many prompts to play', min: 3, max: 10, step: 1 },
  { key: 'writeSeconds', label: 'Write time', hint: 'Per fib', min: 20, max: 90, step: 5, unit: 's' },
  { key: 'guessSeconds', label: 'Guess time', hint: 'Per question', min: 10, max: 45, step: 5, unit: 's' },
  { key: 'revealSeconds', label: 'Reveal time', hint: 'Per question', min: 6, max: 24, step: 2, unit: 's' },
];

export type Phase = 'write' | 'guess' | 'reveal' | 'done';

/** One answer on the list. `by` is the authors of a fib; empty for the real answer and for house fibs. */
export interface Opt {
  text: string;
  by: string[];
  truth: boolean;
}

const BY_ID = new Map<string, Question>(QUESTIONS.map((q) => [q.id, q]));

export interface WikiState {
  playerIds: string[];
  gone: string[];
  writeMs: number;
  guessMs: number;
  revealMs: number;
  /** Questions in play order. */
  qids: string[];
  /** 0-based question in play. */
  qi: number;
  phase: Phase;
  /** Shuffled order the writers rotate in when there are more guests than writers, and where it stands. */
  cycle: string[];
  cursor: number;
  /** The guests writing a fib for this question. */
  writers: string[];
  /** Submitted fibs for this question, as typed (trimmed, single-spaced). */
  fibs: Record<string, string>;
  /** Each writer's latest half-typed fib for this question, kept out of every view but their own. */
  drafts: Record<string, string>;
  /** Writers whose last try was the real answer. */
  refused: string[];
  /** The answers, shuffled, built when the guessing starts. */
  opts: Opt[];
  picks: Record<string, number>;
  /** Who has picked, in order. */
  order: string[];
  points: Record<string, number>;
  /** How many picks landed on a guest's fib, over the whole game. */
  fooled: number;
  /** Server ms the current phase times out. */
  deadline: number;
}

/** One source of points, in plain words. */
export interface NoteLine {
  pts: number;
  why: string;
}

export interface RevealOpt extends Opt {
  /** Who picked this answer. */
  pickers: string[];
}

export interface WikiView {
  phase: Phase;
  /** 0-based question in play, and how many there are. */
  qi: number;
  questions: number;
  writeMs: number;
  guessMs: number;
  revealMs: number;
  deadline: number | null;
  players: string[];
  gone: string[];
  /** Who is writing this question (write phase only). */
  writers: string[];
  /** Who is done: fib sent (write) or pick made (guess). */
  voted: string[];
  /** The prompt, with its `___` blank. */
  prompt: string | null;
  /** The answers, shown in their display form (guess and reveal). */
  options: string[] | null;
  /** Per-viewer extras. null for the screen. */
  you: null | {
    writer: boolean;
    /** Your fib is in. */
    sent: boolean;
    /** Your last try was the real answer. */
    refused: boolean;
    /** Your half-typed fib, to fill the input again after a reload. */
    draft: string;
    pick: number | null;
    /** Index of your own fib among the options, if you wrote one. */
    own: number | null;
    /** Where this guest's points came from in this reveal: own points only. */
    note: NoteLine[];
  };
  reveal: null | { article: string; fact: string | null; options: RevealOpt[] };
}

const present = (s: WikiState): string[] => s.playerIds.filter((p) => !s.gone.includes(p));
const question = (s: WikiState): Question => BY_ID.get(s.qids[s.qi]) as Question;

function arm(s: WikiState, ctx: GameCtx, ms: number): void {
  ctx.clearTimer('phase');
  ctx.setTimer('phase', ms);
  s.deadline = ctx.now() + ms;
}

function add(map: Record<string, number>, id: string, n: number): void {
  map[id] = (map[id] ?? 0) + n;
}

/** What a fib is kept as: trimmed, single-spaced, within the limit. */
const clean = (text: string): string => text.trim().replace(/\s+/g, ' ').slice(0, MAX_FIB_LEN).trimEnd();

/** Does `text` say the real answer (or one of its accepted spellings)? */
function isTruth(x: Question, text: string): boolean {
  const n = normalize(text);
  return [x.answer, ...x.alts].some((a) => normalize(a) === n);
}

/**
 * Who writes for the next question. Up to `MAX_WRITERS` guests all write; with more, the next
 * `MAX_WRITERS` present guests in the shuffled cycle do, so everyone writes about equally often.
 */
function dealWriters(s: WikiState): string[] {
  const here = present(s);
  if (here.length <= MAX_WRITERS) return here;
  const out: string[] = [];
  for (let tries = 0; out.length < MAX_WRITERS && tries < s.cycle.length * 2; tries++) {
    const p = s.cycle[s.cursor % s.cycle.length];
    s.cursor++;
    if (!s.gone.includes(p) && !out.includes(p)) out.push(p);
  }
  return out;
}

type Submit = 'ok' | 'refused' | 'ignored';

function submit(s: WikiState, p: string, text: string): Submit {
  if (!s.writers.includes(p) || s.fibs[p] !== undefined) return 'ignored';
  const t = clean(text);
  if (!normalize(t)) return 'ignored';
  if (isTruth(question(s), t)) return 'refused';
  s.fibs[p] = t;
  s.refused = s.refused.filter((id) => id !== p);
  delete s.drafts[p];
  return 'ok';
}

function startQuestion(s: WikiState, ctx: GameCtx): void {
  s.phase = 'write';
  s.fibs = {};
  s.drafts = {};
  s.refused = [];
  s.opts = [];
  s.picks = {};
  s.order = [];
  s.writers = dealWriters(s);
  arm(s, ctx, s.writeMs);
}

/** The answers: the truth, one per distinct fib (authors merged), then house fibs up to the minimum. */
function buildOptions(s: WikiState, ctx: GameCtx): Opt[] {
  const x = question(s);
  const merged = new Map<string, Opt>();
  for (const p of s.writers) {
    const t = s.fibs[p];
    if (t === undefined) continue;
    const key = normalize(t);
    const o = merged.get(key);
    if (o) o.by.push(p);
    else merged.set(key, { text: display(t), by: [p], truth: false });
  }
  const list: Opt[] = [{ text: display(x.answer), by: [], truth: true }, ...merged.values()];
  // A fib that reads like a house fib takes its place: that house fib is not used.
  const taken = new Set(list.map((o) => normalize(o.text)));
  const house = ctx.rng.shuffle(x.fibs.filter((f) => !taken.has(normalize(f))));
  while (list.length < MIN_OPTIONS && house.length) list.push({ text: display(house.pop() as string), by: [], truth: false });
  return ctx.rng.shuffle(list);
}

function startGuess(s: WikiState, ctx: GameCtx, timedOut: boolean): void {
  if (timedOut) {
    // Half-typed fibs count for anyone who did not send one, unless the draft is the real answer.
    for (const [p, text] of Object.entries(s.drafts)) submit(s, p, text);
  }
  s.drafts = {};
  s.refused = [];
  s.opts = buildOptions(s, ctx);
  s.phase = 'guess';
  s.picks = {};
  s.order = [];
  arm(s, ctx, s.guessMs);
}

function resolveQuestion(s: WikiState, ctx: GameCtx): void {
  for (const [p, c] of Object.entries(s.picks)) {
    const o = s.opts[c];
    if (o.truth) add(s.points, p, TRUTH_PTS);
    else if (o.by.length) {
      s.fooled++;
      for (const a of o.by) add(s.points, a, FOOL_PTS);
    }
  }
  s.phase = 'reveal';
  arm(s, ctx, s.revealMs);
}

function checkDone(s: WikiState, ctx: GameCtx): void {
  if (s.phase === 'write') {
    if (s.writers.filter((p) => !s.gone.includes(p)).every((p) => s.fibs[p] !== undefined)) startGuess(s, ctx, false);
  } else if (s.phase === 'guess') {
    if (present(s).every((p) => s.picks[p] !== undefined)) resolveQuestion(s, ctx);
  }
}

/** Where `me` earned points in the current reveal. */
function noteFor(s: WikiState, me: string): NoteLine[] {
  if (s.phase !== 'reveal') return [];
  const lines: NoteLine[] = [];
  const pick = s.picks[me];
  if (pick !== undefined && s.opts[pick]?.truth) lines.push({ pts: TRUTH_PTS, why: 'you found the truth' });
  const own = s.opts.findIndex((o) => o.by.includes(me));
  if (own >= 0) {
    const n = Object.values(s.picks).filter((c) => c === own).length;
    if (n) lines.push({ pts: n * FOOL_PTS, why: n === 1 ? 'your fib fooled 1 guest' : `your fib fooled ${n} guests` });
  }
  return lines;
}

export default defineGame<WikiState, WikiAction, WikiSettings>({
  manifest: {
    id: 'wiki-what',
    title: 'Wiki-what',
    tagline: 'Fill the blank with a fib so good that your friends fall for it.',
    minPlayers: 3,
    maxPlayers: 16,
    screen: 'optional',
    estMinutes: 10,
    classic: true,
  },
  defaultSettings: { questions: 6, writeSeconds: WRITE_MS / 1000, guessSeconds: GUESS_MS / 1000, revealSeconds: REVEAL_MS / 1000 },
  settingsFields,
  actionSchema,

  setup(ctx, players, settings) {
    const ids = players.map((p) => p.id);
    const s: WikiState = {
      playerIds: ids,
      gone: [],
      writeMs: Math.round(settings.writeSeconds * 1000),
      guessMs: Math.round(settings.guessSeconds * 1000),
      revealMs: Math.round(settings.revealSeconds * 1000),
      qids: ctx.rng.shuffle(QUESTIONS.map((q) => q.id)).slice(0, Math.round(settings.questions)),
      qi: 0,
      phase: 'write',
      cycle: ctx.rng.shuffle(ids),
      cursor: 0,
      writers: [],
      fibs: {},
      drafts: {},
      refused: [],
      opts: [],
      picks: {},
      order: [],
      points: {},
      fooled: 0,
      deadline: 0,
    };
    startQuestion(s, ctx);
    return s;
  },

  onAction(s, ctx, playerId, a) {
    if (!s.playerIds.includes(playerId) || s.gone.includes(playerId)) return;
    if (a.q !== s.qi) return; // tapped on another question
    if (a.type === 'pick') {
      if (s.phase !== 'guess' || s.picks[playerId] === a.choice) return;
      const o = s.opts[a.choice];
      if (!o || o.by.includes(playerId)) return; // no such answer, or your own fib
      s.picks[playerId] = a.choice;
      s.order = s.order.filter((id) => id !== playerId);
      s.order.push(playerId);
    } else {
      if (s.phase !== 'write' || !s.writers.includes(playerId) || s.fibs[playerId] !== undefined) return;
      if (a.type === 'draft') {
        // A draft never counts as done and never says anything about the answer: it is only kept for the deadline.
        s.drafts[playerId] = a.text;
        return;
      }
      const res = submit(s, playerId, a.text);
      if (res === 'refused' && !s.refused.includes(playerId)) s.refused.push(playerId);
      if (res !== 'ok') return;
    }
    checkDone(s, ctx);
  },

  onTimer(s, ctx, key) {
    if (key !== 'phase') return;
    if (s.phase === 'write') startGuess(s, ctx, true);
    else if (s.phase === 'guess') resolveQuestion(s, ctx);
    else if (s.phase === 'reveal') {
      if (s.qi + 1 < s.qids.length) {
        s.qi++;
        startQuestion(s, ctx);
      } else {
        s.phase = 'done';
        ctx.clearTimer('phase');
        s.deadline = 0;
      }
    }
  },

  onPlayerLeave(s, ctx, playerId) {
    if (!s.gone.includes(playerId)) s.gone.push(playerId);
    checkDone(s, ctx);
  },

  onPlayerReturn(s, _ctx, playerId) {
    s.gone = s.gone.filter((p) => p !== playerId);
  },

  view(s, viewer): WikiView {
    const me = viewer.kind === 'player' ? viewer.id : null;
    const live = s.phase === 'guess' || s.phase === 'reveal';
    const playing = s.phase !== 'done';
    let you: WikiView['you'] = null;
    if (me) {
      const own = live ? s.opts.findIndex((o) => o.by.includes(me)) : -1;
      you = {
        writer: s.phase === 'write' && s.writers.includes(me),
        sent: s.phase === 'write' && s.fibs[me] !== undefined,
        refused: s.phase === 'write' && s.refused.includes(me),
        draft: s.phase === 'write' && s.fibs[me] === undefined ? (s.drafts[me] ?? '') : '',
        pick: live ? (s.picks[me] ?? null) : null,
        own: own >= 0 ? own : null,
        note: noteFor(s, me),
      };
    }
    let reveal: WikiView['reveal'] = null;
    if (s.phase === 'reveal') {
      const x = question(s);
      reveal = {
        article: x.article,
        fact: x.fact ?? null,
        options: s.opts.map((o, i) => ({ ...o, pickers: s.order.filter((p) => s.picks[p] === i) })),
      };
    }
    return {
      phase: s.phase,
      qi: s.qi,
      questions: s.qids.length,
      writeMs: s.writeMs,
      guessMs: s.guessMs,
      revealMs: s.revealMs,
      deadline: s.deadline || null,
      players: s.playerIds,
      gone: s.gone,
      writers: s.phase === 'write' ? s.writers : [],
      voted: s.phase === 'write' ? s.writers.filter((p) => s.fibs[p] !== undefined) : s.phase === 'guess' ? s.order : [],
      prompt: playing ? question(s).prompt : null,
      options: live ? s.opts.map((o) => o.text) : null,
      you,
      reveal,
    };
  },

  result(s) {
    if (s.phase !== 'done') return null;
    return {
      scores: Object.fromEntries(s.playerIds.map((p) => [p, s.points[p] ?? 0])),
      summary: s.fooled
        ? `Tall tales fooled guests ${s.fooled} ${s.fooled === 1 ? 'time' : 'times'}!`
        : 'Too sharp! Not a single fib fooled anyone.',
    };
  },

  bot: {
    act(view, rng) {
      const v = view as WikiView;
      if (!v.you) return null;
      if (v.phase === 'write' && v.you.writer && !v.you.sent && rng.chance(0.9)) {
        return { type: 'write', q: v.qi, text: rng.pick(BOT_FIBS) };
      }
      if (v.phase === 'guess' && v.you.pick === null && v.options && rng.chance(0.7)) {
        const open = v.options.map((_, i) => i).filter((i) => i !== v.you!.own);
        return open.length ? { type: 'pick', q: v.qi, choice: rng.pick(open) } : null;
      }
      return null;
    },
  },
});

/** Plausible-sounding nonsense for bots to write, with a couple of longest-allowed lines to stress layouts. */
export const BOT_FIBS = [
  'A wheel of cheese',
  'Geese',
  'Nobody knows for sure',
  'A Belgian monk',
  'About 400 of them',
  'Lisbon',
  'A very old goat',
  'Sewing machines',
  'It was painted orange',
  'The year 1611',
  'A lighthouse keeper',
  'Bees, mostly',
  'Seaweed',
  'Three kings and a dog',
  'A copper kettle',
  'Iceland',
  'A long-winded reply that wanders about before it finally gets to the point',
  'Whatever the royal gardener happened to be carrying in his left-hand pocket then',
];
