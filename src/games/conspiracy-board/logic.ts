// Conspiracy Board. Pure TypeScript: no DOM, no Cloudflare, no Math.random / Date.now.
//
// Connected 2-Vote Corkboard Flow (4 to 12 players):
//   0A. drop-person — Snap a person in the room (or deal a Suspect card) + name them.
//   0B. drop-item   — Snap an object (or deal an Item card) + title it.
//   1A. connect     — Arrange 1 other person + 2 items around someone else's Lead Suspect; every string carries a label.
//   1B. write       — The next seat sees the unmarked board and writes a 1-2 sentence conspiracy.
//   1C. mark        — The same player reads the finished story and circles the proof in red on the board.
//   1D. case-vote   — Vote 1: TV showcase (board, story, then marks) -> ranked Top-3 vote -> Top 3 advance, rest cleared.
//   2A. grand-pick  — Round 2A: pick the Mastermind from the people on the Top 3 boards.
//   2B. grand-write — Round 2B: write the Grand Conspiracy tying all 3 conspiracies to your Mastermind.
//   2C. grand-vote  — Vote 2: TV showcases each Mastermind 1-by-1 -> phone votes (+200/vote).
//   2D. finale      — 10s CASE CLOSED hold (with Save Board PNG) -> done.
//
// estMinutes (9): default timers at the longest case, 6 to 12 players, nobody locking early:
//   drops 2 x 45 s + connect 60 + write 40 + mark 55 + Vote 1 (show 6 x 9 s .. 12 x 7 s, vote 30, tally 6)
//   + pick 20 + grand-write 40 + Vote 2 (show 6 x 8 s .. 12 x 6 s, vote 25) + finale 10, plus ~2.5 s of
//   grace on each timed write, comes to about 8 min (6 players) .. 9 min (12 players). Early locks save time.

import { z } from 'zod';
import { defineGame, type GameCtx } from '../../core/game';
import { makeDrawing, type Stroke } from '../../shared/strokes';
import { StrokesSchema } from '../../shared/strokeSchema';
import type { SettingField } from '../../shared/types';
import {
  BOT_GRAND_STORIES,
  BOT_LEAK_HEADLINES,
  HOUSE_CARD_MAP,
  ITEM_CARDS,
  PERSON_CARDS,
  type CardKind,
} from './content';
import {
  BOARD_UNITS,
  CASE_RANK_PTS,
  CASE_RANK_WEIGHTS,
  CASE_TALLY_MS,
  CASE_VOTE_MS,
  CONNECT_MS,
  DEFAULT_CLUE_SPOTS,
  DROP_MS,
  EDGE_LABEL_COUNT,
  FINALE_MS,
  GRACE_MS,
  GRAND_PICK_MS,
  GRAND_PTS_PER_VOTE,
  GRAND_VOTE_MS,
  MARK_MS,
  MAX_DATA_URL_CHARS,
  MAX_EDGES,
  MAX_HAND_CARDS,
  MAX_LABEL_CHARS,
  MAX_MARK_STROKES,
  MAX_STORY_CHARS,
  MAX_TOP_CASES,
  MARKER_COLOR,
  SUSPECT_NODE,
  WRITE_MS,
  type BoardEdge,
  isConnectedToSuspect,
  mod,
  normalizeEdge,
  boardShowMs,
  grandShowMs,
  reachableClueIndices,
} from './rules';

export type EvidenceRef = { kind: 'upload'; assetId: string } | { kind: 'house'; cardId: string };

export interface CardEntry {
  photo: EvidenceRef;
  label: string;
  kind: CardKind;
}

export interface PlacedClue {
  idx: number;
  x: number;
  y: number;
  s: number;
  r: number;
}

export type Phase =
  | 'drop-person'
  | 'drop-item'
  | 'connect'
  | 'write'
  | 'mark'
  | 'case-vote'
  | 'grand-pick'
  | 'grand-write'
  | 'grand-vote'
  | 'finale'
  | 'done';

export type SubPhase = 'show' | 'vote' | 'tally';

export interface CbSettings {
  dropSeconds: number;
  connectSeconds: number;
  markSeconds: number;
  writeSeconds: number;
}

const settingsFields: SettingField[] = [
  { key: 'dropSeconds', label: 'Photo and name time', hint: 'Time to snap and name each suspect and clue', min: 20, max: 120, step: 5, unit: 's' },
  { key: 'connectSeconds', label: 'Board build time', hint: 'Time to pin the clues and tie the strings', min: 20, max: 120, step: 5, unit: 's' },
  { key: 'writeSeconds', label: 'Writing time', hint: 'Time to write each conspiracy and the Grand Conspiracy', min: 15, max: 90, step: 5, unit: 's' },
  { key: 'markSeconds', label: 'Marker time', hint: 'Time to circle the proof in red', min: 15, max: 120, step: 5, unit: 's' },
];

const Id = z.string().min(1).max(64);
const ClueStep = z.enum(['person', 'item']);
const LabelText = z.string().trim().max(MAX_LABEL_CHARS);
const StoryText = z.string().trim().min(1).max(MAX_STORY_CHARS);
const DataUrl = z
  .string()
  .max(MAX_DATA_URL_CHARS)
  .refine((s) => /^data:image\/(webp|jpeg);base64,[A-Za-z0-9+/]+=*$/.test(s) && s.length > 32, 'invalid image dataUrl');

const PlacedClueSchema = z
  .object({
    idx: z.number().int().min(0).max(MAX_HAND_CARDS - 1),
    x: z.number().int().min(0).max(BOARD_UNITS),
    y: z.number().int().min(0).max(BOARD_UNITS),
    s: z.number().min(0.4).max(2.2),
    r: z.number().int().min(-180).max(180),
  })
  .strict();

const PlacedListSchema = z.array(PlacedClueSchema).min(1).max(MAX_HAND_CARDS);
const NodeIdxSchema = z.number().int().min(SUSPECT_NODE).max(MAX_HAND_CARDS - 1);
const EdgeSchema = z.tuple([NodeIdxSchema, NodeIdxSchema, z.number().int().min(0).max(EDGE_LABEL_COUNT - 1)]);
const EdgesSchema = z.array(EdgeSchema).min(1).max(MAX_EDGES);
/** A draft may hold no strings yet: it is repaired (suspect bridges) when the phase ends. */
const EdgesDraftSchema = z.array(EdgeSchema).max(MAX_EDGES);

function validateEdges(placed: PlacedClue[], edges: BoardEdge[]): string | null {
  const valid = new Set<number>([SUSPECT_NODE, ...placed.map((p) => p.idx)]);
  const seen = new Set<string>();
  for (const [a, b] of edges) {
    if (a === b) return 'self-loop edge';
    if (!valid.has(a) || !valid.has(b)) return 'edge endpoint not placed';
    const [na, nb] = normalizeEdge(a, b);
    const key = `${na}:${nb}`;
    if (seen.has(key)) return 'duplicate edge';
    seen.add(key);
  }
  return null;
}

export const actionSchema = z
  .discriminatedUnion('type', [
    z.object({ type: z.literal('upload'), round: z.literal(0), step: ClueStep, dataUrl: DataUrl }).strict(),
    z.object({ type: z.literal('house'), round: z.literal(0), step: ClueStep }).strict(),
    z.object({ type: z.literal('lockClue'), round: z.literal(0), step: ClueStep, label: LabelText.optional() }).strict(),
    z.object({ type: z.literal('connectBoard'), round: z.literal(1), placed: PlacedListSchema, edges: EdgesSchema }).strict(),
    z.object({ type: z.literal('writeStory'), round: z.literal(1), text: StoryText }).strict(),
    z.object({ type: z.literal('markDraw'), round: z.literal(1), strokes: StrokesSchema }).strict(),
    z.object({ type: z.literal('caseVote'), round: z.literal(1), ranking: z.array(Id).min(1).max(MAX_TOP_CASES) }).strict(),
    z.object({ type: z.literal('grandPick'), round: z.literal(2), choice: Id }).strict(),
    z.object({ type: z.literal('grandWrite'), round: z.literal(2), text: StoryText }).strict(),
    z.object({ type: z.literal('grandVote'), round: z.literal(2), choice: Id }).strict(),
    z
      .object({
        type: z.literal('draft'),
        round: z.union([z.literal(0), z.literal(1), z.literal(2)]),
        phase: z.enum(['drop-person', 'drop-item', 'connect', 'write', 'mark', 'grand-write']),
        placed: PlacedListSchema.optional(),
        edges: EdgesDraftSchema.optional(),
        strokes: StrokesSchema.optional(),
        text: z.string().max(MAX_STORY_CHARS).optional(),
      })
      .strict(),
  ])
  .superRefine((d, ctx) => {
    if (d.type === 'connectBoard') {
      const idxs = d.placed.map((p) => p.idx);
      if (new Set(idxs).size !== d.placed.length) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'duplicate hand index' });
        return;
      }
      const edgeErr = validateEdges(d.placed, d.edges);
      if (edgeErr) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: edgeErr });
        return;
      }
      if (!isConnectedToSuspect(idxs, d.edges)) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'all placed clues must connect back to suspect' });
      }
      return;
    }
    if (d.type === 'markDraw') {
      if (d.strokes.length > MAX_MARK_STROKES) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'too many strokes' });
      }
      return;
    }
    if (d.type !== 'draft') return;
    if (d.phase === 'connect') {
      if (d.round !== 1 || !d.placed || d.strokes !== undefined || d.text !== undefined) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'invalid connect draft' });
        return;
      }
      const idxs = d.placed.map((p) => p.idx);
      if (new Set(idxs).size !== d.placed.length) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'duplicate hand index' });
        return;
      }
      if (d.edges) {
        const edgeErr = validateEdges(d.placed, d.edges);
        if (edgeErr) ctx.addIssue({ code: z.ZodIssueCode.custom, message: edgeErr });
      }
      return;
    }
    if (d.phase === 'mark') {
      if (d.round !== 1 || !d.strokes || d.strokes.length > MAX_MARK_STROKES || d.text !== undefined || d.placed !== undefined) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'invalid mark draft' });
      }
      return;
    }
    const isDrop = d.phase === 'drop-person' || d.phase === 'drop-item';
    const expectedRound = isDrop ? 0 : d.phase === 'write' ? 1 : 2;
    if (d.round !== expectedRound || d.strokes !== undefined || d.placed !== undefined || d.edges !== undefined || typeof d.text !== 'string') {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'invalid text draft' });
      return;
    }
    const trimmed = d.text.trim();
    if (trimmed.length === 0 || d.text.length > (isDrop ? MAX_LABEL_CHARS : MAX_STORY_CHARS)) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'draft length out of bounds' });
    }
  });
export type CbAction = z.infer<typeof actionSchema>;

export interface CaseBoard {
  id: string;
  lead: CardEntry;
  hand: CardEntry[];
  placed: PlacedClue[];
  edges: BoardEdge[];
  placedAuto: boolean;
  builder: string;
  annotator: string;
  markAsset: string | null;
  story: string;
  storyAuto: boolean;
  rankScore: number;
  firstVotes: number;
  voteCount: number;
}

/** A person on one of the Top 3 boards, the pool the Mastermind is picked from. */
export interface CastMember {
  id: string;
  photo: EvidenceRef;
  label: string;
}

export interface GrandTheory {
  id: string;
  photo: EvidenceRef;
  label: string;
  text: string;
  auto: boolean;
}

export interface PointLine {
  pts: number;
  why: string;
}

export interface DraftEntry {
  round: 0 | 1 | 2;
  phase: 'drop-person' | 'drop-item' | 'connect' | 'write' | 'mark' | 'grand-write';
  placed?: PlacedClue[];
  edges?: BoardEdge[];
  strokes?: Stroke[];
  text?: string;
}

export interface CbState {
  dropMs: number;
  connectMs: number;
  markMs: number;
  writeMs: number;
  playerIds: string[];
  gone: string[];
  phase: Phase;
  round: number;
  sub: SubPhase | null;
  deadline: number | null;
  revealAt: number | null;
  slots: Record<string, EvidenceRef | null>;
  labels: Record<string, string>;
  locked: string[];
  people: Record<string, CardEntry>;
  items: Record<string, CardEntry>;
  cases: CaseBoard[];
  caseOrder: string[];
  markInbox: Record<string, string | null>;
  writeInbox: Record<string, string>;
  caseVotes: Record<string, string[]>;
  topCaseIds: string[];
  topCases: CaseBoard[];
  picks: Record<string, string>;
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
  lead: CardEntry;
  hand: CardEntry[];
  placed: PlacedClue[];
  edges: BoardEdge[];
  markAsset: string | null;
  story: string;
  builder: string | null;
  annotator: string | null;
  rankScore: number | null;
  firstVotes: number | null;
  voters: string[] | null;
  topRank: number | null;
}

export interface GrandTheoryView {
  id: string;
  num: number;
  photo: EvidenceRef;
  label: string;
  text: string;
  by: string | null;
  votes: number | null;
  voters: string[] | null;
}

export interface CbView {
  phase: Phase;
  round: number;
  sub: SubPhase | null;
  deadline: number | null;
  revealAt: number | null;
  dropMs: number;
  connectMs: number;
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
  /** The people to pick the Mastermind from (grand-pick only). */
  cast: CastMember[];
  grand: {
    showMs: number;
    theories: GrandTheoryView[] | null;
    canonId: string | null;
  } | null;
  you: {
    clue: EvidenceRef | null;
    suggestedLabel: string;
    locked: boolean;
    submitted: boolean;
    connectTask: { lead: CardEntry; hand: CardEntry[] } | null;
    writeTask: { lead: CardEntry; hand: CardEntry[]; placed: PlacedClue[]; edges: BoardEdge[] } | null;
    markTask: { lead: CardEntry; hand: CardEntry[]; placed: PlacedClue[]; edges: BoardEdge[]; story: string } | null;
    /** Your Mastermind, once picked (grand-pick, grand-write). */
    pick: CastMember | null;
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

/** Arms a timed phase: the timer runs GRACE_MS past the deadline the players see, so a last tap still lands. */
function armTimed(s: CbState, ctx: GameCtx, ms: number): void {
  arm(s, ctx, present(s).length === 0 ? 500 : ms + GRACE_MS, ms);
}

function quoteShort(text: string, max = 28): string {
  return text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text;
}

const refKey = (r: EvidenceRef): string => (r.kind === 'upload' ? `u:${r.assetId}` : `h:${r.cardId}`);

/**
 * The cast: every unique person on the given boards (the Lead Suspects and the placed person clues),
 * deduplicated by photo and carrying the label they were given. Order is stable, ids are `m0`, `m1`...
 */
export function castOf(boards: ReadonlyArray<{ lead: CardEntry; hand: CardEntry[]; placed: PlacedClue[] }>): CastMember[] {
  const seen = new Map<string, CastMember>();
  const add = (card: CardEntry | undefined) => {
    if (!card || card.kind !== 'person') return;
    const key = refKey(card.photo);
    if (!seen.has(key)) seen.set(key, { id: `m${seen.size}`, photo: card.photo, label: card.label });
  };
  for (const b of boards) {
    add(b.lead);
    for (const p of b.placed) add(b.hand[p.idx]);
  }
  return [...seen.values()];
}

function usedHouseCardIds(s: CbState): Set<string> {
  const used = new Set<string>();
  const addRef = (r: EvidenceRef | null | undefined) => {
    if (r?.kind === 'house') used.add(r.cardId);
  };
  for (const r of Object.values(s.slots)) addRef(r);
  for (const p of Object.values(s.people)) addRef(p.photo);
  for (const it of Object.values(s.items)) addRef(it.photo);
  for (const c of s.cases) {
    addRef(c.lead.photo);
    for (const h of c.hand) addRef(h.photo);
  }
  return used;
}

function pickHouseCard(s: CbState, ctx: GameCtx, kind: CardKind, excludeCardId?: string): EvidenceRef {
  const bank = kind === 'person' ? PERSON_CARDS : ITEM_CARDS;
  const used = usedHouseCardIds(s);
  const fresh = bank.filter((c) => !used.has(c.id) && c.id !== excludeCardId);
  const pool = fresh.length ? fresh : bank.filter((c) => c.id !== excludeCardId);
  const card = ctx.rng.pick(pool.length ? pool : bank);
  return { kind: 'house', cardId: card.id };
}

function defaultLabelFor(ref: EvidenceRef, kind: CardKind): string {
  if (ref.kind === 'house') return HOUSE_CARD_MAP[ref.cardId]?.label ?? (kind === 'person' ? 'Mystery Suspect' : 'Mystery Clue');
  return kind === 'person' ? 'Mystery Suspect' : 'Strange Clue';
}

function caseBannedIds(s: CbState, playerId: string): string[] {
  return s.caseOrder.filter((cid) => {
    const c = s.cases.find((x) => x.id === cid);
    return c ? c.builder === playerId || c.annotator === playerId : false;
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
    lead: c.lead,
    hand: c.hand,
    placed: c.placed,
    edges: c.edges,
    markAsset: c.markAsset,
    story: c.story,
    builder: showMeta ? c.builder : null,
    annotator: showMeta ? c.annotator : null,
    rankScore: showMeta ? c.rankScore : null,
    firstVotes: showMeta ? c.firstVotes : null,
    voters: showMeta ? voters : null,
    topRank,
  };
}

function expectedStep(phase: Phase): 'person' | 'item' | null {
  if (phase === 'drop-person') return 'person';
  if (phase === 'drop-item') return 'item';
  return null;
}

const randomLabel = (rng: GameCtx['rng']): number => rng.int(0, EDGE_LABEL_COUNT - 1);

/** Bots lean on the 140+ character lines so the simulator sees how long stories fit. */
function botLine(rng: GameCtx['rng'], lines: readonly string[]): string {
  const long = lines.filter((l) => l.length >= 140);
  return rng.pick(long.length > 0 && rng.chance(0.7) ? long : lines);
}

// ---------- Phase transitions ----------

function startDropPerson(s: CbState, ctx: GameCtx): void {
  s.phase = 'drop-person';
  s.round = 0;
  s.sub = null;
  s.slots = Object.fromEntries(s.playerIds.map((id) => [id, null]));
  s.labels = {};
  s.locked = [];
  s.drafts = {};
  armTimed(s, ctx, s.dropMs);
}

/** A typed but unlocked name is kept: it becomes the card's label unless the player locked one in. */
function applyDropDrafts(s: CbState, phase: 'drop-person' | 'drop-item'): void {
  for (const [id, d] of Object.entries(s.drafts)) {
    if (d.round === 0 && d.phase === phase && d.text && !(id in s.labels)) s.labels[id] = d.text.trim().slice(0, MAX_LABEL_CHARS);
  }
  s.drafts = {};
}

function endDropPersonStartItem(s: CbState, ctx: GameCtx): void {
  applyDropDrafts(s, 'drop-person');
  for (const id of s.playerIds) {
    const ref = s.slots[id] ?? pickHouseCard(s, ctx, 'person');
    const clean = (s.labels[id] ?? '').trim().slice(0, MAX_LABEL_CHARS);
    s.people[id] = {
      photo: ref,
      label: clean || defaultLabelFor(ref, 'person'),
      kind: 'person',
    };
  }
  s.phase = 'drop-item';
  s.round = 0;
  s.sub = null;
  s.slots = Object.fromEntries(s.playerIds.map((id) => [id, null]));
  s.labels = {};
  s.locked = [];
  armTimed(s, ctx, s.dropMs);
}

function endDropItemStartConnect(s: CbState, ctx: GameCtx): void {
  applyDropDrafts(s, 'drop-item');
  for (const id of s.playerIds) {
    const ref = s.slots[id] ?? pickHouseCard(s, ctx, 'item');
    const clean = (s.labels[id] ?? '').trim().slice(0, MAX_LABEL_CHARS);
    s.items[id] = {
      photo: ref,
      label: clean || defaultLabelFor(ref, 'item'),
      kind: 'item',
    };
  }
  s.slots = {};
  s.labels = {};
  s.locked = [];

  const n = s.playerIds.length;
  const shuffledIds = ctx.rng.shuffle([...s.playerIds]);
  // Cyclic shift of shuffledIds guarantees every player receives someone else's Person as Lead Suspect.
  const leadShift = n > 1 ? ctx.rng.int(1, n - 1) : 0;
  const itemPool = ctx.rng.shuffle(s.playerIds.map((id) => s.items[id]));

  s.cases = s.playerIds.map((builder, i) => {
    const bPos = shuffledIds.indexOf(builder);
    const leadOwner = shuffledIds[mod(bPos + leadShift, n)];
    const lead = s.people[leadOwner];

    // 1 other Person at random (excluding leadOwner; may include builder's own Person)
    const otherPeopleOwners = s.playerIds.filter((id) => id !== leadOwner);
    const extraPersonOwner = ctx.rng.pick(otherPeopleOwners.length ? otherPeopleOwners : s.playerIds);
    const extraPerson = s.people[extraPersonOwner];

    // Neighbours in the shuffled pool: every item is used twice and no two boards share the same pair (n >= 3).
    const itemA = itemPool[i];
    const itemB = itemPool[mod(i + 1, itemPool.length)];

    return {
      id: `c${i}`,
      lead,
      hand: [extraPerson, itemA, itemB],
      placed: [],
      edges: [],
      placedAuto: false,
      builder,
      annotator: s.playerIds[mod(i + 1, n)],
      markAsset: null,
      story: '',
      storyAuto: false,
      rankScore: 0,
      firstVotes: 0,
      voteCount: 0,
    };
  });

  s.people = {};
  s.items = {};
  s.drafts = {};
  s.earned = {};
  s.phase = 'connect';
  s.round = 1;
  s.sub = null;
  s.revealAt = null;
  armTimed(s, ctx, s.connectMs);
}

/** Dedupes the strings, drops broken ones and bridges every unreachable clue to the suspect (random label). */
function ensureSuspectPaths(placed: PlacedClue[], rawEdges: BoardEdge[], rng: GameCtx['rng']): BoardEdge[] {
  const placedIdxs = placed.map((p) => p.idx);
  const valid = new Set<number>([SUSPECT_NODE, ...placedIdxs]);
  const out: BoardEdge[] = [];
  const seen = new Set<string>();
  for (const [a, b, label] of rawEdges) {
    if (a === b || !valid.has(a) || !valid.has(b)) continue;
    const norm = normalizeEdge(a, b, label);
    const key = `${norm[0]}:${norm[1]}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(norm);
  }
  const reached = reachableClueIndices(placedIdxs, out);
  for (const idx of placedIdxs) {
    if (!reached.has(idx)) out.push(normalizeEdge(SUSPECT_NODE, idx, randomLabel(rng)));
  }
  return out;
}

function applyConnectDrafts(s: CbState, ctx: GameCtx): void {
  for (const [id, d] of Object.entries(s.drafts)) {
    if (d.round === 1 && d.phase === 'connect' && d.placed && d.placed.length > 0) {
      const c = s.cases.find((x) => x.builder === id);
      if (c && c.placed.length === 0) {
        c.placed = d.placed;
        c.edges = ensureSuspectPaths(d.placed, d.edges ?? [], ctx.rng);
        c.placedAuto = false;
      }
    }
  }
  s.drafts = {};
}

function endConnectStartWrite(s: CbState, ctx: GameCtx): void {
  applyConnectDrafts(s, ctx);
  for (const c of s.cases) {
    if (c.placed.length === 0) {
      c.placed = [
        { idx: 0, ...DEFAULT_CLUE_SPOTS[0] },
        { idx: 1, ...DEFAULT_CLUE_SPOTS[1] },
      ];
      c.edges = [
        [SUSPECT_NODE, 0, randomLabel(ctx.rng)],
        [0, 1, randomLabel(ctx.rng)],
      ];
      c.placedAuto = true;
    }
  }
  s.markInbox = {};
  s.writeInbox = {};
  s.drafts = {};
  s.phase = 'write';
  s.round = 1;
  s.sub = null;
  armTimed(s, ctx, s.writeMs);
}

function applyWriteDrafts(s: CbState): void {
  for (const [id, d] of Object.entries(s.drafts)) {
    if (d.round === 1 && d.phase === 'write' && d.text && !(id in s.writeInbox)) {
      const clean = d.text.trim().slice(0, MAX_STORY_CHARS);
      if (clean) s.writeInbox[id] = clean;
    }
  }
  s.drafts = {};
}

/** The story is fixed here (drafts first, then the fallback lines) so the same player can circle its proof. */
function endWriteStartMark(s: CbState, ctx: GameCtx): void {
  applyWriteDrafts(s);
  const fallbacks = ctx.rng.shuffle(BOT_LEAK_HEADLINES);
  let fbIdx = 0;
  for (const c of s.cases) {
    const text = s.writeInbox[c.annotator];
    if (text) {
      c.story = text;
      c.storyAuto = false;
    } else {
      c.story = fallbacks[fbIdx++ % fallbacks.length];
      c.storyAuto = true;
    }
  }
  s.writeInbox = {};
  s.markInbox = {};
  s.drafts = {};
  s.phase = 'mark';
  s.round = 1;
  s.sub = null;
  armTimed(s, ctx, s.markMs);
}

function applyMarkDrafts(s: CbState, ctx: GameCtx): void {
  for (const [id, d] of Object.entries(s.drafts)) {
    if (d.round === 1 && d.phase === 'mark' && d.strokes && d.strokes.length > 0 && !(id in s.markInbox)) {
      s.markInbox[id] = ctx.putAsset(makeDrawing(d.strokes, 1));
    }
  }
  s.drafts = {};
}

function startCaseVote(s: CbState, ctx: GameCtx): void {
  applyMarkDrafts(s, ctx);
  for (const c of s.cases) c.markAsset = s.markInbox[c.annotator] ?? null;
  s.markInbox = {};
  s.caseOrder = ctx.rng.shuffle(s.cases.map((c) => c.id));
  s.caseVotes = {};
  s.topCaseIds = [];
  s.earned = {};
  s.phase = 'case-vote';
  s.round = 1;
  s.sub = 'show';
  const lead = 400;
  s.revealAt = ctx.now() + lead;
  const totalShow = lead + s.caseOrder.length * boardShowMs(s.caseOrder.length);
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
    const title = quoteShort(c.story, 24);
    const label = `${c.voteCount} ${c.voteCount === 1 ? 'vote' : 'votes'} on "${title}"`;
    if (!c.placedAuto) addLine(c.builder, pts, `${label} (your board)`);
    if (!c.storyAuto) addLine(c.annotator, pts, `${label} (your story)`);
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

function startGrandPick(s: CbState, ctx: GameCtx): void {
  // Carry ONLY the Top 3 conspiracies forward; drop all remaining Round 1 boards/photos to free memory.
  s.topCases = s.topCaseIds
    .map((cid) => s.cases.find((c) => c.id === cid))
    .filter((c): c is CaseBoard => Boolean(c));
  s.cases = [];
  s.caseOrder = [];
  s.caseVotes = {};
  s.topCaseIds = [];

  s.picks = {};
  s.grandInbox = {};
  s.grandTheories = [];
  s.grandVotes = {};
  s.grandCounts = {};
  s.canonTheoryId = null;
  s.drafts = {};
  s.earned = {};
  s.phase = 'grand-pick';
  s.round = 2;
  s.sub = null;
  s.revealAt = null;
  arm(s, ctx, present(s).length === 0 ? 500 : GRAND_PICK_MS, GRAND_PICK_MS);
}

function startGrandWrite(s: CbState, ctx: GameCtx): void {
  // Whoever has not confirmed gets a random member of the cast.
  const cast = castOf(s.topCases);
  for (const id of s.playerIds) {
    if (!s.picks[id] && cast.length > 0) s.picks[id] = ctx.rng.pick(cast).id;
  }
  s.grandInbox = {};
  s.drafts = {};
  s.earned = {};
  s.phase = 'grand-write';
  s.round = 2;
  s.sub = null;
  armTimed(s, ctx, s.writeMs);
}

function applyGrandDrafts(s: CbState): void {
  for (const [id, d] of Object.entries(s.drafts)) {
    if (d.round === 2 && d.phase === 'grand-write' && d.text && !(id in s.grandInbox)) {
      const clean = d.text.trim().slice(0, MAX_STORY_CHARS);
      if (clean) s.grandInbox[id] = clean;
    }
  }
  s.drafts = {};
}

function startGrandVote(s: CbState, ctx: GameCtx): void {
  applyGrandDrafts(s);
  const fallbacks = ctx.rng.shuffle(BOT_GRAND_STORIES);
  const cast = castOf(s.topCases);
  let fbIdx = 0;
  const raw: GrandTheory[] = s.playerIds.map((id) => {
    const member = cast.find((m) => m.id === s.picks[id]) ?? cast[0];
    const text = s.grandInbox[id];
    const base = { id, photo: member.photo, label: member.label };
    if (text) return { ...base, text, auto: false };
    return { ...base, text: fallbacks[fbIdx++ % fallbacks.length], auto: true };
  });
  s.picks = {};
  s.grandInbox = {};
  s.grandTheories = ctx.rng.shuffle(raw);
  s.grandVotes = {};
  s.grandCounts = Object.fromEntries(s.grandTheories.map((t) => [t.id, 0]));
  s.phase = 'grand-vote';
  s.round = 2;
  s.sub = 'show';
  const lead = 400;
  s.revealAt = ctx.now() + lead;
  const totalShow = lead + s.grandTheories.length * grandShowMs(s.grandTheories.length);
  arm(s, ctx, present(s).length === 0 ? 500 : totalShow, null);
}

function startGrandVoteInput(s: CbState, ctx: GameCtx): void {
  s.sub = 'vote';
  s.revealAt = null;
  s.grandVotes = {};
  if (grandVotersLeft(s).length === 0) {
    arm(s, ctx, 500, 500);
    return;
  }
  arm(s, ctx, GRAND_VOTE_MS, GRAND_VOTE_MS);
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
          why: `${votes} ${votes === 1 ? 'vote' : 'votes'} on your Grand Conspiracy`,
        },
      ];
    }
  }
  const sorted = [...s.grandTheories].sort(
    (a, b) => (s.grandCounts[b.id] ?? 0) - (s.grandCounts[a.id] ?? 0) || Number(a.auto) - Number(b.auto),
  );
  const winner = sorted[0] ?? null;
  s.canonTheoryId = winner?.id ?? null;
  s.summary = winner ? `Grand Conspiracy: "${quoteShort(winner.text, 56)}"` : 'Case closed with no Grand Conspiracy!';
  s.phase = 'finale';
  s.sub = null;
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
    tagline: 'Snap your friends as suspects, pin the clues, and expose the Mastermind.',
    minPlayers: 4,
    maxPlayers: 12,
    screen: 'optional',
    estMinutes: 9,
  },
  defaultSettings: {
    dropSeconds: DROP_MS / 1000,
    connectSeconds: CONNECT_MS / 1000,
    markSeconds: MARK_MS / 1000,
    writeSeconds: WRITE_MS / 1000,
  },
  settingsFields,
  actionSchema,

  setup(ctx, players, settings) {
    const ids = players.map((p) => p.id);
    const s: CbState = {
      dropMs: Math.round(settings.dropSeconds * 1000),
      connectMs: Math.round(settings.connectSeconds * 1000),
      markMs: Math.round(settings.markSeconds * 1000),
      writeMs: Math.round(settings.writeSeconds * 1000),
      playerIds: ids,
      gone: [],
      phase: 'drop-person',
      round: 0,
      sub: null,
      deadline: null,
      revealAt: null,
      slots: {},
      labels: {},
      locked: [],
      people: {},
      items: {},
      cases: [],
      caseOrder: [],
      markInbox: {},
      writeInbox: {},
      caseVotes: {},
      topCaseIds: [],
      topCases: [],
      picks: {},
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
    startDropPerson(s, ctx);
    return s;
  },

  onAction(s, ctx, playerId, a) {
    if (!s.playerIds.includes(playerId) || s.gone.includes(playerId)) return;

    if (a.type === 'draft') {
      if (a.round !== s.round || a.phase !== s.phase) return;
      if ((s.phase === 'drop-person' || s.phase === 'drop-item') && a.text) {
        if (!s.locked.includes(playerId)) s.drafts[playerId] = { round: 0, phase: s.phase, text: a.text };
      } else if (s.phase === 'connect' && a.placed) {
        const c = s.cases.find((x) => x.builder === playerId);
        if (c && c.placed.length === 0) {
          s.drafts[playerId] = { round: 1, phase: 'connect', placed: a.placed, edges: a.edges };
        }
      } else if (s.phase === 'write' && !(playerId in s.writeInbox) && a.text) {
        s.drafts[playerId] = { round: 1, phase: 'write', text: a.text };
      } else if (s.phase === 'mark' && !(playerId in s.markInbox) && a.strokes) {
        s.drafts[playerId] = { round: 1, phase: 'mark', strokes: a.strokes };
      } else if (s.phase === 'grand-write' && !(playerId in s.grandInbox) && a.text) {
        s.drafts[playerId] = { round: 2, phase: 'grand-write', text: a.text };
      }
      return;
    }

    switch (a.type) {
      case 'upload': {
        const step = expectedStep(s.phase);
        if (!step || a.step !== step || a.round !== s.round || s.locked.includes(playerId)) return;
        s.slots[playerId] = { kind: 'upload', assetId: ctx.putAsset(a.dataUrl) };
        return;
      }
      case 'house': {
        const step = expectedStep(s.phase);
        if (!step || a.step !== step || a.round !== s.round || s.locked.includes(playerId)) return;
        const cur = s.slots[playerId];
        s.slots[playerId] = pickHouseCard(s, ctx, step, cur?.kind === 'house' ? cur.cardId : undefined);
        return;
      }
      case 'lockClue': {
        const step = expectedStep(s.phase);
        if (!step || a.step !== step || a.round !== s.round || s.locked.includes(playerId)) return;
        if (!s.slots[playerId]) return;
        if (a.label !== undefined) s.labels[playerId] = a.label;
        s.locked.push(playerId);
        const active = present(s);
        if (active.length > 0 && active.every((id) => s.locked.includes(id))) {
          if (s.phase === 'drop-person') endDropPersonStartItem(s, ctx);
          else endDropItemStartConnect(s, ctx);
        }
        return;
      }
      case 'connectBoard': {
        if (s.phase !== 'connect' || a.round !== 1) return;
        const c = s.cases.find((x) => x.builder === playerId);
        if (!c || c.placed.length > 0) return;
        c.placed = a.placed;
        c.edges = a.edges.map(([x, y, label]) => normalizeEdge(x, y, label));
        c.placedAuto = false;
        delete s.drafts[playerId];
        const active = present(s);
        if (active.length > 0 && active.every((id) => (s.cases.find((x) => x.builder === id)?.placed.length ?? 0) > 0)) {
          endConnectStartWrite(s, ctx);
        }
        return;
      }
      case 'writeStory': {
        if (s.phase !== 'write' || a.round !== 1 || playerId in s.writeInbox) return;
        s.writeInbox[playerId] = a.text;
        delete s.drafts[playerId];
        const active = present(s);
        if (active.length > 0 && active.every((id) => id in s.writeInbox)) {
          endWriteStartMark(s, ctx);
        }
        return;
      }
      case 'markDraw': {
        if (s.phase !== 'mark' || a.round !== 1 || playerId in s.markInbox) return;
        s.markInbox[playerId] = a.strokes.length ? ctx.putAsset(makeDrawing(a.strokes, 1)) : null;
        delete s.drafts[playerId];
        const active = present(s);
        if (active.length > 0 && active.every((id) => id in s.markInbox)) {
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
      case 'grandPick': {
        if (s.phase !== 'grand-pick' || a.round !== 2 || playerId in s.picks) return;
        if (!castOf(s.topCases).some((m) => m.id === a.choice)) return;
        s.picks[playerId] = a.choice;
        const active = present(s);
        if (active.length > 0 && active.every((id) => id in s.picks)) startGrandWrite(s, ctx);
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
        if (s.phase !== 'grand-vote' || s.sub !== 'vote' || a.round !== 2 || playerId in s.grandVotes) return;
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
    if (s.phase === 'drop-person') {
      endDropPersonStartItem(s, ctx);
    } else if (s.phase === 'drop-item') {
      endDropItemStartConnect(s, ctx);
    } else if (s.phase === 'connect') {
      endConnectStartWrite(s, ctx);
    } else if (s.phase === 'write') {
      endWriteStartMark(s, ctx);
    } else if (s.phase === 'mark') {
      startCaseVote(s, ctx);
    } else if (s.phase === 'case-vote') {
      if (s.sub === 'show') startCaseVoteInput(s, ctx);
      else if (s.sub === 'vote') resolveCaseVote(s, ctx);
      else startGrandPick(s, ctx);
    } else if (s.phase === 'grand-pick') {
      startGrandWrite(s, ctx);
    } else if (s.phase === 'grand-write') {
      startGrandVote(s, ctx);
    } else if (s.phase === 'grand-vote') {
      if (s.sub === 'show') startGrandVoteInput(s, ctx);
      else resolveGrandVote(s, ctx);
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
    if (s.phase === 'drop-person' && active.every((id) => s.locked.includes(id))) {
      endDropPersonStartItem(s, ctx);
    } else if (s.phase === 'drop-item' && active.every((id) => s.locked.includes(id))) {
      endDropItemStartConnect(s, ctx);
    } else if (s.phase === 'connect' && active.every((id) => (s.cases.find((x) => x.builder === id)?.placed.length ?? 0) > 0)) {
      endConnectStartWrite(s, ctx);
    } else if (s.phase === 'write' && active.every((id) => id in s.writeInbox)) {
      endWriteStartMark(s, ctx);
    } else if (s.phase === 'mark' && active.every((id) => id in s.markInbox)) {
      startCaseVote(s, ctx);
    } else if (s.phase === 'case-vote' && s.sub === 'vote' && caseVotersLeft(s).length === 0) {
      resolveCaseVote(s, ctx);
    } else if (s.phase === 'grand-pick' && active.every((id) => id in s.picks)) {
      startGrandWrite(s, ctx);
    } else if (s.phase === 'grand-write' && active.every((id) => id in s.grandInbox)) {
      startGrandVote(s, ctx);
    } else if (s.phase === 'grand-vote' && s.sub === 'vote' && grandVotersLeft(s).length === 0) {
      resolveGrandVote(s, ctx);
    }
  },

  onPlayerReturn(s, _ctx, playerId) {
    s.gone = s.gone.filter((id) => id !== playerId);
  },

  view(s, viewer): CbView {
    const me = viewer.kind === 'player' && s.playerIds.includes(viewer.id) ? viewer.id : null;

    let done: string[] = [];
    if (s.phase === 'drop-person' || s.phase === 'drop-item') done = [...s.locked];
    else if (s.phase === 'connect') done = s.cases.filter((c) => c.placed.length > 0).map((c) => c.builder);
    else if (s.phase === 'write') done = Object.keys(s.writeInbox);
    else if (s.phase === 'mark') done = Object.keys(s.markInbox);
    else if (s.phase === 'case-vote' && s.sub === 'vote') done = Object.keys(s.caseVotes);
    else if (s.phase === 'grand-pick') done = Object.keys(s.picks);
    else if (s.phase === 'grand-write') done = Object.keys(s.grandInbox);
    else if (s.phase === 'grand-vote' && s.sub === 'vote') done = Object.keys(s.grandVotes);

    let caseVote: CbView['caseVote'] = null;
    if (s.phase === 'case-vote') {
      const showTally = s.sub === 'tally';
      const rankMap = new Map(s.topCaseIds.map((cid, idx) => [cid, idx + 1]));
      const orderedIds = showTally ? [...s.topCaseIds, ...s.caseOrder.filter((cid) => !rankMap.has(cid))] : s.caseOrder;
      caseVote = {
        showMs: boardShowMs(s.caseOrder.length),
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

    const topCases: CaseBoardView[] =
      s.phase === 'grand-pick' ||
      s.phase === 'grand-write' ||
      s.phase === 'grand-vote' ||
      s.phase === 'finale' ||
      s.phase === 'done'
        ? s.topCases.map((c, idx) => caseBoardToView(c, true, idx + 1, null))
        : [];

    const cast = s.phase === 'grand-pick' || s.phase === 'grand-write' ? castOf(s.topCases) : [];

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
        showMs: grandShowMs(s.grandTheories.length),
        canonId: canonIdx >= 0 ? `g${canonIdx}` : null,
        theories: s.grandTheories.map((t, idx) => ({
          id: `g${idx}`,
          num: idx + 1,
          photo: t.photo,
          label: t.label,
          text: t.text,
          by: showAuthors ? t.id : null,
          votes: showAuthors ? (s.grandCounts[t.id] ?? 0) : null,
          voters: showAuthors ? Object.entries(s.grandVotes).filter(([, c]) => c === t.id).map(([pid]) => pid) : null,
        })),
      };
    }

    let you: CbView['you'] = null;
    if (me) {
      const myBuild = s.phase === 'connect' ? s.cases.find((c) => c.builder === me) ?? null : null;
      const myWrite = s.phase === 'write' ? s.cases.find((c) => c.annotator === me) ?? null : null;
      const myMark = s.phase === 'mark' ? s.cases.find((c) => c.annotator === me) ?? null : null;

      let submitted = false;
      if (s.phase === 'drop-person' || s.phase === 'drop-item') submitted = s.locked.includes(me);
      else if (s.phase === 'connect') submitted = (myBuild?.placed.length ?? 0) > 0;
      else if (s.phase === 'write') submitted = me in s.writeInbox;
      else if (s.phase === 'mark') submitted = me in s.markInbox;
      else if (s.phase === 'case-vote' && s.sub === 'vote') submitted = me in s.caseVotes;
      else if (s.phase === 'grand-pick') submitted = me in s.picks;
      else if (s.phase === 'grand-write') submitted = me in s.grandInbox;
      else if (s.phase === 'grand-vote' && s.sub === 'vote') submitted = me in s.grandVotes;

      const clue = s.phase === 'drop-person' || s.phase === 'drop-item' ? (s.slots[me] ?? null) : null;
      const suggestedLabel =
        clue?.kind === 'house' ? (HOUSE_CARD_MAP[clue.cardId]?.label ?? '') : '';

      const grandVoteIdx =
        (s.phase === 'grand-vote' || s.phase === 'finale') && s.grandVotes[me]
          ? s.grandTheories.findIndex((t) => t.id === s.grandVotes[me])
          : -1;

      you = {
        clue,
        suggestedLabel,
        locked: s.phase === 'drop-person' || s.phase === 'drop-item' ? s.locked.includes(me) : false,
        submitted,
        connectTask: myBuild ? { lead: myBuild.lead, hand: myBuild.hand } : null,
        writeTask: myWrite ? { lead: myWrite.lead, hand: myWrite.hand, placed: myWrite.placed, edges: myWrite.edges } : null,
        markTask: myMark ? { lead: myMark.lead, hand: myMark.hand, placed: myMark.placed, edges: myMark.edges, story: myMark.story } : null,
        pick: cast.find((m) => m.id === s.picks[me]) ?? null,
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
      connectMs: s.connectMs,
      markMs: s.markMs,
      writeMs: s.writeMs,
      players: s.playerIds,
      gone: s.gone,
      done,
      scores: s.scores,
      caseVote,
      topCases,
      cast: s.phase === 'grand-pick' ? cast : [],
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

      if (v.phase === 'drop-person' && !v.you.locked) {
        if (!v.you.clue) return { type: 'house', round: 0, step: 'person' };
        return { type: 'lockClue', round: 0, step: 'person', label: v.you.suggestedLabel || 'Mystery Suspect' };
      }

      if (v.phase === 'drop-item' && !v.you.locked) {
        if (!v.you.clue) return { type: 'house', round: 0, step: 'item' };
        return { type: 'lockClue', round: 0, step: 'item', label: v.you.suggestedLabel || 'Mystery Clue' };
      }

      if (v.phase === 'connect' && !v.you.submitted && v.you.connectTask) {
        const count = rng.int(2, Math.min(3, v.you.connectTask.hand.length));
        const chosen = rng.shuffle([0, 1, 2].slice(0, v.you.connectTask.hand.length)).slice(0, count);
        const placed: PlacedClue[] = chosen.map((idx, pos) => ({
          idx,
          x: DEFAULT_CLUE_SPOTS[pos].x + rng.int(-30, 30),
          y: DEFAULT_CLUE_SPOTS[pos].y + rng.int(-30, 30),
          s: DEFAULT_CLUE_SPOTS[pos].s,
          r: DEFAULT_CLUE_SPOTS[pos].r,
        }));
        const edges: BoardEdge[] = [normalizeEdge(SUSPECT_NODE, chosen[0], randomLabel(rng))];
        for (let i = 1; i < chosen.length; i++) {
          const parent = rng.int(0, 1) === 0 ? SUSPECT_NODE : chosen[i - 1];
          edges.push(normalizeEdge(parent, chosen[i], randomLabel(rng)));
        }
        return { type: 'connectBoard', round: 1, placed, edges };
      }

      if (v.phase === 'write' && !v.you.submitted) {
        return { type: 'writeStory', round: 1, text: botLine(rng, BOT_LEAK_HEADLINES) };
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

      if (v.phase === 'case-vote' && v.sub === 'vote' && v.you.caseVote === null && v.you.ranksNeeded > 0 && v.caseVote) {
        const banned = new Set(v.you.bannedCaseIds);
        const opts = v.caseVote.cases.filter((c) => !banned.has(c.id));
        const picked = rng.shuffle(opts).slice(0, v.you.ranksNeeded).map((c) => c.id);
        return picked.length === v.you.ranksNeeded ? { type: 'caseVote', round: 1, ranking: picked } : null;
      }

      if (v.phase === 'grand-pick' && !v.you.submitted && v.cast.length > 0) {
        return { type: 'grandPick', round: 2, choice: rng.pick(v.cast).id };
      }

      if (v.phase === 'grand-write' && !v.you.submitted) {
        return { type: 'grandWrite', round: 2, text: botLine(rng, BOT_GRAND_STORIES) };
      }

      if (v.phase === 'grand-vote' && v.sub === 'vote' && v.you.grandVote === null && v.grand?.theories) {
        const opts = v.grand.theories.filter((t) => t.id !== v.you!.ownTheoryId);
        return opts.length ? { type: 'grandVote', round: 2, choice: rng.pick(opts).id } : null;
      }

      return null;
    },
  },
});
