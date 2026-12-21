// Second Witness: think like the herd. Each round everyone answers the same category prompt with one
// answer; the biggest group of matching answers scores, and a guest alone with an answer gets King
// Mustard's soggy pie. Pure TypeScript: no DOM, no Cloudflare, no Math.random / Date.now.
//
// Rules (also shown in the Rules text of ui.tsx; constants live in rules.ts):
//  - Several rounds (5, host setting), each with a new prompt and three phases.
//  - Write (30 s, host setting): each guest locks in one answer (<= 40 chars). A half-typed answer is
//    sent as a `draft` and submitted when the timer runs out. Ends early once everyone has locked in.
//  - Group: the game groups the answers itself (match.ts `autoGroup`: the same once normalized, or a
//    typo or two apart). Everyone sees the groups' answers, not who wrote them, and may move their own
//    answer onto another group or split it off on its own. Ends when every guest with an answer has
//    checked off Done (Done can be undone until then), or at the backstop (30 s, host setting).
//  - Reveal: the groups turn over one at a time, smallest first, with who wrote them. Every guest in
//    the biggest group (every group tied for it, at least two guests) scores HERD_POINTS. If exactly one
//    guest is alone with an answer, the soggy pie passes to them; with two or more alone it stays put.
//  - After the last round the game is over. Whoever holds the pie can't take the crown: the result's
//    `barred` ranks them last and keeps them off the podium.
import { z } from 'zod';
import { defineGame, type GameCtx } from '../../core/game';
import { addTo, allPresent, armPhase, disarmPhase, flushDrafts, isPresent, markGone, markReturned } from '../../core/phases';
import type { PackSlot, SettingField } from '../../shared/types';
import { GENERIC_ANSWERS, PROMPT_BY_ID, PROMPT_SETS, PROMPT_SET_BY_ID, PROMPT_SET_BY_PROMPT_ID, type PromptSetId } from './content';
import { autoGroup, herdOf, normalize } from './match';
import { GROUP_MS, HERD_POINTS, MAX_ANSWER_LEN, MAX_PLAYERS, MAX_ROUNDS, MIN_PLAYERS, PIE_NOTE, REVEAL_HOLD_MS, ROUNDS, WRITE_MS, revealStepMs } from './rules';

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
  z.object({ type: z.literal('submit'), round: Round, answer: Answer }).strict(),
  /** Autosave of the input line (see docs/ADDING_A_GAME.md, Drafts). Never locks the guest in. */
  z.object({ type: z.literal('draft'), round: Round, answer: DraftLine }).strict(),
  /** Moves your own answer onto group `group`, or (null) splits it off on its own. */
  z.object({ type: z.literal('join'), round: Round, group: z.number().int().min(0).nullable() }).strict(),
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
  /** How long everyone has to write their answer. */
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
  { key: 'writeSeconds', label: 'Writing time', hint: 'To write your answer', min: 10, max: 90, step: 5, unit: 's' },
  { key: 'groupSeconds', label: 'Grouping time', hint: 'To move near-matches together', min: 15, max: 120, step: 5, unit: 's' },
];

/** The host's own prompts replace the built-in set. At least MAX_ROUNDS, so even the longest game never runs short. */
const packSlots: PackSlot[] = [
  { key: 'prompts', label: 'Prompts', hint: 'Played instead of the built-in set. One category per line, like “Things in a pantry”', minEntries: MAX_ROUNDS, maxEntries: 60, itemsPerEntry: { min: 1, max: 1 }, maxItemLength: 80 },
];

export type Phase = 'write' | 'group' | 'reveal' | 'done';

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
  /** Server ms the current phase times out (0 when none, as in the reveal). */
  deadline: number;
  /** Locked-in answers, one per guest. */
  answers: Record<string, string>;
  /** Half-typed answers, by guest, during write only. Never in any view but the author's own. */
  drafts: Record<string, string>;
  /** Group and reveal: which group each answering guest's answer is in. */
  groupOf: Record<string, number>;
  /** The next unused group id (for a guest who splits off). */
  nextGroup: number;
  /** Guests who checked off Done with the grouping. */
  done: string[];
  /** Reveal: group ids in turning order (smallest first), how many are turned, the scoring groups, the lone witnesses. */
  order: number[];
  shown: number;
  herd: number[];
  lone: string[];
  /** Who holds the soggy pie; who held it when the round began; whether it was handed out this round. */
  pie: string | null;
  piePrev: string | null;
  pieNew: boolean;
  /** Points from the rounds already scored. */
  totals: Record<string, number>;
  /** How many times the pie was handed out, for the results summary. */
  pieMoves: number;
}

/** Custom prompt ids start with '#', which no built-in id can. */
const customIndex = (id: string): number => (id.startsWith('#') ? Number(id.slice(1)) : -1);

/** One group of answers as the views show it. */
export interface SWGroup {
  id: number;
  /** The different spellings in it (one per normalized form), in seat order. */
  answers: string[];
  count: number;
  /** Who wrote them: only once the reveal has turned the group over (null before). */
  members: string[] | null;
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
  /** Group: who is done (guests with no answer count as done). */
  done: string[];
  /** Group: every group, by id, without names. Reveal: in turning order; the first `shown` carry their members. */
  groups: SWGroup[];
  shown: number;
  /** Reveal, once every group is turned: the scoring groups and the lone witnesses (empty before). */
  herd: number[];
  lone: string[];
  /** Who holds the soggy pie (until the reveal is told, who held it when the round began). */
  pie: string | null;
  /** The pie was handed out this round (only once the reveal is told). */
  pieNew: boolean;
  /** Only about the viewing guest. */
  you: null | {
    /** Your own locked answer. */
    answer: string | null;
    /** Your own half-typed answer, to restore the input after a reload (write only). */
    draft: string | null;
    /** Your answer's group (group and reveal). */
    group: number | null;
    done: boolean;
    /** Points from the earlier rounds (this round's are `scored`). */
    banked: number;
    /** This round's points (only once the reveal is told). */
    scored: number;
  };
}

/** A guest with no answer has nothing to group, so never holds the room up. */
const isDone = (s: SWState, p: string): boolean => s.done.includes(p) || s.answers[p] === undefined;

/** Every group that has a member, in id order, with its spellings (one per different normalized form). */
function groupsOf(s: SWState): SWGroup[] {
  const by = new Map<number, string[]>();
  for (const p of s.playerIds) {
    const g = s.groupOf[p];
    if (g !== undefined) by.set(g, [...(by.get(g) ?? []), p]);
  }
  return [...by.keys()]
    .sort((a, b) => a - b)
    .map((id) => {
      const ps = by.get(id)!;
      const seen = new Set<string>();
      const answers: string[] = [];
      for (const p of ps) {
        const key = normalize(s.answers[p]);
        if (seen.has(key)) continue;
        seen.add(key);
        answers.push(s.answers[p]);
      }
      return { id, answers, count: ps.length, members: ps };
    });
}

// ---------- phases ----------

function endWrite(s: SWState, ctx: GameCtx): void {
  // The timer ran out: a half-typed answer is submitted for whoever has not locked in.
  flushDrafts(
    s,
    (p, d) => {
      const t = d.trim().slice(0, MAX_ANSWER_LEN);
      if (s.answers[p] === undefined && normalize(t)) s.answers[p] = t;
    },
    s.playerIds,
  );
  s.drafts = {};
  const ids = s.playerIds.filter((p) => s.answers[p] !== undefined);
  if (!ids.length) {
    endRound(s, ctx);
    return;
  }
  const g = autoGroup(ids.map((p) => s.answers[p]));
  s.groupOf = Object.fromEntries(ids.map((p, i) => [p, g[i]]));
  s.nextGroup = Math.max(...g) + 1;
  s.phase = 'group';
  armPhase(s, ctx, s.groupMs);
  checkDone(s, ctx);
}

/** Grouping is over: score the round, then turn the groups over one at a time. */
function startReveal(s: SWState, ctx: GameCtx): void {
  const { herd, lone, sizes } = herdOf(s.groupOf);
  s.herd = herd;
  s.lone = lone;
  s.order = [...sizes.keys()].sort((a, b) => sizes.get(a)! - sizes.get(b)! || a - b);
  s.shown = 0;
  for (const p of Object.keys(s.groupOf)) if (herd.includes(s.groupOf[p])) addTo(s.totals, p, HERD_POINTS);
  s.piePrev = s.pie;
  s.pieNew = lone.length === 1;
  if (s.pieNew) {
    s.pie = lone[0];
    s.pieMoves += 1;
  }
  s.phase = 'reveal';
  disarmPhase(s, ctx, 0);
  ctx.setTimer('phase', revealStepMs(s.order.length));
}

/** The round is over: start the next one, or end the game. */
function endRound(s: SWState, ctx: GameCtx): void {
  s.answers = {};
  s.drafts = {};
  s.groupOf = {};
  s.nextGroup = 0;
  s.done = [];
  s.order = [];
  s.shown = 0;
  s.herd = [];
  s.lone = [];
  s.pieNew = false;
  s.piePrev = s.pie;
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

// ---------- the game ----------

export default defineGame<SWState, SWAction, SWSettings>({
  manifest: {
    id: 'second-witness',
    title: 'Second Witness',
    tagline: 'Think like the herd: the biggest group scores, and a lone answer gets the soggy pie.',
    minPlayers: MIN_PLAYERS,
    maxPlayers: MAX_PLAYERS,
    screen: 'optional',
    estMinutes: 10,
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
      herd: [],
      lone: [],
      pie: null,
      piePrev: null,
      pieNew: false,
      totals: {},
      pieMoves: 0,
    };
    armPhase(s, ctx, s.writeMs);
    return s;
  },

  onAction(s, ctx, playerId, a) {
    if (!isPresent(s, playerId) || a.round !== s.round) return;
    switch (a.type) {
      case 'submit': {
        if (s.phase !== 'write' || s.answers[playerId] !== undefined || !normalize(a.answer)) return;
        s.answers[playerId] = a.answer;
        delete s.drafts[playerId];
        break;
      }
      case 'draft':
        // Never locks in, never ends the phase, never shows in a view (only the author's own).
        if (s.phase === 'write' && s.answers[playerId] === undefined) s.drafts[playerId] = a.answer;
        return;
      case 'join': {
        const mine = s.groupOf[playerId];
        if (s.phase !== 'group' || mine === undefined || a.group === mine) return;
        if (a.group === null) {
          // Split off: only worth a new group when someone else shares yours.
          if (Object.values(s.groupOf).filter((g) => g === mine).length < 2) return;
          s.groupOf[playerId] = s.nextGroup++;
        } else {
          if (!Object.values(s.groupOf).includes(a.group)) return;
          s.groupOf[playerId] = a.group;
        }
        return;
      }
      case 'done': {
        if (s.phase !== 'group' || s.answers[playerId] === undefined) return;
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
      } else endRound(s, ctx);
    }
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
    // The reveal is told once every group is turned: only then do the herd, the pie and the points show.
    const told = s.phase === 'reveal' && s.shown >= s.order.length;
    let groups: SWGroup[] = [];
    if (s.phase === 'group') groups = groupsOf(s).map((g) => ({ ...g, members: null }));
    else if (s.phase === 'reveal') {
      const byId = new Map(groupsOf(s).map((g) => [g.id, g]));
      groups = s.order.map((id, i) => {
        const g = byId.get(id)!;
        return { ...g, members: i < s.shown ? g.members : null };
      });
    }
    const inHerd = (p: string) => s.groupOf[p] !== undefined && s.herd.includes(s.groupOf[p]);
    let you: SWView['you'] = null;
    if (me) {
      const answer = s.answers[me] ?? null;
      // Points are banked when the reveal starts, but this round's show apart, as `scored`, once it is told.
      const early = s.phase === 'reveal' && inHerd(me) ? HERD_POINTS : 0;
      you = {
        answer,
        draft: s.phase === 'write' && answer === null ? (s.drafts[me] ?? null) : null,
        group: s.groupOf[me] ?? null,
        done: s.done.includes(me),
        banked: (s.totals[me] ?? 0) - early,
        scored: told && inHerd(me) ? HERD_POINTS : 0,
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
      shown: s.phase === 'reveal' ? s.shown : 0,
      herd: told ? s.herd : [],
      lone: told ? s.lone : [],
      // Until the reveal is told, the pie shows where it was when the round began.
      pie: s.phase === 'reveal' && !told ? s.piePrev : s.pie,
      pieNew: told && s.pieNew,
      you,
    };
  },

  result(s) {
    if (s.phase !== 'done') return null;
    const scores = Object.fromEntries(s.playerIds.map((p) => [p, s.totals[p] ?? 0]));
    const summary = s.pieMoves === 0 ? 'Nobody got the soggy pie' : s.pieMoves === 1 ? 'The soggy pie was handed out once' : `The soggy pie was handed out ${s.pieMoves} times`;
    return { scores, summary, ...(s.pie ? { barred: { ids: [s.pie], note: PIE_NOTE } } : {}) };
  },

  bot: {
    act(view, rng, me) {
      const v = view as SWView;
      if (!v.you || v.gone.includes(me)) return null;
      if (v.phase === 'write') {
        if (v.you.answer || !rng.chance(0.6)) return null;
        const prompt = PROMPT_BY_ID.get(v.prompt.id);
        const fallback = PROMPT_SET_BY_PROMPT_ID.get(v.prompt.id)?.genericAnswers ?? GENERIC_ANSWERS;
        const pool = prompt && prompt.samples.length >= 2 ? prompt.samples : fallback;
        return { type: 'submit', round: v.round, answer: rng.pick(pool).slice(0, MAX_ANSWER_LEN) };
      }
      if (v.phase === 'group' && v.you.answer && !v.you.done) {
        // Now and then join the biggest other group, then check off Done.
        const other = v.groups.filter((g) => g.id !== v.you!.group).sort((a, b) => b.count - a.count)[0];
        if (other && rng.chance(0.15)) return { type: 'join', round: v.round, group: other.id };
        if (rng.chance(0.5)) return { type: 'done', round: v.round, on: true };
      }
      return null;
    },
  },
});
