// Conspiracy Board. Pure TypeScript: no DOM, no Cloudflare, no Math.random / Date.now.
//
// Connected 2-Vote Flow:
//   0. drop        — Pin 1 clue (upload photo or deal House Evidence Card).
//   1. mark        — Round 1A: draw up to 3 red marker strokes on a clue paired with a second clue by red string.
//      headline    — Round 1B: passed 1 seat; write the conspiracy headline connecting those marked clues.
//      case-vote   — Vote 1: showcase completed conspiracies, then ranked Top-3 vote; top 3 advance, rest discarded.
//   2. grand-photo — Round 2A: upload a new Mastermind photo (or deal a fresh House Card) to connect the Top 3.
//      grand-write — Round 2B: write the Grand Story tying all 3 conspiracies to your new photo.
//      grand-vote  — Vote 2: vote on the best (new photo + Grand Story) Grand Conspiracy (+200/vote).
//      finale      — 10s CASE CLOSED hold (with Save Board PNG on client) -> done.

import { z } from 'zod';
import { defineGame, type GameCtx } from '../../core/game';
import { makeDrawing, type Stroke } from '../../shared/strokes';
import { StrokesSchema } from '../../shared/strokeSchema';
import type { SettingField } from '../../shared/types';
import {
  BOT_LEAK_HEADLINES,
  BOT_MASTER_THEORIES,
  HOUSE_CARDS,
} from './content';
import {
  CASE_RANK_PTS,
  CASE_RANK_WEIGHTS,
  CASE_TALLY_MS,
  CASE_VOTE_MS,
  DROP_MS,
  FINALE_MS,
  GRACE_MS,
  GRAND_PTS_PER_VOTE,
  GRAND_VOTE_MS,
  MARKER_COLOR,
  MARK_MS,
  MAX_DATA_URL_CHARS,
  MAX_GRAND_CHARS,
  MAX_HEADLINE_CHARS,
  MAX_TOP_CASES,
  WRITE_MS,
  caseShowMs,
  mod,
} from './rules';

export type EvidenceRef = { kind: 'upload'; assetId: string } | { kind: 'house'; cardId: string };

export type Phase =
  | 'drop'
  | 'mark'
  | 'headline'
  | 'case-vote'
  | 'grand-photo'
  | 'grand-write'
  | 'grand-vote'
  | 'finale'
  | 'done';

export type CaseVoteSub = 'show' | 'vote' | 'tally';

export interface CbSettings {
  dropSeconds: number;
  markSeconds: number;
  writeSeconds: number;
}

const settingsFields: SettingField[] = [
  { key: 'dropSeconds', label: 'Photo upload time', hint: 'Time to upload or deal a clue photo', min: 20, max: 120, step: 5, unit: 's' },
  { key: 'markSeconds', label: 'Marker time', hint: 'Time to mark up evidence with red ink', min: 15, max: 60, step: 5, unit: 's' },
  { key: 'writeSeconds', label: 'Writing time', hint: 'Time to write headlines and grand stories', min: 15, max: 90, step: 5, unit: 's' },
];

const Id = z.string().min(1).max(64);
const ClueRound = z.union([z.literal(0), z.literal(2)]);
const HeadlineText = z.string().trim().min(1).max(MAX_HEADLINE_CHARS);
const GrandText = z.string().trim().min(1).max(MAX_GRAND_CHARS);
const DataUrl = z
  .string()
  .max(MAX_DATA_URL_CHARS)
  .refine((s) => /^data:image\/(webp|jpeg);base64,[A-Za-z0-9+/]+=*$/.test(s) && s.length > 32, 'invalid image dataUrl');

export const actionSchema = z
  .discriminatedUnion('type', [
    z.object({ type: z.literal('upload'), round: ClueRound, dataUrl: DataUrl }).strict(),
    z.object({ type: z.literal('house'), round: ClueRound }).strict(),
    z.object({ type: z.literal('lockClue'), round: ClueRound }).strict(),
    z.object({ type: z.literal('markDraw'), round: z.literal(1), strokes: StrokesSchema }).strict(),
    z.object({ type: z.literal('writeHeadline'), round: z.literal(1), text: HeadlineText }).strict(),
    z.object({ type: z.literal('caseVote'), round: z.literal(1), ranking: z.array(Id).min(1).max(MAX_TOP_CASES) }).strict(),
    z.object({ type: z.literal('grandWrite'), round: z.literal(2), text: GrandText }).strict(),
    z.object({ type: z.literal('grandVote'), round: z.literal(2), choice: Id }).strict(),
    z
      .object({
        type: z.literal('draft'),
        round: z.union([z.literal(1), z.literal(2)]),
        phase: z.enum(['mark', 'headline', 'grand-write']),
        text: z.string().max(MAX_GRAND_CHARS).optional(),
        strokes: StrokesSchema.optional(),
      })
      .strict(),
  ])
  .superRefine((d, ctx) => {
    if (d.type !== 'draft') return;
    if (d.phase === 'mark') {
      if (d.round !== 1 || d.text !== undefined || !d.strokes) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'invalid mark draft' });
      }
      return;
    }
    const expectedRound = d.phase === 'headline' ? 1 : 2;
    const maxLen = d.phase === 'headline' ? MAX_HEADLINE_CHARS : MAX_GRAND_CHARS;
    if (d.round !== expectedRound || d.strokes !== undefined || typeof d.text !== 'string') {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'invalid text draft' });
      return;
    }
    const trimmed = d.text.trim();
    if (trimmed.length === 0 || d.text.length > maxLen) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'draft length out of bounds' });
    }
  });
export type CbAction = z.infer<typeof actionSchema>;

export interface CaseBoard {
  id: string;
  photos: [EvidenceRef, EvidenceRef];
  marker: string;
  writer: string;
  markAsset: string | null;
  headline: string;
  headlineAuto: boolean;
  rankScore: number;
  firstVotes: number;
  voteCount: number;
}

export interface GrandTheory {
  id: string;
  photo: EvidenceRef;
  text: string;
  auto: boolean;
}

export interface PointLine {
  pts: number;
  why: string;
}

export interface DraftEntry {
  round: 1 | 2;
  phase: 'mark' | 'headline' | 'grand-write';
  text?: string;
  strokes?: Stroke[];
}

export interface CbState {
  dropMs: number;
  markMs: number;
  writeMs: number;
  playerIds: string[];
  gone: string[];
  phase: Phase;
  round: number;
  sub: CaseVoteSub | null;
  deadline: number | null;
  revealAt: number | null;
  slots: Record<string, EvidenceRef | null>;
  dropLocked: string[];
  cases: CaseBoard[];
  caseOrder: string[];
  markInbox: Record<string, string | null>;
  headlineInbox: Record<string, string>;
  caseVotes: Record<string, string[]>;
  topCaseIds: string[];
  topCases: CaseBoard[];
  grandSlots: Record<string, EvidenceRef | null>;
  grandLocked: string[];
  grandInbox: Record<string, string>;
  grandTheories: GrandTheory[];
  grandVotes: Record<string, string>;
  grandCounts: Record<string, number>;
  canonTheoryId: string | null;
  drafts: Record<string, DraftEntry>;
  scores: Record<string, number>;
  earned: Record<string, PointLine[]>;
  summary: string;
}

// ---------- View types (strictly secret-safe) ----------

export interface CaseBoardView {
  id: string;
  photos: [EvidenceRef, EvidenceRef];
  markAsset: string | null;
  headline: string;
  marker: string | null;
  writer: string | null;
  rankScore: number | null;
  firstVotes: number | null;
  voters: string[] | null;
  topRank: number | null; // 1, 2, or 3 for advancing conspiracies
}

export interface GrandTheoryView {
  id: string;
  photo: EvidenceRef;
  text: string;
  by: string | null;
  votes: number | null;
  voters: string[] | null;
}

export interface CbView {
  phase: Phase;
  round: number;
  sub: CaseVoteSub | null;
  deadline: number | null;
  revealAt: number | null;
  dropMs: number;
  markMs: number;
  writeMs: number;
  players: string[];
  gone: string[];
  done: string[];
  scores: Record<string, number>;
  caseVote: {
    cases: CaseBoardView[];
    showMs: number;
  } | null;
  topCases: CaseBoardView[];
  grand: {
    theories: GrandTheoryView[] | null;
    canonId: string | null;
  } | null;
  you: {
    clue: EvidenceRef | null;
    locked: boolean;
    submitted: boolean;
    markTask: { photos: [EvidenceRef, EvidenceRef] } | null;
    headlineTask: { photos: [EvidenceRef, EvidenceRef]; markAsset: string | null } | null;
    bannedCaseIds: string[];
    ranksNeeded: number;
    caseVote: string[] | null;
    grandVote: string | null;
    ownTheoryId: string | null;
    earned: PointLine[];
  } | null;
}

// ---------- Pure state helpers ----------

const present = (s: CbState): string[] => s.playerIds.filter((id) => !s.gone.includes(id));

function arm(s: CbState, ctx: GameCtx, ms: number, deadlineMs: number | null = ms): void {
  ctx.clearTimer('phase');
  ctx.setTimer('phase', ms);
  s.deadline = deadlineMs === null ? null : ctx.now() + deadlineMs;
}

function quoteShort(text: string, max = 28): string {
  return text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text;
}

function usedHouseCardIds(s: CbState): Set<string> {
  const used = new Set<string>();
  for (const r of Object.values(s.slots)) {
    if (r?.kind === 'house') used.add(r.cardId);
  }
  for (const c of s.cases) {
    for (const p of c.photos) if (p.kind === 'house') used.add(p.cardId);
  }
  for (const c of s.topCases) {
    for (const p of c.photos) if (p.kind === 'house') used.add(p.cardId);
  }
  for (const r of Object.values(s.grandSlots)) {
    if (r?.kind === 'house') used.add(r.cardId);
  }
  return used;
}

function pickHouseCard(s: CbState, ctx: GameCtx, excludeCardId?: string): EvidenceRef {
  const used = usedHouseCardIds(s);
  const fresh = HOUSE_CARDS.filter((c) => !used.has(c.id) && c.id !== excludeCardId);
  const pool = fresh.length ? fresh : HOUSE_CARDS.filter((c) => c.id !== excludeCardId);
  const card = ctx.rng.pick(pool.length ? pool : HOUSE_CARDS);
  return { kind: 'house', cardId: card.id };
}

function caseBannedIds(s: CbState, playerId: string): string[] {
  return s.caseOrder.filter((cid) => {
    const c = s.cases.find((x) => x.id === cid);
    return c ? c.marker === playerId || c.writer === playerId : false;
  });
}

function caseRanksNeeded(s: CbState, playerId: string): number {
  const banned = caseBannedIds(s, playerId);
  const eligible = Math.max(0, s.caseOrder.length - banned.length);
  return Math.min(MAX_TOP_CASES, eligible);
}

function caseVotersLeft(s: CbState): string[] {
  return present(s).filter((id) => caseRanksNeeded(s, id) > 0 && !(id in s.caseVotes));
}

function grandVotersLeft(s: CbState): string[] {
  return present(s).filter((id) => !(id in s.grandVotes));
}

function caseBoardToView(c: CaseBoard, showMeta: boolean, topRank: number | null, voters: string[] | null): CaseBoardView {
  return {
    id: c.id,
    photos: c.photos,
    markAsset: c.markAsset,
    headline: c.headline,
    marker: showMeta ? c.marker : null,
    writer: showMeta ? c.writer : null,
    rankScore: showMeta ? c.rankScore : null,
    firstVotes: showMeta ? c.firstVotes : null,
    voters: showMeta ? voters : null,
    topRank,
  };
}

// ---------- Phase transitions ----------

function startDrop(s: CbState, ctx: GameCtx): void {
  s.phase = 'drop';
  s.round = 0;
  s.sub = null;
  s.drafts = {};
  s.dropLocked = [];
  arm(s, ctx, present(s).length === 0 ? 500 : s.dropMs, s.dropMs);
}

function endDropAndStartMark(s: CbState, ctx: GameCtx): void {
  const rawClues: EvidenceRef[] = [];
  for (const id of s.playerIds) {
    if (!s.slots[id]) s.slots[id] = pickHouseCard(s, ctx);
    rawClues.push(s.slots[id]!);
  }
  const clues = ctx.rng.shuffle(rawClues);
  const n = s.playerIds.length;

  // Ring pairing guarantees every player's clue appears on the board (zero clues discarded).
  s.cases = s.playerIds.map((marker, i) => ({
    id: `c${i}`,
    photos: [clues[i], clues[mod(i + 1, n)]],
    marker,
    writer: s.playerIds[mod(i + 1, n)],
    markAsset: null,
    headline: '',
    headlineAuto: false,
    rankScore: 0,
    firstVotes: 0,
    voteCount: 0,
  }));

  s.slots = {};
  s.dropLocked = [];
  s.markInbox = {};
  s.headlineInbox = {};
  s.drafts = {};
  s.earned = {};
  s.phase = 'mark';
  s.round = 1;
  s.sub = null;
  s.revealAt = null;
  arm(s, ctx, present(s).length === 0 ? 500 : s.markMs + GRACE_MS, s.markMs);
}

function applyMarkDrafts(s: CbState, ctx: GameCtx): void {
  for (const [id, d] of Object.entries(s.drafts)) {
    if (d.round === 1 && d.phase === 'mark' && d.strokes && d.strokes.length > 0 && !(id in s.markInbox)) {
      s.markInbox[id] = ctx.putAsset(makeDrawing(d.strokes, 1));
    }
  }
  s.drafts = {};
}

function startHeadline(s: CbState, ctx: GameCtx): void {
  applyMarkDrafts(s, ctx);
  for (const c of s.cases) {
    c.markAsset = s.markInbox[c.marker] ?? null;
  }
  s.markInbox = {};
  s.headlineInbox = {};
  s.drafts = {};
  s.phase = 'headline';
  s.round = 1;
  s.sub = null;
  arm(s, ctx, present(s).length === 0 ? 500 : s.writeMs + GRACE_MS, s.writeMs);
}

function applyHeadlineDrafts(s: CbState): void {
  for (const [id, d] of Object.entries(s.drafts)) {
    if (d.round === 1 && d.phase === 'headline' && d.text && !(id in s.headlineInbox)) {
      const clean = d.text.trim().slice(0, MAX_HEADLINE_CHARS);
      if (clean) s.headlineInbox[id] = clean;
    }
  }
  s.drafts = {};
}

function startCaseVote(s: CbState, ctx: GameCtx): void {
  applyHeadlineDrafts(s);
  const fallbacks = ctx.rng.shuffle(BOT_LEAK_HEADLINES);
  let fbIdx = 0;
  for (const c of s.cases) {
    const text = s.headlineInbox[c.writer];
    if (text) {
      c.headline = text;
      c.headlineAuto = false;
    } else {
      c.headline = fallbacks[fbIdx++ % fallbacks.length];
      c.headlineAuto = true;
    }
  }
  s.headlineInbox = {};
  s.caseOrder = ctx.rng.shuffle(s.cases.map((c) => c.id));
  s.caseVotes = {};
  s.topCaseIds = [];
  s.earned = {};
  s.phase = 'case-vote';
  s.round = 1;
  s.sub = 'show';
  const lead = 400;
  s.revealAt = ctx.now() + lead;
  const totalShow = lead + s.caseOrder.length * caseShowMs(s.caseOrder.length);
  arm(s, ctx, present(s).length === 0 ? 500 : totalShow, null);
}

function startCaseVoteInput(s: CbState, ctx: GameCtx): void {
  s.sub = 'vote';
  s.revealAt = null;
  s.caseVotes = {};
  if (caseVotersLeft(s).length === 0) {
    arm(s, ctx, 500, 500);
    return;
  }
  arm(s, ctx, CASE_VOTE_MS, CASE_VOTE_MS);
}

function resolveCaseVote(s: CbState, ctx: GameCtx): void {
  for (const c of s.cases) {
    c.rankScore = 0;
    c.firstVotes = 0;
    c.voteCount = 0;
  }

  const perBoardRankPts: Record<string, { first: number; second: number; third: number }> = {};
  for (const cid of s.caseOrder) {
    perBoardRankPts[cid] = { first: 0, second: 0, third: 0 };
  }

  for (const ranking of Object.values(s.caseVotes)) {
    ranking.forEach((cid, idx) => {
      const c = s.cases.find((x) => x.id === cid);
      if (!c) return;
      c.rankScore += CASE_RANK_WEIGHTS[idx] ?? 0;
      c.voteCount++;
      if (idx === 0) {
        c.firstVotes++;
        perBoardRankPts[cid].first++;
      } else if (idx === 1) {
        perBoardRankPts[cid].second++;
      } else if (idx === 2) {
        perBoardRankPts[cid].third++;
      }
    });
  }

  s.earned = {};
  const addLine = (pid: string, pts: number, why: string) => {
    s.scores[pid] = (s.scores[pid] ?? 0) + pts;
    (s.earned[pid] ??= []).push({ pts, why });
  };

  for (const cid of s.caseOrder) {
    const c = s.cases.find((x) => x.id === cid);
    if (!c) continue;
    const tally = perBoardRankPts[cid];
    const pts =
      tally.first * CASE_RANK_PTS[0] +
      tally.second * CASE_RANK_PTS[1] +
      tally.third * CASE_RANK_PTS[2];
    if (pts <= 0) continue;
    const title = quoteShort(c.headline, 24);
    const label = `${c.voteCount} ${c.voteCount === 1 ? 'vote' : 'votes'} on "${title}"`;
    if (c.markAsset !== null) addLine(c.marker, pts, `${label} (your red marks)`);
    if (!c.headlineAuto) addLine(c.writer, pts, `${label} (your headline)`);
  }

  const orderIndex = new Map(s.caseOrder.map((cid, idx) => [cid, idx]));
  const ranked = [...s.cases].sort(
    (a, b) =>
      b.rankScore - a.rankScore ||
      b.firstVotes - a.firstVotes ||
      b.voteCount - a.voteCount ||
      (orderIndex.get(a.id) ?? 0) - (orderIndex.get(b.id) ?? 0),
  );
  s.topCaseIds = ranked.slice(0, MAX_TOP_CASES).map((c) => c.id);

  s.sub = 'tally';
  arm(s, ctx, present(s).length === 0 ? 500 : CASE_TALLY_MS, null);
}

function startGrandPhoto(s: CbState, ctx: GameCtx): void {
  // Carry ONLY the Top 3 conspiracies forward; drop all remaining Round 1 boards/photos to free memory.
  s.topCases = s.topCaseIds
    .map((cid) => s.cases.find((c) => c.id === cid))
    .filter((c): c is CaseBoard => Boolean(c));
  s.cases = [];
  s.caseOrder = [];
  s.caseVotes = {};
  s.topCaseIds = [];

  s.grandSlots = Object.fromEntries(s.playerIds.map((id) => [id, null]));
  s.grandLocked = [];
  s.grandInbox = {};
  s.grandTheories = [];
  s.grandVotes = {};
  s.grandCounts = {};
  s.canonTheoryId = null;
  s.drafts = {};
  s.earned = {};
  s.phase = 'grand-photo';
  s.round = 2;
  s.sub = null;
  s.revealAt = null;
  arm(s, ctx, present(s).length === 0 ? 500 : s.dropMs, s.dropMs);
}

function startGrandWrite(s: CbState, ctx: GameCtx): void {
  for (const id of s.playerIds) {
    if (!s.grandSlots[id]) s.grandSlots[id] = pickHouseCard(s, ctx);
  }
  s.grandLocked = [];
  s.grandInbox = {};
  s.drafts = {};
  s.earned = {};
  s.phase = 'grand-write';
  s.round = 2;
  s.sub = null;
  arm(s, ctx, present(s).length === 0 ? 500 : s.writeMs + GRACE_MS, s.writeMs);
}

function applyGrandDrafts(s: CbState): void {
  for (const [id, d] of Object.entries(s.drafts)) {
    if (d.round === 2 && d.phase === 'grand-write' && d.text && !(id in s.grandInbox)) {
      const clean = d.text.trim().slice(0, MAX_GRAND_CHARS);
      if (clean) s.grandInbox[id] = clean;
    }
  }
  s.drafts = {};
}

function startGrandVote(s: CbState, ctx: GameCtx): void {
  applyGrandDrafts(s);
  const fallbacks = ctx.rng.shuffle(BOT_MASTER_THEORIES);
  let fbIdx = 0;
  const raw: GrandTheory[] = s.playerIds.map((id) => {
    const photo = s.grandSlots[id] ?? pickHouseCard(s, ctx);
    const text = s.grandInbox[id];
    if (text) return { id, photo, text, auto: false };
    return { id, photo, text: fallbacks[fbIdx++ % fallbacks.length], auto: true };
  });
  s.grandSlots = {};
  s.grandInbox = {};
  s.grandTheories = ctx.rng.shuffle(raw);
  s.grandVotes = {};
  s.grandCounts = Object.fromEntries(s.grandTheories.map((t) => [t.id, 0]));
  s.phase = 'grand-vote';
  s.round = 2;
  s.sub = null;
  s.revealAt = ctx.now() + 400;
  arm(s, ctx, present(s).length === 0 ? 500 : GRAND_VOTE_MS, GRAND_VOTE_MS);
}

function resolveGrandVote(s: CbState, ctx: GameCtx): void {
  s.grandCounts = Object.fromEntries(s.grandTheories.map((t) => [t.id, 0]));
  for (const tid of Object.values(s.grandVotes)) {
    if (tid in s.grandCounts) s.grandCounts[tid]++;
  }
  s.earned = {};
  for (const t of s.grandTheories) {
    const votes = s.grandCounts[t.id] ?? 0;
    if (votes > 0 && !t.auto) {
      const pts = votes * GRAND_PTS_PER_VOTE;
      s.scores[t.id] = (s.scores[t.id] ?? 0) + pts;
      s.earned[t.id] = [
        {
          pts,
          why: `${votes} ${votes === 1 ? 'vote' : 'votes'} on Grand Conspiracy (double points)`,
        },
      ];
    }
  }
  const sorted = [...s.grandTheories].sort(
    (a, b) => (s.grandCounts[b.id] ?? 0) - (s.grandCounts[a.id] ?? 0) || Number(a.auto) - Number(b.auto),
  );
  const winner = sorted[0] ?? null;
  s.canonTheoryId = winner?.id ?? null;
  s.summary = winner ? `Grand Conspiracy: "${quoteShort(winner.text, 56)}"` : 'Case closed with zero theories!';
  s.phase = 'finale';
  s.revealAt = null;
  arm(s, ctx, present(s).length === 0 ? 500 : FINALE_MS, FINALE_MS);
}

function finishGame(s: CbState, ctx: GameCtx): void {
  s.phase = 'done';
  s.deadline = null;
  ctx.clearTimer('phase');
}

// ---------- GameDefinition ----------

export default defineGame<CbState, CbAction, CbSettings>({
  manifest: {
    id: 'conspiracy-board',
    title: 'Conspiracy Board',
    tagline: 'Pin clues, connect the red string, and spin the Grand Conspiracy.',
    minPlayers: 3,
    maxPlayers: 12,
    screen: 'optional',
    estMinutes: 12,
  },
  defaultSettings: {
    dropSeconds: DROP_MS / 1000,
    markSeconds: MARK_MS / 1000,
    writeSeconds: WRITE_MS / 1000,
  },
  settingsFields,
  actionSchema,

  setup(ctx, players, settings) {
    const ids = players.map((p) => p.id);
    const s: CbState = {
      dropMs: Math.round(settings.dropSeconds * 1000),
      markMs: Math.round(settings.markSeconds * 1000),
      writeMs: Math.round(settings.writeSeconds * 1000),
      playerIds: ids,
      gone: [],
      phase: 'drop',
      round: 0,
      sub: null,
      deadline: null,
      revealAt: null,
      slots: Object.fromEntries(ids.map((id) => [id, null])),
      dropLocked: [],
      cases: [],
      caseOrder: [],
      markInbox: {},
      headlineInbox: {},
      caseVotes: {},
      topCaseIds: [],
      topCases: [],
      grandSlots: {},
      grandLocked: [],
      grandInbox: {},
      grandTheories: [],
      grandVotes: {},
      grandCounts: {},
      canonTheoryId: null,
      drafts: {},
      scores: Object.fromEntries(ids.map((id) => [id, 0])),
      earned: {},
      summary: '',
    };
    startDrop(s, ctx);
    return s;
  },

  onAction(s, ctx, playerId, a) {
    if (!s.playerIds.includes(playerId) || s.gone.includes(playerId)) return;

    if (a.type === 'draft') {
      if (a.round !== s.round || a.phase !== s.phase) return;
      if (s.phase === 'mark' && !(playerId in s.markInbox) && a.strokes) {
        s.drafts[playerId] = { round: 1, phase: 'mark', strokes: a.strokes };
      } else if (s.phase === 'headline' && !(playerId in s.headlineInbox) && a.text) {
        s.drafts[playerId] = { round: 1, phase: 'headline', text: a.text };
      } else if (s.phase === 'grand-write' && !(playerId in s.grandInbox) && a.text) {
        s.drafts[playerId] = { round: 2, phase: 'grand-write', text: a.text };
      }
      return;
    }

    switch (a.type) {
      case 'upload': {
        if (s.phase === 'drop' && a.round === 0 && !s.dropLocked.includes(playerId)) {
          s.slots[playerId] = { kind: 'upload', assetId: ctx.putAsset(a.dataUrl) };
        } else if (s.phase === 'grand-photo' && a.round === 2 && !s.grandLocked.includes(playerId)) {
          s.grandSlots[playerId] = { kind: 'upload', assetId: ctx.putAsset(a.dataUrl) };
        }
        return;
      }
      case 'house': {
        if (s.phase === 'drop' && a.round === 0 && !s.dropLocked.includes(playerId)) {
          const cur = s.slots[playerId];
          s.slots[playerId] = pickHouseCard(s, ctx, cur?.kind === 'house' ? cur.cardId : undefined);
        } else if (s.phase === 'grand-photo' && a.round === 2 && !s.grandLocked.includes(playerId)) {
          const cur = s.grandSlots[playerId];
          s.grandSlots[playerId] = pickHouseCard(s, ctx, cur?.kind === 'house' ? cur.cardId : undefined);
        }
        return;
      }
      case 'lockClue': {
        if (s.phase === 'drop' && a.round === 0 && !s.dropLocked.includes(playerId)) {
          if (!s.slots[playerId]) return;
          s.dropLocked.push(playerId);
          const active = present(s);
          if (active.length > 0 && active.every((id) => s.dropLocked.includes(id))) {
            endDropAndStartMark(s, ctx);
          }
        } else if (s.phase === 'grand-photo' && a.round === 2 && !s.grandLocked.includes(playerId)) {
          if (!s.grandSlots[playerId]) return;
          s.grandLocked.push(playerId);
          const active = present(s);
          if (active.length > 0 && active.every((id) => s.grandLocked.includes(id))) {
            startGrandWrite(s, ctx);
          }
        }
        return;
      }
      case 'markDraw': {
        if (s.phase !== 'mark' || a.round !== 1 || playerId in s.markInbox) return;
        s.markInbox[playerId] = a.strokes.length ? ctx.putAsset(makeDrawing(a.strokes, 1)) : null;
        delete s.drafts[playerId];
        const active = present(s);
        if (active.length > 0 && active.every((id) => id in s.markInbox)) {
          startHeadline(s, ctx);
        }
        return;
      }
      case 'writeHeadline': {
        if (s.phase !== 'headline' || a.round !== 1 || playerId in s.headlineInbox) return;
        s.headlineInbox[playerId] = a.text;
        delete s.drafts[playerId];
        const active = present(s);
        if (active.length > 0 && active.every((id) => id in s.headlineInbox)) {
          startCaseVote(s, ctx);
        }
        return;
      }
      case 'caseVote': {
        if (s.phase !== 'case-vote' || s.sub !== 'vote' || a.round !== 1 || playerId in s.caseVotes) return;
        const needed = caseRanksNeeded(s, playerId);
        if (needed <= 0 || a.ranking.length !== needed) return;
        const banned = new Set(caseBannedIds(s, playerId));
        const seen = new Set<string>();
        for (const cid of a.ranking) {
          if (!s.caseOrder.includes(cid) || banned.has(cid) || seen.has(cid)) return;
          seen.add(cid);
        }
        s.caseVotes[playerId] = [...a.ranking];
        if (caseVotersLeft(s).length === 0) resolveCaseVote(s, ctx);
        return;
      }
      case 'grandWrite': {
        if (s.phase !== 'grand-write' || a.round !== 2 || playerId in s.grandInbox) return;
        s.grandInbox[playerId] = a.text;
        delete s.drafts[playerId];
        const active = present(s);
        if (active.length > 0 && active.every((id) => id in s.grandInbox)) {
          startGrandVote(s, ctx);
        }
        return;
      }
      case 'grandVote': {
        if (s.phase !== 'grand-vote' || a.round !== 2 || playerId in s.grandVotes) return;
        const chosen = s.grandTheories.find((_, idx) => `g${idx}` === a.choice);
        if (!chosen || chosen.id === playerId) return;
        s.grandVotes[playerId] = chosen.id;
        if (grandVotersLeft(s).length === 0) resolveGrandVote(s, ctx);
        return;
      }
    }
  },

  onTimer(s, ctx, key) {
    if (key !== 'phase') return;
    if (s.phase === 'drop') {
      endDropAndStartMark(s, ctx);
    } else if (s.phase === 'mark') {
      startHeadline(s, ctx);
    } else if (s.phase === 'headline') {
      startCaseVote(s, ctx);
    } else if (s.phase === 'case-vote') {
      if (s.sub === 'show') {
        startCaseVoteInput(s, ctx);
      } else if (s.sub === 'vote') {
        resolveCaseVote(s, ctx);
      } else {
        startGrandPhoto(s, ctx);
      }
    } else if (s.phase === 'grand-photo') {
      startGrandWrite(s, ctx);
    } else if (s.phase === 'grand-write') {
      startGrandVote(s, ctx);
    } else if (s.phase === 'grand-vote') {
      resolveGrandVote(s, ctx);
    } else if (s.phase === 'finale') {
      finishGame(s, ctx);
    }
  },

  onPlayerLeave(s, ctx, playerId) {
    if (!s.playerIds.includes(playerId) || s.gone.includes(playerId)) return;
    s.gone.push(playerId);
    const active = present(s);
    if (active.length === 0) {
      if (s.phase !== 'done') arm(s, ctx, 500, null);
      return;
    }
    if (s.phase === 'drop' && active.every((id) => s.dropLocked.includes(id))) {
      endDropAndStartMark(s, ctx);
    } else if (s.phase === 'mark' && active.every((id) => id in s.markInbox)) {
      startHeadline(s, ctx);
    } else if (s.phase === 'headline' && active.every((id) => id in s.headlineInbox)) {
      startCaseVote(s, ctx);
    } else if (s.phase === 'case-vote' && s.sub === 'vote' && caseVotersLeft(s).length === 0) {
      resolveCaseVote(s, ctx);
    } else if (s.phase === 'grand-photo' && active.every((id) => s.grandLocked.includes(id))) {
      startGrandWrite(s, ctx);
    } else if (s.phase === 'grand-write' && active.every((id) => id in s.grandInbox)) {
      startGrandVote(s, ctx);
    } else if (s.phase === 'grand-vote' && grandVotersLeft(s).length === 0) {
      resolveGrandVote(s, ctx);
    }
  },

  onPlayerReturn(s, _ctx, playerId) {
    s.gone = s.gone.filter((id) => id !== playerId);
  },

  view(s, viewer): CbView {
    const me = viewer.kind === 'player' && s.playerIds.includes(viewer.id) ? viewer.id : null;

    let done: string[] = [];
    if (s.phase === 'drop') done = [...s.dropLocked];
    else if (s.phase === 'mark') done = Object.keys(s.markInbox);
    else if (s.phase === 'headline') done = Object.keys(s.headlineInbox);
    else if (s.phase === 'case-vote' && s.sub === 'vote') done = Object.keys(s.caseVotes);
    else if (s.phase === 'grand-photo') done = [...s.grandLocked];
    else if (s.phase === 'grand-write') done = Object.keys(s.grandInbox);
    else if (s.phase === 'grand-vote') done = Object.keys(s.grandVotes);

    // Vote 1 projection
    let caseVote: CbView['caseVote'] = null;
    if (s.phase === 'case-vote') {
      const showTally = s.sub === 'tally';
      const rankMap = new Map(s.topCaseIds.map((cid, idx) => [cid, idx + 1]));
      const orderedIds = showTally
        ? [
            ...s.topCaseIds,
            ...s.caseOrder.filter((cid) => !rankMap.has(cid)),
          ]
        : s.caseOrder;
      caseVote = {
        showMs: caseShowMs(s.caseOrder.length),
        cases: orderedIds.map((cid) => {
          const c = s.cases.find((x) => x.id === cid)!;
          const voters = showTally
            ? Object.entries(s.caseVotes)
                .filter(([, r]) => r.includes(c.id))
                .map(([pid]) => pid)
            : null;
          return caseBoardToView(c, showTally, showTally ? (rankMap.get(c.id) ?? null) : null, voters);
        }),
      };
    }

    // Round 2 surviving Top 3 Conspiracies
    const topCases: CaseBoardView[] =
      s.phase === 'grand-photo' ||
      s.phase === 'grand-write' ||
      s.phase === 'grand-vote' ||
      s.phase === 'finale' ||
      s.phase === 'done'
        ? s.topCases.map((c, idx) => caseBoardToView(c, true, idx + 1, null))
        : [];

    // Round 2 Grand Conspiracy projection
    let grand: CbView['grand'] = null;
    let myTheoryOptId: string | null = null;
    if (s.phase === 'grand-vote' || s.phase === 'finale' || s.phase === 'done') {
      const showAuthors = s.phase === 'finale' || s.phase === 'done';
      const canonIdx = showAuthors && s.canonTheoryId ? s.grandTheories.findIndex((t) => t.id === s.canonTheoryId) : -1;
      if (me) {
        const idx = s.grandTheories.findIndex((t) => t.id === me);
        if (idx >= 0) myTheoryOptId = `g${idx}`;
      }
      grand = {
        canonId: canonIdx >= 0 ? `g${canonIdx}` : null,
        theories: s.grandTheories.map((t, idx) => ({
          id: `g${idx}`,
          photo: t.photo,
          text: t.text,
          by: showAuthors ? t.id : null,
          votes: showAuthors ? (s.grandCounts[t.id] ?? 0) : null,
          voters: showAuthors ? Object.entries(s.grandVotes).filter(([, c]) => c === t.id).map(([pid]) => pid) : null,
        })),
      };
    }

    // Per-player private projection
    let you: CbView['you'] = null;
    if (me) {
      const myMarkBoard = s.phase === 'mark' ? s.cases.find((c) => c.marker === me) ?? null : null;
      const myHeadlineBoard = s.phase === 'headline' ? s.cases.find((c) => c.writer === me) ?? null : null;

      let submitted = false;
      if (s.phase === 'drop') submitted = s.dropLocked.includes(me);
      else if (s.phase === 'mark') submitted = me in s.markInbox;
      else if (s.phase === 'headline') submitted = me in s.headlineInbox;
      else if (s.phase === 'case-vote' && s.sub === 'vote') submitted = me in s.caseVotes;
      else if (s.phase === 'grand-photo') submitted = s.grandLocked.includes(me);
      else if (s.phase === 'grand-write') submitted = me in s.grandInbox;
      else if (s.phase === 'grand-vote') submitted = me in s.grandVotes;

      const grandVoteIdx =
        (s.phase === 'grand-vote' || s.phase === 'finale') && s.grandVotes[me]
          ? s.grandTheories.findIndex((t) => t.id === s.grandVotes[me])
          : -1;

      you = {
        clue: s.phase === 'drop' ? (s.slots[me] ?? null) : s.phase === 'grand-photo' || s.phase === 'grand-write' ? (s.grandSlots[me] ?? null) : null,
        locked: s.phase === 'drop' ? s.dropLocked.includes(me) : s.phase === 'grand-photo' ? s.grandLocked.includes(me) : false,
        submitted,
        markTask: myMarkBoard ? { photos: myMarkBoard.photos } : null,
        headlineTask: myHeadlineBoard ? { photos: myHeadlineBoard.photos, markAsset: myHeadlineBoard.markAsset } : null,
        bannedCaseIds: s.phase === 'case-vote' ? caseBannedIds(s, me) : [],
        ranksNeeded: s.phase === 'case-vote' ? caseRanksNeeded(s, me) : 0,
        caseVote: s.phase === 'case-vote' ? (s.caseVotes[me] ?? null) : null,
        grandVote: grandVoteIdx >= 0 ? `g${grandVoteIdx}` : null,
        ownTheoryId: myTheoryOptId,
        earned:
          (s.phase === 'case-vote' && s.sub === 'tally') ||
          s.phase === 'finale' ||
          s.phase === 'done'
            ? (s.earned[me] ?? [])
            : [],
      };
    }

    return {
      phase: s.phase,
      round: s.round,
      sub: s.sub,
      deadline: s.deadline,
      revealAt: s.revealAt,
      dropMs: s.dropMs,
      markMs: s.markMs,
      writeMs: s.writeMs,
      players: s.playerIds,
      gone: s.gone,
      done,
      scores: s.scores,
      caseVote,
      topCases,
      grand,
      you,
    };
  },

  result(s) {
    if (s.phase !== 'done') return null;
    return { scores: { ...s.scores }, summary: s.summary };
  },

  bot: {
    act(raw, rng) {
      const v = raw as CbView;
      if (!v.you) return null;

      if (v.phase === 'drop' && !v.you.locked) {
        if (!v.you.clue) return { type: 'house', round: 0 };
        return { type: 'lockClue', round: 0 };
      }

      if (v.phase === 'mark' && !v.you.submitted) {
        const cx = rng.int(300, 700);
        const cy = rng.int(300, 700);
        const r = rng.int(120, 220);
        const p: number[] = [];
        for (let i = 0; i <= 10; i++) {
          const a = (i / 10) * Math.PI * 2;
          p.push(Math.round(cx + Math.cos(a) * r), Math.round(cy + Math.sin(a) * r));
        }
        return { type: 'markDraw', round: 1, strokes: [{ c: MARKER_COLOR, w: rng.pick([10, 18]), p }] };
      }

      if (v.phase === 'headline' && !v.you.submitted) {
        return { type: 'writeHeadline', round: 1, text: rng.pick(BOT_LEAK_HEADLINES) };
      }

      if (v.phase === 'case-vote' && v.sub === 'vote' && v.you.caseVote === null && v.you.ranksNeeded > 0 && v.caseVote) {
        const banned = new Set(v.you.bannedCaseIds);
        const opts = v.caseVote.cases.filter((c) => !banned.has(c.id));
        const picked = rng.shuffle(opts).slice(0, v.you.ranksNeeded).map((c) => c.id);
        return picked.length === v.you.ranksNeeded ? { type: 'caseVote', round: 1, ranking: picked } : null;
      }

      if (v.phase === 'grand-photo' && !v.you.locked) {
        if (!v.you.clue) return { type: 'house', round: 2 };
        return { type: 'lockClue', round: 2 };
      }

      if (v.phase === 'grand-write' && !v.you.submitted) {
        return { type: 'grandWrite', round: 2, text: rng.pick(BOT_MASTER_THEORIES) };
      }

      if (v.phase === 'grand-vote' && v.you.grandVote === null && v.grand?.theories) {
        const opts = v.grand.theories.filter((t) => t.id !== v.you!.ownTheoryId);
        return opts.length ? { type: 'grandVote', round: 2, choice: rng.pick(opts).id } : null;
      }

      return null;
    },
  },
});
