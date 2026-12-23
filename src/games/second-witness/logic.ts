// Second Witness: find your kindred spirit. Each round everyone answers the same category prompt with up to
// three answers; an answer scores when anyone else wrote it too, and every shared answer builds a bond
// between the guests who wrote it. The strongest pairs are the room's kindred spirits, and the strongest
// pair takes bonus points at the end. Pure TypeScript: no DOM, no Cloudflare, no Math.random / Date.now.
//
// Rules (also shown in the Rules text of ui.tsx; constants live in rules.ts):
//  - Several rounds (5, host setting), each with a new prompt and four phases.
//  - Write (30 s, host setting): each guest locks in one to three answers (<= 40 chars each). Half-typed
//    answers are sent as a `draft` and submitted when the timer runs out. Ends early once all are in.
//  - Group: the game groups the answers itself (match.ts `autoGroup`: the same once normalized, or a
//    typo or two apart). Everyone sees the groups' answers, not who wrote them, and may move each of
//    their own answers onto another group or split it off. Ends when every guest with an answer has
//    checked off Done (Done can be undone until then), or at the backstop (30 s, host setting).
//  - Reveal: the groups turn over, the biggest first and the pairs last, then everything nobody
//    shared in one go. Each answer anyone else wrote too scores MATCH_POINTS, however many wrote it.
//    Each shared answer adds to the bond of every pair who wrote it: a whole point for a pair alone on
//    it, less the more guests shared it (match.ts `addBond`).
//  - Twins: the board of the five strongest pairs (a guest can be in more than one), with a fanfare
//    when a new pair takes the lead. After the last round, the strongest pair (and any pair tied with
//    it) takes TWIN_BONUS points per guest, and the shell's podium takes it from there.
import { z } from 'zod';
import { defineGame, type GameCtx } from '../../core/game';
import { addTo, allPresent, armPhase, disarmPhase, flushDrafts, isPresent, markGone, markReturned } from '../../core/phases';
import type { PackSlot, SettingField } from '../../shared/types';
import { GENERIC_ANSWERS, PROMPT_BY_ID, PROMPT_SETS, PROMPT_SET_BY_ID, PROMPT_SET_BY_PROMPT_ID, type PromptSetId } from './content';
import { addBond, autoGroup, cleanAnswers, normalize, pairKey, sameStrength, twinRanking, type TwinPair } from './match';
import {
  BOARD_SIZE,
  GROUP_MS,
  MATCH_POINTS,
  MAX_ANSWERS,
  MAX_ANSWER_LEN,
  MAX_PLAYERS,
  MAX_ROUNDS,
  MIN_PLAYERS,
  REVEAL_HOLD_MS,
  ROUNDS,
  TWINS_MS,
  TWINS_NEW_MS,
  TWIN_BONUS,
  WRITE_MS,
  revealStepMs,
} from './rules';

const Line = z
  .string()
  .max(MAX_ANSWER_LEN * 4)
  .transform((t) => t.trim());
/** A locked-in answer. */
const Answer = Line.pipe(z.string().min(1).max(MAX_ANSWER_LEN));
/** The same limits, except that a half-typed line may be empty. */
const DraftLine = Line.pipe(z.string().max(MAX_ANSWER_LEN));

/** The round an action was tapped in: one that arrives in a later round is dropped. */
const Round = z.number().int().min(1);

export const actionSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('submit'), round: Round, answers: z.array(Answer).min(1).max(MAX_ANSWERS) }).strict(),
  /** Autosave of the input lines (see docs/ADDING_A_GAME.md, Drafts). Never locks the guest in. */
  z.object({ type: z.literal('draft'), round: Round, answers: z.array(DraftLine).min(1).max(MAX_ANSWERS) }).strict(),
  /** Moves your own answer `answer` onto group `group`, or (null) splits it off on its own. */
  z.object({ type: z.literal('join'), round: Round, answer: z.number().int().min(0).max(MAX_ANSWERS - 1), group: z.number().int().min(0).nullable() }).strict(),
  /** Checks off (or un-checks) Done with the grouping. */
  z.object({ type: z.literal('done'), round: Round, on: z.boolean() }).strict(),
]);
export type SWAction = z.infer<typeof actionSchema>;

/** Set by the host in the lobby. */
export interface SWSettings {
  /** Prompt pack index into PROMPT_SETS (0 = General). */
  set: number;
  /** How many prompts the game plays. */
  rounds: number;
  /** How long everyone has to write their answers. */
  writeSeconds: number;
  /** Backstop for the grouping phase: it normally ends when everyone is Done. */
  groupSeconds: number;
}

const settingsFields: SettingField[] = [
  {
    key: 'set',
    label: 'Game set',
    hint: 'Theme of prompts for the room',
    min: 0,
    max: PROMPT_SETS.length - 1,
    step: 1,
    options: PROMPT_SETS.map((s) => s.label),
  },
  { key: 'rounds', label: 'Rounds', hint: 'A fresh prompt each round', min: 1, max: MAX_ROUNDS, step: 1 },
  { key: 'writeSeconds', label: 'Writing time', hint: 'To write your answers', min: 10, max: 90, step: 5, unit: 's' },
  { key: 'groupSeconds', label: 'Grouping time', hint: 'To move near-matches together', min: 15, max: 120, step: 5, unit: 's' },
];

/** The host's own prompts replace the built-in set. At least MAX_ROUNDS, so even the longest game never runs short. */
const packSlots: PackSlot[] = [
  { key: 'prompts', label: 'Prompts', hint: 'Played instead of the built-in set. One category per line, like “Things in a pantry”', minEntries: MAX_ROUNDS, maxEntries: 60, itemsPerEntry: { min: 1, max: 1 }, maxItemLength: 80 },
];

export type Phase = 'write' | 'group' | 'reveal' | 'twins' | 'done';

export interface SWState {
  playerIds: string[];
  gone: string[];
  /** Which prompt set is playing. */
  setId: PromptSetId;
  /** Phase lengths chosen by the host, in ms. */
  writeMs: number;
  groupMs: number;
  /** One prompt per round, all different, in round order. A custom prompt's id is `#<index in custom>`. */
  promptIds: string[];
  /** The host's own prompts when a custom pack is in use (it replaces the built-in set), else null. */
  custom: string[] | null;
  /** 1-based. */
  round: number;
  phase: Phase;
  /** Server ms the current phase times out (0 when none). */
  deadline: number;
  /** Locked-in answers (1 to MAX_ANSWERS each, already de-duplicated). */
  answers: Record<string, string[]>;
  /** Half-typed answers, by guest, during write only. Never in any view but the author's own. */
  drafts: Record<string, string[]>;
  /** Group and reveal: which group each answer is in, by answer key `<playerId>#<index>`. */
  groupOf: Record<string, number>;
  /** The next unused group id (for an answer split off). */
  nextGroup: number;
  /** Guests who checked off Done with the grouping. */
  done: string[];
  /** Reveal: the shared groups in turning order (biggest first), then one step for the unshared answers. */
  order: number[];
  /** Reveal: steps turned so far. */
  shown: number;
  /** This round's points, by guest (banked into `totals` when the reveal starts). */
  scored: Record<string, number>;
  /** Bonds between pairs (`pairKey`), and how many answers each pair shared with nobody else. */
  bonds: Record<string, number>;
  only: Record<string, number>;
  /** The kindred-spirits board after the last told round, and the one before it. */
  board: TwinPair[];
  boardPrev: TwinPair[];
  /** Points from the rounds already scored. */
  totals: Record<string, number>;
  /** Answers someone else wrote too, over the game, for the results summary. */
  matched: number;
}

/** Custom prompt ids start with '#', which no built-in id can. */
const customIndex = (id: string): number => (id.startsWith('#') ? Number(id.slice(1)) : -1);

const keyOf = (p: string, i: number): string => `${p}#${i}`;
const ownerOf = (key: string): string => key.slice(0, key.lastIndexOf('#'));

/** One group of answers as the views show it. */
export interface SWGroup {
  id: number;
  /** The different spellings in it (one per normalized form), in seat order. */
  answers: string[];
  /** How many guests wrote it. */
  count: number;
  /** Who wrote it: only once the reveal has turned it over (null before). */
  members: string[] | null;
}

/** A pair on the kindred-spirits board. */
export interface SWTwin extends TwinPair {
  /** Its place on the board before this round (0-based), or null when it was not on it. */
  prev: number | null;
  /** Bonus points per guest (only on the board after the last round). */
  bonus: number;
}

export interface SWView {
  phase: Phase;
  round: number;
  rounds: number;
  /** Active prompt set name (e.g. "General"). */
  set: string;
  /** The prompt's place in the pack, shown as the "chapter". */
  chapter: number;
  deadline: number | null;
  /** Length of the phase, for the timer ring. */
  writeMs: number;
  groupMs: number;
  players: string[];
  gone: string[];
  prompt: { id: string; text: string };
  /** Write: who has locked in. Never any answers. */
  locked: string[];
  /** Group: who is done (guests with no answers count as done). */
  done: string[];
  /** Group: every group, by id, without names. Reveal: in turning order; the first `shown` carry their members. */
  groups: SWGroup[];
  shown: number;
  /** Twins: the board, strongest first; whether a new pair took the lead; whether it's the final board. */
  board: SWTwin[];
  leaderNew: boolean;
  final: boolean;
  /** Only about the viewing guest. */
  you: null | {
    /** Your own locked answers. */
    answers: string[] | null;
    /** Your own half-typed answers, to restore the inputs after a reload (write only). */
    draft: string[] | null;
    /** The group of each of your answers (group and reveal). */
    groups: (number | null)[];
    done: boolean;
    /** Points from the earlier rounds (this round's are `scored`). */
    banked: number;
    /** This round's points (only once the reveal is told). */
    scored: number;
    /** Twins: your place on the board (0-based) and partner, else your strongest bond outside it. */
    twin: { rank: number | null; with: string; bond: number } | null;
  };
}

/** A guest with no answers has nothing to group, so never holds the room up. */
const isDone = (s: SWState, p: string): boolean => s.done.includes(p) || !(s.answers[p]?.length ?? 0);

/** Answer keys in seat order, then answer order. */
const answerKeys = (s: SWState): string[] => s.playerIds.flatMap((p) => (s.answers[p] ?? []).map((_, i) => keyOf(p, i)));

/** Every group that has an answer in it, in id order, with its writers and spellings. */
function groupsOf(s: SWState): (SWGroup & { members: string[] })[] {
  const by = new Map<number, string[]>();
  for (const k of answerKeys(s)) {
    const g = s.groupOf[k];
    if (g !== undefined) by.set(g, [...(by.get(g) ?? []), k]);
  }
  return [...by.keys()]
    .sort((a, b) => a - b)
    .map((id) => {
      const keys = by.get(id)!;
      const seen = new Set<string>();
      const answers: string[] = [];
      for (const k of keys) {
        const t = s.answers[ownerOf(k)][Number(k.slice(k.lastIndexOf('#') + 1))];
        const n = normalize(t);
        if (seen.has(n)) continue;
        seen.add(n);
        answers.push(t);
      }
      const members = [...new Set(keys.map(ownerOf))];
      return { id, answers, count: members.length, members };
    });
}

// ---------- phases ----------

function endWrite(s: SWState, ctx: GameCtx): void {
  // The timer ran out: half-typed answers are submitted for whoever has not locked in.
  flushDrafts(
    s,
    (p, d) => {
      if (s.answers[p] !== undefined) return;
      const draft = cleanAnswers(d).slice(0, MAX_ANSWERS);
      if (draft.length) s.answers[p] = draft;
    },
    s.playerIds,
  );
  s.drafts = {};
  const keys = answerKeys(s);
  if (!keys.length) {
    nextRound(s, ctx);
    return;
  }
  const texts = keys.map((k) => s.answers[ownerOf(k)][Number(k.slice(k.lastIndexOf('#') + 1))]);
  const g = autoGroup(texts);
  let next = Math.max(...g) + 1;
  // Two answers of one guest never share a group: the later one starts its own.
  const seen = new Set<string>();
  keys.forEach((k, i) => {
    const tag = `${ownerOf(k)}@${g[i]}`;
    s.groupOf[k] = seen.has(tag) ? next++ : g[i];
    seen.add(`${ownerOf(k)}@${s.groupOf[k]}`);
  });
  s.nextGroup = next;
  s.phase = 'group';
  armPhase(s, ctx, s.groupMs);
  checkDone(s, ctx);
}

/** Grouping is over: score the round and build the bonds, then turn the groups over one at a time. */
function startReveal(s: SWState, ctx: GameCtx): void {
  const groups = groupsOf(s);
  s.scored = {};
  for (const g of groups) {
    if (g.count < 2) continue;
    addBond(s.bonds, s.only, g.members, s.playerIds);
    for (const p of g.members) addTo(s.scored, p, MATCH_POINTS);
    s.matched += g.count;
  }
  for (const [p, n] of Object.entries(s.scored)) addTo(s.totals, p, n);
  const shared = groups.filter((g) => g.count > 1).sort((a, b) => b.count - a.count || a.id - b.id);
  s.order = shared.map((g) => g.id);
  if (groups.some((g) => g.count === 1)) s.order.push(-1); // the unshared answers, all in one go
  s.shown = 0;
  s.phase = 'reveal';
  disarmPhase(s, ctx, 0);
  ctx.setTimer('phase', revealStepMs(s.order.length));
}

/** Every group is turned: show the kindred-spirits board. */
function startTwins(s: SWState, ctx: GameCtx): void {
  s.boardPrev = s.board;
  s.board = twinRanking(s.bonds, s.only, s.playerIds, BOARD_SIZE);
  s.phase = 'twins';
  disarmPhase(s, ctx, 0);
  ctx.setTimer('phase', leaderChanged(s) ? TWINS_NEW_MS : TWINS_MS);
}

const samePair = (x: TwinPair | undefined, y: TwinPair | undefined): boolean => !!x && !!y && x.a === y.a && x.b === y.b;
const leaderChanged = (s: SWState): boolean => !!s.board[0] && !samePair(s.board[0], s.boardPrev[0]);

/** The round is over: start the next one, or end the game. */
function nextRound(s: SWState, ctx: GameCtx): void {
  s.answers = {};
  s.drafts = {};
  s.groupOf = {};
  s.nextGroup = 0;
  s.done = [];
  s.order = [];
  s.shown = 0;
  s.scored = {};
  if (s.round < s.promptIds.length) {
    s.round += 1;
    s.phase = 'write';
    armPhase(s, ctx, s.writeMs);
    return;
  }
  s.phase = 'done';
  disarmPhase(s, ctx, 0);
}

function checkDone(s: SWState, ctx: GameCtx): void {
  if (s.phase === 'write') {
    if (allPresent(s, (p) => s.answers[p] !== undefined)) endWrite(s, ctx);
  } else if (s.phase === 'group') {
    if (allPresent(s, (p) => isDone(s, p))) startReveal(s, ctx);
  }
}

/** Bonus points per guest for each place on the final board: only the strongest pair (and any pair tied with it). */
const bonusAt = (board: readonly TwinPair[], i: number): number => (board[0] && sameStrength(board[i], board[0]) ? TWIN_BONUS : 0);

// ---------- the game ----------

export default defineGame<SWState, SWAction, SWSettings>({
  manifest: {
    id: 'second-witness',
    title: 'Second Witness',
    tagline: 'Write what someone else will write, and find your kindred spirit.',
    minPlayers: MIN_PLAYERS,
    maxPlayers: MAX_PLAYERS,
    screen: 'optional',
    estMinutes: 12,
    classic: true,
  },
  defaultSettings: { set: 0, rounds: ROUNDS, writeSeconds: WRITE_MS / 1000, groupSeconds: GROUP_MS / 1000 },
  settingsFields,
  packSlots,
  actionSchema,

  setup(ctx, players, settings, pack) {
    const custom = pack?.prompts?.map((e) => e[0]).filter(Boolean) ?? null;
    const setIdx = Math.max(0, Math.min(PROMPT_SETS.length - 1, Math.round(settings.set ?? 0)));
    const promptSet = PROMPT_SETS[setIdx] ?? PROMPT_SETS[0];
    const rounds = Math.max(1, Math.min(MAX_ROUNDS, Math.round(settings.rounds) || ROUNDS));
    const s: SWState = {
      playerIds: players.map((p) => p.id),
      gone: [],
      setId: promptSet.id,
      writeMs: settings.writeSeconds * 1000,
      groupMs: (settings.groupSeconds ?? GROUP_MS / 1000) * 1000,
      promptIds: custom?.length
        ? ctx.rng.shuffle(custom.map((_, i) => `#${i}`)).slice(0, rounds)
        : ctx.rng.shuffle(promptSet.prompts).slice(0, rounds).map((p) => p.id),
      custom: custom?.length ? custom : null,
      round: 1,
      phase: 'write',
      deadline: 0,
      answers: {},
      drafts: {},
      groupOf: {},
      nextGroup: 0,
      done: [],
      order: [],
      shown: 0,
      scored: {},
      bonds: {},
      only: {},
      board: [],
      boardPrev: [],
      totals: {},
      matched: 0,
    };
    armPhase(s, ctx, s.writeMs);
    return s;
  },

  onAction(s, ctx, playerId, a) {
    if (!isPresent(s, playerId) || a.round !== s.round) return;
    switch (a.type) {
      case 'submit': {
        if (s.phase !== 'write' || s.answers[playerId] !== undefined) return;
        const answers = cleanAnswers(a.answers);
        if (!answers.length) return;
        s.answers[playerId] = answers;
        delete s.drafts[playerId];
        break;
      }
      case 'draft':
        // Never locks in, never ends the phase, never shows in a view (only the author's own).
        if (s.phase === 'write' && s.answers[playerId] === undefined) s.drafts[playerId] = a.answers;
        return;
      case 'join': {
        const key = keyOf(playerId, a.answer);
        const mine = s.groupOf[key];
        if (s.phase !== 'group' || mine === undefined || a.group === mine) return;
        const keysIn = (g: number) => Object.keys(s.groupOf).filter((k) => s.groupOf[k] === g);
        if (a.group === null) {
          // Split off: only worth a new group when it has company.
          if (keysIn(mine).length < 2) return;
          s.groupOf[key] = s.nextGroup++;
        } else {
          const there = keysIn(a.group);
          // The group must exist, and may not already hold another answer of yours.
          if (!there.length || there.some((k) => ownerOf(k) === playerId)) return;
          s.groupOf[key] = a.group;
        }
        return;
      }
      case 'done': {
        if (s.phase !== 'group' || !s.answers[playerId]?.length) return;
        s.done = s.done.filter((p) => p !== playerId);
        if (a.on) s.done.push(playerId);
        break;
      }
    }
    checkDone(s, ctx);
  },

  onTimer(s, ctx, key) {
    if (key !== 'phase') return;
    if (s.phase === 'write') endWrite(s, ctx);
    else if (s.phase === 'group') startReveal(s, ctx);
    else if (s.phase === 'reveal') {
      if (s.shown < s.order.length) {
        s.shown += 1;
        ctx.setTimer('phase', s.shown < s.order.length ? revealStepMs(s.order.length) : REVEAL_HOLD_MS);
      } else startTwins(s, ctx);
    } else if (s.phase === 'twins') nextRound(s, ctx);
  },

  onPlayerLeave(s, ctx, playerId) {
    markGone(s, playerId);
    checkDone(s, ctx);
  },

  onPlayerReturn(s, _ctx, playerId) {
    markReturned(s, playerId);
  },

  view(s, viewer): SWView {
    const me = viewer.kind === 'player' && s.playerIds.includes(viewer.id) ? viewer.id : null;
    const promptId = s.promptIds[s.round - 1] ?? '';
    const own = customIndex(promptId);
    const pr = s.custom ? { id: promptId, text: s.custom[own] ?? '' } : PROMPT_BY_ID.get(promptId);
    const promptSet = PROMPT_SET_BY_ID.get(s.setId) ?? PROMPT_SET_BY_PROMPT_ID.get(promptId) ?? PROMPT_SETS[0];
    const final = s.phase === 'twins' && s.round >= s.promptIds.length;
    // The reveal is told once every step is turned; from then on this round's points show.
    const told = (s.phase === 'reveal' && s.shown >= s.order.length) || s.phase === 'twins';

    let groups: SWGroup[] = [];
    let shown = 0;
    if (s.phase === 'group') groups = groupsOf(s).map((g) => ({ ...g, members: null }));
    else if (s.phase === 'reveal' || s.phase === 'twins') {
      const all = groupsOf(s);
      const byId = new Map(all.map((g) => [g.id, g]));
      const shared = s.order.filter((id) => id >= 0).map((id) => byId.get(id)!);
      const lone = all.filter((g) => g.count === 1);
      const steps = s.phase === 'twins' ? s.order.length : s.shown;
      const sharedShown = Math.min(steps, shared.length);
      shown = sharedShown + (steps > shared.length ? lone.length : 0);
      groups = [...shared, ...lone].map((g, i) => ({ ...g, members: i < shown ? g.members : null }));
    }

    const board: SWTwin[] =
      s.phase === 'twins'
        ? s.board.map((t, i) => {
            const prev = s.boardPrev.findIndex((u) => samePair(u, t));
            return { ...t, prev: prev >= 0 ? prev : null, bonus: final ? bonusAt(s.board, i) : 0 };
          })
        : [];

    let you: SWView['you'] = null;
    if (me) {
      const answers = s.answers[me] ?? null;
      const roundPts = s.phase === 'reveal' || s.phase === 'twins' ? (s.scored[me] ?? 0) : 0;
      let twin: NonNullable<SWView['you']>['twin'] = null;
      if (s.phase === 'twins') {
        const rank = s.board.findIndex((t) => t.a === me || t.b === me);
        if (rank >= 0) {
          const t = s.board[rank];
          twin = { rank, with: t.a === me ? t.b : t.a, bond: t.bond };
        } else {
          // Not on the board: your strongest bond anyway, so you know who to chase.
          let best: { with: string; bond: number } | null = null;
          for (const p of s.playerIds) {
            if (p === me) continue;
            const b = s.bonds[pairKey(me, p, s.playerIds)] ?? 0;
            if (b > (best?.bond ?? 0)) best = { with: p, bond: b };
          }
          twin = best ? { rank: null, ...best } : null;
        }
      }
      you = {
        answers,
        draft: s.phase === 'write' && !answers ? (s.drafts[me] ?? null) : null,
        groups: (answers ?? []).map((_, i) => s.groupOf[keyOf(me, i)] ?? null),
        done: s.done.includes(me),
        banked: (s.totals[me] ?? 0) - roundPts,
        scored: told ? roundPts : 0,
        twin,
      };
    }
    return {
      phase: s.phase,
      round: s.round,
      rounds: s.promptIds.length,
      set: s.custom ? 'Your own' : promptSet.label,
      chapter: s.custom ? own + 1 : Math.max(0, promptSet.prompts.findIndex((p) => p.id === promptId)) + 1,
      deadline: s.deadline || null,
      writeMs: s.writeMs,
      groupMs: s.groupMs,
      players: s.playerIds,
      gone: s.gone,
      prompt: { id: pr?.id ?? '', text: pr?.text ?? '' },
      locked: s.phase === 'write' ? Object.keys(s.answers) : [],
      done: s.phase === 'group' ? s.playerIds.filter((p) => isDone(s, p)) : [],
      groups,
      shown,
      board,
      leaderNew: s.phase === 'twins' && leaderChanged(s),
      final,
      you,
    };
  },

  result(s) {
    if (s.phase !== 'done') return null;
    const scores = Object.fromEntries(s.playerIds.map((p) => [p, s.totals[p] ?? 0]));
    s.board.forEach((t, i) => {
      scores[t.a] += bonusAt(s.board, i);
      scores[t.b] += bonusAt(s.board, i);
    });
    const words = s.matched === 1 ? '1 answer' : `${s.matched} answers`;
    return { scores, summary: `${words} found a second witness` };
  },

  bot: {
    act(view, rng, me) {
      const v = view as SWView;
      if (!v.you || v.gone.includes(me)) return null;
      if (v.phase === 'write') {
        if (v.you.answers || !rng.chance(0.6)) return null;
        const prompt = PROMPT_BY_ID.get(v.prompt.id);
        const fallback = PROMPT_SET_BY_PROMPT_ID.get(v.prompt.id)?.genericAnswers ?? GENERIC_ANSWERS;
        const pool = prompt && prompt.samples.length >= 2 ? prompt.samples : fallback;
        const picks = rng.shuffle(pool).slice(0, 1 + Math.floor(rng.next() * MAX_ANSWERS));
        return { type: 'submit', round: v.round, answers: picks.map((t) => t.slice(0, MAX_ANSWER_LEN)) };
      }
      if (v.phase === 'group' && v.you.answers && !v.you.done && rng.chance(0.5)) return { type: 'done', round: v.round, on: true };
      return null;
    },
  },
});
