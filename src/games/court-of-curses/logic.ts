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
    choice: z.union([z.literal(0), z.literal(1), z.literal('hold')]),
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
  { key: 'maxRounds', label: 'Max rounds', hint: 'Usurpers win if time runs out', min: 5, max: 10, step: 1 },
  { key: 'promenadeSeconds', label: 'Promenade time', hint: 'Trading mingle per round', min: 60, max: 180, step: 15, unit: 's' },
  { key: 'audienceSeconds', label: 'Audience time', hint: 'Debate before the Royal Veto', min: 60, max: 180, step: 15, unit: 's' },
];

export interface RelicInstance {
  uid: number;
  name: string;
  icon: RelicIcon;
  pure: boolean;
  /** True if Loyalist info roles read it as Pure (can differ from `pure` via Illusionist). */
  readAsPure: boolean;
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
}

interface RoundTrade {
  round: number;
  aId: string;
  bId: string;
  aSentUid: number;
  aSentName: string;
  aSentIcon: RelicIcon;
  aSentReadAsPure: boolean;
  bSentUid: number;
  bSentName: string;
  bSentIcon: RelicIcon;
  bSentReadAsPure: boolean;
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

interface ClueEntry {
  round: number;
  playerId: string;
  shadowSense: number | null;
  roleClue: { kind: RoleClue['kind']; text: string } | null;
}

interface HeldEntry {
  round: number;
  playerId: string;
}

interface RoundSummary {
  round: number;
  pureAdded: number;
  cursedAdded: number;
  depositedCount: number;
  heldCount: number;
  tradeCount: number;
}

interface VetoOutcome {
  round: number;
  targetId: string | null;
  princeCaught: boolean;
  destroyedPure: number;
  destroyedCursed: number;
  votes: Record<string, string>;
}

export interface RoleClue {
  kind: 'blesser' | 'wizard' | 'appraiser' | 'medium' | 'spy' | 'hypnotist';
  text: string;
  /** Used by bots to make informed offering picks without leaking raw state. */
  knownPureNames?: string[];
  knownCursedNames?: string[];
}

export interface CourtState {
  playerIds: string[];
  names: Record<string, string>;
  gone: string[];
  codes: Record<string, string>;
  roles: Record<string, RoleId>;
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
  senseTarget: number;
  vaultPure: number;
  vaultCursed: number;

  pendingOffers: PendingOffer[];
  activeTrades: ActiveTrade[];
  roundTrades: RoundTrade[];
  allTrades: RoundTrade[];
  offerErrors: Record<string, { seq: number; text: string }>;
  promenadeReady: string[];
  offerChoices: Record<string, 0 | 1 | 'hold'>;
  audienceReady: string[];
  vetoVotes: Record<string, string>;

  shadowSense: Record<string, number | null>;
  roleClues: Record<string, RoleClue | null>;
  clueHistory: ClueEntry[];
  vaultHistory: VaultEntry[];
  heldHistory: HeldEntry[];
  lastDisgracedId: string | null;
  lastOffering: RoundSummary | null;
  lastVeto: VetoOutcome | null;

  winner: Team | null;
  winReason: WinReason | null;
  scores: Record<string, number>;
}

export interface PublicRelic {
  name: string;
  icon: RelicIcon;
}

export interface PlayerView {
  role: RoleId;
  team: Team;
  roleName: string;
  roleSummary: string;
  cardDetail: string;
  code: string;
  hand: [PublicRelic, PublicRelic];
  tradesThisRound: number;
  partnerIdsThisRound: string[];
  outgoingOffer: { id: number; toId: string } | null;
  incomingOffers: { id: number; fromId: string }[];
  activeTrade: { id: number; partnerId: string; myPicked: 0 | 1 | null; partnerPicked: boolean } | null;
  offerError: { seq: number; text: string } | null;
  shadowSense: number | null;
  roleClue: RoleClue | null;
  myChoice: 0 | 1 | 'hold' | null;
  myVote: string | null;
  tradeLog: {
    round: number;
    partnerId: string;
    sent: string;
    sentIcon: RelicIcon;
    received: string;
    receivedIcon: RelicIcon;
  }[];
  vaultReceipts: { round: number; name: string; icon: RelicIcon; pure: boolean; points: number; destroyedRound: number | null }[];
  roundClues: {
    round: number;
    shadowSense: number | null;
    roleClue: { kind: RoleClue['kind']; text: string } | null;
  }[];
  heldRounds: number[];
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
  senseTarget: number;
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
  you: PlayerView | null;
}

export function roleTeam(role: RoleId): Team {
  return ROLES[role].team;
}

/** Usurper count scales at ~2/5s (40%, strictly below majority) from 5 to 25 players. */
export function usurperCountFor(n: number): number {
  return Math.max(2, Math.floor((n * 2) / 5));
}

export function senseTargetFor(n: number): number {
  return n <= 7 ? 2 : 3;
}

export function vaultTargetsFor(n: number): { pureTarget: number; cursedTarget: number } {
  return {
    pureTarget: n * 2,
    cursedTarget: Math.round(n * 2.2),
  };
}

/** Assigns Loyalist and Usurper roles for `n` players (`5..25`). */
export function assignRoles(playerIds: string[], rng: Rng): Record<string, RoleId> {
  const n = playerIds.length;
  const uCount = usurperCountFor(n);
  const lCount = n - uCount;

  const loyalPool: RoleId[] = ['prince', 'blesser'];
  const lInfoCycle: RoleId[] = rng.shuffle(['wizard', 'appraiser', 'medium']);
  for (let i = 0; loyalPool.length < lCount; i++) {
    if (i < lInfoCycle.length) {
      loyalPool.push(lInfoCycle[i]);
    } else {
      const extraCycle: RoleId[] = ['blesser', 'wizard', 'appraiser', 'medium'];
      loyalPool.push(extraCycle[(i - lInfoCycle.length) % extraCycle.length]);
    }
  }

  const usurperPool: RoleId[] = ['defiler'];
  const uSupportCycle: RoleId[] = rng.shuffle(['spy', 'illusionist', 'hypnotist']);
  for (let i = 0; usurperPool.length < uCount; i++) {
    if (i < uSupportCycle.length) {
      usurperPool.push(uSupportCycle[i]);
    } else {
      const extraU: RoleId[] = ['defiler', 'illusionist', 'spy', 'hypnotist'];
      usurperPool.push(extraU[(i - uSupportCycle.length) % extraU.length]);
    }
  }

  const shuffledRoles = rng.shuffle([...loyalPool, ...usurperPool]);
  const out: Record<string, RoleId> = {};
  playerIds.forEach((id, idx) => {
    out[id] = shuffledRoles[idx];
  });
  return out;
}

function generateCodes(players: readonly { id: string; isBot: boolean }[], rng: Rng): Record<string, string> {
  const used = new Set<string>();
  const out: Record<string, string> = {};
  let botNum = 1;

  for (const p of players) {
    if (p.isBot) {
      let code = `B${botNum++}`;
      while (used.has(code)) code = `B${botNum++}`;
      used.add(code);
      out[p.id] = code;
      continue;
    }

    let code = '';
    while (!code) {
      const a = CODE_ALPHA[rng.int(0, CODE_ALPHA.length - 1)];
      const b = CODE_ALPHA[rng.int(0, CODE_ALPHA.length - 1)];
      const candidate = `${a}${b}`;
      if (!used.has(candidate)) code = candidate;
    }
    used.add(code);
    out[p.id] = code;
  }
  return out;
}

function drawRelicTemplate(s: CourtState, rng: Rng) {
  if (s.deckIndex >= s.deckOrder.length) {
    s.deckOrder = rng.shuffle(RELIC_POOL.map((_, i) => i));
    s.deckIndex = 0;
  }
  return RELIC_POOL[s.deckOrder[s.deckIndex++]];
}

export function drawReplacementPureChance(s: CourtState): number {
  const purePct = s.vaultPure / Math.max(1, s.pureTarget);
  const cursedPct = s.vaultCursed / Math.max(1, s.cursedTarget);
  const gap = purePct - cursedPct;
  return Math.max(0.25, Math.min(0.75, 0.5 - gap * 0.45));
}

function createRelic(s: CourtState, rng: Rng, pure: boolean): RelicInstance {
  const tpl = drawRelicTemplate(s, rng);
  return {
    uid: s.nextUid++,
    name: tpl.name,
    icon: tpl.icon,
    pure,
    readAsPure: pure,
  };
}

function activePlayers(s: CourtState): string[] {
  return s.playerIds.filter((id) => !s.gone.includes(id));
}

function readsAsShadow(role: RoleId): boolean {
  if (role === 'prince') return true;
  if (role === 'illusionist') return false;
  return roleTeam(role) === 'usurpers';
}

function tradesForPlayer(s: CourtState, pid: string): RoundTrade[] {
  return s.roundTrades.filter((t) => t.aId === pid || t.bId === pid);
}

function partnerOfTrade(t: RoundTrade, pid: string): string {
  return t.aId === pid ? t.bId : t.aId;
}

function receivedOfTrade(t: RoundTrade, pid: string): { uid: number; name: string; icon: RelicIcon; readAsPure: boolean } {
  return t.aId === pid
    ? { uid: t.bSentUid, name: t.bSentName, icon: t.bSentIcon, readAsPure: t.bSentReadAsPure }
    : { uid: t.aSentUid, name: t.aSentName, icon: t.aSentIcon, readAsPure: t.aSentReadAsPure };
}

function sentOfTrade(t: RoundTrade, pid: string): { uid: number; name: string; icon: RelicIcon } {
  return t.aId === pid
    ? { uid: t.aSentUid, name: t.aSentName, icon: t.aSentIcon }
    : { uid: t.bSentUid, name: t.bSentName, icon: t.bSentIcon };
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

function startRoundPromenade(s: CourtState, ctx: GameCtx): void {
  clearAllTimers(ctx);
  s.round++;
  s.phase = 'promenade';
  s.phaseStart = ctx.now();
  s.pendingOffers = [];
  s.activeTrades = [];
  s.roundTrades = [];
  s.offerErrors = {};
  s.promenadeReady = [];
  s.offerChoices = {};
  s.audienceReady = [];
  s.vetoVotes = {};
  s.shadowSense = {};
  s.roleClues = {};
  ctx.setTimer('promenade', s.promenadeMs);
}

function findRelicInHands(s: CourtState, uid: number): RelicInstance | null {
  for (const pid of s.playerIds) {
    const hand = s.hands[pid];
    if (!hand) continue;
    if (hand[0].uid === uid) return hand[0];
    if (hand[1].uid === uid) return hand[1];
  }
  return null;
}

function applyOutgoingTradePower(role: RoleId, relic: RelicInstance): void {
  if (role === 'defiler') {
    relic.pure = false;
    relic.readAsPure = false;
  } else if (role === 'illusionist') {
    relic.readAsPure = true;
  }
}

function isInActiveTrade(s: CourtState, pid: string): boolean {
  return s.activeTrades.some((t) => t.aId === pid || t.bId === pid);
}

function finishPromenade(s: CourtState, ctx: GameCtx): void {
  clearAllTimers(ctx);
  s.pendingOffers = [];
  s.activeTrades = [];

  // 1. Resolve Blessers with a full Sense Bar: 1 random Cursed outgoing relic turns Pure.
  const cleansedUids = new Set<number>();
  for (const pid of s.playerIds) {
    if (s.roles[pid] !== 'blesser') continue;
    const trades = tradesForPlayer(s, pid);
    if (trades.length < s.senseTarget) continue;

    const cursedOutgoing: { uid: number; relic: RelicInstance }[] = [];
    for (const t of trades) {
      const sent = sentOfTrade(t, pid);
      const relic = findRelicInHands(s, sent.uid);
      if (relic && !relic.pure) {
        cursedOutgoing.push({ uid: sent.uid, relic });
      }
    }
    if (cursedOutgoing.length > 0) {
      const pick = ctx.rng.pick(cursedOutgoing);
      pick.relic.pure = true;
      pick.relic.readAsPure = true;
      cleansedUids.add(pick.uid);
    }
  }

  // Update trade read snapshots if a Blesser cleansed that exact relic at the bell.
  if (cleansedUids.size > 0) {
    for (const t of s.roundTrades) {
      if (cleansedUids.has(t.aSentUid)) t.aSentReadAsPure = true;
      if (cleansedUids.has(t.bSentUid)) t.bSentReadAsPure = true;
    }
  }

  // 2. Compute Shadow Sense and Role Readouts for every player who filled their Sense Bar.
  for (const pid of s.playerIds) {
    const trades = tradesForPlayer(s, pid);
    if (trades.length < s.senseTarget) {
      s.shadowSense[pid] = null;
      s.roleClues[pid] = null;
      s.clueHistory.push({ round: s.round, playerId: pid, shadowSense: null, roleClue: null });
      continue;
    }
    const partners = trades.map((t) => partnerOfTrade(t, pid));
    const shadows = partners.filter((id) => readsAsShadow(s.roles[id])).length;
    s.shadowSense[pid] = shadows;

    const role = s.roles[pid];
    const received = trades.map((t) => ({ ...receivedOfTrade(t, pid), fromId: partnerOfTrade(t, pid) }));

    if (role === 'blesser') {
      const blessedAny = trades.some((t) => cleansedUids.has(sentOfTrade(t, pid).uid));
      s.roleClues[pid] = {
        kind: 'blesser',
        text: blessedAny
          ? 'Your blessing purified 1 Cursed relic you traded away.'
          : 'Every relic you traded away was already Pure.',
      };
    } else if (role === 'wizard') {
      const pureCount = received.filter((r) => r.readAsPure).length;
      const cursedCount = received.length - pureCount;
      s.roleClues[pid] = {
        kind: 'wizard',
        text: `Relics received this round: ${pureCount} Pure, ${cursedCount} Cursed.`,
        knownPureNames: pureCount === received.length ? received.map((r) => r.name) : undefined,
        knownCursedNames: cursedCount === received.length ? received.map((r) => r.name) : undefined,
      };
    } else if (role === 'appraiser') {
      const pick = ctx.rng.pick(received);
      const status = pick.readAsPure ? 'Pure' : 'Cursed';
      s.roleClues[pid] = {
        kind: 'appraiser',
        text: `${pick.name} (from ${s.names[pick.fromId]}) reads ${status}.`,
        knownPureNames: pick.readAsPure ? [pick.name] : undefined,
        knownCursedNames: pick.readAsPure ? undefined : [pick.name],
      };
    } else if (role === 'medium') {
      const last = received[received.length - 1];
      const status = last.readAsPure ? 'Pure' : 'Cursed';
      s.roleClues[pid] = {
        kind: 'medium',
        text: `Final relic received (${last.name} from ${s.names[last.fromId]}) reads ${status}.`,
        knownPureNames: last.readAsPure ? [last.name] : undefined,
        knownCursedNames: last.readAsPure ? undefined : [last.name],
      };
    } else if (role === 'spy') {
      const partnerId = ctx.rng.pick(partners);
      s.roleClues[pid] = {
        kind: 'spy',
        text: `${s.names[partnerId]} is ${ROLES[s.roles[partnerId]].name}.`,
      };
    } else if (role === 'hypnotist') {
      const roleNames = ctx.rng.shuffle(partners.map((id) => ROLES[s.roles[id]].name));
      s.roleClues[pid] = {
        kind: 'hypnotist',
        text: `Partners traded with: ${roleNames.join(', ')}.`,
      };
    } else {
      s.roleClues[pid] = null;
    }

    const clue = s.roleClues[pid];
    s.clueHistory.push({
      round: s.round,
      playerId: pid,
      shadowSense: shadows,
      roleClue: clue ? { kind: clue.kind, text: clue.text } : null,
    });
  }

  s.phase = 'offering';
  s.phaseStart = ctx.now();
  ctx.setTimer('offering', OFFERING_MS);
}

function finalizeScores(s: CourtState): void {
  const scores: Record<string, number> = {};
  for (const pid of s.playerIds) {
    scores[pid] = s.winner && roleTeam(s.roles[pid]) === s.winner ? 10 : 0;
  }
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

  const depositors: { pid: string; relicIndex: 0 | 1 }[] = [];
  for (const pid of s.playerIds) {
    const choice = s.offerChoices[pid] ?? 'hold';
    if (choice === 'hold') {
      s.heldHistory.push({ round: s.round, playerId: pid });
      continue;
    }
    const hand = s.hands[pid];
    const relic = hand[choice];
    const isPrincePure = s.roles[pid] === 'prince' && relic.pure;
    const points = isPrincePure ? 2 : 1;

    if (relic.pure) {
      s.vaultPure += points;
      pureAdded += points;
    } else {
      s.vaultCursed += 1;
      cursedAdded += 1;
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
    depositors.push({ pid, relicIndex: choice });
  }

  // Draw replacement relics after tallying so rubber-band odds use updated Vault state.
  const pureChance = drawReplacementPureChance(s);
  for (const { pid, relicIndex } of depositors) {
    const nextRelic = createRelic(s, ctx.rng, ctx.rng.chance(pureChance));
    s.hands[pid][relicIndex] = nextRelic;
  }

  const active = activePlayers(s);
  const depositorSet = new Set(depositors.map((d) => d.pid));
  const heldCount = active.filter((id) => !depositorSet.has(id)).length;

  s.lastOffering = {
    round: s.round,
    pureAdded,
    cursedAdded,
    depositedCount: depositors.length,
    heldCount,
    tradeCount: s.roundTrades.length,
  };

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

  if (vetoedId) {
    if (s.roles[vetoedId] === 'prince') {
      princeCaught = true;
    } else {
      s.lastDisgracedId = vetoedId;
      for (const entry of s.vaultHistory) {
        if (entry.playerId === vetoedId && entry.destroyedRound === null) {
          entry.destroyedRound = s.round;
          if (entry.pure) destroyedPure += entry.points;
          else destroyedCursed += entry.points;
        }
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
    maxRounds: 8,
    promenadeSeconds: 120,
    audienceSeconds: 120,
  },
  settingsFields,
  actionSchema,

  setup(ctx, players, settings) {
    const playerIds = players.map((p) => p.id);
    const names = Object.fromEntries(players.map((p) => [p.id, p.name]));
    const codes = generateCodes(players, ctx.rng);
    const roles = assignRoles(playerIds, ctx.rng);
    const { pureTarget, cursedTarget } = vaultTargetsFor(playerIds.length);
    const senseTarget = senseTargetFor(playerIds.length);

    const s: CourtState = {
      playerIds,
      names,
      gone: [],
      codes,
      roles,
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
      senseTarget,
      vaultPure: 0,
      vaultCursed: 0,

      pendingOffers: [],
      activeTrades: [],
      roundTrades: [],
      allTrades: [],
      offerErrors: {},
      promenadeReady: [],
      offerChoices: {},
      audienceReady: [],
      vetoVotes: {},

      shadowSense: {},
      roleClues: {},
      clueHistory: [],
      vaultHistory: [],
      heldHistory: [],
      lastDisgracedId: null,
      lastOffering: null,
      lastVeto: null,

      winner: null,
      winReason: null,
      scores: Object.fromEntries(playerIds.map((id) => [id, 0])),
    };

    // Every player starts with 1 Pure and 1 Cursed relic in shuffled hand order.
    for (const pid of playerIds) {
      const pair = ctx.rng.shuffle([createRelic(s, ctx.rng, true), createRelic(s, ctx.rng, false)]);
      s.hands[pid] = [pair[0], pair[1]];
    }

    ctx.setTimer('role', ROLE_MS);
    return s;
  },

  onAction(s, ctx, playerId, action) {
    if (!s.playerIds.includes(playerId) || s.gone.includes(playerId)) return;
    if (action.round !== s.round && !(s.phase === 'role' && action.round === 0)) return;

    if (s.phase === 'promenade') {
      if (action.round !== s.round) return;

      if (action.type === 'offerTrade') {
        if (isInActiveTrade(s, playerId)) return;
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
          s.offerErrors[playerId] = {
            seq: s.nextOfferId++,
            text: `Already traded with ${s.names[toId]} this round.`,
          };
          return;
        }

        delete s.offerErrors[playerId];
        // Replace any previous outgoing offer from this player.
        s.pendingOffers = s.pendingOffers.filter((o) => o.fromId !== playerId);
        s.pendingOffers.push({
          id: s.nextOfferId++,
          fromId: playerId,
          toId,
        });
        s.promenadeReady = s.promenadeReady.filter((id) => id !== playerId);
        return;
      }

      if (action.type === 'cancelTrade') {
        delete s.offerErrors[playerId];
        s.pendingOffers = s.pendingOffers.filter((o) => o.fromId !== playerId);
        s.activeTrades = s.activeTrades.filter((t) => t.aId !== playerId && t.bId !== playerId);
        return;
      }

      if (action.type === 'respondTrade') {
        delete s.offerErrors[playerId];
        const idx = s.pendingOffers.findIndex((o) => o.id === action.offerId && o.toId === playerId);
        if (idx === -1) return;
        const offer = s.pendingOffers[idx];
        s.pendingOffers.splice(idx, 1);
        if (!action.accept) return;
        if (s.gone.includes(offer.fromId)) {
          s.offerErrors[playerId] = { seq: s.nextOfferId++, text: `${s.names[offer.fromId]} stepped out.` };
          return;
        }
        if (isInActiveTrade(s, playerId) || isInActiveTrade(s, offer.fromId)) return;

        const alreadyTraded = s.roundTrades.some(
          (t) => (t.aId === offer.fromId && t.bId === playerId) || (t.aId === playerId && t.bId === offer.fromId),
        );
        if (alreadyTraded) {
          s.offerErrors[playerId] = {
            seq: s.nextOfferId++,
            text: `Already traded with ${s.names[offer.fromId]} this round.`,
          };
          return;
        }

        // Clear any other pending offers involving either participant while they pick relics.
        s.pendingOffers = s.pendingOffers.filter(
          (o) =>
            o.fromId !== playerId &&
            o.toId !== playerId &&
            o.fromId !== offer.fromId &&
            o.toId !== offer.fromId,
        );
        s.promenadeReady = s.promenadeReady.filter((id) => id !== offer.fromId && id !== playerId);
        s.activeTrades.push({
          id: s.nextOfferId++,
          aId: offer.fromId,
          bId: playerId,
          aRelicIndex: null,
          bRelicIndex: null,
        });
        return;
      }

      if (action.type === 'pickTradeRelic') {
        const idx = s.activeTrades.findIndex(
          (t) => t.id === action.tradeId && (t.aId === playerId || t.bId === playerId),
        );
        if (idx === -1) return;
        const trade = s.activeTrades[idx];
        if (trade.aId === playerId) trade.aRelicIndex = action.relicIndex;
        else trade.bRelicIndex = action.relicIndex;

        if (trade.aRelicIndex === null || trade.bRelicIndex === null) return;

        s.activeTrades.splice(idx, 1);
        const handA = s.hands[trade.aId];
        const handB = s.hands[trade.bId];
        const relicA = handA[trade.aRelicIndex];
        const relicB = handB[trade.bRelicIndex];

        applyOutgoingTradePower(s.roles[trade.aId], relicA);
        applyOutgoingTradePower(s.roles[trade.bId], relicB);

        handA[trade.aRelicIndex] = relicB;
        handB[trade.bRelicIndex] = relicA;

        const tradeRecord: RoundTrade = {
          round: s.round,
          aId: trade.aId,
          bId: trade.bId,
          aSentUid: relicA.uid,
          aSentName: relicA.name,
          aSentIcon: relicA.icon,
          aSentReadAsPure: relicA.readAsPure,
          bSentUid: relicB.uid,
          bSentName: relicB.name,
          bSentIcon: relicB.icon,
          bSentReadAsPure: relicB.readAsPure,
        };
        s.roundTrades.push(tradeRecord);
        s.allTrades.push(tradeRecord);
        delete s.offerErrors[trade.aId];
        delete s.offerErrors[trade.bId];
        s.promenadeReady = s.promenadeReady.filter((id) => id !== trade.aId && id !== trade.bId);
        return;
      }

      if (action.type === 'promenadeReady') {
        if (isInActiveTrade(s, playerId)) return;
        if (tradesForPlayer(s, playerId).length < s.senseTarget) return;
        delete s.offerErrors[playerId];
        if (!s.promenadeReady.includes(playerId)) s.promenadeReady.push(playerId);
        // Cancel dangling outgoing offer once player signals they are ready.
        s.pendingOffers = s.pendingOffers.filter((o) => o.fromId !== playerId);
        if (allActiveIn(s, s.promenadeReady)) finishPromenade(s, ctx);
        return;
      }
    }

    if (s.phase === 'offering' && action.type === 'deposit' && action.round === s.round) {
      if (playerId in s.offerChoices) return;
      s.offerChoices[playerId] = action.choice;
      if (allActiveKeys(s, s.offerChoices)) finishOffering(s, ctx);
      return;
    }

    if (s.phase === 'audience' && action.type === 'audienceReady' && action.round === s.round) {
      if (!s.audienceReady.includes(playerId)) s.audienceReady.push(playerId);
      if (allActiveIn(s, s.audienceReady)) startVeto(s, ctx);
      return;
    }

    if (s.phase === 'veto' && action.type === 'vetoVote' && action.round === s.round) {
      if (playerId in s.vetoVotes) return;
      if (action.target !== 'skip') {
        if (!s.playerIds.includes(action.target)) return;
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
    const revealedRoles = s.phase === 'verdict' || s.phase === 'done' ? { ...s.roles } : null;
    const usurperCount = usurperCountFor(s.playerIds.length);
    const loyalistCount = s.playerIds.length - usurperCount;

    let you: PlayerView | null = null;
    if (viewer.kind === 'player' && s.playerIds.includes(viewer.id)) {
      const pid = viewer.id;
      const role = s.roles[pid];
      const meta = ROLES[role];
      const hand = s.hands[pid];
      const roundTrades = tradesForPlayer(s, pid);
      const out = s.pendingOffers.find((o) => o.fromId === pid);
      const inc = s.pendingOffers.filter((o) => o.toId === pid);
      const active = s.activeTrades.find((t) => t.aId === pid || t.bId === pid);

      you = {
        role,
        team: meta.team,
        roleName: meta.name,
        roleSummary: meta.summary,
        cardDetail: meta.cardDetail,
        code: s.codes[pid],
        hand: [
          { name: hand[0].name, icon: hand[0].icon },
          { name: hand[1].name, icon: hand[1].icon },
        ],
        tradesThisRound: roundTrades.length,
        partnerIdsThisRound: roundTrades.map((t) => partnerOfTrade(t, pid)),
        outgoingOffer: out
          ? { id: out.id, toId: out.toId }
          : null,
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
        shadowSense: s.phase === 'offering' || s.phase === 'audience' || s.phase === 'veto'
          ? (s.shadowSense[pid] ?? null)
          : null,
        roleClue: s.phase === 'offering' || s.phase === 'audience' || s.phase === 'veto'
          ? (s.roleClues[pid] ?? null)
          : null,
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
        roundClues: s.clueHistory
          .filter((c) => c.playerId === pid)
          .map((c) => ({
            round: c.round,
            shadowSense: c.shadowSense,
            roleClue: c.roleClue,
          })),
        heldRounds: s.heldHistory
          .filter((h) => h.playerId === pid)
          .map((h) => h.round),
      };
    }

    return {
      phase: s.phase,
      round: s.round,
      maxRounds: s.maxRounds,
      deadline,
      phaseMs,
      players: s.playerIds,
      gone: s.gone,
      loyalistCount,
      usurperCount,
      pureTarget: s.pureTarget,
      cursedTarget: s.cursedTarget,
      senseTarget: s.senseTarget,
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
      revealedRoles,
      you,
    };
  },

  result(s) {
    if (s.phase !== 'done') return null;
    const reasonText: Record<WinReason, string> = {
      'pure-target': `Loyalists filled the Royal Vault (${s.vaultPure}/${s.pureTarget} Pure)!`,
      'cursed-target': `Usurpers corrupted the Royal Vault (${s.vaultCursed}/${s.cursedTarget} Cursed)!`,
      'prince-vetoed': 'Usurpers trapped the Crowned Prince in a Royal Veto!',
      'round-limit': 'Time ran out before the Royal Vault could be purified — Usurpers win!',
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

      if (v.phase === 'promenade') {
        if (you.activeTrade) {
          if (you.activeTrade.myPicked === null) {
            return {
              type: 'pickTradeRelic',
              round: v.round,
              tradeId: you.activeTrade.id,
              relicIndex: rng.chance(0.5) ? 0 : 1,
            };
          }
          return null;
        }

        if (you.incomingOffers.length > 0) {
          const offer = you.incomingOffers[0];
          const canTrade = !you.partnerIdsThisRound.includes(offer.fromId);
          return {
            type: 'respondTrade',
            round: v.round,
            offerId: offer.id,
            accept: canTrade,
          };
        }

        const eligible = v.players.filter(
          (id) => id !== me && !v.gone.includes(id) && !you.partnerIdsThisRound.includes(id),
        );

        if (you.tradesThisRound < v.senseTarget && !you.outgoingOffer && eligible.length > 0) {
          return {
            type: 'offerTrade',
            round: v.round,
            toId: rng.pick(eligible),
          };
        }

        if (you.tradesThisRound >= v.senseTarget && !v.promenadeReady.includes(me)) {
          if (eligible.length > 0 && !you.outgoingOffer && rng.chance(0.25)) {
            return {
              type: 'offerTrade',
              round: v.round,
              toId: rng.pick(eligible),
            };
          }
          return { type: 'promenadeReady', round: v.round };
        }
        return null;
      }

      if (v.phase === 'offering' && you.myChoice === null) {
        const clue = you.roleClue;
        if (you.team === 'loyalists' && clue?.knownPureNames?.length) {
          const idx = you.hand.findIndex((r) => clue.knownPureNames!.includes(r.name));
          if (idx === 0 || idx === 1) return { type: 'deposit', round: v.round, choice: idx };
        }
        if (you.team === 'usurpers' && clue?.knownCursedNames?.length) {
          const idx = you.hand.findIndex((r) => clue.knownCursedNames!.includes(r.name));
          if (idx === 0 || idx === 1) return { type: 'deposit', round: v.round, choice: idx };
        }
        if (rng.chance(0.15)) return { type: 'deposit', round: v.round, choice: 'hold' };
        return { type: 'deposit', round: v.round, choice: rng.chance(0.5) ? 0 : 1 };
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
