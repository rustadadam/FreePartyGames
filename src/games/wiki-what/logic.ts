// Wiki-what: write fake answers to strange-but-true Wikipedia questions, then spot the real one.
// Pure TypeScript: no DOM, no Cloudflare, no Math.random / Date.now.
//
// Rules (also shown in the Rules text of ui.tsx):
//  - The game plays a number of questions picked by `planQuestions` (rules.ts) so every player
//    writes the same number of fakes. Each question gets three writers.
//  - Write: one timed phase where every player writes a fake answer for each of their questions,
//    one after another on their phone. They never see the real answer. A fake is kept exactly as
//    typed: one that matches the real answer or another fake simply shows up as a second identical option.
//    A blank (no fake by the deadline, a player who left, or a leftover slot from the plan) is filled with
//    a house fake from the pack. Half-typed fakes are drafted and submitted at the deadline.
//  - Guess: the questions one at a time. Every player picks one of four: the real answer and three
//    fakes, shuffled. Your own fake is marked and can't be picked. You may change your pick while it is open.
//  - Reveal: each fake is unmasked with its author and who fell for it, then the real answer.
//  - Points: +1 to a fake's author for every other player who picked it. Picking the real answer
//    scores nothing on its own: it counts toward the bonus.
//  - Bonus: most right guesses +5, then +3, then +1 (dense places: ties share a place; 0 right gets nothing).
//  - The game ends on the shell's podium: there is no final-standings page here.
//  - The real answer, the article and its fun fact stay hidden until the reveal; who wrote which
//    fake stays hidden until the reveal; nobody sees another player's fake before the guessing.
import { z } from 'zod';
import { defineGame, type GameCtx } from '../../core/game';
import type { SettingField } from '../../shared/types';
import { QUESTIONS, type Question } from './content';
import { BONUS_MS, BONUS_PTS, GUESS_MS, MAX_FAKE_LEN, OPTIONS, REVEAL_MS, WRITE_MS, planQuestions } from './rules';

const Fake = z.string().max(MAX_FAKE_LEN).refine((t) => t.trim().length > 0, 'empty');
const QIndex = z.number().int().min(0).max(99);

export const actionSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('write'), q: QIndex, text: Fake }).strict(),
  z.object({ type: z.literal('draft'), q: QIndex, text: Fake }).strict(),
  // `q` pins the pick to the question it was tapped on: a late or resent one must not land on the next.
  z.object({ type: z.literal('pick'), q: QIndex, choice: z.number().int().min(0).max(OPTIONS - 1) }).strict(),
]);
export type WikiAction = z.infer<typeof actionSchema>;

export interface WikiSettings {
  /** About how many questions; the game adjusts so everyone writes the same number of fakes. */
  questions: number;
  /** Seconds to write each fake. */
  writeSeconds: number;
  /** Seconds to guess each question. */
  guessSeconds: number;
  /** Seconds to reveal each question's answers. */
  revealSeconds: number;
}

const settingsFields: SettingField[] = [
  { key: 'questions', label: 'Questions', hint: 'Balanced so every guest writes the same number of fibs', min: 3, max: 12, step: 1 },
  { key: 'writeSeconds', label: 'Write time', hint: 'Per fib', min: 15, max: 60, step: 5, unit: 's' },
  { key: 'guessSeconds', label: 'Guess time', hint: 'Per question', min: 10, max: 45, step: 5, unit: 's' },
  { key: 'revealSeconds', label: 'Reveal time', hint: 'Per question', min: 6, max: 24, step: 2, unit: 's' },
];

export type Phase = 'write' | 'guess' | 'reveal' | 'bonus' | 'done';

/** One of a question's four answers. `by` is the fake's author; null for the real answer and house fakes. */
export interface Opt {
  text: string;
  by: string | null;
  truth: boolean;
}

const BY_ID = new Map<string, Question>(QUESTIONS.map((q) => [q.id, q]));

export interface WikiState {
  playerIds: string[];
  gone: string[];
  /** Fakes each player writes. */
  each: number;
  writeMs: number;
  guessMs: number;
  revealMs: number;
  /** Questions in play order. */
  qids: string[];
  /** writers[q]: the players writing a fake for question q (2 or 3; a missing one is a house fake). */
  writers: string[][];
  /** fakes[q][i]: what writers[q][i] wrote, null until written. */
  fakes: (string | null)[][];
  /** Each player's latest half-typed fake, kept out of every other view. */
  drafts: Record<string, { q: number; text: string }>;
  /** opts[q]: the four shuffled answers, built when the guessing starts. */
  opts: Opt[][];
  phase: Phase;
  /** 0-based question being guessed or revealed. */
  qi: number;
  picks: Record<string, number>;
  /** Who has picked, in order (the "locked in" pills). */
  order: string[];
  /** Right guesses per player so far. */
  right: Record<string, number>;
  points: Record<string, number>;
  /** Bonus per player, set when the bonus phase starts. */
  bonus: Record<string, number>;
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
  qi: number;
  questions: number;
  /** Fakes each player writes. */
  each: number;
  /** Length of the whole write phase and of one guess, for the timer rings. */
  writeTotal: number;
  guessMs: number;
  revealMs: number;
  deadline: number | null;
  players: string[];
  gone: string[];
  /** Who is done: every fake written (write) or a pick made (guess). */
  voted: string[];
  /** The current question and its four answers (guess and reveal). */
  q: { text: string; options: string[] } | null;
  /** Per-viewer extras. null for the screen. */
  you: null | {
    /** The next question to write a fake for; null when all are written (or outside the write phase). */
    write: null | { q: number; n: number; text: string; draft: string };
    written: number;
    pick: number | null;
    /** Index of your own fake among the options, if you wrote one for this question. */
    own: number | null;
    right: number;
    /** Where this player's points came from in this reveal or bonus: own points only. */
    note: NoteLine[];
  };
  reveal: null | { article: string; fact: string | null; options: RevealOpt[] };
  /** Everyone with a right guess, best first, with their bonus (0 past third place). */
  bonus: null | { id: string; right: number; pts: number }[];
}

const present = (s: WikiState): string[] => s.playerIds.filter((p) => !s.gone.includes(p));
const question = (s: WikiState, qi = s.qi): Question => BY_ID.get(s.qids[qi]) as Question;

function arm(s: WikiState, ctx: GameCtx, ms: number): void {
  ctx.clearTimer('phase');
  ctx.setTimer('phase', ms);
  s.deadline = ctx.now() + ms;
}

function add(map: Record<string, number>, id: string, n: number): void {
  map[id] = (map[id] ?? 0) + n;
}

/** The questions `p` writes for, in order. */
const myQuestions = (s: WikiState, p: string): number[] => s.writers.flatMap((w, q) => (w.includes(p) ? [q] : []));

function written(s: WikiState, p: string): number {
  return myQuestions(s, p).filter((q) => s.fakes[q][s.writers[q].indexOf(p)] !== null).length;
}

function nextToWrite(s: WikiState, p: string): number | null {
  return myQuestions(s, p).find((q) => s.fakes[q][s.writers[q].indexOf(p)] === null) ?? null;
}

const doneWriting = (s: WikiState, p: string): boolean => nextToWrite(s, p) === null;

/**
 * Deals writers to questions. Players are cycled in a shuffled order over the slots, so the three
 * writers of a question are always different and each player writes `each` fakes on different
 * questions. The `house` leftover slots go to separate questions, which are then shuffled in.
 */
function dealWriters(ids: string[], each: number, questions: number, house: number, ctx: GameCtx): string[][] {
  const order = ctx.rng.shuffle(ids);
  const perQ = Math.min(3, ids.length);
  const out: string[][] = [];
  let j = 0;
  for (let q = 0; q < questions; q++) {
    const n = perQ - (q < house ? 1 : 0);
    const w: string[] = [];
    for (let i = 0; i < n && j < ids.length * each; i++, j++) w.push(order[j % order.length]);
    out.push(w);
  }
  return ctx.rng.shuffle(out);
}

function setFake(s: WikiState, p: string, q: number, text: string): boolean {
  const i = s.writers[q]?.indexOf(p) ?? -1;
  if (i < 0 || s.fakes[q][i] !== null) return false;
  const t = text.trim().slice(0, MAX_FAKE_LEN);
  if (!t) return false;
  s.fakes[q][i] = t;
  return true;
}

function startGuessing(s: WikiState, ctx: GameCtx, timedOut: boolean): void {
  if (timedOut) {
    // Half-typed fakes count, for anyone who did not submit that one.
    for (const [p, d] of Object.entries(s.drafts)) setFake(s, p, d.q, d.text);
  }
  s.drafts = {};
  s.opts = s.qids.map((_, q) => {
    const x = question(s, q);
    const house = ctx.rng.shuffle(x.choices.filter((_, i) => i !== x.answer));
    const list: Opt[] = [{ text: x.choices[x.answer], by: null, truth: true }];
    s.writers[q].forEach((p, i) => {
      const t = s.fakes[q][i];
      list.push(t !== null ? { text: t, by: p, truth: false } : { text: house.pop() as string, by: null, truth: false });
    });
    while (list.length < OPTIONS) list.push({ text: house.pop() as string, by: null, truth: false });
    return ctx.rng.shuffle(list);
  });
  s.qi = 0;
  startQuestion(s, ctx);
}

function startQuestion(s: WikiState, ctx: GameCtx): void {
  s.phase = 'guess';
  s.picks = {};
  s.order = [];
  arm(s, ctx, s.guessMs);
}

function resolveQuestion(s: WikiState, ctx: GameCtx): void {
  const opts = s.opts[s.qi];
  for (const [p, c] of Object.entries(s.picks)) {
    const o = opts[c];
    if (o.truth) add(s.right, p, 1);
    else if (o.by && o.by !== p) add(s.points, o.by, 1);
  }
  s.phase = 'reveal';
  arm(s, ctx, s.revealMs);
}

/** Dense places on right guesses: equal counts share a place, the next count is the next place. */
function bonusTable(s: WikiState): { id: string; right: number; pts: number }[] {
  const scored = s.playerIds.filter((p) => (s.right[p] ?? 0) > 0);
  const levels = [...new Set(scored.map((p) => s.right[p]))].sort((a, b) => b - a);
  return scored
    .map((id) => ({ id, right: s.right[id], pts: BONUS_PTS[levels.indexOf(s.right[id])] ?? 0 }))
    .sort((a, b) => b.right - a.right || s.playerIds.indexOf(a.id) - s.playerIds.indexOf(b.id));
}

function startBonus(s: WikiState, ctx: GameCtx): void {
  s.bonus = {};
  for (const row of bonusTable(s)) {
    if (!row.pts) continue;
    s.bonus[row.id] = row.pts;
    add(s.points, row.id, row.pts);
  }
  s.phase = 'bonus';
  arm(s, ctx, BONUS_MS);
}

function checkDone(s: WikiState, ctx: GameCtx): void {
  if (s.phase === 'write') {
    if (present(s).every((p) => doneWriting(s, p))) startGuessing(s, ctx, false);
  } else if (s.phase === 'guess') {
    if (present(s).every((p) => s.picks[p] !== undefined)) resolveQuestion(s, ctx);
  }
}

const PLACE = ['the most right guesses', 'the 2nd most right guesses', 'the 3rd most right guesses'];

/** Where `me` earned points in the current reveal or bonus. */
function noteFor(s: WikiState, me: string): NoteLine[] {
  if (s.phase === 'reveal') {
    const own = s.opts[s.qi].findIndex((o) => o.by === me);
    if (own < 0) return [];
    const fooled = Object.entries(s.picks).filter(([p, c]) => c === own && p !== me).length;
    return fooled ? [{ pts: fooled, why: fooled === 1 ? 'your fake fooled 1 player' : `your fake fooled ${fooled} players` }] : [];
  }
  if (s.phase === 'bonus' && s.bonus[me]) {
    const place = BONUS_PTS.indexOf(s.bonus[me] as (typeof BONUS_PTS)[number]);
    return [{ pts: s.bonus[me], why: `${PLACE[place]} (${s.right[me]})` }];
  }
  return [];
}

export default defineGame<WikiState, WikiAction, WikiSettings>({
  manifest: {
    id: 'wiki-what',
    title: 'Wiki-what',
    tagline: 'Invent believable fibs for bizarre true trivia, then spot the real answer.',
    minPlayers: 3,
    maxPlayers: 20,
    screen: 'optional',
    estMinutes: 12,
  },
  defaultSettings: { questions: 6, writeSeconds: WRITE_MS / 1000, guessSeconds: GUESS_MS / 1000, revealSeconds: REVEAL_MS / 1000 },
  settingsFields,
  actionSchema,

  setup(ctx, players, settings) {
    const ids = players.map((p) => p.id);
    const plan = planQuestions(ids.length, Math.round(settings.questions));
    const writers = dealWriters(ids, plan.each, plan.questions, plan.house, ctx);
    const writeMs = Math.round(settings.writeSeconds * 1000);
    const s: WikiState = {
      playerIds: ids,
      gone: [],
      each: plan.each,
      writeMs,
      guessMs: Math.round(settings.guessSeconds * 1000),
      revealMs: Math.round(settings.revealSeconds * 1000),
      qids: ctx.rng.shuffle(QUESTIONS.map((q) => q.id)).slice(0, plan.questions),
      writers,
      fakes: writers.map((w) => w.map(() => null)),
      drafts: {},
      opts: [],
      phase: 'write',
      qi: 0,
      picks: {},
      order: [],
      right: {},
      points: {},
      bonus: {},
      deadline: 0,
    };
    arm(s, ctx, writeMs * plan.each);
    return s;
  },

  onAction(s, ctx, playerId, a) {
    if (!s.playerIds.includes(playerId) || s.gone.includes(playerId)) return;
    if (a.type === 'write' || a.type === 'draft') {
      if (s.phase !== 'write' || a.q >= s.writers.length) return;
      if (a.type === 'draft') {
        // A draft never counts as done: it is only kept for the deadline.
        if (s.writers[a.q].includes(playerId)) s.drafts[playerId] = { q: a.q, text: a.text };
        return;
      }
      if (!setFake(s, playerId, a.q, a.text)) return;
      if (s.drafts[playerId]?.q === a.q) delete s.drafts[playerId];
    } else {
      if (s.phase !== 'guess' || a.q !== s.qi || s.picks[playerId] === a.choice) return;
      if (s.opts[s.qi][a.choice]?.by === playerId) return; // your own fake
      s.picks[playerId] = a.choice;
      s.order = s.order.filter((id) => id !== playerId);
      s.order.push(playerId);
    }
    checkDone(s, ctx);
  },

  onTimer(s, ctx, key) {
    if (key !== 'phase') return;
    if (s.phase === 'write') startGuessing(s, ctx, true);
    else if (s.phase === 'guess') resolveQuestion(s, ctx);
    else if (s.phase === 'reveal') {
      if (s.qi + 1 < s.qids.length) {
        s.qi++;
        startQuestion(s, ctx);
      } else startBonus(s, ctx);
    } else if (s.phase === 'bonus') {
      s.phase = 'done';
      ctx.clearTimer('phase');
      s.deadline = 0;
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
    const opts = live ? s.opts[s.qi] : null;
    let you: WikiView['you'] = null;
    if (me) {
      let write: NonNullable<WikiView['you']>['write'] = null;
      const next = s.phase === 'write' ? nextToWrite(s, me) : null;
      if (next !== null) {
        const d = s.drafts[me];
        write = { q: next, n: written(s, me) + 1, text: question(s, next).question, draft: d?.q === next ? d.text : '' };
      }
      const own = opts ? opts.findIndex((o) => o.by === me) : -1;
      you = {
        write,
        written: s.phase === 'write' ? written(s, me) : 0,
        pick: live ? (s.picks[me] ?? null) : null,
        own: own >= 0 ? own : null,
        right: s.right[me] ?? 0,
        note: noteFor(s, me),
      };
    }
    let reveal: WikiView['reveal'] = null;
    if (s.phase === 'reveal' && opts) {
      const x = question(s);
      reveal = {
        article: x.article,
        fact: x.fact ?? null,
        options: opts.map((o, i) => ({ ...o, pickers: s.order.filter((p) => s.picks[p] === i) })),
      };
    }
    return {
      phase: s.phase,
      qi: s.qi,
      questions: s.qids.length,
      each: s.each,
      writeTotal: s.writeMs * s.each,
      guessMs: s.guessMs,
      revealMs: s.revealMs,
      deadline: s.deadline || null,
      players: s.playerIds,
      gone: s.gone,
      voted: s.phase === 'write' ? s.playerIds.filter((p) => doneWriting(s, p)) : s.phase === 'guess' ? s.order : [],
      q: opts ? { text: question(s).question, options: opts.map((o) => o.text) } : null,
      you,
      reveal,
      bonus: s.phase === 'bonus' || s.phase === 'done' ? bonusTable(s) : null,
    };
  },

  result(s) {
    if (s.phase !== 'done') return null;
    const fooled = s.playerIds.reduce((n, p) => n + (s.points[p] ?? 0) - (s.bonus[p] ?? 0), 0);
    return {
      scores: Object.fromEntries(s.playerIds.map((p) => [p, s.points[p] ?? 0])),
      summary: fooled ? `Tall tales fooled guests ${fooled} ${fooled === 1 ? 'time' : 'times'}!` : 'Too sharp! Not a single fib fooled anyone.',
    };
  },

  bot: {
    act(view, rng) {
      const v = view as WikiView;
      if (!v.you) return null;
      if (v.phase === 'write' && v.you.write && rng.chance(0.7)) {
        return { type: 'write', q: v.you.write.q, text: rng.pick(BOT_FAKES) };
      }
      if (v.phase === 'guess' && v.you.pick === null && v.q && rng.chance(0.7)) {
        const open = v.q.options.map((_, i) => i).filter((i) => i !== v.you!.own);
        return { type: 'pick', q: v.qi, choice: rng.pick(open) };
      }
      return null;
    },
  },
});

/** Plausible-sounding nonsense for bots to write. */
const BOT_FAKES = [
  'A wheel of cheese',
  'Geese',
  'Nobody knows for sure',
  'A Belgian monk',
  'About 400',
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
];
