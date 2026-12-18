// Court of Curses: pure game logic (no DOM, no Cloudflare, no Math.random / Date.now).
import { z } from 'zod';
import { defineGame, type GameCtx } from '../../core/game';
import type { Rng } from '../../core/rng';
import type { SettingField } from '../../shared/types';
import { RELIC_POOL, ROLES, type RelicIcon, type RoleId, type Team } from './relics';

export type Phase =
  | 'role'
  | 'promenade'
  | 'offering'
  | 'audience'
  | 'veto'
  | 'veto-reveal'
  | 'verdict'
  | 'done';
export type WinReason = 'pure-target' | 'cursed-target' | 'prince-vetoed' | 'round-limit';

export const ROLE_MS = 8000;
export const OFFERING_MS = 45_000;
export const VETO_MS = 30_000;
export const VETO_REVEAL_MS = 6000;
export const VERDICT_MS = 8000;

const CODE_ALPHA = 'ABCDEFGHJKMNPQRSTUVWXYZ';

export const actionSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('offerTrade'),
    round: z.number().int().min(1),
    toCode: z.string().trim().min(2).max(3).optional(),
    toId: z.string().min(1).optional(),
  }).strict(),
  z.object({
    type: z.literal('respondTrade'),
    round: z.number().int().min(1),
    offerId: z.number().int().min(1),
    accept: z.boolean(),
  }).strict(),
  z.object({
    type: z.literal('pickTradeRelic'),
    round: z.number().int().min(1),
    tradeId: z.number().int().min(1),
    relicIndex: z.union([z.literal(0), z.literal(1)]),
    /** Only the Blesser, once a round: bless the relic being handed over. Ignored otherwise. */
    bless: z.boolean().optional(),
    /** Only the Defiler, once a round: curse the relic being handed over. Ignored otherwise. */
    curse: z.boolean().optional(),
  }).strict(),
  z.object({
    type: z.literal('cancelTrade'),
    round: z.number().int().min(1),
  }).strict(),
  z.object({
    type: z.literal('promenadeReady'),
    round: z.number().int().min(1),
  }).strict(),
  z.object({
    type: z.literal('deposit'),
    round: z.number().int().min(1),
    choice: z.union([z.literal(0), z.literal(1)]),
  }).strict(),
  z.object({
    type: z.literal('inspect'),
    round: z.number().int().min(1),
    relicIndex: z.union([z.literal(0), z.literal(1)]),
  }).strict(),
  z.object({
    type: z.literal('audienceReady'),
    round: z.number().int().min(1),
  }).strict(),
  z.object({
    type: z.literal('vetoVote'),
    round: z.number().int().min(1),
    target: z.string().min(1),
  }).strict(),
]);

export type CourtAction = z.infer<typeof actionSchema>;

export interface CourtSettings {
  maxRounds: number;
  promenadeSeconds: number;
  audienceSeconds: number;
}

const settingsFields: SettingField[] = [
  { key: 'maxRounds', label: 'Max rounds', hint: 'Usurpers win if time runs out', min: 4, max: 8, step: 1 },
  { key: 'promenadeSeconds', label: 'Promenade time', hint: 'Trading mingle per round', min: 60, max: 180, step: 15, unit: 's' },
  { key: 'audienceSeconds', label: 'Audience time', hint: 'Debate before the Royal Veto', min: 60, max: 180, step: 15, unit: 's' },
];

// ---------------------------------------------------------------------------
// State
// ---------------------------------------------------------------------------

export interface RelicInstance {
  uid: number;
  name: string;
  icon: RelicIcon;
  /** The truth. */
  pure: boolean;
  /** How Loyalist readings see it (differs from `pure` when an Illusionist sent it). */
  readAsPure: boolean;
  /** The Illusionist who last handed this relic over while it was Cursed-but-reading-Pure. */
  illusionistId: string | null;
}

interface PendingOffer {
  id: number;
  fromId: string;
  toId: string;
}

interface ActiveTrade {
  id: number;
  aId: string;
  bId: string;
  aRelicIndex: 0 | 1 | null;
  bRelicIndex: 0 | 1 | null;
  /** The Blesser's bless or the Defiler's curse, asked for with this pick. */
  aPower: boolean;
  bPower: boolean;
}

/** A relic as it was at hand-over, after every power applied. */
interface TradeSide {
  uid: number;
  name: string;
  icon: RelicIcon;
  pure: boolean;
  readAsPure: boolean;
}

interface RoundTrade {
  round: number;
  aId: string;
  bId: string;
  /** What `aId` handed over. */
  a: TradeSide;
  /** What `bId` handed over. */
  b: TradeSide;
}

interface OfferChoice {
  kind: 'deposit' | 'inspect';
  index: 0 | 1;
}

interface VaultEntry {
  round: number;
  playerId: string;
  uid: number;
  name: string;
  icon: RelicIcon;
  pure: boolean;
  points: number;
  destroyedRound: number | null;
}

interface InspectEntry {
  round: number;
  playerId: string;
  name: string;
  icon: RelicIcon;
  readsPure: boolean;
}

/** One Illusionist-feedback line. Never carries the reader. */
interface FooledEntry {
  round: number;
  uid: number;
  name: string;
  icon: RelicIcon;
  holderId: string;
  illusionistId: string;
}

interface ClueEntry {
  round: number;
  playerId: string;
  clue: RoleClue | null;
}

interface RoundSummary {
  round: number;
  pureAdded: number;
  cursedAdded: number;
  tradeCount: number;
}

interface VetoOutcome {
  round: number;
  targetId: string | null;
  /** Revealed with the Veto. Null when nobody was Vetoed. */
  targetTeam: Team | null;
  princeCaught: boolean;
  destroyedPure: number;
  destroyedCursed: number;
  votes: Record<string, string>;
}

export interface PublicRelic {
  name: string;
  icon: RelicIcon;
}

/** End-of-Promenade information. Only ever in the view of the player it belongs to. */
export type RoleClue =
  /** Crowned Prince and Pretender: who holds two relics that read Pure, and who holds two that read Cursed. */
  | { kind: 'list'; twoPure: string[]; twoCursed: string[] }
  /** Royal Appraiser: how the last relic received reads. */
  | { kind: 'appraiser'; partnerId: string; relic: PublicRelic; readsPure: boolean }
  /** Herald: did the relic this partner handed over match the partner's side? */
  | { kind: 'herald'; partnerId: string; relic: PublicRelic; match: boolean };

export interface CourtState {
  playerIds: string[];
  names: Record<string, string>;
  bots: string[];
  gone: string[];
  codes: Record<string, string>;
  roles: Record<string, RoleId>;
  /** Real team of every player (the Herald can sit on either side). */
  teams: Record<string, Team>;
  hands: Record<string, [RelicInstance, RelicInstance]>;
  nextUid: number;
  nextOfferId: number;
  deckIndex: number;
  deckOrder: number[];

  round: number;
  maxRounds: number;
  promenadeMs: number;
  audienceMs: number;
  phase: Phase;
  phaseStart: number;

  pureTarget: number;
  cursedTarget: number;
  tradeTarget: number;
  vaultPure: number;
  vaultCursed: number;

  pendingOffers: PendingOffer[];
  activeTrades: ActiveTrade[];
  roundTrades: RoundTrade[];
  allTrades: RoundTrade[];
  offerErrors: Record<string, { seq: number; text: string }>;
  notices: Record<string, { seq: number; text: string }>;
  lastTrades: Record<string, { seq: number; partnerId: string; gave: PublicRelic; got: PublicRelic }>;
  /** Players whose once-a-round hand-over power (bless or curse) is spent this round. */
  powerUsedThisRound: string[];
  promenadeReady: string[];
  offerChoices: Record<string, OfferChoice>;
  audienceReady: string[];
  vetoVotes: Record<string, string>;

  roleClues: Record<string, RoleClue | null>;
  clueHistory: ClueEntry[];
  /** What each Loyalist knows about relics in hand: relic uid -> reads Pure. Cleared when the relic leaves. */
  knownReads: Record<string, Record<string, boolean>>;
  inspections: InspectEntry[];
  fooledPending: FooledEntry[];
  fooledHistory: FooledEntry[];
  stats: { defiled: Record<string, number>; blessed: Record<string, number> };
  vaultHistory: VaultEntry[];
  lastDisgracedId: string | null;
  lastOffering: RoundSummary | null;
  lastVeto: VetoOutcome | null;

  winner: Team | null;
  winReason: WinReason | null;
  scores: Record<string, number>;
}

// ---------------------------------------------------------------------------
// View
// ---------------------------------------------------------------------------

export type RelicMark = 'pure' | 'cursed' | null;

/** A relic in your own hand. `mark` is your private knowledge: truth for a Usurper, a known read for a Loyalist. */
export interface HandRelic extends PublicRelic {
  mark: RelicMark;
}

export interface PlayerView {
  role: RoleId;
  team: Team;
  roleName: string;
  roleSummary: string;
  cardDetail: string;
  code: string;
  hand: [HandRelic, HandRelic];
  tradesThisRound: number;
  partnerIdsThisRound: string[];
  outgoingOffer: { id: number; toId: string } | null;
  incomingOffers: { id: number; fromId: string }[];
  activeTrade: { id: number; partnerId: string; myPicked: 0 | 1 | null; partnerPicked: boolean } | null;
  /** Why your last offer did not go through (bad code, already traded...). */
  offerError: { seq: number; text: string } | null;
  /** "<name> declined." / "<name> is trading with someone else." Show once per `seq`. */
  notice: { seq: number; text: string } | null;
  /** The trade you just finished, for a short moment on the phone. Show once per `seq`. */
  lastTrade: { seq: number; partnerId: string; gave: PublicRelic; got: PublicRelic } | null;
  /** The Blesser may bless the relic they hand over now. */
  canBless: boolean;
  /** The Defiler may curse the relic they hand over now. */
  canCurse: boolean;
  /** A role with an end-of-Promenade power that did not reach `tradeTarget` trades this round. */
  powerLocked: boolean;
  /** This round's end-of-Promenade information (from the Offering on). Null for roles without one, or when locked. */
  clue: RoleClue | null;
  myChoice: OfferChoice | null;
  myVote: string | null;
  tradeLog: {
    round: number;
    partnerId: string;
    sent: string;
    sentIcon: RelicIcon;
    received: string;
    receivedIcon: RelicIcon;
  }[];
  /** Your own offerings. `pure` is the truth, shown after the tally. */
  vaultReceipts: { round: number; name: string; icon: RelicIcon; pure: boolean; points: number; destroyedRound: number | null }[];
  /** What Inspect told you, from the Audience on. */
  inspections: { round: number; name: string; icon: RelicIcon; readsPure: boolean }[];
  /** Per-round role information (null where the power was locked). */
  roundClues: { round: number; clue: RoleClue | null }[];
  /** Illusionist only, from the Audience on: Cursed relics of yours that a Loyalist read as Pure. Never names the reader. */
  fooled: { round: number; name: string; icon: RelicIcon; holderId: string }[];
}

export type StoryKind = 'defiler' | 'illusionist' | 'blesser' | 'prince' | 'pretender' | 'mostCursed';

/** One verdict highlight. The UI phrases it. */
export interface StoryItem {
  kind: StoryKind;
  playerId: string;
  /** defiler: relics cursed. illusionist: reads fooled. blesser: relics blessed. prince / pretender: doubled offerings. mostCursed: Cursed offerings. */
  n: number;
  relic?: PublicRelic;
}

export interface CourtView {
  phase: Phase;
  round: number;
  maxRounds: number;
  deadline: number | null;
  phaseMs: number;
  players: string[];
  gone: string[];
  loyalistCount: number;
  usurperCount: number;
  pureTarget: number;
  cursedTarget: number;
  tradeTarget: number;
  vaultPure: number;
  vaultCursed: number;
  tradeCount: number;
  promenadeReady: string[];
  submittedPlayers: string[];
  audienceReady: string[];
  votedPlayers: string[];
  lastDisgracedId: string | null;
  lastOffering: RoundSummary | null;
  lastVeto: VetoOutcome | null;
  winner: Team | null;
  winReason: WinReason | null;
  revealedRoles: Record<string, RoleId> | null;
  revealedTeams: Record<string, Team> | null;
  story: StoryItem[] | null;
  you: PlayerView | null;
}

// ---------------------------------------------------------------------------
// Setup helpers
// ---------------------------------------------------------------------------

/** Usurper count scales at ~2/5s (40%, strictly below majority) from 5 to 25 players. */
export function usurperCountFor(n: number): number {
  return Math.max(2, Math.floor((n * 2) / 5));
}

/** Trades a player needs in a round for their end-of-Promenade power and to be Ready. */
export function tradeTargetFor(n: number): number {
  return n <= 7 ? 2 : 3;
}

/**
 * Vault targets by room size: [Pure points the Loyalists need, Cursed points the Usurpers need].
 * Tuned with a balance simulation against this file, run at every size from 5 to 25 with 2,500 to 3,000
 * games per cell. The Usurpers always hold the Pretender and a Defiler (who curses the first Pure relic he
 * hands over each round), offer a Cursed relic in about 60% of rounds and blend in otherwise; the Blesser
 * blesses; Loyalists offer a relic they know reads Pure and Inspect about 30% of the time when they know
 * nothing. Aim: with no Vetoes the Loyalists win about 45% of games (40 to 50), perfect Vetoes (always a
 * real Usurper, never the Prince) add at least 15 points, and a game lasts 4 to 5 rounds. Result: 41 to 48%
 * with no Vetoes (51% at 8, where one target point moves it between 38% and 51%), perfect Vetoes add 28 to 43
 * points, games last 4.3 to 4.9 rounds (up to 5.3 with perfect Vetoes). Results move several points per
 * target point, so the table is not smooth: each size was set by its own runs.
 * A per-size table, because the Usurper count steps (2n/5 rounded down).
 */
const VAULT_TARGETS: Record<number, readonly [number, number]> = {
  5: [11, 13],
  6: [14, 14],
  7: [16, 15],
  8: [17, 17],
  9: [19, 17],
  10: [20, 23],
  11: [22, 23],
  12: [25, 24],
  13: [26, 26],
  14: [27, 26],
  15: [29, 33],
  16: [30, 32],
  17: [32, 32],
  18: [33, 34],
  19: [36, 36],
  20: [37, 42],
  21: [39, 42],
  22: [41, 42],
  23: [43, 46],
  24: [44, 45],
  25: [45, 53],
};

export function vaultTargetsFor(n: number): { pureTarget: number; cursedTarget: number } {
  const [pureTarget, cursedTarget] = VAULT_TARGETS[Math.min(25, Math.max(5, Math.round(n)))];
  return { pureTarget, cursedTarget };
}

const LOYAL_FILLERS: RoleId[] = ['blesser', 'appraiser'];
/** Extra Usurper seats beyond the Pretender and the one Defiler every court has, in dealing order. */
const USURPER_EXTRAS: RoleId[] = ['illusionist', 'defiler'];

/** Assigns roles and teams for `n` players (`5..25`). */
export function assignRoles(
  playerIds: string[],
  rng: Rng,
): { roles: Record<string, RoleId>; teams: Record<string, Team> } {
  const n = playerIds.length;
  const uCount = usurperCountFor(n);
  const lCount = n - uCount;

  const loyal: RoleId[] = ['prince'];
  const loyalCycle = rng.shuffle(LOYAL_FILLERS);
  for (let i = 0; loyal.length < lCount; i++) loyal.push(loyalCycle[i % loyalCycle.length]);

  // Every court has a Defiler: the Usurpers are the Pretender, a Defiler, then Illusionist, Defiler, ...
  const usurper: RoleId[] = ['pretender', 'defiler'];
  for (let i = 0; usurper.length < uCount; i++) usurper.push(USURPER_EXTRAS[i % USURPER_EXTRAS.length]);

  // The Herald: sometimes, from seven players, replacing one filler on a random side. Never the Prince, the
  // Pretender or the court's only Defiler; a side with no seat to take hands the Herald to the other side.
  if (n >= 7 && rng.chance(0.5)) {
    const seatsFor = (list: RoleId[]) =>
      list.flatMap((role, i) => {
        if (role === 'prince' || role === 'pretender') return [];
        if (role === 'defiler' && list.filter((r) => r === 'defiler').length < 2) return [];
        return [i];
      });
    const sides = rng.shuffle([loyal, usurper]).map((list) => ({ list, seats: seatsFor(list) }));
    const side = sides.find((x) => x.seats.length > 0);
    if (side) side.list[rng.pick(side.seats)] = 'herald';
  }

  const seats = rng.shuffle([
    ...loyal.map((role) => ({ role, team: 'loyalists' as Team })),
    ...usurper.map((role) => ({ role, team: 'usurpers' as Team })),
  ]);
  const roles: Record<string, RoleId> = {};
  const teams: Record<string, Team> = {};
  playerIds.forEach((id, idx) => {
    roles[id] = seats[idx].role;
    teams[id] = seats[idx].team;
  });
  return { roles, teams };
}

/** Bots keep B1, B2... Humans get a fresh two-letter code each call, never their previous one when avoidable. */
function rollCodes(s: Pick<CourtState, 'playerIds' | 'bots' | 'codes'>, rng: Rng): Record<string, string> {
  const used = new Set<string>();
  const out: Record<string, string> = {};
  let botNum = 1;
  for (const pid of s.playerIds) {
    if (s.bots.includes(pid)) {
      let code = `B${botNum++}`;
      while (used.has(code)) code = `B${botNum++}`;
      used.add(code);
      out[pid] = code;
      continue;
    }
    let code = '';
    while (!code) {
      const candidate = `${CODE_ALPHA[rng.int(0, CODE_ALPHA.length - 1)]}${CODE_ALPHA[rng.int(0, CODE_ALPHA.length - 1)]}`;
      if (!used.has(candidate) && candidate !== s.codes[pid]) code = candidate;
    }
    used.add(code);
    out[pid] = code;
  }
  return out;
}

function namesInHands(s: CourtState): Set<string> {
  const names = new Set<string>();
  for (const pid of s.playerIds) {
    const hand = s.hands[pid];
    if (hand) {
      names.add(hand[0].name);
      names.add(hand[1].name);
    }
  }
  return names;
}

/** Draws the next template whose name is in no hand (and not in `exclude`). Falls back only if every template is taken. */
function drawRelicTemplate(s: CourtState, rng: Rng, exclude: readonly string[]) {
  const taken = namesInHands(s);
  for (const name of exclude) taken.add(name);
  for (let pass = 0; pass < 2; pass++) {
    for (let i = s.deckIndex; i < s.deckOrder.length; i++) {
      const tpl = RELIC_POOL[s.deckOrder[i]];
      if (taken.has(tpl.name)) continue;
      [s.deckOrder[s.deckIndex], s.deckOrder[i]] = [s.deckOrder[i], s.deckOrder[s.deckIndex]];
      s.deckIndex++;
      return tpl;
    }
    s.deckOrder = rng.shuffle(RELIC_POOL.map((_, i) => i));
    s.deckIndex = 0;
  }
  return RELIC_POOL[s.deckOrder[s.deckIndex++ % s.deckOrder.length]];
}

export function drawReplacementPureChance(s: Pick<CourtState, 'vaultPure' | 'vaultCursed' | 'pureTarget' | 'cursedTarget'>): number {
  const purePct = s.vaultPure / Math.max(1, s.pureTarget);
  const cursedPct = s.vaultCursed / Math.max(1, s.cursedTarget);
  const gap = purePct - cursedPct;
  return Math.max(0.25, Math.min(0.75, 0.5 - gap * 0.45));
}

function createRelic(s: CourtState, rng: Rng, pure: boolean, exclude: readonly string[] = []): RelicInstance {
  const tpl = drawRelicTemplate(s, rng, exclude);
  return { uid: s.nextUid++, name: tpl.name, icon: tpl.icon, pure, readAsPure: pure, illusionistId: null };
}

// ---------------------------------------------------------------------------
// Small helpers
// ---------------------------------------------------------------------------

function activePlayers(s: CourtState): string[] {
  return s.playerIds.filter((id) => !s.gone.includes(id));
}

/** Roles whose power fires at the end of the Promenade and needs `tradeTarget` trades. */
function hasBellPower(role: RoleId): boolean {
  return role === 'prince' || role === 'pretender' || role === 'appraiser' || role === 'herald';
}

function tradesForPlayer(s: CourtState, pid: string): RoundTrade[] {
  return s.roundTrades.filter((t) => t.aId === pid || t.bId === pid);
}

function partnerOfTrade(t: RoundTrade, pid: string): string {
  return t.aId === pid ? t.bId : t.aId;
}

/** What `pid` received in trade `t`. */
function receivedOfTrade(t: RoundTrade, pid: string): TradeSide {
  return t.aId === pid ? t.b : t.a;
}

/** What `pid` handed over in trade `t`. */
function sentOfTrade(t: RoundTrade, pid: string): TradeSide {
  return t.aId === pid ? t.a : t.b;
}

function phaseDurationMs(s: CourtState): number {
  switch (s.phase) {
    case 'role': return ROLE_MS;
    case 'promenade': return s.promenadeMs;
    case 'offering': return OFFERING_MS;
    case 'audience': return s.audienceMs;
    case 'veto': return VETO_MS;
    case 'veto-reveal': return VETO_REVEAL_MS;
    case 'verdict': return VERDICT_MS;
    case 'done': return 0;
  }
}

function clearAllTimers(ctx: GameCtx): void {
  ctx.clearTimer('role');
  ctx.clearTimer('promenade');
  ctx.clearTimer('offering');
  ctx.clearTimer('audience');
  ctx.clearTimer('veto');
  ctx.clearTimer('veto-reveal');
  ctx.clearTimer('verdict');
}

function setNotice(s: CourtState, pid: string, text: string): void {
  s.notices[pid] = { seq: s.nextOfferId++, text };
}

function startRoundPromenade(s: CourtState, ctx: GameCtx): void {
  clearAllTimers(ctx);
  s.round++;
  s.phase = 'promenade';
  s.phaseStart = ctx.now();
  s.codes = rollCodes(s, ctx.rng);
  s.pendingOffers = [];
  s.activeTrades = [];
  s.roundTrades = [];
  s.offerErrors = {};
  s.notices = {};
  s.lastTrades = {};
  s.powerUsedThisRound = [];
  s.promenadeReady = [];
  s.offerChoices = {};
  s.audienceReady = [];
  s.vetoVotes = {};
  s.roleClues = {};
  ctx.setTimer('promenade', s.promenadeMs);
}

/** Roles with a once-a-round hand-over power that the player chooses to use: Blesser (bless) and Defiler (curse). */
function hasHandOverChoice(role: RoleId): boolean {
  return role === 'blesser' || role === 'defiler';
}

function canUsePower(s: CourtState, pid: string): boolean {
  return hasHandOverChoice(s.roles[pid]) && !s.powerUsedThisRound.includes(pid);
}

/** Turns a relic Pure (bless) or Cursed (curse): the truth and the reading both, with any Illusionist mark cleared. */
function setRelicPurity(relic: RelicInstance, pure: boolean): void {
  relic.pure = pure;
  relic.readAsPure = pure;
  relic.illusionistId = null;
}

/** Powers that fire as a relic is handed over: the Illusionist's by role, the Blesser's and Defiler's by choice. */
function applyHandOver(s: CourtState, pid: string, relic: RelicInstance, usePower: boolean): void {
  const role = s.roles[pid];
  if (role === 'illusionist') {
    relic.readAsPure = true;
    relic.illusionistId = pid;
  } else if (usePower && canUsePower(s, pid)) {
    s.powerUsedThisRound.push(pid);
    if (role === 'defiler') {
      if (relic.pure) s.stats.defiled[pid] = (s.stats.defiled[pid] ?? 0) + 1;
      setRelicPurity(relic, false);
    } else {
      if (!relic.pure) s.stats.blessed[pid] = (s.stats.blessed[pid] ?? 0) + 1;
      setRelicPurity(relic, true);
    }
  }
}

function isInActiveTrade(s: CourtState, pid: string): boolean {
  return s.activeTrades.some((t) => t.aId === pid || t.bId === pid);
}

function forget(s: CourtState, pid: string, uid: number): void {
  const known = s.knownReads[pid];
  if (known) delete known[uid];
}

function learn(s: CourtState, pid: string, uid: number, readsPure: boolean): void {
  if (s.teams[pid] !== 'loyalists') return;
  (s.knownReads[pid] ??= {})[uid] = readsPure;
}

function recordFooled(s: CourtState, relic: RelicInstance, holderId: string): void {
  if (relic.pure || !relic.readAsPure || !relic.illusionistId) return;
  if (s.fooledPending.some((f) => f.round === s.round && f.uid === relic.uid)) return;
  s.fooledPending.push({
    round: s.round,
    uid: relic.uid,
    name: relic.name,
    icon: relic.icon,
    holderId,
    illusionistId: relic.illusionistId,
  });
}

function finishPromenade(s: CourtState, ctx: GameCtx): void {
  clearAllTimers(ctx);
  s.pendingOffers = [];
  s.activeTrades = [];

  const active = activePlayers(s);
  const readsPure = (id: string, i: 0 | 1) => s.hands[id][i].readAsPure;
  const twoPure = active.filter((id) => readsPure(id, 0) && readsPure(id, 1));
  const twoCursed = active.filter((id) => !readsPure(id, 0) && !readsPure(id, 1));

  for (const pid of active) {
    const role = s.roles[pid];
    if (!hasBellPower(role)) continue;
    const trades = tradesForPlayer(s, pid);
    let clue: RoleClue | null = null;

    if (trades.length >= s.tradeTarget) {
      const hand = s.hands[pid];
      if (role === 'prince' || role === 'pretender') {
        clue = { kind: 'list', twoPure: [...twoPure], twoCursed: [...twoCursed] };
        if (role === 'prince') {
          // He knows his own hand exactly when he is on a list, and the Illusionists learn whom he was fooled about.
          if (twoPure.includes(pid)) for (const r of hand) learn(s, pid, r.uid, true);
          if (twoCursed.includes(pid)) for (const r of hand) learn(s, pid, r.uid, false);
          for (const holder of twoPure) {
            if (holder === pid) continue; // never name the reader
            for (const r of s.hands[holder]) recordFooled(s, r, holder);
          }
        }
      } else if (role === 'appraiser') {
        const last = trades[trades.length - 1];
        const got = receivedOfTrade(last, pid);
        const live = hand.find((r) => r.uid === got.uid);
        if (live) {
          clue = {
            kind: 'appraiser',
            partnerId: partnerOfTrade(last, pid),
            relic: { name: live.name, icon: live.icon },
            readsPure: live.readAsPure,
          };
          learn(s, pid, live.uid, live.readAsPure);
          recordFooled(s, live, pid);
        }
      } else if (role === 'herald') {
        const t = ctx.rng.pick(trades);
        const partnerId = partnerOfTrade(t, pid);
        const handed = receivedOfTrade(t, pid);
        clue = {
          kind: 'herald',
          partnerId,
          relic: { name: handed.name, icon: handed.icon },
          match: s.teams[partnerId] === 'loyalists' ? handed.pure : !handed.pure,
        };
      }
    }
    s.roleClues[pid] = clue;
    s.clueHistory.push({ round: s.round, playerId: pid, clue });
  }

  s.phase = 'offering';
  s.phaseStart = ctx.now();
  ctx.setTimer('offering', OFFERING_MS);
}

function finalizeScores(s: CourtState): void {
  const scores: Record<string, number> = {};
  for (const pid of s.playerIds) scores[pid] = s.winner && s.teams[pid] === s.winner ? 10 : 0;
  s.scores = scores;
}

function enterVerdict(s: CourtState, ctx: GameCtx, winner: Team, reason: WinReason): void {
  clearAllTimers(ctx);
  s.winner = winner;
  s.winReason = reason;
  finalizeScores(s);
  s.phase = 'verdict';
  s.phaseStart = ctx.now();
  ctx.setTimer('verdict', VERDICT_MS);
}

function finishOffering(s: CourtState, ctx: GameCtx): void {
  clearAllTimers(ctx);
  let pureAdded = 0;
  let cursedAdded = 0;

  // Inspect first: it only reads, and nothing it reads has left the hand yet.
  for (const pid of s.playerIds) {
    const choice = s.offerChoices[pid];
    if (choice?.kind !== 'inspect') continue;
    const relic = s.hands[pid][choice.index];
    s.inspections.push({ round: s.round, playerId: pid, name: relic.name, icon: relic.icon, readsPure: relic.readAsPure });
    learn(s, pid, relic.uid, relic.readAsPure);
    if (s.teams[pid] === 'loyalists') recordFooled(s, relic, pid);
  }

  const depositors: { pid: string; relicIndex: 0 | 1 }[] = [];
  for (const pid of s.playerIds) {
    const choice = s.offerChoices[pid];
    if (choice?.kind !== 'deposit') continue;
    const relic = s.hands[pid][choice.index];
    const role = s.roles[pid];
    const points = (role === 'prince' && relic.pure) || (role === 'pretender' && !relic.pure) ? 2 : 1;

    if (relic.pure) {
      s.vaultPure += points;
      pureAdded += points;
    } else {
      s.vaultCursed += points;
      cursedAdded += points;
    }
    s.vaultHistory.push({
      round: s.round,
      playerId: pid,
      uid: relic.uid,
      name: relic.name,
      icon: relic.icon,
      pure: relic.pure,
      points,
      destroyedRound: null,
    });
    forget(s, pid, relic.uid);
    depositors.push({ pid, relicIndex: choice.index });
  }

  // Draw replacement relics after tallying so rubber-band odds use updated Vault state.
  const pureChance = drawReplacementPureChance(s);
  for (const { pid, relicIndex } of depositors) {
    s.hands[pid][relicIndex] = createRelic(s, ctx.rng, ctx.rng.chance(pureChance));
  }

  // The Illusionists now hear about the reads they fooled (one line per relic per round).
  for (const f of s.fooledPending) {
    if (!s.fooledHistory.some((h) => h.round === f.round && h.uid === f.uid)) s.fooledHistory.push(f);
  }
  s.fooledPending = [];

  s.lastOffering = { round: s.round, pureAdded, cursedAdded, tradeCount: s.roundTrades.length };

  // Check Vault target wins.
  const pureHit = s.vaultPure >= s.pureTarget;
  const cursedHit = s.vaultCursed >= s.cursedTarget;
  if (pureHit && cursedHit) {
    const purePct = s.vaultPure / s.pureTarget;
    const cursedPct = s.vaultCursed / s.cursedTarget;
    enterVerdict(s, ctx, purePct >= cursedPct ? 'loyalists' : 'usurpers', purePct >= cursedPct ? 'pure-target' : 'cursed-target');
    return;
  }
  if (pureHit) {
    enterVerdict(s, ctx, 'loyalists', 'pure-target');
    return;
  }
  if (cursedHit) {
    enterVerdict(s, ctx, 'usurpers', 'cursed-target');
    return;
  }

  s.phase = 'audience';
  s.phaseStart = ctx.now();
  ctx.setTimer('audience', s.audienceMs);
}

function startVeto(s: CourtState, ctx: GameCtx): void {
  clearAllTimers(ctx);
  s.phase = 'veto';
  s.phaseStart = ctx.now();
  ctx.setTimer('veto', VETO_MS);
}

function finishVeto(s: CourtState, ctx: GameCtx): void {
  clearAllTimers(ctx);
  const counts: Record<string, number> = {};
  for (const target of Object.values(s.vetoVotes)) {
    if (target !== 'skip' && s.gone.includes(target)) continue;
    counts[target] = (counts[target] ?? 0) + 1;
  }

  const skipVotes = counts['skip'] ?? 0;
  let topTarget: string | null = null;
  let topVotes = 0;
  let tied = false;
  for (const [target, n] of Object.entries(counts)) {
    if (target === 'skip') continue;
    if (n > topVotes) {
      topTarget = target;
      topVotes = n;
      tied = false;
    } else if (n === topVotes) {
      tied = true;
    }
  }

  const vetoedId = !tied && topTarget && topVotes > skipVotes ? topTarget : null;
  let destroyedPure = 0;
  let destroyedCursed = 0;
  let princeCaught = false;
  let targetTeam: Team | null = null;

  if (vetoedId) {
    targetTeam = s.teams[vetoedId];
    if (s.roles[vetoedId] === 'prince') {
      princeCaught = true;
    } else {
      s.lastDisgracedId = vetoedId;
      // A Usurper's Cursed offerings burn; a Loyalist's Pure offerings burn. The rest stay.
      const burnsPure = targetTeam === 'loyalists';
      for (const entry of s.vaultHistory) {
        if (entry.playerId !== vetoedId || entry.destroyedRound !== null || entry.pure !== burnsPure) continue;
        entry.destroyedRound = s.round;
        if (entry.pure) destroyedPure += entry.points;
        else destroyedCursed += entry.points;
      }
      s.vaultPure = Math.max(0, s.vaultPure - destroyedPure);
      s.vaultCursed = Math.max(0, s.vaultCursed - destroyedCursed);
    }
  } else {
    s.lastDisgracedId = null;
  }

  s.lastVeto = {
    round: s.round,
    targetId: vetoedId,
    targetTeam,
    princeCaught,
    destroyedPure,
    destroyedCursed,
    votes: { ...s.vetoVotes },
  };

  s.phase = 'veto-reveal';
  s.phaseStart = ctx.now();
  ctx.setTimer('veto-reveal', VETO_REVEAL_MS);
}

function allActiveIn(s: CourtState, list: string[]): boolean {
  const act = activePlayers(s);
  return act.length > 0 && act.every((id) => list.includes(id));
}

function allActiveKeys(s: CourtState, map: Record<string, unknown>): boolean {
  const act = activePlayers(s);
  return act.length > 0 && act.every((id) => id in map);
}

/** Up to four verdict highlights, the best of each kind first. */
function buildStory(s: CourtState): StoryItem[] {
  const best = new Map<StoryKind, StoryItem>();
  const offer = (item: StoryItem) => {
    if (item.n <= 0) return;
    const cur = best.get(item.kind);
    if (!cur || item.n > cur.n) best.set(item.kind, item);
  };
  for (const pid of s.playerIds) {
    const role = s.roles[pid];
    const mine = s.vaultHistory.filter((e) => e.playerId === pid);
    if (role === 'defiler') offer({ kind: 'defiler', playerId: pid, n: s.stats.defiled[pid] ?? 0 });
    if (role === 'blesser') offer({ kind: 'blesser', playerId: pid, n: s.stats.blessed[pid] ?? 0 });
    if (role === 'illusionist') {
      const fooled = s.fooledHistory.filter((f) => f.illusionistId === pid);
      offer({ kind: 'illusionist', playerId: pid, n: fooled.length, relic: fooled[0] && { name: fooled[0].name, icon: fooled[0].icon } });
    }
    if (role === 'prince') offer({ kind: 'prince', playerId: pid, n: mine.filter((e) => e.pure).length });
    if (role === 'pretender') offer({ kind: 'pretender', playerId: pid, n: mine.filter((e) => !e.pure).length });
    if (s.teams[pid] === 'loyalists') {
      const cursed = mine.filter((e) => !e.pure);
      offer({ kind: 'mostCursed', playerId: pid, n: cursed.length, relic: cursed[0] && { name: cursed[0].name, icon: cursed[0].icon } });
    }
  }
  return [...best.values()].sort((x, y) => y.n - x.n).slice(0, 4);
}

function markOf(s: CourtState, pid: string, relic: RelicInstance): RelicMark {
  if (s.teams[pid] === 'usurpers') return relic.pure ? 'pure' : 'cursed';
  const known = s.knownReads[pid]?.[relic.uid];
  return known === undefined ? null : known ? 'pure' : 'cursed';
}

function playerView(s: CourtState, pid: string): PlayerView {
  const role = s.roles[pid];
  const meta = ROLES[role];
  const hand = s.hands[pid];
  const roundTrades = tradesForPlayer(s, pid);
  const out = s.pendingOffers.find((o) => o.fromId === pid);
  const inc = s.pendingOffers.filter((o) => o.toId === pid);
  const active = s.activeTrades.find((t) => t.aId === pid || t.bId === pid);
  const clueVisible = s.phase === 'offering' || s.phase === 'audience' || s.phase === 'veto';
  const isIllusionist = role === 'illusionist';

  return {
    role,
    team: s.teams[pid],
    roleName: meta.name,
    roleSummary: meta.summary,
    cardDetail: meta.cardDetail,
    code: s.codes[pid],
    hand: [
      { name: hand[0].name, icon: hand[0].icon, mark: markOf(s, pid, hand[0]) },
      { name: hand[1].name, icon: hand[1].icon, mark: markOf(s, pid, hand[1]) },
    ],
    tradesThisRound: roundTrades.length,
    partnerIdsThisRound: roundTrades.map((t) => partnerOfTrade(t, pid)),
    outgoingOffer: out ? { id: out.id, toId: out.toId } : null,
    incomingOffers: inc.map((o) => ({ id: o.id, fromId: o.fromId })),
    activeTrade: active
      ? {
          id: active.id,
          partnerId: active.aId === pid ? active.bId : active.aId,
          myPicked: active.aId === pid ? active.aRelicIndex : active.bRelicIndex,
          partnerPicked: active.aId === pid ? active.bRelicIndex !== null : active.aRelicIndex !== null,
        }
      : null,
    offerError: s.phase === 'promenade' ? (s.offerErrors[pid] ?? null) : null,
    notice: s.phase === 'promenade' ? (s.notices[pid] ?? null) : null,
    lastTrade: s.phase === 'promenade' ? (s.lastTrades[pid] ?? null) : null,
    canBless: s.phase === 'promenade' && role === 'blesser' && canUsePower(s, pid),
    canCurse: s.phase === 'promenade' && role === 'defiler' && canUsePower(s, pid),
    powerLocked: hasBellPower(role) && roundTrades.length < s.tradeTarget,
    clue: clueVisible ? (s.roleClues[pid] ?? null) : null,
    myChoice: s.offerChoices[pid] ?? null,
    myVote: s.vetoVotes[pid] ?? null,
    tradeLog: s.allTrades
      .filter((t) => t.aId === pid || t.bId === pid)
      .map((t) => {
        const sent = sentOfTrade(t, pid);
        const received = receivedOfTrade(t, pid);
        return {
          round: t.round,
          partnerId: partnerOfTrade(t, pid),
          sent: sent.name,
          sentIcon: sent.icon,
          received: received.name,
          receivedIcon: received.icon,
        };
      }),
    vaultReceipts: s.vaultHistory
      .filter((e) => e.playerId === pid)
      .map((e) => ({
        round: e.round,
        name: e.name,
        icon: e.icon,
        pure: e.pure,
        points: e.points,
        destroyedRound: e.destroyedRound,
      })),
    inspections: s.inspections
      .filter((i) => i.playerId === pid)
      .map((i) => ({ round: i.round, name: i.name, icon: i.icon, readsPure: i.readsPure })),
    roundClues: s.clueHistory
      .filter((c) => c.playerId === pid)
      .map((c) => ({ round: c.round, clue: c.clue })),
    fooled: isIllusionist
      ? s.fooledHistory
          .filter((f) => f.illusionistId === pid)
          .map((f) => ({ round: f.round, name: f.name, icon: f.icon, holderId: f.holderId }))
      : [],
  };
}

export default defineGame<CourtState, CourtAction, CourtSettings>({
  manifest: {
    id: 'court-of-curses',
    title: 'Court of Curses',
    tagline: 'Trade relics in the hall, unmask the Usurpers, and fill the Royal Vault.',
    minPlayers: 5,
    maxPlayers: 25,
    screen: 'optional',
    estMinutes: 25,
  },
  defaultSettings: {
    maxRounds: 6,
    promenadeSeconds: 120,
    audienceSeconds: 120,
  },
  settingsFields,
  actionSchema,

  setup(ctx, players, settings) {
    const playerIds = players.map((p) => p.id);
    const names = Object.fromEntries(players.map((p) => [p.id, p.name]));
    const bots = players.filter((p) => p.isBot).map((p) => p.id);
    const { roles, teams } = assignRoles(playerIds, ctx.rng);
    const { pureTarget, cursedTarget } = vaultTargetsFor(playerIds.length);

    const s: CourtState = {
      playerIds,
      names,
      bots,
      gone: [],
      codes: {},
      roles,
      teams,
      hands: {},
      nextUid: 1,
      nextOfferId: 1,
      deckIndex: 0,
      deckOrder: ctx.rng.shuffle(RELIC_POOL.map((_, i) => i)),

      round: 0,
      maxRounds: settings.maxRounds,
      promenadeMs: settings.promenadeSeconds * 1000,
      audienceMs: settings.audienceSeconds * 1000,
      phase: 'role',
      phaseStart: ctx.now(),

      pureTarget,
      cursedTarget,
      tradeTarget: tradeTargetFor(playerIds.length),
      vaultPure: 0,
      vaultCursed: 0,

      pendingOffers: [],
      activeTrades: [],
      roundTrades: [],
      allTrades: [],
      offerErrors: {},
      notices: {},
      lastTrades: {},
      powerUsedThisRound: [],
      promenadeReady: [],
      offerChoices: {},
      audienceReady: [],
      vetoVotes: {},

      roleClues: {},
      clueHistory: [],
      knownReads: {},
      inspections: [],
      fooledPending: [],
      fooledHistory: [],
      stats: { defiled: {}, blessed: {} },
      vaultHistory: [],
      lastDisgracedId: null,
      lastOffering: null,
      lastVeto: null,

      winner: null,
      winReason: null,
      scores: Object.fromEntries(playerIds.map((id) => [id, 0])),
    };
    s.codes = rollCodes(s, ctx.rng);

    // Every player starts with 1 Pure and 1 Cursed relic in shuffled hand order, no name twice in the room.
    for (const pid of playerIds) {
      const first = createRelic(s, ctx.rng, true);
      const second = createRelic(s, ctx.rng, false, [first.name]);
      const pair = ctx.rng.shuffle([first, second]);
      s.hands[pid] = [pair[0], pair[1]];
    }

    ctx.setTimer('role', ROLE_MS);
    return s;
  },

  onAction(s, ctx, playerId, action) {
    if (!s.playerIds.includes(playerId) || s.gone.includes(playerId)) return;
    if (action.round !== s.round) return;

    if (s.phase === 'promenade') {
      if (action.type === 'offerTrade') {
        if (isInActiveTrade(s, playerId)) return;
        delete s.notices[playerId];
        let toId: string | undefined;
        if (action.toCode) {
          const targetCode = action.toCode.toUpperCase();
          toId = s.playerIds.find((id) => s.codes[id] === targetCode);
        } else if (action.toId) {
          toId = s.playerIds.includes(action.toId) ? action.toId : undefined;
        }
        if (!toId) {
          s.offerErrors[playerId] = { seq: s.nextOfferId++, text: 'No guest has that code.' };
          return;
        }
        if (toId === playerId) {
          s.offerErrors[playerId] = { seq: s.nextOfferId++, text: 'That is your own code.' };
          return;
        }
        if (s.gone.includes(toId)) {
          s.offerErrors[playerId] = { seq: s.nextOfferId++, text: `${s.names[toId]} stepped out.` };
          return;
        }
        const alreadyTraded = s.roundTrades.some(
          (t) => (t.aId === playerId && t.bId === toId) || (t.aId === toId && t.bId === playerId),
        );
        if (alreadyTraded) {
          s.offerErrors[playerId] = { seq: s.nextOfferId++, text: `Already traded with ${s.names[toId]} this round.` };
          return;
        }

        delete s.offerErrors[playerId];
        // Replace any previous outgoing offer from this player.
        s.pendingOffers = s.pendingOffers.filter((o) => o.fromId !== playerId);
        s.pendingOffers.push({ id: s.nextOfferId++, fromId: playerId, toId });
        s.promenadeReady = s.promenadeReady.filter((id) => id !== playerId);
        return;
      }

      if (action.type === 'cancelTrade') {
        delete s.offerErrors[playerId];
        delete s.notices[playerId];
        s.pendingOffers = s.pendingOffers.filter((o) => o.fromId !== playerId);
        const ending = s.activeTrades.find((t) => t.aId === playerId || t.bId === playerId);
        if (ending) {
          const partner = ending.aId === playerId ? ending.bId : ending.aId;
          setNotice(s, partner, `${s.names[playerId]} called off the trade.`);
        }
        s.activeTrades = s.activeTrades.filter((t) => t.aId !== playerId && t.bId !== playerId);
        return;
      }

      if (action.type === 'respondTrade') {
        delete s.offerErrors[playerId];
        const idx = s.pendingOffers.findIndex((o) => o.id === action.offerId && o.toId === playerId);
        if (idx === -1) return;
        const offer = s.pendingOffers[idx];
        s.pendingOffers.splice(idx, 1);
        if (!action.accept) {
          setNotice(s, offer.fromId, `${s.names[playerId]} declined.`);
          return;
        }
        if (s.gone.includes(offer.fromId)) {
          s.offerErrors[playerId] = { seq: s.nextOfferId++, text: `${s.names[offer.fromId]} stepped out.` };
          return;
        }
        if (isInActiveTrade(s, playerId)) return;
        if (isInActiveTrade(s, offer.fromId)) {
          setNotice(s, playerId, `${s.names[offer.fromId]} is busy trading.`);
          return;
        }

        const alreadyTraded = s.roundTrades.some(
          (t) => (t.aId === offer.fromId && t.bId === playerId) || (t.aId === playerId && t.bId === offer.fromId),
        );
        if (alreadyTraded) {
          s.offerErrors[playerId] = { seq: s.nextOfferId++, text: `Already traded with ${s.names[offer.fromId]} this round.` };
          return;
        }

        // Every other pending offer touching either of them is dropped; tell the offerers who were not part of it.
        const pair = [playerId, offer.fromId];
        for (const o of s.pendingOffers) {
          if (pair.includes(o.toId) && !pair.includes(o.fromId)) {
            setNotice(s, o.fromId, `${s.names[o.toId]} is trading with someone else.`);
          }
        }
        s.pendingOffers = s.pendingOffers.filter((o) => !pair.includes(o.fromId) && !pair.includes(o.toId));
        s.promenadeReady = s.promenadeReady.filter((id) => !pair.includes(id));
        s.activeTrades.push({
          id: s.nextOfferId++,
          aId: offer.fromId,
          bId: playerId,
          aRelicIndex: null,
          bRelicIndex: null,
          aPower: false,
          bPower: false,
        });
        return;
      }

      if (action.type === 'pickTradeRelic') {
        const idx = s.activeTrades.findIndex(
          (t) => t.id === action.tradeId && (t.aId === playerId || t.bId === playerId),
        );
        if (idx === -1) return;
        const trade = s.activeTrades[idx];
        // Only the player's own power counts: a Blesser's `bless`, a Defiler's `curse`; spent powers are ignored.
        const role = s.roles[playerId];
        const asked = role === 'blesser' ? action.bless : role === 'defiler' ? action.curse : false;
        const usePower = !!asked && canUsePower(s, playerId);
        if (trade.aId === playerId) {
          trade.aRelicIndex = action.relicIndex;
          trade.aPower = usePower;
        } else {
          trade.bRelicIndex = action.relicIndex;
          trade.bPower = usePower;
        }

        if (trade.aRelicIndex === null || trade.bRelicIndex === null) return;

        s.activeTrades.splice(idx, 1);
        const handA = s.hands[trade.aId];
        const handB = s.hands[trade.bId];
        const relicA = handA[trade.aRelicIndex];
        const relicB = handB[trade.bRelicIndex];

        applyHandOver(s, trade.aId, relicA, trade.aPower);
        applyHandOver(s, trade.bId, relicB, trade.bPower);

        handA[trade.aRelicIndex] = relicB;
        handB[trade.bRelicIndex] = relicA;
        forget(s, trade.aId, relicA.uid);
        forget(s, trade.bId, relicB.uid);

        const side = (r: RelicInstance): TradeSide => ({
          uid: r.uid,
          name: r.name,
          icon: r.icon,
          pure: r.pure,
          readAsPure: r.readAsPure,
        });
        const tradeRecord: RoundTrade = {
          round: s.round,
          aId: trade.aId,
          bId: trade.bId,
          a: side(relicA),
          b: side(relicB),
        };
        s.roundTrades.push(tradeRecord);
        s.allTrades.push(tradeRecord);
        s.lastTrades[trade.aId] = {
          seq: s.nextOfferId++,
          partnerId: trade.bId,
          gave: { name: relicA.name, icon: relicA.icon },
          got: { name: relicB.name, icon: relicB.icon },
        };
        s.lastTrades[trade.bId] = {
          seq: s.nextOfferId++,
          partnerId: trade.aId,
          gave: { name: relicB.name, icon: relicB.icon },
          got: { name: relicA.name, icon: relicA.icon },
        };
        delete s.offerErrors[trade.aId];
        delete s.offerErrors[trade.bId];
        delete s.notices[trade.aId];
        delete s.notices[trade.bId];
        s.promenadeReady = s.promenadeReady.filter((id) => id !== trade.aId && id !== trade.bId);
        return;
      }

      if (action.type === 'promenadeReady') {
        if (isInActiveTrade(s, playerId)) return;
        if (tradesForPlayer(s, playerId).length < s.tradeTarget) return;
        delete s.offerErrors[playerId];
        if (!s.promenadeReady.includes(playerId)) s.promenadeReady.push(playerId);
        // Cancel dangling outgoing offer once player signals they are ready.
        s.pendingOffers = s.pendingOffers.filter((o) => o.fromId !== playerId);
        if (allActiveIn(s, s.promenadeReady)) finishPromenade(s, ctx);
        return;
      }
    }

    if (s.phase === 'offering' && (action.type === 'deposit' || action.type === 'inspect')) {
      if (playerId in s.offerChoices) return;
      s.offerChoices[playerId] =
        action.type === 'deposit' ? { kind: 'deposit', index: action.choice } : { kind: 'inspect', index: action.relicIndex };
      if (allActiveKeys(s, s.offerChoices)) finishOffering(s, ctx);
      return;
    }

    if (s.phase === 'audience' && action.type === 'audienceReady') {
      if (!s.audienceReady.includes(playerId)) s.audienceReady.push(playerId);
      if (allActiveIn(s, s.audienceReady)) startVeto(s, ctx);
      return;
    }

    if (s.phase === 'veto' && action.type === 'vetoVote') {
      if (playerId in s.vetoVotes) return;
      if (action.target !== 'skip') {
        if (!s.playerIds.includes(action.target)) return;
        if (s.gone.includes(action.target)) return;
        if (action.target === s.lastDisgracedId) return;
      }
      s.vetoVotes[playerId] = action.target;
      if (allActiveKeys(s, s.vetoVotes)) finishVeto(s, ctx);
    }
  },

  onTimer(s, ctx, key) {
    if (key === 'role' && s.phase === 'role') {
      startRoundPromenade(s, ctx);
    } else if (key === 'promenade' && s.phase === 'promenade') {
      finishPromenade(s, ctx);
    } else if (key === 'offering' && s.phase === 'offering') {
      finishOffering(s, ctx);
    } else if (key === 'audience' && s.phase === 'audience') {
      startVeto(s, ctx);
    } else if (key === 'veto' && s.phase === 'veto') {
      finishVeto(s, ctx);
    } else if (key === 'veto-reveal' && s.phase === 'veto-reveal') {
      if (s.lastVeto?.princeCaught) {
        enterVerdict(s, ctx, 'usurpers', 'prince-vetoed');
      } else if (s.round >= s.maxRounds) {
        enterVerdict(s, ctx, 'usurpers', 'round-limit');
      } else {
        startRoundPromenade(s, ctx);
      }
    } else if (key === 'verdict' && s.phase === 'verdict') {
      s.phase = 'done';
      clearAllTimers(ctx);
    }
  },

  onPlayerLeave(s, ctx, playerId) {
    if (!s.playerIds.includes(playerId) || s.gone.includes(playerId)) return;
    s.gone.push(playerId);
    // Tell whoever was mid-trade or had an offer open with the leaver.
    const leftNotice = `${s.names[playerId]} left the court.`;
    for (const o of s.pendingOffers) {
      if (o.fromId === playerId) setNotice(s, o.toId, leftNotice);
      else if (o.toId === playerId) setNotice(s, o.fromId, leftNotice);
    }
    for (const t of s.activeTrades) {
      if (t.aId === playerId) setNotice(s, t.bId, leftNotice);
      else if (t.bId === playerId) setNotice(s, t.aId, leftNotice);
    }
    s.pendingOffers = s.pendingOffers.filter((o) => o.fromId !== playerId && o.toId !== playerId);
    s.activeTrades = s.activeTrades.filter((t) => t.aId !== playerId && t.bId !== playerId);

    if (s.phase === 'promenade' && allActiveIn(s, s.promenadeReady)) {
      finishPromenade(s, ctx);
    } else if (s.phase === 'offering' && allActiveKeys(s, s.offerChoices)) {
      finishOffering(s, ctx);
    } else if (s.phase === 'audience' && allActiveIn(s, s.audienceReady)) {
      startVeto(s, ctx);
    } else if (s.phase === 'veto' && allActiveKeys(s, s.vetoVotes)) {
      finishVeto(s, ctx);
    }
  },

  onPlayerReturn(s, _ctx, playerId) {
    s.gone = s.gone.filter((id) => id !== playerId);
  },

  view(s, viewer): CourtView {
    const phaseMs = phaseDurationMs(s);
    const deadline = s.phase === 'done' ? null : s.phaseStart + phaseMs;
    const over = s.phase === 'verdict' || s.phase === 'done';
    const usurperCount = usurperCountFor(s.playerIds.length);

    return {
      phase: s.phase,
      round: s.round,
      maxRounds: s.maxRounds,
      deadline,
      phaseMs,
      players: s.playerIds,
      gone: s.gone,
      loyalistCount: s.playerIds.length - usurperCount,
      usurperCount,
      pureTarget: s.pureTarget,
      cursedTarget: s.cursedTarget,
      tradeTarget: s.tradeTarget,
      vaultPure: s.vaultPure,
      vaultCursed: s.vaultCursed,
      tradeCount: s.roundTrades.length,
      promenadeReady: s.promenadeReady,
      submittedPlayers: Object.keys(s.offerChoices),
      audienceReady: s.audienceReady,
      votedPlayers: Object.keys(s.vetoVotes),
      lastDisgracedId: s.lastDisgracedId,
      lastOffering: s.lastOffering,
      lastVeto: s.lastVeto,
      winner: s.winner,
      winReason: s.winReason,
      revealedRoles: over ? { ...s.roles } : null,
      revealedTeams: over ? { ...s.teams } : null,
      story: over ? buildStory(s) : null,
      you: viewer.kind === 'player' && s.playerIds.includes(viewer.id) ? playerView(s, viewer.id) : null,
    };
  },

  result(s) {
    if (s.phase !== 'done') return null;
    const reasonText: Record<WinReason, string> = {
      'pure-target': `Loyalists filled the Royal Vault (${s.vaultPure}/${s.pureTarget} Pure)!`,
      'cursed-target': `Usurpers corrupted the Royal Vault (${s.vaultCursed}/${s.cursedTarget} Cursed)!`,
      'prince-vetoed': 'Usurpers trapped the Crowned Prince in a Royal Veto!',
      'round-limit': 'Time ran out before the Royal Vault could be purified, so the Usurpers win!',
    };
    return {
      scores: { ...s.scores },
      summary: s.winReason ? reasonText[s.winReason] : 'Court adjourned.',
    };
  },

  bot: {
    act(view, rng, me) {
      const v = view as CourtView;
      const you = v.you;
      if (!you) return null;
      const usurper = you.team === 'usurpers';

      if (v.phase === 'promenade') {
        if (you.activeTrade) {
          if (you.activeTrade.myPicked !== null) return null;
          const [a, b] = you.hand;
          // Usurpers keep their Cursed relics; Loyalists send away a relic they know is Cursed, and keep one they know is Pure.
          let index: 0 | 1 = rng.chance(0.5) ? 0 : 1;
          if (usurper) {
            if (a.mark === 'pure' && b.mark !== 'pure') index = 0;
            else if (b.mark === 'pure' && a.mark !== 'pure') index = 1;
          } else if (a.mark === 'cursed' && b.mark !== 'cursed') index = 0;
          else if (b.mark === 'cursed' && a.mark !== 'cursed') index = 1;
          else if (a.mark === 'pure' && b.mark !== 'pure') index = 1;
          else if (b.mark === 'pure' && a.mark !== 'pure') index = 0;
          return {
            type: 'pickTradeRelic',
            round: v.round,
            tradeId: you.activeTrade.id,
            relicIndex: index,
            ...(you.canBless && rng.chance(0.6) ? { bless: true } : {}),
            // The Defiler curses about half the time, and likelier when the relic he hands over is Pure.
            ...(you.canCurse && rng.chance(you.hand[index].mark === 'pure' ? 0.7 : 0.3) ? { curse: true } : {}),
          };
        }

        if (you.incomingOffers.length > 0) {
          const offer = you.incomingOffers[0];
          return {
            type: 'respondTrade',
            round: v.round,
            offerId: offer.id,
            accept: !you.partnerIdsThisRound.includes(offer.fromId),
          };
        }

        const eligible = v.players.filter(
          (id) => id !== me && !v.gone.includes(id) && !you.partnerIdsThisRound.includes(id),
        );
        if (you.tradesThisRound < v.tradeTarget && !you.outgoingOffer && eligible.length > 0) {
          return { type: 'offerTrade', round: v.round, toId: rng.pick(eligible) };
        }

        if (you.tradesThisRound >= v.tradeTarget && !v.promenadeReady.includes(me)) {
          if (eligible.length > 0 && !you.outgoingOffer && rng.chance(0.25)) {
            return { type: 'offerTrade', round: v.round, toId: rng.pick(eligible) };
          }
          return { type: 'promenadeReady', round: v.round };
        }
        return null;
      }

      if (v.phase === 'offering' && you.myChoice === null) {
        const [a, b] = you.hand;
        const marks = [a.mark, b.mark];
        const want: RelicMark = usurper ? 'cursed' : 'pure';
        const avoid: RelicMark = usurper ? null : 'cursed';
        const wanted = marks.findIndex((m) => m === want);
        if (wanted === 0 || wanted === 1) return { type: 'deposit', round: v.round, choice: wanted };
        if (!usurper && a.mark === null && b.mark === null && rng.chance(0.3)) {
          return { type: 'inspect', round: v.round, relicIndex: rng.chance(0.5) ? 0 : 1 };
        }
        const options = ([0, 1] as const).filter((i) => marks[i] !== avoid);
        return { type: 'deposit', round: v.round, choice: options.length ? rng.pick(options) : 0 };
      }

      if (v.phase === 'audience' && !v.audienceReady.includes(me)) {
        return { type: 'audienceReady', round: v.round };
      }

      if (v.phase === 'veto' && you.myVote === null) {
        const candidates = v.players.filter((id) => id !== me && id !== v.lastDisgracedId && !v.gone.includes(id));
        if (candidates.length > 0 && rng.chance(0.35)) {
          return { type: 'vetoVote', round: v.round, target: rng.pick(candidates) };
        }
        return { type: 'vetoVote', round: v.round, target: 'skip' };
      }

      return null;
    },
  },
});
