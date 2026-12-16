// Conspiracy Board. Pure TypeScript: no DOM, no Cloudflare, no Math.random / Date.now.
//
// 8-Phase Flow:
//   0. drop         — Upload up to 2 photos or deal House Evidence Cards (Suspect + Object).
//   1. leak-write   — Round 1: 2-3 writers per Case File write a tabloid headline (<= 80 chars).
//      leak-reveal  — Loop through Case Files: pin 2 Polaroids + red string, reveal & vote (+100/vote).
//   2. mark-draw    — Round 2A: draw up to 3 red marker strokes over a fresh photo + Official Report.
//      mark-name    — Round 2B: rotated 1 seat; stamp an Operation Name (<= 48 chars).
//      mark-reveal  — Show up to 6 boards (all players featured), vote & split points (+100 each/vote).
//   3. master-write — Round 3: up to 4 winning pins around 1 central Mastermind; write closing theory (<= 100 chars).
//      master-vote  — Anonymous Canon vote for double points (+200/vote).
//      master-finale— Brief 10s CANON / CASE CLOSED hold (with Save Board PNG on client) -> done.

import { z } from 'zod';
import { defineGame, type GameCtx } from '../../core/game';
import { makeDrawing, type Stroke } from '../../shared/strokes';
import { StrokesSchema } from '../../shared/strokeSchema';
import type { SettingField } from '../../shared/types';
import {
  BOT_LEAK_HEADLINES,
  BOT_MASTER_THEORIES,
  BOT_OP_NAMES,
  HOUSE_CARDS,
  OFFICIAL_REPORTS,
} from './content';
import {
  DROP_MS,
  GRACE_MS,
  LEAK_PTS_PER_VOTE,
  LEAK_TALLY_MS,
  LEAK_VOTE_MS,
  MARKER_COLOR,
  MARK_BOARD_SHOW_MS,
  MARK_MS,
  MARK_PTS_PER_VOTE,
  MARK_TALLY_MS,
  MARK_VOTE_MS,
  MASTER_FINALE_MS,
  MASTER_PTS_PER_VOTE,
  MASTER_VOTE_MS,
  MAX_DATA_URL_CHARS,
  MAX_FINALE_PINS,
  MAX_LEAK_CHARS,
  MAX_MASTER_CHARS,
  MAX_OP_CHARS,
  WRITE_MS,
  mod,
  planFiles,
  selectFeaturedIndices,
} from './rules';

export type EvidenceRef = { kind: 'upload'; assetId: string } | { kind: 'house'; cardId: string };

export type Phase =
  | 'drop'
  | 'leak-write'
  | 'leak-reveal'
  | 'mark-draw'
  | 'mark-name'
  | 'mark-reveal'
  | 'master-write'
  | 'master-vote'
  | 'master-finale'
  | 'done';

export type RevealSub = 'show' | 'vote' | 'tally';

export interface CbSettings {
  dropSeconds: number;
  writeSeconds: number;
  markSeconds: number;
}

const settingsFields: SettingField[] = [
  { key: 'dropSeconds', label: 'Evidence drop', hint: 'Time to upload or deal 2 clues', min: 20, max: 120, step: 5, unit: 's' },
  { key: 'writeSeconds', label: 'Headline time', hint: 'Time to write headlines and theories', min: 15, max: 90, step: 5, unit: 's' },
  { key: 'markSeconds', label: 'Marker time', hint: 'Time to mark up evidence photos', min: 15, max: 60, step: 5, unit: 's' },
];

const Id = z.string().min(1).max(64);
const Slot = z.union([z.literal(0), z.literal(1)]);
const FileIdx = z.number().int().min(0).max(5);
const LeakText = z.string().trim().min(1).max(MAX_LEAK_CHARS);
const OpText = z.string().trim().min(1).max(MAX_OP_CHARS);
const MasterText = z.string().trim().min(1).max(MAX_MASTER_CHARS);
const DataUrl = z
  .string()
  .max(MAX_DATA_URL_CHARS)
  .refine((s) => /^data:image\/(webp|jpeg);base64,[A-Za-z0-9+/]+=*$/.test(s) && s.length > 32, 'invalid image dataUrl');

export const actionSchema = z
  .discriminatedUnion('type', [
    z.object({ type: z.literal('upload'), round: z.literal(0), slot: Slot, dataUrl: DataUrl }).strict(),
    z.object({ type: z.literal('house'), round: z.literal(0), slot: Slot }).strict(),
    z.object({ type: z.literal('lockDrop'), round: z.literal(0) }).strict(),
    z.object({ type: z.literal('leakWrite'), round: z.literal(1), file: FileIdx, text: LeakText }).strict(),
    z.object({ type: z.literal('leakVote'), round: z.literal(1), file: FileIdx, choice: Id }).strict(),
    z.object({ type: z.literal('markDraw'), round: z.literal(2), strokes: StrokesSchema }).strict(),
    z.object({ type: z.literal('markName'), round: z.literal(2), text: OpText }).strict(),
    z.object({ type: z.literal('markVote'), round: z.literal(2), board: Id }).strict(),
    z.object({ type: z.literal('masterWrite'), round: z.literal(3), text: MasterText }).strict(),
    z.object({ type: z.literal('masterVote'), round: z.literal(3), theory: Id }).strict(),
    z
      .object({
        type: z.literal('draft'),
        round: z.number().int().min(1).max(3),
        phase: z.enum(['leak-write', 'mark-draw', 'mark-name', 'master-write']),
        text: z.string().max(MAX_MASTER_CHARS).optional(),
        strokes: StrokesSchema.optional(),
      })
      .strict(),
  ])
  .superRefine((d, ctx) => {
    if (d.type !== 'draft') return;
    if (d.phase === 'mark-draw') {
      if (d.round !== 2 || d.text !== undefined || !d.strokes) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'invalid mark-draw draft' });
      }
      return;
    }
    const expectedRound = d.phase === 'leak-write' ? 1 : d.phase === 'mark-name' ? 2 : 3;
    const maxLen = d.phase === 'leak-write' ? MAX_LEAK_CHARS : d.phase === 'mark-name' ? MAX_OP_CHARS : MAX_MASTER_CHARS;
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

export interface CaseHeadline {
  id: string;
  text: string;
  auto: boolean;
}

export interface CaseFile {
  id: string;
  photos: [EvidenceRef, EvidenceRef];
  writers: string[];
  headlines: CaseHeadline[];
  votes: Record<string, string>;
  counts: Record<string, number>;
}

export interface MarkBoard {
  id: string;
  drawer: string;
  namer: string;
  photo: EvidenceRef;
  report: string;
  markAsset: string | null;
  opName: string;
  nameAuto: boolean;
  votes: number;
}

export interface MasterTheory {
  id: string;
  text: string;
  auto: boolean;
}

export type FinalePin =
  | { kind: 'leak'; id: string; photos: [EvidenceRef, EvidenceRef]; headline: string; votes: number }
  | { kind: 'mark'; id: string; photo: EvidenceRef; markAsset: string | null; opName: string; votes: number };

export interface PointLine {
  pts: number;
  why: string;
}

export interface DraftEntry {
  round: number;
  phase: 'leak-write' | 'mark-draw' | 'mark-name' | 'master-write';
  text?: string;
  strokes?: Stroke[];
}

export interface CbState {
  dropMs: number;
  writeMs: number;
  markMs: number;
  playerIds: string[];
  names: Record<string, string>;
  gone: string[];
  phase: Phase;
  round: number;
  sub: RevealSub | null;
  deadline: number | null;
  revealAt: number | null;
  slots: Record<string, [EvidenceRef | null, EvidenceRef | null]>;
  dropLocked: string[];
  pool: EvidenceRef[];
  poolCursor: number;
  files: CaseFile[];
  fileIdx: number;
  leakInbox: Record<string, string>;
  boards: MarkBoard[];
  markInbox: Record<string, string | null>;
  nameInbox: Record<string, string>;
  featuredOrder: string[];
  markVotes: Record<string, string>;
  masterPhoto: EvidenceRef | null;
  masterPins: FinalePin[];
  masterInbox: Record<string, string>;
  masterTheories: MasterTheory[];
  masterVotes: Record<string, string>;
  masterCounts: Record<string, number>;
  canonTheoryId: string | null;
  drafts: Record<string, DraftEntry>;
  scores: Record<string, number>;
  earned: Record<string, PointLine[]>;
  summary: string;
}

// ---------- View types (strictly secret-safe) ----------

export interface LeakHeadlineView {
  id: string;
  text: string;
  by: string | null;
  votes: number | null;
  voters: string[] | null;
}

export interface LeakFileView {
  fileIdx: number;
  totalFiles: number;
  photos: [EvidenceRef, EvidenceRef];
  headlines: LeakHeadlineView[];
  winningId: string | null;
}

export interface MarkBoardView {
  id: string;
  photo: EvidenceRef;
  report: string;
  markAsset: string | null;
  opName: string;
  drawer: string | null;
  namer: string | null;
  votes: number | null;
  voters: string[] | null;
}

export interface MasterTheoryView {
  id: string;
  text: string;
  by: string | null;
  votes: number | null;
  voters: string[] | null;
}

export interface CbView {
  phase: Phase;
  round: number;
  sub: RevealSub | null;
  deadline: number | null;
  revealAt: number | null;
  dropMs: number;
  writeMs: number;
  markMs: number;
  players: string[];
  gone: string[];
  done: string[];
  scores: Record<string, number>;
  leak: LeakFileView | null;
  markReveal: { boards: MarkBoardView[]; showMs: number } | null;
  master: {
    photo: EvidenceRef;
    pins: FinalePin[];
    theories: MasterTheoryView[] | null;
    canonId: string | null;
  } | null;
  you: {
    slots: [EvidenceRef | null, EvidenceRef | null] | null;
    locked: boolean;
    submitted: boolean;
    leakTask: { fileIdx: number; photos: [EvidenceRef, EvidenceRef] } | null;
    leakEligible: boolean;
    leakVote: string | null;
    ownHeadlineId: string | null;
    markTask: { photo: EvidenceRef; report: string } | null;
    nameTask: { photo: EvidenceRef; markAsset: string | null; report: string } | null;
    bannedBoardIds: string[];
    markVote: string | null;
    masterVote: string | null;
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

function refKey(r: EvidenceRef): string {
  return r.kind === 'upload' ? `u:${r.assetId}` : `h:${r.cardId}`;
}

function quoteShort(text: string, max = 28): string {
  return text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text;
}

function usedHouseCardIds(s: CbState): Set<string> {
  const used = new Set<string>();
  for (const pair of Object.values(s.slots)) {
    for (const r of pair) if (r?.kind === 'house') used.add(r.cardId);
  }
  for (const r of s.pool) if (r.kind === 'house') used.add(r.cardId);
  if (s.masterPhoto?.kind === 'house') used.add(s.masterPhoto.cardId);
  return used;
}

function pickHouseCard(s: CbState, ctx: GameCtx, exclude?: string): EvidenceRef {
  const used = usedHouseCardIds(s);
  const fresh = HOUSE_CARDS.filter((c) => !used.has(c.id) && c.id !== exclude);
  const pool = fresh.length ? fresh : HOUSE_CARDS.filter((c) => c.id !== exclude);
  const card = ctx.rng.pick(pool.length ? pool : HOUSE_CARDS);
  return { kind: 'house', cardId: card.id };
}

function nextPoolPair(s: CbState): [EvidenceRef, EvidenceRef] {
  const a = s.pool[s.poolCursor++];
  if (s.poolCursor < s.pool.length && refKey(s.pool[s.poolCursor]) === refKey(a)) {
    const swap = s.pool.findIndex((x, idx) => idx > s.poolCursor && refKey(x) !== refKey(a));
    if (swap > 0) {
      [s.pool[s.poolCursor], s.pool[swap]] = [s.pool[swap], s.pool[s.poolCursor]];
    }
  }
  const b = s.pool[s.poolCursor++];
  return [a, b];
}

function nextPoolSingle(s: CbState): EvidenceRef | null {
  if (s.poolCursor < s.pool.length) return s.pool[s.poolCursor++];
  return null;
}

function fileIdxForPlayer(s: CbState, playerId: string): number {
  return s.files.findIndex((f) => f.writers.includes(playerId));
}

function leakEligibleVoters(s: CbState): string[] {
  const file = s.files[s.fileIdx];
  if (!file) return [];
  if (file.writers.length >= s.playerIds.length) return present(s);
  return present(s).filter((id) => !file.writers.includes(id));
}

function leakVotersLeft(s: CbState): string[] {
  const file = s.files[s.fileIdx];
  if (!file) return [];
  return leakEligibleVoters(s).filter((id) => !(id in file.votes));
}

function markBannedBoards(s: CbState, playerId: string): string[] {
  const onlyDrawer = s.playerIds.length <= 3;
  return s.featuredOrder.filter((bid) => {
    const b = s.boards.find((x) => x.id === bid);
    if (!b) return false;
    return onlyDrawer ? b.drawer === playerId : b.drawer === playerId || b.namer === playerId;
  });
}

function markVotersLeft(s: CbState): string[] {
  return present(s).filter((id) => !(id in s.markVotes));
}

function masterVotersLeft(s: CbState): string[] {
  return present(s).filter((id) => !(id in s.masterVotes));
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

function endDropAndStartLeakWrite(s: CbState, ctx: GameCtx): void {
  // Auto-fill any missing slots with distinct House Evidence Cards.
  const rawPool: EvidenceRef[] = [];
  for (const id of s.playerIds) {
    const pair = s.slots[id];
    for (const slot of [0, 1] as const) {
      if (!pair[slot]) {
        const other = pair[slot === 0 ? 1 : 0];
        pair[slot] = pickHouseCard(s, ctx, other?.kind === 'house' ? other.cardId : undefined);
      }
      rawPool.push(pair[slot]!);
    }
  }
  s.pool = ctx.rng.shuffle(rawPool);
  s.poolCursor = 0;

  const sizes = planFiles(s.playerIds.length);
  const shuffledWriters = ctx.rng.shuffle(s.playerIds);
  let cursor = 0;
  s.files = sizes.map((size, idx) => {
    const writers = shuffledWriters.slice(cursor, cursor + size);
    cursor += size;
    return {
      id: `f${idx}`,
      photos: nextPoolPair(s),
      writers,
      headlines: [],
      votes: {},
      counts: {},
    };
  });
  s.fileIdx = 0;
  s.leakInbox = {};
  s.drafts = {};
  s.earned = {};
  s.phase = 'leak-write';
  s.round = 1;
  s.sub = null;
  s.revealAt = null;
  const ms = s.writeMs;
  arm(s, ctx, present(s).length === 0 ? 500 : ms + GRACE_MS, ms);
}

function applyLeakDrafts(s: CbState): void {
  for (const [id, d] of Object.entries(s.drafts)) {
    if (d.round === 1 && d.phase === 'leak-write' && d.text && !(id in s.leakInbox)) {
      const clean = d.text.trim().slice(0, MAX_LEAK_CHARS);
      if (clean) s.leakInbox[id] = clean;
    }
  }
  s.drafts = {};
}

function endLeakWriteAndStartReveal(s: CbState, ctx: GameCtx): void {
  applyLeakDrafts(s);
  const fallbacks = ctx.rng.shuffle(BOT_LEAK_HEADLINES);
  let fbIdx = 0;
  for (const file of s.files) {
    const raw: CaseHeadline[] = file.writers.map((w) => {
      const text = s.leakInbox[w];
      if (text) return { id: w, text, auto: false };
      return { id: w, text: fallbacks[fbIdx++ % fallbacks.length], auto: true };
    });
    file.headlines = ctx.rng.shuffle(raw);
    file.counts = Object.fromEntries(file.headlines.map((h) => [h.id, 0]));
  }
  s.leakInbox = {};
  s.phase = 'leak-reveal';
  s.fileIdx = 0;
  startLeakFileVote(s, ctx);
}

function startLeakFileVote(s: CbState, ctx: GameCtx): void {
  const file = s.files[s.fileIdx];
  file.votes = {};
  s.sub = 'vote';
  s.earned = {};
  s.revealAt = ctx.now() + 400;
  const eligible = leakEligibleVoters(s);
  if (eligible.length === 0) {
    // Nobody present can vote (e.g. everyone left): briefly show then resolve via timer.
    arm(s, ctx, 1200, 1200);
    return;
  }
  arm(s, ctx, LEAK_VOTE_MS, LEAK_VOTE_MS);
}

function resolveLeakFile(s: CbState, ctx: GameCtx): void {
  const file = s.files[s.fileIdx];
  file.counts = Object.fromEntries(file.headlines.map((h) => [h.id, 0]));
  for (const choice of Object.values(file.votes)) {
    if (choice in file.counts) file.counts[choice]++;
  }
  s.earned = {};
  for (const h of file.headlines) {
    const votes = file.counts[h.id] ?? 0;
    if (votes > 0 && !h.auto) {
      const pts = votes * LEAK_PTS_PER_VOTE;
      s.scores[h.id] = (s.scores[h.id] ?? 0) + pts;
      s.earned[h.id] = [
        {
          pts,
          why: `${votes} ${votes === 1 ? 'vote' : 'votes'} for "${quoteShort(h.text)}"`,
        },
      ];
    }
  }
  s.sub = 'tally';
  s.revealAt = null;
  arm(s, ctx, present(s).length === 0 ? 500 : LEAK_TALLY_MS, null);
}

function startMarkDraw(s: CbState, ctx: GameCtx): void {
  const n = s.playerIds.length;
  const reports = ctx.rng.shuffle(OFFICIAL_REPORTS);
  s.boards = s.playerIds.map((drawer, i) => ({
    id: `b${i}`,
    drawer,
    namer: s.playerIds[mod(i + 1, n)],
    photo: nextPoolSingle(s) ?? pickHouseCard(s, ctx),
    report: reports[i % reports.length],
    markAsset: null,
    opName: '',
    nameAuto: false,
    votes: 0,
  }));
  s.markInbox = {};
  s.nameInbox = {};
  s.drafts = {};
  s.earned = {};
  s.phase = 'mark-draw';
  s.round = 2;
  s.sub = null;
  s.revealAt = null;
  arm(s, ctx, present(s).length === 0 ? 500 : s.markMs + GRACE_MS, s.markMs);
}

function applyMarkDrawDrafts(s: CbState, ctx: GameCtx): void {
  for (const [id, d] of Object.entries(s.drafts)) {
    if (d.round === 2 && d.phase === 'mark-draw' && d.strokes && d.strokes.length > 0 && !(id in s.markInbox)) {
      s.markInbox[id] = ctx.putAsset(makeDrawing(d.strokes, 1));
    }
  }
  s.drafts = {};
}

function startMarkName(s: CbState, ctx: GameCtx): void {
  applyMarkDrawDrafts(s, ctx);
  for (const b of s.boards) {
    b.markAsset = s.markInbox[b.drawer] ?? null;
  }
  s.markInbox = {};
  s.nameInbox = {};
  s.drafts = {};
  s.phase = 'mark-name';
  s.sub = null;
  arm(s, ctx, present(s).length === 0 ? 500 : s.writeMs + GRACE_MS, s.writeMs);
}

function applyMarkNameDrafts(s: CbState): void {
  for (const [id, d] of Object.entries(s.drafts)) {
    if (d.round === 2 && d.phase === 'mark-name' && d.text && !(id in s.nameInbox)) {
      const clean = d.text.trim().slice(0, MAX_OP_CHARS);
      if (clean) s.nameInbox[id] = clean;
    }
  }
  s.drafts = {};
}

function startMarkReveal(s: CbState, ctx: GameCtx): void {
  applyMarkNameDrafts(s);
  const fallbacks = ctx.rng.shuffle(BOT_OP_NAMES);
  let fbIdx = 0;
  for (const b of s.boards) {
    const text = s.nameInbox[b.namer];
    if (text) {
      b.opName = text;
      b.nameAuto = false;
    } else {
      b.opName = fallbacks[fbIdx++ % fallbacks.length];
      b.nameAuto = true;
    }
  }
  s.nameInbox = {};

  const prefer = s.boards.map((b) => b.markAsset !== null && !b.nameAuto);
  const pickedIdx = selectFeaturedIndices(s.boards.length, prefer);
  s.featuredOrder = ctx.rng.shuffle(pickedIdx.map((i) => s.boards[i].id));
  s.markVotes = {};
  s.earned = {};
  s.phase = 'mark-reveal';
  s.sub = 'show';
  const lead = 400;
  s.revealAt = ctx.now() + lead;
  const showTotal = lead + s.featuredOrder.length * MARK_BOARD_SHOW_MS;
  arm(s, ctx, present(s).length === 0 ? 500 : showTotal, null);
}

function startMarkVote(s: CbState, ctx: GameCtx): void {
  s.sub = 'vote';
  s.revealAt = null;
  s.markVotes = {};
  if (present(s).length === 0) {
    arm(s, ctx, 500, 500);
    return;
  }
  arm(s, ctx, MARK_VOTE_MS, MARK_VOTE_MS);
}

function resolveMarkVote(s: CbState, ctx: GameCtx): void {
  for (const b of s.boards) b.votes = 0;
  for (const bid of Object.values(s.markVotes)) {
    const b = s.boards.find((x) => x.id === bid);
    if (b) b.votes++;
  }
  s.earned = {};
  const addLine = (pid: string, pts: number, why: string) => {
    s.scores[pid] = (s.scores[pid] ?? 0) + pts;
    (s.earned[pid] ??= []).push({ pts, why });
  };
  for (const bid of s.featuredOrder) {
    const b = s.boards.find((x) => x.id === bid);
    if (!b || b.votes <= 0) continue;
    const pts = b.votes * MARK_PTS_PER_VOTE;
    const vLabel = `${b.votes} ${b.votes === 1 ? 'vote' : 'votes'} on "${quoteShort(b.opName, 22)}"`;
    if (b.markAsset !== null) addLine(b.drawer, pts, `${vLabel} (your red marks)`);
    if (!b.nameAuto) addLine(b.namer, pts, `${vLabel} (your stamp)`);
  }
  s.sub = 'tally';
  arm(s, ctx, present(s).length === 0 ? 500 : MARK_TALLY_MS, null);
}

function startMasterWrite(s: CbState, ctx: GameCtx): void {
  // Up to 4 top winning items from Rounds 1 & 2 around 1 unplayed central Mastermind photo.
  const leakPins: FinalePin[] = s.files
    .map((f) => {
      const top = [...f.headlines].sort((a, b) => (f.counts[b.id] ?? 0) - (f.counts[a.id] ?? 0))[0];
      return {
        kind: 'leak' as const,
        id: f.id,
        photos: f.photos,
        headline: top?.text ?? '',
        votes: top ? (f.counts[top.id] ?? 0) : 0,
      };
    })
    .sort((a, b) => b.votes - a.votes);

  const markPins: FinalePin[] = s.featuredOrder
    .map((bid) => s.boards.find((b) => b.id === bid)!)
    .map((b) => ({
      kind: 'mark' as const,
      id: b.id,
      photo: b.photo,
      markAsset: b.markAsset,
      opName: b.opName,
      votes: b.votes,
    }))
    .sort((a, b) => b.votes - a.votes);

  // Interleave best of Round 1 & Round 2 up to 4 pins.
  const combined: FinalePin[] = [];
  let li = 0;
  let mi = 0;
  while (combined.length < MAX_FINALE_PINS && (li < leakPins.length || mi < markPins.length)) {
    if (mi < markPins.length && (li >= leakPins.length || markPins[mi].votes >= leakPins[li].votes)) {
      combined.push(markPins[mi++]);
    } else if (li < leakPins.length) {
      combined.push(leakPins[li++]);
    }
  }

  s.masterPins = combined;
  s.masterPhoto = nextPoolSingle(s) ?? pickHouseCard(s, ctx);
  s.masterInbox = {};
  s.masterTheories = [];
  s.masterVotes = {};
  s.masterCounts = {};
  s.canonTheoryId = null;
  s.drafts = {};
  s.earned = {};
  s.phase = 'master-write';
  s.round = 3;
  s.sub = null;
  s.revealAt = null;
  arm(s, ctx, present(s).length === 0 ? 500 : s.writeMs + GRACE_MS, s.writeMs);
}

function applyMasterDrafts(s: CbState): void {
  for (const [id, d] of Object.entries(s.drafts)) {
    if (d.round === 3 && d.phase === 'master-write' && d.text && !(id in s.masterInbox)) {
      const clean = d.text.trim().slice(0, MAX_MASTER_CHARS);
      if (clean) s.masterInbox[id] = clean;
    }
  }
  s.drafts = {};
}

function startMasterVote(s: CbState, ctx: GameCtx): void {
  applyMasterDrafts(s);
  const fallbacks = ctx.rng.shuffle(BOT_MASTER_THEORIES);
  let fbIdx = 0;
  const raw: MasterTheory[] = s.playerIds.map((id) => {
    const text = s.masterInbox[id];
    if (text) return { id, text, auto: false };
    return { id, text: fallbacks[fbIdx++ % fallbacks.length], auto: true };
  });
  s.masterInbox = {};
  s.masterTheories = ctx.rng.shuffle(raw);
  s.masterVotes = {};
  s.masterCounts = Object.fromEntries(s.masterTheories.map((t) => [t.id, 0]));
  s.phase = 'master-vote';
  s.revealAt = ctx.now() + 400;
  arm(s, ctx, present(s).length === 0 ? 500 : MASTER_VOTE_MS, MASTER_VOTE_MS);
}

function resolveMasterVote(s: CbState, ctx: GameCtx): void {
  s.masterCounts = Object.fromEntries(s.masterTheories.map((t) => [t.id, 0]));
  for (const tid of Object.values(s.masterVotes)) {
    if (tid in s.masterCounts) s.masterCounts[tid]++;
  }
  s.earned = {};
  for (const t of s.masterTheories) {
    const votes = s.masterCounts[t.id] ?? 0;
    if (votes > 0 && !t.auto) {
      const pts = votes * MASTER_PTS_PER_VOTE;
      s.scores[t.id] = (s.scores[t.id] ?? 0) + pts;
      s.earned[t.id] = [
        {
          pts,
          why: `${votes} ${votes === 1 ? 'vote' : 'votes'} on Canon theory (double points)`,
        },
      ];
    }
  }
  const sorted = [...s.masterTheories].sort(
    (a, b) => (s.masterCounts[b.id] ?? 0) - (s.masterCounts[a.id] ?? 0) || Number(a.auto) - Number(b.auto),
  );
  const winner = sorted[0] ?? null;
  s.canonTheoryId = winner?.id ?? null;
  s.summary = winner ? `Canon conspiracy: "${quoteShort(winner.text, 56)}"` : 'Case closed with zero theories!';
  s.phase = 'master-finale';
  s.revealAt = null;
  arm(s, ctx, present(s).length === 0 ? 500 : MASTER_FINALE_MS, MASTER_FINALE_MS);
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
    tagline: 'Pin the clues, spin the wildest tabloid conspiracy.',
    minPlayers: 3,
    maxPlayers: 12,
    screen: 'optional',
    estMinutes: 15,
  },
  defaultSettings: {
    dropSeconds: DROP_MS / 1000,
    writeSeconds: WRITE_MS / 1000,
    markSeconds: MARK_MS / 1000,
  },
  settingsFields,
  actionSchema,

  setup(ctx, players, settings) {
    const ids = players.map((p) => p.id);
    const s: CbState = {
      dropMs: Math.round(settings.dropSeconds * 1000),
      writeMs: Math.round(settings.writeSeconds * 1000),
      markMs: Math.round(settings.markSeconds * 1000),
      playerIds: ids,
      names: Object.fromEntries(players.map((p) => [p.id, p.name])),
      gone: [],
      phase: 'drop',
      round: 0,
      sub: null,
      deadline: null,
      revealAt: null,
      slots: Object.fromEntries(ids.map((id) => [id, [null, null]])),
      dropLocked: [],
      pool: [],
      poolCursor: 0,
      files: [],
      fileIdx: 0,
      leakInbox: {},
      boards: [],
      markInbox: {},
      nameInbox: {},
      featuredOrder: [],
      markVotes: {},
      masterPhoto: null,
      masterPins: [],
      masterInbox: {},
      masterTheories: [],
      masterVotes: {},
      masterCounts: {},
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
      if (s.phase === 'leak-write' && !(playerId in s.leakInbox) && a.text) {
        s.drafts[playerId] = { round: 1, phase: 'leak-write', text: a.text };
      } else if (s.phase === 'mark-draw' && !(playerId in s.markInbox) && a.strokes) {
        s.drafts[playerId] = { round: 2, phase: 'mark-draw', strokes: a.strokes };
      } else if (s.phase === 'mark-name' && !(playerId in s.nameInbox) && a.text) {
        s.drafts[playerId] = { round: 2, phase: 'mark-name', text: a.text };
      } else if (s.phase === 'master-write' && !(playerId in s.masterInbox) && a.text) {
        s.drafts[playerId] = { round: 3, phase: 'master-write', text: a.text };
      }
      return;
    }

    switch (a.type) {
      case 'upload': {
        if (s.phase !== 'drop' || a.round !== 0 || s.dropLocked.includes(playerId)) return;
        const assetId = ctx.putAsset(a.dataUrl);
        s.slots[playerId][a.slot] = { kind: 'upload', assetId };
        return;
      }
      case 'house': {
        if (s.phase !== 'drop' || a.round !== 0 || s.dropLocked.includes(playerId)) return;
        const other = s.slots[playerId][a.slot === 0 ? 1 : 0];
        s.slots[playerId][a.slot] = pickHouseCard(s, ctx, other?.kind === 'house' ? other.cardId : undefined);
        return;
      }
      case 'lockDrop': {
        if (s.phase !== 'drop' || a.round !== 0 || s.dropLocked.includes(playerId)) return;
        const pair = s.slots[playerId];
        if (!pair[0] || !pair[1]) return;
        s.dropLocked.push(playerId);
        const active = present(s);
        if (active.length > 0 && active.every((id) => s.dropLocked.includes(id))) {
          endDropAndStartLeakWrite(s, ctx);
        }
        return;
      }
      case 'leakWrite': {
        if (s.phase !== 'leak-write' || a.round !== 1 || playerId in s.leakInbox) return;
        const myFile = fileIdxForPlayer(s, playerId);
        if (myFile < 0 || a.file !== myFile) return;
        s.leakInbox[playerId] = a.text;
        delete s.drafts[playerId];
        const active = present(s);
        if (active.length > 0 && active.every((id) => id in s.leakInbox)) {
          endLeakWriteAndStartReveal(s, ctx);
        }
        return;
      }
      case 'leakVote': {
        if (s.phase !== 'leak-reveal' || s.sub !== 'vote' || a.round !== 1 || a.file !== s.fileIdx) return;
        const file = s.files[s.fileIdx];
        if (!file || playerId in file.votes) return;
        if (!leakEligibleVoters(s).includes(playerId)) return;
        const chosen = file.headlines.find((_, idx) => `h${idx}` === a.choice);
        if (!chosen) return;
        if (file.writers.length >= s.playerIds.length && chosen.id === playerId) return;
        file.votes[playerId] = chosen.id;
        if (leakVotersLeft(s).length === 0) resolveLeakFile(s, ctx);
        return;
      }
      case 'markDraw': {
        if (s.phase !== 'mark-draw' || a.round !== 2 || playerId in s.markInbox) return;
        s.markInbox[playerId] = a.strokes.length ? ctx.putAsset(makeDrawing(a.strokes, 1)) : null;
        delete s.drafts[playerId];
        const active = present(s);
        if (active.length > 0 && active.every((id) => id in s.markInbox)) {
          startMarkName(s, ctx);
        }
        return;
      }
      case 'markName': {
        if (s.phase !== 'mark-name' || a.round !== 2 || playerId in s.nameInbox) return;
        s.nameInbox[playerId] = a.text;
        delete s.drafts[playerId];
        const active = present(s);
        if (active.length > 0 && active.every((id) => id in s.nameInbox)) {
          startMarkReveal(s, ctx);
        }
        return;
      }
      case 'markVote': {
        if (s.phase !== 'mark-reveal' || s.sub !== 'vote' || a.round !== 2 || playerId in s.markVotes) return;
        if (!s.featuredOrder.includes(a.board)) return;
        if (markBannedBoards(s, playerId).includes(a.board)) return;
        s.markVotes[playerId] = a.board;
        if (markVotersLeft(s).length === 0) resolveMarkVote(s, ctx);
        return;
      }
      case 'masterWrite': {
        if (s.phase !== 'master-write' || a.round !== 3 || playerId in s.masterInbox) return;
        s.masterInbox[playerId] = a.text;
        delete s.drafts[playerId];
        const active = present(s);
        if (active.length > 0 && active.every((id) => id in s.masterInbox)) {
          startMasterVote(s, ctx);
        }
        return;
      }
      case 'masterVote': {
        if (s.phase !== 'master-vote' || a.round !== 3 || playerId in s.masterVotes) return;
        const chosen = s.masterTheories.find((_, idx) => `t${idx}` === a.theory);
        if (!chosen || chosen.id === playerId) return;
        s.masterVotes[playerId] = chosen.id;
        if (masterVotersLeft(s).length === 0) resolveMasterVote(s, ctx);
        return;
      }
    }
  },

  onTimer(s, ctx, key) {
    if (key !== 'phase') return;
    if (s.phase === 'drop') {
      endDropAndStartLeakWrite(s, ctx);
    } else if (s.phase === 'leak-write') {
      endLeakWriteAndStartReveal(s, ctx);
    } else if (s.phase === 'leak-reveal') {
      if (s.sub === 'vote') {
        resolveLeakFile(s, ctx);
      } else if (s.fileIdx + 1 < s.files.length) {
        s.fileIdx++;
        startLeakFileVote(s, ctx);
      } else {
        startMarkDraw(s, ctx);
      }
    } else if (s.phase === 'mark-draw') {
      startMarkName(s, ctx);
    } else if (s.phase === 'mark-name') {
      startMarkReveal(s, ctx);
    } else if (s.phase === 'mark-reveal') {
      if (s.sub === 'show') {
        startMarkVote(s, ctx);
      } else if (s.sub === 'vote') {
        resolveMarkVote(s, ctx);
      } else {
        startMasterWrite(s, ctx);
      }
    } else if (s.phase === 'master-write') {
      startMasterVote(s, ctx);
    } else if (s.phase === 'master-vote') {
      resolveMasterVote(s, ctx);
    } else if (s.phase === 'master-finale') {
      finishGame(s, ctx);
    }
  },

  onPlayerLeave(s, ctx, playerId) {
    if (!s.playerIds.includes(playerId) || s.gone.includes(playerId)) return;
    s.gone.push(playerId);
    const active = present(s);
    if (active.length === 0) {
      // Everyone left: don't stall out long timers, finish each phase quickly.
      if (s.phase !== 'done') arm(s, ctx, 500, null);
      return;
    }
    if (s.phase === 'drop' && active.every((id) => s.dropLocked.includes(id))) {
      endDropAndStartLeakWrite(s, ctx);
    } else if (s.phase === 'leak-write' && active.every((id) => id in s.leakInbox)) {
      endLeakWriteAndStartReveal(s, ctx);
    } else if (s.phase === 'leak-reveal' && s.sub === 'vote' && leakVotersLeft(s).length === 0) {
      resolveLeakFile(s, ctx);
    } else if (s.phase === 'mark-draw' && active.every((id) => id in s.markInbox)) {
      startMarkName(s, ctx);
    } else if (s.phase === 'mark-name' && active.every((id) => id in s.nameInbox)) {
      startMarkReveal(s, ctx);
    } else if (s.phase === 'mark-reveal' && s.sub === 'vote' && markVotersLeft(s).length === 0) {
      resolveMarkVote(s, ctx);
    } else if (s.phase === 'master-write' && active.every((id) => id in s.masterInbox)) {
      startMasterVote(s, ctx);
    } else if (s.phase === 'master-vote' && masterVotersLeft(s).length === 0) {
      resolveMasterVote(s, ctx);
    }
  },

  onPlayerReturn(s, _ctx, playerId) {
    s.gone = s.gone.filter((id) => id !== playerId);
  },

  view(s, viewer): CbView {
    const me = viewer.kind === 'player' && s.playerIds.includes(viewer.id) ? viewer.id : null;

    // Who has completed the current step (for DoneWall, never leaking choices).
    let done: string[] = [];
    if (s.phase === 'drop') done = [...s.dropLocked];
    else if (s.phase === 'leak-write') done = Object.keys(s.leakInbox);
    else if (s.phase === 'leak-reveal' && s.sub === 'vote') done = Object.keys(s.files[s.fileIdx]?.votes ?? {});
    else if (s.phase === 'mark-draw') done = Object.keys(s.markInbox);
    else if (s.phase === 'mark-name') done = Object.keys(s.nameInbox);
    else if (s.phase === 'mark-reveal' && s.sub === 'vote') done = Object.keys(s.markVotes);
    else if (s.phase === 'master-write') done = Object.keys(s.masterInbox);
    else if (s.phase === 'master-vote') done = Object.keys(s.masterVotes);

    // Round 1 Reveal projection
    let leak: LeakFileView | null = null;
    let myLeakHeadlineOptId: string | null = null;
    if (s.phase === 'leak-reveal') {
      const f = s.files[s.fileIdx];
      const showTally = s.sub === 'tally';
      const maxVotes = Math.max(0, ...f.headlines.map((h) => f.counts[h.id] ?? 0));
      const winners = f.headlines.filter((h) => maxVotes > 0 && (f.counts[h.id] ?? 0) === maxVotes);
      const winIdx = winners.length === 1 ? f.headlines.findIndex((h) => h.id === winners[0].id) : -1;
      if (me) {
        const idx = f.headlines.findIndex((h) => h.id === me);
        if (idx >= 0 && (showTally || f.writers.length >= s.playerIds.length)) {
          myLeakHeadlineOptId = `h${idx}`;
        }
      }
      leak = {
        fileIdx: s.fileIdx,
        totalFiles: s.files.length,
        photos: f.photos,
        winningId: showTally && winIdx >= 0 ? `h${winIdx}` : null,
        headlines: f.headlines.map((h, idx) => ({
          id: `h${idx}`,
          text: h.text,
          by: showTally ? h.id : null,
          votes: showTally ? (f.counts[h.id] ?? 0) : null,
          voters: showTally ? Object.entries(f.votes).filter(([, c]) => c === h.id).map(([pid]) => pid) : null,
        })),
      };
    }

    // Round 2 Reveal projection
    let markReveal: CbView['markReveal'] = null;
    if (s.phase === 'mark-reveal') {
      const showTally = s.sub === 'tally';
      markReveal = {
        showMs: MARK_BOARD_SHOW_MS,
        boards: s.featuredOrder.map((bid) => {
          const b = s.boards.find((x) => x.id === bid)!;
          return {
            id: b.id,
            photo: b.photo,
            report: b.report,
            markAsset: b.markAsset,
            opName: b.opName,
            drawer: showTally ? b.drawer : null,
            namer: showTally ? b.namer : null,
            votes: showTally ? b.votes : null,
            voters: showTally ? Object.entries(s.markVotes).filter(([, c]) => c === b.id).map(([pid]) => pid) : null,
          };
        }),
      };
    }

    // Round 3 Mastermind projection
    let master: CbView['master'] = null;
    let myTheoryOptId: string | null = null;
    if (s.phase === 'master-write' || s.phase === 'master-vote' || s.phase === 'master-finale' || s.phase === 'done') {
      const showTheories = s.phase !== 'master-write';
      const showAuthors = s.phase === 'master-finale' || s.phase === 'done';
      const canonIdx = showAuthors && s.canonTheoryId ? s.masterTheories.findIndex((t) => t.id === s.canonTheoryId) : -1;
      if (me && showTheories) {
        const idx = s.masterTheories.findIndex((t) => t.id === me);
        if (idx >= 0) myTheoryOptId = `t${idx}`;
      }
      master = {
        photo: s.masterPhoto!,
        pins: s.masterPins,
        canonId: canonIdx >= 0 ? `t${canonIdx}` : null,
        theories: showTheories
          ? s.masterTheories.map((t, idx) => ({
              id: `t${idx}`,
              text: t.text,
              by: showAuthors ? t.id : null,
              votes: showAuthors ? (s.masterCounts[t.id] ?? 0) : null,
              voters: showAuthors ? Object.entries(s.masterVotes).filter(([, c]) => c === t.id).map(([pid]) => pid) : null,
            }))
          : null,
      };
    }

    // Per-player private projection
    let you: CbView['you'] = null;
    if (me) {
      const myLeakFileIdx = s.phase === 'leak-write' ? fileIdxForPlayer(s, me) : -1;
      const myMarkBoard = s.phase === 'mark-draw' ? s.boards[s.playerIds.indexOf(me)] : null;
      const myNameBoard = s.phase === 'mark-name' ? s.boards[mod(s.playerIds.indexOf(me) - 1, s.playerIds.length)] : null;
      const leakFile = s.phase === 'leak-reveal' ? s.files[s.fileIdx] : null;
      const leakEligible = s.phase === 'leak-reveal' ? leakEligibleVoters(s).includes(me) : false;

      let submitted = false;
      if (s.phase === 'drop') submitted = s.dropLocked.includes(me);
      else if (s.phase === 'leak-write') submitted = me in s.leakInbox;
      else if (s.phase === 'mark-draw') submitted = me in s.markInbox;
      else if (s.phase === 'mark-name') submitted = me in s.nameInbox;
      else if (s.phase === 'master-write') submitted = me in s.masterInbox;

      const leakVoteIdx = leakFile && leakFile.votes[me] ? leakFile.headlines.findIndex((h) => h.id === leakFile.votes[me]) : -1;
      const masterVoteIdx =
        (s.phase === 'master-vote' || s.phase === 'master-finale') && s.masterVotes[me]
          ? s.masterTheories.findIndex((t) => t.id === s.masterVotes[me])
          : -1;

      you = {
        slots: s.phase === 'drop' ? s.slots[me] : null,
        locked: s.dropLocked.includes(me),
        submitted,
        leakTask:
          myLeakFileIdx >= 0
            ? { fileIdx: myLeakFileIdx, photos: s.files[myLeakFileIdx].photos }
            : null,
        leakEligible,
        leakVote: leakVoteIdx >= 0 ? `h${leakVoteIdx}` : null,
        ownHeadlineId: myLeakHeadlineOptId,
        markTask: myMarkBoard ? { photo: myMarkBoard.photo, report: myMarkBoard.report } : null,
        nameTask: myNameBoard ? { photo: myNameBoard.photo, markAsset: myNameBoard.markAsset, report: myNameBoard.report } : null,
        bannedBoardIds: s.phase === 'mark-reveal' ? markBannedBoards(s, me) : [],
        markVote: s.phase === 'mark-reveal' ? (s.markVotes[me] ?? null) : null,
        masterVote: masterVoteIdx >= 0 ? `t${masterVoteIdx}` : null,
        ownTheoryId: myTheoryOptId,
        earned:
          (s.phase === 'leak-reveal' && s.sub === 'tally') ||
          (s.phase === 'mark-reveal' && s.sub === 'tally') ||
          s.phase === 'master-finale' ||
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
      writeMs: s.writeMs,
      markMs: s.markMs,
      players: s.playerIds,
      gone: s.gone,
      done,
      scores: s.scores,
      leak,
      markReveal,
      master,
      you,
    };
  },

  result(s) {
    if (s.phase !== 'done') return null;
    return { scores: { ...s.scores }, summary: s.summary };
  },

  bot: {
    act(raw, rng, me) {
      const v = raw as CbView;
      if (!v.you) return null;

      if (v.phase === 'drop' && !v.you.locked && v.you.slots) {
        if (!v.you.slots[0]) return { type: 'house', round: 0, slot: 0 };
        if (!v.you.slots[1]) return { type: 'house', round: 0, slot: 1 };
        return { type: 'lockDrop', round: 0 };
      }

      if (v.phase === 'leak-write' && !v.you.submitted && v.you.leakTask) {
        return { type: 'leakWrite', round: 1, file: v.you.leakTask.fileIdx, text: rng.pick(BOT_LEAK_HEADLINES) };
      }

      if (v.phase === 'leak-reveal' && v.sub === 'vote' && v.you.leakEligible && v.you.leakVote === null && v.leak) {
        const opts = v.leak.headlines.filter((h) => h.id !== v.you!.ownHeadlineId);
        return opts.length ? { type: 'leakVote', round: 1, file: v.leak.fileIdx, choice: rng.pick(opts).id } : null;
      }

      if (v.phase === 'mark-draw' && !v.you.submitted) {
        // Draw 1-2 red marker circles/lines so bots contribute marks.
        const cx = rng.int(300, 700);
        const cy = rng.int(300, 700);
        const r = rng.int(120, 220);
        const p: number[] = [];
        for (let i = 0; i <= 10; i++) {
          const a = (i / 10) * Math.PI * 2;
          p.push(Math.round(cx + Math.cos(a) * r), Math.round(cy + Math.sin(a) * r));
        }
        return { type: 'markDraw', round: 2, strokes: [{ c: MARKER_COLOR, w: rng.pick([10, 18]), p }] };
      }

      if (v.phase === 'mark-name' && !v.you.submitted) {
        return { type: 'markName', round: 2, text: rng.pick(BOT_OP_NAMES) };
      }

      if (v.phase === 'mark-reveal' && v.sub === 'vote' && v.you.markVote === null && v.markReveal) {
        const banned = new Set(v.you.bannedBoardIds);
        const opts = v.markReveal.boards.filter((b) => !banned.has(b.id));
        return opts.length ? { type: 'markVote', round: 2, board: rng.pick(opts).id } : null;
      }

      if (v.phase === 'master-write' && !v.you.submitted) {
        return { type: 'masterWrite', round: 3, text: rng.pick(BOT_MASTER_THEORIES) };
      }

      if (v.phase === 'master-vote' && v.you.masterVote === null && v.master?.theories) {
        const opts = v.master.theories.filter((t) => t.id !== v.you!.ownTheoryId);
        return opts.length ? { type: 'masterVote', round: 3, theory: rng.pick(opts).id } : null;
      }

      return null;
    },
  },
});
