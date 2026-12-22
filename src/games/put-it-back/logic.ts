// Put It Back: study a painting full of objects, then put your one object back where it was.
// Pure TypeScript: no DOM, no Cloudflare, no Math.random / Date.now.
//
// Rules (also shown in the Rules text of ui.tsx; numbers live in rules.ts):
//  - Each round has three phases: look (all objects shown), place (objects gone; each player is
//    handed one of them and marks where it was, betting on a small, medium or wide ring) and
//    reveal (markers land one by one, worst first).
//  - The true spot inside your ring scores 5, 3 or 1; dead on adds 2; the last round is doubled.
//  - A marker placed but not locked when time runs out counts with the wide ring.
//
// Secrets: nobody is told what they must place until the look is over, no object position leaves
// the server while anyone is placing, and markers stay private until the reveal.
import { z } from 'zod';
import { defineGame, type GameCtx } from '../../core/game';
import { addTo, armPhase, disarmPhase, flushDrafts, markGone, markReturned, presentIds } from '../../core/phases';
import type { Rng } from '../../core/rng';
import type { SettingField } from '../../shared/types';
import { BACKGROUNDS, COLOR_NAMES, ICONS, objectName, type BackgroundId, type IconId } from './content';
import {
  BOARD_H,
  BOARD_W,
  DEFAULT_LOOK_SECONDS,
  DEFAULT_ROUNDS,
  EXTRAS_PER_ROUND,
  LAST_ROUND_MULT,
  LOOKALIKE_FROM_ROUND,
  MAGNIFIER,
  INTRO_MS,
  LOOK_MS_PER_OBJECT,
  MAX_LOOK_SECONDS,
  MAX_OBJECTS,
  MAX_PLAYERS,
  MAX_ROUNDS,
  MAX_WANTED,
  MAX_FIRST_OBJECTS,
  MIN_LOOK_SECONDS,
  MIN_PLAYERS,
  MIN_ROUNDS,
  OBJECT_GAP,
  OBJECT_R,
  PLACE_MS,
  RING_IDS,
  RINGS,
  REVEAL_LEAD_MS,
  REVEAL_TAIL_MS,
  revealStepMs,
  scoreMarker,
  type Point,
  type Ring,
} from './rules';

/** A marker, as it is drafted or set down. `round` drops one that arrives late. */
const Spot = {
  round: z.number().int().min(1),
  x: z.number().int().min(0).max(BOARD_W),
  y: z.number().int().min(0).max(BOARD_H),
  ring: z.enum(RING_IDS),
};

export const actionSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('place'), ...Spot }).strict(),
  /** Autosave of a marker not yet set down (docs/ADDING_A_GAME.md, Drafts). */
  z.object({ type: z.literal('draft'), ...Spot }).strict(),
]);
export type PIBAction = z.infer<typeof actionSchema>;

export interface PIBSettings {
  /** Index into BACKGROUNDS. */
  background: number;
  rounds: number;
  /** Base time to study the picture; more objects add to it. */
  lookSeconds: number;
}

const settingsFields: SettingField[] = [
  {
    key: 'background',
    label: 'Picture',
    hint: 'Plain White is the hard one',
    min: 0,
    max: BACKGROUNDS.length - 1,
    step: 1,
    options: BACKGROUNDS.map((b) => b.label),
  },
  { key: 'rounds', label: 'Rounds', hint: 'The last one counts double', min: MIN_ROUNDS, max: MAX_ROUNDS, step: 1 },
  { key: 'lookSeconds', label: 'Looking time', hint: 'Grows with the number of objects', min: MIN_LOOK_SECONDS, max: MAX_LOOK_SECONDS, step: 5, unit: 's' },
];

export type Phase = 'look' | 'place' | 'reveal' | 'done';

export interface BoardObject extends Point {
  icon: IconId;
  /** Index into COLOR_NAMES. */
  color: number;
}

export interface Marker extends Point {
  ring: Ring;
}

/** One marker's verdict, computed when placing ends. */
export interface Landing extends Marker {
  id: string;
  /** Index into `objects`: where this player's object really was. */
  t: number;
  pts: number;
  dead: boolean;
}

export interface PIBState {
  playerIds: string[];
  names: Record<string, string>;
  gone: string[];
  background: BackgroundId;
  rounds: number;
  lookMs: number;
  /** 1-based. */
  round: number;
  phase: Phase;
  /** Server ms the current phase times out (0 when none), and that phase's length. */
  deadline: number;
  phaseMs: number;
  /** This round's objects, in no meaningful order. */
  objects: BoardObject[];
  /** Which object (index) each player must put back. */
  target: Record<string, number>;
  /** Markers set down. */
  markers: Record<string, Marker>;
  /** Markers not yet set down. Never in any view but the author's own. */
  drafts: Record<string, Marker>;
  /** Reveal: every marker, worst first. */
  landings: Landing[];
  /** Server ms the first marker lands, and the time between markers. */
  revealAt: number;
  stepMs: number;
  scores: Record<string, number>;
  deadOns: Record<string, number>;
}

export interface PIBView {
  phase: Phase;
  round: number;
  rounds: number;
  /** 2 in the last round, else 1. */
  mult: number;
  background: BackgroundId;
  deadline: number | null;
  total: number;
  /** The first look: how long the welcome runs before the feast and its timer show. 0 otherwise. */
  introMs: number;
  players: string[];
  gone: string[];
  /** Look and reveal only; empty while placing. `unwanted` (reveal only): nobody had to place it. */
  objects: Array<BoardObject & { unwanted?: true }>;
  /** Place: who has set theirs down. */
  locked: string[];
  /** Reveal: every marker, worst first. Empty before. */
  landings: Landing[];
  revealAt: number;
  stepMs: number;
  /** Only about the viewing player. */
  you: null | {
    /** What you must put back. Null while looking: nobody knows yet. */
    object: { icon: IconId; color: number } | null;
    /** Your own marker: set down, or (to restore it after a reload) drafted. */
    marker: Marker | null;
    locked: boolean;
    /** Reveal: this round's points and why. */
    earned: Array<{ pts: number; why: string }>;
  };
}

const multOf = (s: PIBState): number => (s.round >= s.rounds ? LAST_ROUND_MULT : 1);

const wantedCount = (players: number, round: number): number =>
  Math.min(players, MAX_WANTED, MAX_FIRST_OBJECTS + (round - 1));

/** Round 1: one per player up to 6; every later round adds three, up to 36. */
export function objectCount(players: number, round: number): number {
  const first = Math.min(MAX_FIRST_OBJECTS, Math.max(1, players));
  return Math.min(MAX_OBJECTS, first + EXTRAS_PER_ROUND * (round - 1));
}

/**
 * Look-alike pairs (same icon, another colour) from round 3, two more each round while the extras
 * stretch. Wanted objects get twins and unwanted ones pair up among themselves at least as often,
 * with singles left on both sides, so an icon seen once or twice says nothing about who is wanted.
 */
export function lookalikePairs(players: number, round: number): { wanted: number; unwanted: number } {
  if (round < LOOKALIKE_FROM_ROUND) return { wanted: 0, unwanted: 0 };
  const wanted = wantedCount(players, round);
  const extras = objectCount(players, round) - wanted;
  // Half the wanted at most, and a quarter of the extras: a twin, a decoy pair and a single each.
  const twins = Math.min(Math.ceil(wanted / 2), 2 * (round - LOOKALIKE_FROM_ROUND + 1), Math.floor(extras / 4));
  // As large a share of the unwanted icons pairs up as of the wanted ones.
  return { wanted: twins, unwanted: Math.max(twins, Math.floor(((extras - twins) * twins) / (wanted + twins))) };
}

const MIN_DIST = 2 * OBJECT_R + OBJECT_GAP;
const EDGE = OBJECT_R + 6;

/** The bottom-right corner lies under the phone's magnifier: no coin goes there. */
const underMagnifier = (p: Point): boolean => p.x > BOARD_W - MAGNIFIER.w && p.y > BOARD_H - MAGNIFIER.h;

/** `n` spots inside the board, no two coins touching. */
function scatter(rng: Rng, n: number): Point[] {
  for (let attempt = 0; attempt < 20; attempt++) {
    const out: Point[] = [];
    for (let tries = 0; out.length < n && tries < 4000; tries++) {
      const p = { x: rng.int(EDGE, BOARD_W - EDGE), y: rng.int(EDGE, BOARD_H - EDGE) };
      if (!underMagnifier(p) && out.every((q) => Math.hypot(p.x - q.x, p.y - q.y) >= MIN_DIST)) out.push(p);
    }
    if (out.length === n) return out;
  }
  // Never expected with these numbers: an even grid cannot fail.
  const cells: Point[] = [];
  for (let row = 0; row < 6; row++) {
    for (let col = 0; col < 9; col++) cells.push({ x: EDGE + Math.round((col * (BOARD_W - 2 * EDGE)) / 8), y: EDGE + Math.round((row * (BOARD_H - 2 * EDGE)) / 5) });
  }
  return rng.shuffle(cells.filter((p) => !underMagnifier(p))).slice(0, n);
}

/** Lays out a round: the wanted objects, the look-alikes and the other extras, then deals them out. */
function deal(s: PIBState, ctx: GameCtx): void {
  const players = s.playerIds.length;
  const total = objectCount(players, s.round);
  const wanted = wantedCount(players, s.round);
  const pairs = lookalikePairs(players, s.round);
  const icons = ctx.rng.shuffle(ICONS.map((i) => i.id));
  const colors = ctx.rng.shuffle(COLOR_NAMES.map((_, i) => i));
  // Any other colour, for both kinds of pair: a fixed step would give the original away.
  const otherThan = (color: number): number => (color + 1 + ctx.rng.int(colors.length - 1)) % colors.length;

  const things: Array<{ icon: IconId; color: number; wanted: number | null }> = [];
  let used = 0;
  const add = (icon: IconId = icons[used++], color: number = ctx.rng.int(colors.length)) => things.push({ icon, color, wanted: null });
  for (let w = 0; w < wanted; w++) things.push({ icon: icons[used++], color: colors[w % colors.length], wanted: w });
  for (const of of ctx.rng.shuffle(things.slice(0, wanted)).slice(0, pairs.wanted)) add(of.icon, otherThan(of.color));
  for (let i = 0; i < pairs.unwanted; i++) {
    add();
    const first = things[things.length - 1];
    add(first.icon, otherThan(first.color));
  }
  while (things.length < total) add();

  const spots = scatter(ctx.rng, total);
  const shuffled = ctx.rng.shuffle(things);
  s.objects = shuffled.map((t, i) => ({ icon: t.icon, color: t.color, x: spots[i].x, y: spots[i].y }));
  const indexOfWanted: number[] = [];
  shuffled.forEach((t, i) => {
    if (t.wanted !== null) indexOfWanted[t.wanted] = i;
  });
  // Over 16 players, some share an object and go head to head.
  s.target = Object.fromEntries(ctx.rng.shuffle(s.playerIds).map((p, i) => [p, indexOfWanted[i % wanted]]));
}

/** Arms the phase timer and remembers its length for the view's timer ring. */
/** The first look opens with the host's welcome before the feast shows. */
const introOf = (s: PIBState): number => (s.phase === 'look' && s.round === 1 ? INTRO_MS : 0);

function arm(s: PIBState, ctx: GameCtx, ms: number): void {
  armPhase(s, ctx, ms);
  s.phaseMs = ms;
}

// ---------- phases ----------

function startRound(s: PIBState, ctx: GameCtx): void {
  s.phase = 'look';
  s.markers = {};
  s.drafts = {};
  s.landings = [];
  deal(s, ctx);
  arm(s, ctx, introOf(s) + s.lookMs + Math.max(0, s.objects.length - MAX_FIRST_OBJECTS) * LOOK_MS_PER_OBJECT);
}

function startPlace(s: PIBState, ctx: GameCtx): void {
  s.phase = 'place';
  arm(s, ctx, PLACE_MS);
}

/** Placing is over: score every marker and start the reveal. */
function endPlace(s: PIBState, ctx: GameCtx): void {
  // A marker placed but never set down counts, with the safest ring.
  flushDrafts(
    s,
    (p, draft) => {
      if (!s.markers[p]) s.markers[p] = { ...draft, ring: 'wide' };
    },
    s.playerIds,
  );
  const mult = multOf(s);
  const scored = s.playerIds.flatMap((id) => {
    const marker = s.markers[id];
    if (!marker) return [];
    const t = s.target[id];
    const { pts, dead, dist } = scoreMarker(marker, s.objects[t], mult);
    return [{ landing: { id, x: marker.x, y: marker.y, ring: marker.ring, t, pts, dead }, dist }];
  });
  s.landings = scored.sort((a, b) => b.dist - a.dist).map((x) => x.landing);
  for (const l of s.landings) {
    addTo(s.scores, l.id, l.pts);
    if (l.dead) addTo(s.deadOns, l.id, 1);
  }
  s.phase = 'reveal';
  s.stepMs = revealStepMs(s.landings.length);
  s.revealAt = ctx.now() + REVEAL_LEAD_MS;
  arm(s, ctx, REVEAL_LEAD_MS + s.landings.length * s.stepMs + REVEAL_TAIL_MS);
}

function endReveal(s: PIBState, ctx: GameCtx): void {
  if (s.round < s.rounds) {
    s.round += 1;
    startRound(s, ctx);
    return;
  }
  s.phase = 'done';
  disarmPhase(s, ctx, 0);
}

function checkPlaced(s: PIBState, ctx: GameCtx): void {
  const here = presentIds(s);
  if (s.phase === 'place' && here.length > 0 && here.every((p) => s.markers[p])) endPlace(s, ctx);
}

// ---------- view ----------

function earned(s: PIBState, id: string): Array<{ pts: number; why: string }> {
  const t = s.target[id];
  if (t === undefined) return [];
  const object = s.objects[t];
  const name = objectName(object);
  const landing = s.landings.find((l) => l.id === id);
  if (!landing) return [{ pts: 0, why: `${name} never set down` }];
  if (!landing.pts) return [];
  const mult = multOf(s);
  const twice = mult > 1 ? ', doubled' : '';
  const lines = [{ pts: RINGS[landing.ring].points * mult, why: `${name} in your ring${twice}` }];
  if (landing.dead) lines.push({ pts: landing.pts - lines[0].pts, why: `Dead on${twice}` });
  return lines;
}

export default defineGame<PIBState, PIBAction, PIBSettings>({
  manifest: {
    id: 'put-it-back',
    title: 'Put It Back',
    tagline: 'Study the royal feast, then put your piece back where it was.',
    minPlayers: MIN_PLAYERS,
    maxPlayers: MAX_PLAYERS,
    screen: 'optional',
    estMinutes: 5,
    classic: true,
  },
  defaultSettings: { background: 0, rounds: DEFAULT_ROUNDS, lookSeconds: DEFAULT_LOOK_SECONDS },
  settingsFields,
  actionSchema,

  setup(ctx, players, settings) {
    const s: PIBState = {
      playerIds: players.map((p) => p.id),
      names: Object.fromEntries(players.map((p) => [p.id, p.name])),
      gone: [],
      background: (BACKGROUNDS[settings.background] ?? BACKGROUNDS[0]).id,
      rounds: Math.min(MAX_ROUNDS, Math.max(MIN_ROUNDS, settings.rounds)),
      lookMs: settings.lookSeconds * 1000,
      round: 1,
      phase: 'look',
      deadline: 0,
      phaseMs: 0,
      objects: [],
      target: {},
      markers: {},
      drafts: {},
      landings: [],
      revealAt: 0,
      stepMs: 0,
      scores: Object.fromEntries(players.map((p) => [p.id, 0])),
      deadOns: {},
    };
    startRound(s, ctx);
    return s;
  },

  onAction(s, ctx, playerId, a) {
    if (s.phase !== 'place' || a.round !== s.round || !(playerId in s.target) || s.markers[playerId]) return;
    const marker: Marker = { x: a.x, y: a.y, ring: a.ring };
    if (a.type === 'draft') {
      s.drafts[playerId] = marker;
      return;
    }
    s.markers[playerId] = marker;
    delete s.drafts[playerId];
    checkPlaced(s, ctx);
  },

  onTimer(s, ctx, key) {
    if (key !== 'phase') return;
    if (s.phase === 'look') startPlace(s, ctx);
    else if (s.phase === 'place') endPlace(s, ctx);
    else if (s.phase === 'reveal') endReveal(s, ctx);
  },

  onPlayerLeave(s, ctx, playerId) {
    markGone(s, playerId);
    checkPlaced(s, ctx);
  },

  onPlayerReturn(s, _ctx, playerId) {
    markReturned(s, playerId);
  },

  view(s, viewer): PIBView {
    const reveal = s.phase === 'reveal' || s.phase === 'done';
    const wanted = new Set(Object.values(s.target));
    const me = viewer.kind === 'player' && viewer.id in s.target ? viewer.id : null;
    const target = me === null ? undefined : s.objects[s.target[me]];
    const marker = me === null ? null : (s.markers[me] ?? s.drafts[me] ?? null);
    return {
      phase: s.phase,
      round: s.round,
      rounds: s.rounds,
      mult: multOf(s),
      background: s.background,
      deadline: s.deadline || null,
      total: s.phaseMs,
      introMs: introOf(s),
      players: s.playerIds,
      gone: s.gone,
      objects:
        s.phase === 'place' ? [] : reveal ? s.objects.map((o, i) => (wanted.has(i) ? o : { ...o, unwanted: true as const })) : s.objects,
      locked: s.phase === 'place' ? Object.keys(s.markers) : [],
      landings: reveal ? s.landings : [],
      revealAt: reveal ? s.revealAt : 0,
      stepMs: reveal ? s.stepMs : 0,
      you:
        me === null
          ? null
          : {
              object: s.phase !== 'look' && target ? { icon: target.icon, color: target.color } : null,
              marker,
              locked: !!s.markers[me],
              earned: reveal ? earned(s, me) : [],
            },
    };
  },

  result(s) {
    if (s.phase !== 'done') return null;
    const best = Math.max(0, ...s.playerIds.map((p) => s.scores[p] ?? 0));
    const champs = s.playerIds.filter((p) => best > 0 && s.scores[p] === best).map((p) => s.names[p]);
    const deadOns = Object.values(s.deadOns).reduce((n, d) => n + d, 0);
    const summary = !champs.length
      ? 'Nothing found its place, and the Queen is at the door!'
      : `Sharpest memory: ${champs.join(', ')}.${deadOns ? ` Dead on ${deadOns} ${deadOns === 1 ? 'time' : 'times'}.` : ''}`;
    return { scores: { ...s.scores }, summary };
  },

  bot: {
    act(view, rng) {
      const v = view as PIBView;
      if (v.phase !== 'place' || !v.you?.object || v.you.locked) return null;
      // A bot's view holds no positions while placing, so it can only guess.
      return { type: 'place', round: v.round, x: rng.int(BOARD_W + 1), y: rng.int(BOARD_H + 1), ring: rng.pick(RING_IDS) };
    },
  },
});
