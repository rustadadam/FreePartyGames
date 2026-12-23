// Court of Curses UI: Player (phone-first), Screen (3 m TV) and Rules.
//
// Icons mean one thing each: Eye = show my secret, ArrowLeftRight = a trade, Sparkles = Pure,
// Skull = Cursed, Search = Inspect, Gavel = the Royal Veto, Lock = a power locked this round,
// Ban = burned by a Veto, CircleCheck / CircleX = the Herald's check, History = your history,
// Scale = the Royal Vault, BookOpen = the court roles, Info = the how-to-play guide, Clock = time left. The eight relic glyphs only ever mean relics.
import type { ComponentChildren } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import {
  Archive,
  ArrowLeft,
  ArrowLeftRight,
  Ban,
  BookOpen,
  Check,
  ChevronDown,
  ChevronUp,
  CircleCheck,
  CircleHelp,
  CircleX,
  Clock,
  Crown,
  Eye,
  EyeOff,
  Flame,
  Footprints,
  Gavel,
  Gem,
  History,
  Hourglass,
  Info,
  KeyRound,
  Lock,
  MessageSquare,
  Scale,
  ScrollText,
  Search,
  Shield,
  Skull,
  Smartphone,
  Sparkles,
  Vault,
  Wine,
  X,
} from 'lucide-preact';
import {
  Avatar,
  DoneWall,
  LookUp,
  PlayerChip,
  RoleCard,
  RoundDots,
  RulesSheet,
  Timer,
  Vote,
  playerOf,
  u,
  useSfxCount,
  useSfxCue,
} from '../../client/kit';
import type { VoteOption } from '../../client/kit';
import type { ClientGameModule, PlayerProps, ScreenProps } from '../../client/gameModule';
import type { HowSteps } from '../../client/kit';
import { hostPlayer, hostScreen } from '../../client/cast/withHost';
import { moment, useHost } from './cast';
import type { Lobby } from '../../shared/types';
import type { CourtAction, CourtView, HandRelic, Phase, PublicRelic, RelicMark, RoleClue, StoryItem, WinReason } from './logic';
import { ROLES, type RelicIcon, type RoleId, type Team } from './relics';
import { play } from './sfx';
import './ui.css';

type V = CourtView;
type You = NonNullable<V['you']>;

const GREY = '#9aa5b1';
/** How long the trade card and the inline notices stay before they clear themselves. */
const TRADE_CARD_MS = 3500;
const NOTICE_MS = 6000;

const ROLE_GROUPS: { title: string; team: Team | 'either'; ids: RoleId[] }[] = [
  { title: 'Loyalists', team: 'loyalists', ids: ['prince', 'blesser', 'appraiser'] },
  { title: 'Usurpers', team: 'usurpers', ids: ['pretender', 'defiler', 'illusionist'] },
  { title: 'Either side', team: 'either', ids: ['herald'] },
];

const ROUND_STEPS = [
  { key: 'promenade', num: 1, title: 'Promenade' },
  { key: 'offering', num: 2, title: 'Offering' },
  { key: 'audience', num: 3, title: 'Audience' },
  { key: 'veto', num: 4, title: 'Royal Veto' },
] as const;

const WIN_CALL: Record<WinReason, string> = {
  'pure-target': 'The Loyalists fill the Vault!',
  'cursed-target': 'The Usurpers curse the Vault!',
  'prince-vetoed': 'The Prince is Vetoed! Usurpers win',
  'round-limit': 'Time is up. The Usurpers win',
};

// ---------- small helpers ----------

const nameOf = (lobby: Lobby, id: string | null | undefined): string => playerOf(lobby, id)?.name ?? 'Someone';
const colorOf = (lobby: Lobby, id: string): string => playerOf(lobby, id)?.color ?? GREY;
const activeIds = (view: V): string[] => view.players.filter((id) => !view.gone.includes(id));
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
/** "The Amber Locket" reads "the Amber Locket" mid-sentence. */
const inLine = (name: string) => name.replace(/^The /, 'the ');
const teamWord = (t: Team) => (t === 'loyalists' ? 'a Loyalist' : 'a Usurper');
const isOver = (p: Phase) => p === 'verdict' || p === 'done';

/** Punch sizes on the TV, so walls of 5 to 25 fit the stage without clipping. */
const tvPunch = (n: number) => (n <= 6 ? 8 : n <= 12 ? 6.4 : n <= 18 ? 5 : 4);

/** Show a `{ seq }` item once: it clears itself after `ms`, or when dismissed. */
function useFresh<T extends { seq: number }>(item: T | null | undefined, ms: number): [T | null, () => void] {
  const [seen, setSeen] = useState(0);
  const fresh = item && item.seq > seen ? item : null;
  const seq = fresh?.seq;
  useEffect(() => {
    if (seq === undefined) return;
    const t = setTimeout(() => setSeen((s) => Math.max(s, seq)), ms);
    return () => clearTimeout(t);
  }, [seq, ms]);
  return [fresh, () => seq !== undefined && setSeen((s) => Math.max(s, seq))];
}

function useCourtCues(view: V) {
  useSfxCount(view.tradeCount, () => play('trade'));
  useSfxCount(view.submittedPlayers.length);
  useSfxCount(view.votedPlayers.length);
  useSfxCue(view.phase, (p) => {
    if (p === 'audience') play('offering');
    else if (p === 'veto') play('veto');
    else if (p === 'veto-reveal' && view.lastVeto?.targetId) play('disgrace');
    else if (p === 'verdict') play('verdict');
  });
}

// ---------- glyphs ----------

function RelicGlyph({ icon, size = 26 }: { icon: RelicIcon; size?: number | string }) {
  const props = { size, strokeWidth: 2.1, class: 'coc-relic-icon', 'aria-hidden': true as const };
  switch (icon) {
    case 'crown': return <Crown {...props} />;
    case 'key': return <KeyRound {...props} />;
    case 'gem': return <Gem {...props} />;
    case 'flame': return <Flame {...props} />;
    case 'scroll': return <ScrollText {...props} />;
    case 'goblet': return <Wine {...props} />;
    case 'shield': return <Shield {...props} />;
    case 'hourglass': return <Hourglass {...props} />;
  }
}

function PureIcon({ pure, size = 16 }: { pure: boolean; size?: number | string }) {
  return pure ? <Sparkles size={size} aria-hidden="true" /> : <Skull size={size} aria-hidden="true" />;
}

function StepIcon({ stepKey }: { stepKey: (typeof ROUND_STEPS)[number]['key'] }) {
  const props = { strokeWidth: 2.2, 'aria-hidden': true as const };
  switch (stepKey) {
    case 'promenade': return <Footprints {...props} />;
    case 'offering': return <Archive {...props} />;
    case 'audience': return <MessageSquare {...props} />;
    case 'veto': return <Gavel {...props} />;
  }
}

function stepFor(phase: Phase) {
  switch (phase) {
    case 'promenade': return ROUND_STEPS[0];
    case 'offering': return ROUND_STEPS[1];
    case 'audience': return ROUND_STEPS[2];
    case 'veto':
    case 'veto-reveal': return ROUND_STEPS[3];
    default: return null;
  }
}

/** A private mark on a relic: the truth for a Usurper, a known read for a Loyalist, or "?". */
function MarkStamp({ mark }: { mark: RelicMark }) {
  if (mark === null) {
    return (
      <span class="coc-mark is-unknown">
        <CircleHelp size={15} aria-hidden="true" />
        <span>Unknown</span>
      </span>
    );
  }
  return (
    <span class={`coc-mark ${mark === 'pure' ? 'is-pure' : 'is-cursed'}`}>
      <PureIcon pure={mark === 'pure'} size={15} />
      <span>{mark === 'pure' ? 'Pure' : 'Cursed'}</span>
    </span>
  );
}

/** Trades made this round against the minimum: the trade glyph and "1/2", marked once the minimum is met. */
function TradeCount({ done, target }: { done: number; target: number }) {
  const met = done >= target;
  return (
    <span class={`coc-trades${met ? ' is-done' : ''}`} role="img" aria-label={`${done} of ${target} trades${met ? ', enough' : ''}`}>
      <ArrowLeftRight size={18} aria-hidden="true" />
      <span class="coc-trades-num">
        {done}/{target}
      </span>
      {met && <Check size={16} aria-hidden="true" />}
    </span>
  );
}

// ---------- shared pieces ----------

/** A relic on a brass tag. A button when `onPick` is given. */
function RelicTile({
  relic,
  showMark,
  selected,
  disabled,
  onPick,
  corner,
}: {
  relic: HandRelic | PublicRelic;
  showMark?: boolean;
  selected?: boolean;
  disabled?: boolean;
  onPick?: () => void;
  corner?: ComponentChildren;
}) {
  const body = (
    <>
      <RelicGlyph icon={relic.icon} size={40} />
      <span class="coc-tile-name">{relic.name}</span>
      {showMark && 'mark' in relic && <MarkStamp mark={relic.mark} />}
      {corner && <span class="coc-tile-corner">{corner}</span>}
    </>
  );
  if (!onPick) return <div class="coc-tile">{body}</div>;
  return (
    <button
      type="button"
      role="radio"
      aria-checked={!!selected}
      disabled={disabled}
      class={`coc-tile is-pickable${selected ? ' is-selected' : ''}`}
      onClick={onPick}
    >
      {body}
    </button>
  );
}

/** Pure and Cursed points that just went into the Vault (or just burned). */
function TallyPair({ pure, cursed, sign = '+' }: { pure: number; cursed: number; sign?: '+' | '−' }) {
  return (
    <div class="coc-tally" role="group" aria-label={`${sign}${pure} Pure, ${sign}${cursed} Cursed`}>
      <span class="coc-tally-item is-pure">
        <Sparkles aria-hidden="true" />
        <strong>{sign}{pure}</strong>
        <span>Pure</span>
      </span>
      <span class="coc-tally-item is-cursed">
        <Skull aria-hidden="true" />
        <strong>{sign}{cursed}</strong>
        <span>Cursed</span>
      </span>
    </div>
  );
}

function MiniVault({ view }: { view: V }) {
  return (
    <div class="coc-mini-vault" aria-label="Royal Vault">
      <span class="is-pure">
        <Sparkles size={15} aria-hidden="true" /> {view.vaultPure}/{view.pureTarget}
      </span>
      <Scale size={16} class="coc-mini-scale" aria-hidden="true" />
      <span class="is-cursed">
        <Skull size={15} aria-hidden="true" /> {view.vaultCursed}/{view.cursedTarget}
      </span>
    </div>
  );
}

/** A row of player punches with names. */
function Punches({ lobby, ids, size = '32px' }: { lobby: Lobby; ids: string[]; size?: string }) {
  if (!ids.length) return <span class="coc-nobody">nobody</span>;
  return (
    <span class="coc-punches">
      {ids.map((id) => (
        <Avatar key={id} name={nameOf(lobby, id)} color={colorOf(lobby, id)} size={size} label />
      ))}
    </span>
  );
}

/** The end-of-Promenade information for your role, or why it is locked. */
function ClueBlock({ clue, lobby }: { clue: RoleClue; lobby: Lobby }) {
  if (clue.kind === 'list') {
    return (
      <div class="coc-clue">
        <div class="coc-clue-row is-pure" aria-label="Holds two Pure relics">
          <span class="coc-clue-key">
            <Sparkles size={18} aria-hidden="true" />
            <Sparkles size={18} aria-hidden="true" />
          </span>
          <Punches lobby={lobby} ids={clue.twoPure} />
        </div>
        <div class="coc-clue-row is-cursed" aria-label="Holds two Cursed relics">
          <span class="coc-clue-key">
            <Skull size={18} aria-hidden="true" />
            <Skull size={18} aria-hidden="true" />
          </span>
          <Punches lobby={lobby} ids={clue.twoCursed} />
        </div>
      </div>
    );
  }
  if (clue.kind === 'appraiser') {
    return (
      <div class="coc-clue">
        <p class="coc-clue-line">
          <RelicGlyph icon={clue.relic.icon} size={22} />
          <span class="coc-clue-text">
            {clue.relic.name}, from {nameOf(lobby, clue.partnerId)}, shows{' '}
            <b class={clue.readsPure ? 'coc-pure' : 'coc-cursed'}>{clue.readsPure ? 'Pure' : 'Cursed'}</b>.
          </span>
          <span class={clue.readsPure ? 'coc-pure' : 'coc-cursed'}>
            <PureIcon pure={clue.readsPure} size={22} />
          </span>
        </p>
      </div>
    );
  }
  const who = nameOf(lobby, clue.partnerId);
  return (
    <div class="coc-clue">
      <p class="coc-clue-line">
        <Avatar name={who} color={colorOf(lobby, clue.partnerId)} size="30px" />
        <span class="coc-clue-text">
          {who} handed you {inLine(clue.relic.name)}. It was{clue.match ? '' : ' not'} true to {who}'s side.
        </span>
        <span class={clue.match ? 'coc-ok' : 'coc-cursed'}>
          {clue.match ? <CircleCheck size={26} aria-label="Match" /> : <CircleX size={26} aria-label="No match" />}
        </span>
      </p>
    </div>
  );
}

function LockedLine({ you, target }: { you: You; target: number }) {
  return (
    <p class="coc-clue-line is-locked">
      <Lock size={20} aria-hidden="true" />
      <span class="coc-clue-text">Locked this round. Your power needs {target} trades.</span>
      <TradeCount done={you.tradesThisRound} target={target} />
    </p>
  );
}

function FooledLines({ lines, lobby }: { lines: You['fooled']; lobby: Lobby }) {
  if (!lines.length) return null;
  return (
    <ul class="coc-fooled" aria-label="Relics of yours that fooled a Loyalist">
      {lines.map((f, i) => (
        <li key={i}>
          <RelicGlyph icon={f.icon} size={20} />
          <span>
            {f.name} fooled a Loyalist. {nameOf(lobby, f.holderId)} holds it.
          </span>
        </li>
      ))}
    </ul>
  );
}

/** Everything secret about you, behind the eye: role, side, this round's power and Illusionist feedback. */
function SecretDrawer({ view, you, lobby }: { view: V; you: You; lobby: Lobby }) {
  const cluePhase = view.phase === 'offering' || view.phase === 'audience' || view.phase === 'veto';
  const fooledNow = view.phase === 'audience' || view.phase === 'veto' ? you.fooled.filter((f) => f.round === view.round) : [];
  return (
    <section class="coc-secret" aria-label="Your secret">
      <div class="coc-secret-head">
        <strong>{you.roleName}</strong>
        <span class={`coc-team ${you.team === 'loyalists' ? 'is-loyal' : 'is-usurp'}`}>
          {you.team === 'loyalists' ? 'Loyalist' : 'Usurper'}
        </span>
      </div>
      {cluePhase && you.clue ? (
        <ClueBlock clue={you.clue} lobby={lobby} />
      ) : cluePhase && you.powerLocked ? (
        <LockedLine you={you} target={view.tradeTarget} />
      ) : (
        <p class="coc-secret-summary">{you.roleSummary}</p>
      )}
      <FooledLines lines={fooledNow} lobby={lobby} />
      <p class="coc-secret-count">
        {plural(view.loyalistCount, 'Loyalist')} and {plural(view.usurperCount, 'Usurper')} in this court.
      </p>
    </section>
  );
}

/** Who voted for whom, grouped by target. */
function VoteGroups({ votes, lobby, size }: { votes: Record<string, string>; lobby: Lobby; size: string }) {
  const grouped = new Map<string, string[]>();
  for (const [voter, target] of Object.entries(votes)) grouped.set(target, [...(grouped.get(target) ?? []), voter]);
  const order = [...grouped.entries()].sort(
    ([a, x], [b, y]) => (a === 'skip' ? 1 : 0) - (b === 'skip' ? 1 : 0) || y.length - x.length,
  );
  if (!order.length) return null;
  return (
    <div class="coc-votes" aria-label="Votes">
      {order.map(([target, voters]) => (
        <div key={target} class={`coc-vote-group${target === 'skip' ? ' is-skip' : ''}`}>
          <span class="coc-vote-target">{target === 'skip' ? 'Skip' : nameOf(lobby, target)}</span>
          <span class="coc-voters">
            {voters.map((id) => (
              <Avatar key={id} name={nameOf(lobby, id)} color={colorOf(lobby, id)} size={size} />
            ))}
          </span>
        </div>
      ))}
    </div>
  );
}

function vetoHeadline(view: V, lobby: Lobby): { call: string; line: string; team: Team | null } {
  const v = view.lastVeto;
  if (!v?.targetId) return { call: 'Nobody is Vetoed', line: 'The court stays its hand this round.', team: null };
  const who = nameOf(lobby, v.targetId);
  if (v.princeCaught) return { call: `${who} was the Crowned Prince!`, line: 'The Usurpers win.', team: 'loyalists' };
  const team = v.targetTeam ?? 'loyalists';
  const burned = team === 'usurpers' ? v.destroyedCursed : v.destroyedPure;
  const kind = team === 'usurpers' ? 'Cursed' : 'Pure';
  return {
    call: `${who} was ${teamWord(team)}`,
    line: burned > 0 ? `${burned} ${kind} burned from the Vault.` : `${who} had no ${kind} offerings to burn.`,
    team,
  };
}

function storyLine(item: StoryItem, lobby: Lobby): string {
  const who = nameOf(lobby, item.playerId);
  const n = item.n;
  const relic = item.relic ? inLine(item.relic.name) : null;
  switch (item.kind) {
    case 'defiler':
      return `${who}, the Defiler, cursed ${plural(n, 'relic')} on the way through the hall.`;
    case 'illusionist':
      return relic
        ? `${who}, the Illusionist, fooled the Loyalists ${plural(n, 'time')}, starting with ${relic}.`
        : `${who}, the Illusionist, fooled the Loyalists ${plural(n, 'time')}.`;
    case 'blesser':
      return `${who}, the Blesser, turned ${plural(n, 'Cursed relic')} Pure.`;
    case 'prince':
      return `${who}, the Crowned Prince, gave the Vault ${plural(n, 'Pure relic')} worth double.`;
    case 'pretender':
      return `${who}, the Pretender, slipped in ${plural(n, 'Cursed relic')} worth double.`;
    case 'mostCursed':
      return n === 1 && relic
        ? `Poor ${who} offered ${relic}, never knowing it was Cursed.`
        : relic
          ? `Poor ${who} offered ${n} Cursed relics without knowing, ${relic} among them.`
          : `Poor ${who} offered ${plural(n, 'Cursed relic')} without knowing.`;
  }
}

function StoryList({ view, lobby, size, max = 4 }: { view: V; lobby: Lobby; size: string; max?: number }) {
  if (!view.story?.length) return null;
  return (
    <ul class="coc-story" aria-label="How it went">
      {view.story.slice(0, max).map((s, i) => (
        <li key={i}>
          <Avatar name={nameOf(lobby, s.playerId)} color={colorOf(lobby, s.playerId)} size={size} />
          <span>{storyLine(s, lobby)}</span>
        </li>
      ))}
    </ul>
  );
}

function winCall(view: V): string {
  if (view.winReason) return WIN_CALL[view.winReason];
  return view.winner === 'loyalists' ? 'The Loyalists win!' : 'The Usurpers win!';
}

function RolesList() {
  return (
    <div class="coc-roles">
      {ROLE_GROUPS.map((g) => (
        <section key={g.title} class={`coc-roles-group is-${g.team}`} aria-label={g.title}>
          <h4 class="coc-roles-head">{g.title}</h4>
          <ul class="coc-roles-list">
            {g.ids.map((id) => (
              <li key={id}>
                <strong>{ROLES[id].name}</strong>
                <p>{ROLES[id].summary}</p>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

// ---------- history (phone) ----------

function historyRounds(you: You, secret: boolean): number[] {
  const rounds = new Set<number>();
  for (const t of you.tradeLog) rounds.add(t.round);
  for (const r of you.vaultReceipts) rounds.add(r.round);
  for (const i of you.inspections) rounds.add(i.round);
  if (secret) {
    for (const c of you.roundClues) rounds.add(c.round);
    for (const f of you.fooled) rounds.add(f.round);
  }
  return [...rounds].sort((a, b) => b - a);
}

function HistoryModal({
  view,
  you,
  lobby,
  secret,
  onClose,
}: {
  view: V;
  you: You;
  lobby: Lobby;
  /** The eye is open: role clues and Illusionist lines stay behind it, as everywhere else. */
  secret: boolean;
  onClose: () => void;
}) {
  // Clues only once the Offering has begun (the current round's clue arrives with it), and only behind the eye.
  const clueShown = (round: number) => secret && (round < view.round || !['role', 'promenade'].includes(view.phase));
  return (
    <div class="coc-modal-backdrop" onClick={onClose}>
      <div class="coc-modal" role="dialog" aria-modal="true" aria-label="Your history" onClick={(e) => e.stopPropagation()}>
        <div class="coc-modal-head">
          <span class="coc-icon-label">
            <History size={20} aria-hidden="true" />
            <strong>Your history</strong>
          </span>
          <button type="button" class="coc-icon-btn" aria-label="Close history" onClick={onClose}>
            <X size={18} aria-hidden="true" />
          </button>
        </div>
        {historyRounds(you, secret).map((r) => {
          const receipt = you.vaultReceipts.find((x) => x.round === r) ?? null;
          const inspect = you.inspections.find((x) => x.round === r) ?? null;
          const clue = you.roundClues.find((x) => x.round === r) ?? null;
          const trades = you.tradeLog.filter((t) => t.round === r);
          const fooled = you.fooled.filter((f) => f.round === r);
          return (
            <section key={r} class="g-notice coc-hist-round" aria-label={`Round ${r}`}>
              <div class="coc-hist-head">
                <strong>Round {r}</strong>
                {receipt ? (
                  <span
                    class={`coc-hist-chip ${receipt.destroyedRound !== null ? 'is-burned' : receipt.pure ? 'is-pure' : 'is-cursed'}`}
                  >
                    {receipt.destroyedRound !== null ? <Ban size={14} aria-hidden="true" /> : <PureIcon pure={receipt.pure} size={14} />}
                    <RelicGlyph icon={receipt.icon} size={14} />
                    <span>
                      {receipt.destroyedRound !== null ? 'Burned' : receipt.pure ? 'Pure' : 'Cursed'}
                      {receipt.points > 1 ? ` ×${receipt.points}` : ''}
                    </span>
                  </span>
                ) : inspect ? (
                  <span class={`coc-hist-chip ${inspect.readsPure ? 'is-pure' : 'is-cursed'}`}>
                    <Search size={14} aria-hidden="true" />
                    <RelicGlyph icon={inspect.icon} size={14} />
                    <span>Shows {inspect.readsPure ? 'Pure' : 'Cursed'}</span>
                  </span>
                ) : null}
              </div>
              {(receipt || inspect) && (
                <p class="coc-hist-line">
                  {receipt ? `You offered ${inLine(receipt.name)}.` : `You inspected ${inLine(inspect!.name)}.`}
                </p>
              )}
              {trades.length > 0 && (
                <ul class="coc-hist-trades" aria-label={`Round ${r} trades`}>
                  {trades.map((t, i) => (
                    <li key={i}>
                      <Avatar name={nameOf(lobby, t.partnerId)} color={colorOf(lobby, t.partnerId)} size="26px" />
                      <span class="coc-hist-swap">
                        <span class="coc-hist-relic is-gave">
                          <span class="coc-hist-dir">Gave</span>
                          <RelicGlyph icon={t.sentIcon} size={15} />
                          {t.sent}
                        </span>
                        <span class="coc-hist-relic is-got">
                          <span class="coc-hist-dir">Got</span>
                          <RelicGlyph icon={t.receivedIcon} size={15} />
                          {t.received}
                        </span>
                      </span>
                    </li>
                  ))}
                </ul>
              )}
              {clueShown(r) && clue?.clue && <ClueBlock clue={clue.clue} lobby={lobby} />}
              {clueShown(r) && clue && !clue.clue && (
                <p class="coc-clue-line is-locked">
                  <Lock size={18} aria-hidden="true" />
                  <span class="coc-clue-text">Your power was locked.</span>
                </p>
              )}
              {secret && <FooledLines lines={fooled} lobby={lobby} />}
            </section>
          );
        })}
      </div>
    </div>
  );
}

// ---------- guide (phone) ----------

/** What to do right now, per phase. The guide is a teaching page, so it states the goal. Same text for every player. */
const GUIDE_NOW: Record<Phase, string[]> = {
  role: ['Check your side and your role. The Promenade starts soon.'],
  promenade: [
    'Go and talk privately with others and make trades, to learn who they are and to collect relics that match your side.',
  ],
  offering: ['Offer one relic to the Vault, or Inspect one instead to see how it shows.'],
  audience: ['Everyone talks it over before the vote.', 'Your own offering shows what it really was.'],
  veto: ['Choose someone to Veto, or skip.'],
  'veto-reveal': ['The Veto is revealed. Then the next round begins.'],
  verdict: ['The game is over. Everyone\'s side is revealed.'],
  done: ['The game is over. Everyone\'s side is revealed.'],
};

const GUIDE_ROLES: Record<RoleId, string> = {
  prince: 'Learns who holds two Pure relics and who holds two Cursed. Pure offerings count double.',
  pretender: 'Learns the same list. Cursed offerings count double.',
  blesser: 'Once a round, turns a relic Pure as it is handed over.',
  appraiser: 'Learns how the last relic they received shows.',
  defiler: 'Once a round, turns a relic Cursed as it is handed over.',
  illusionist: 'Relics they hand over show Pure to Loyalists.',
  herald: 'Can be on either side. Checks one trade partner after the Promenade.',
};

/** The once-a-round hand-over power: the Blesser's bless (sparkles) or the Defiler's curse (skull). */
function PowerSwitch({ curse, on, onToggle }: { curse: boolean; on: boolean; onToggle: () => void }) {
  return (
    <button
      type="button"
      class={`coc-power${curse ? ' is-curse' : ''}${on ? ' is-on' : ''}`}
      aria-pressed={on}
      onClick={onToggle}
    >
      {curse ? <Skull size={20} aria-hidden="true" /> : <Sparkles size={20} aria-hidden="true" />}
      <span>{curse ? 'Curse it on the way' : 'Bless it on the way'}</span>
      <span class="coc-switch" aria-hidden="true" />
    </button>
  );
}

function GuideModal({ phase, onClose }: { phase: Phase; onClose: () => void }) {
  const buttons: { icon: ComponentChildren; text: string }[] = [
    { icon: <Eye size={20} aria-hidden="true" />, text: 'Shows your role and the information only your role gets.' },
    { icon: <History size={20} aria-hidden="true" />, text: 'Your ledger: past trades, offerings and results.' },
    { icon: <ArrowLeftRight size={20} aria-hidden="true" />, text: '1/2 means 1 trade made this round, 2 needed.' },
    { icon: <Clock size={20} aria-hidden="true" />, text: 'Time left in this step.' },
    { icon: <Info size={20} aria-hidden="true" />, text: 'Opens this guide.' },
  ];
  return (
    <div class="coc-modal-backdrop" onClick={onClose}>
      <div class="coc-modal" role="dialog" aria-modal="true" aria-label="How to play" onClick={(e) => e.stopPropagation()}>
        <div class="coc-modal-head">
          <span class="coc-icon-label">
            <Info size={20} aria-hidden="true" />
            <strong>How to play</strong>
          </span>
          <button type="button" class="coc-icon-btn" aria-label="Close guide" onClick={onClose}>
            <X size={18} aria-hidden="true" />
          </button>
        </div>
        <section class="g-notice coc-guide-sec is-now" aria-label="Right now">
          <h4 class="eyebrow">Right now</h4>
          {GUIDE_NOW[phase].map((line) => (
            <p key={line}>{line}</p>
          ))}
        </section>
        <section class="g-notice coc-guide-sec" aria-label="Your buttons">
          <h4 class="eyebrow">Your buttons</h4>
          <ul class="coc-guide-list">
            {buttons.map((b) => (
              <li key={b.text}>
                <span class="coc-guide-icon">{b.icon}</span>
                <span>{b.text}</span>
              </li>
            ))}
          </ul>
        </section>
        <section class="g-notice coc-guide-sec" aria-label="The sides">
          <h4 class="eyebrow">The sides</h4>
          <p>Loyalists fill the Vault with Pure relics.</p>
          <p>Usurpers fill it with Cursed relics, or get the Crowned Prince Vetoed.</p>
        </section>
        <section class="coc-guide-sec" aria-label="The roles">
          <h4 class="eyebrow">The roles</h4>
          <p>
            Every court has a Prince, a Pretender, a Defiler, a Blesser and an Appraiser. The Illusionist and Herald appear in some games.
          </p>
          <ul class="coc-guide-roles">
            {ROLE_GROUPS.flatMap((g) => g.ids).map((id) => (
              <li key={id}>
                <strong>{ROLES[id].name}</strong>
                <span>{GUIDE_ROLES[id]}</span>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </div>
  );
}

// ---------- Phone (Player) ----------



function Player({ view, lobby, me, send }: PlayerProps<V, CourtAction>) {
  useCourtCues(view);
  const you = view.you;
  const [secretOpen, setSecretOpen] = useState(false);
  /** Secret info not seen yet. Lit for every player at the same moments, so it is never a tell. */
  const [unseen, setUnseen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [guideOpen, setGuideOpen] = useState(false);
  const [tradePick, setTradePick] = useState<0 | 1 | null>(null);
  /** The Blesser's bless or the Defiler's curse, switched on for the relic being handed over. */
  const [power, setPower] = useState(false);
  const [code, setCode] = useState('');
  const [offerPick, setOfferPick] = useState<0 | 1 | null>(null);
  const [inspectMode, setInspectMode] = useState(false);
  const [vetoPick, setVetoPick] = useState<string | null>(null);
  const [lastTrade, dismissTrade] = useFresh(you?.lastTrade, TRADE_CARD_MS);
  const [notice] = useFresh(you?.notice, NOTICE_MS);
  const [offerError, dismissError] = useFresh(you?.offerError, NOTICE_MS);

  useEffect(() => {
    setOfferPick(null);
    setInspectMode(false);
    setVetoPick(null);
    setCode('');
    if (isOver(view.phase) || view.phase === 'role') setHistoryOpen(false);
  }, [view.round, view.phase]);

  useEffect(() => {
    if ((view.phase === 'offering' || view.phase === 'audience') && !secretOpen) setUnseen(true);
    // Only on a phase change: opening the eye clears it.
  }, [view.phase, view.round]);

  useEffect(() => {
    setTradePick(null);
    setPower(false);
  }, [you?.activeTrade?.id]);

  if (!you) return <LookUp lobby={lobby} words="Court in session" />;

  if (view.phase === 'role') {
    return (
      <div class="coc-role">
        <RoleCard
          eyebrow={you.team === 'loyalists' ? 'Your side · Loyalists' : 'Your side · Usurpers'}
          role={you.roleName}
          detail={you.cardDetail}
          deadline={view.deadline}
          total={view.phaseMs}
        />
      </div>
    );
  }

  const tv = lobby.screenConnected;
  const playing = !isOver(view.phase) && view.phase !== 'veto-reveal';
  const hasHistory = historyRounds(you, secretOpen).length > 0;
  const ids = activeIds(view);

  const header = (
    <>
      <div class="coc-bar">
        <RoundDots round={view.round} rounds={view.maxRounds} />
        <div class="coc-bar-actions">
          <button type="button" class="coc-icon-btn" aria-label="How to play" onClick={() => setGuideOpen(true)}>
            <Info size={19} aria-hidden="true" />
          </button>
          {hasHistory && (
            <button type="button" class="coc-icon-btn" aria-label="Your history" onClick={() => setHistoryOpen(true)}>
              <History size={19} aria-hidden="true" />
            </button>
          )}
          <button
            type="button"
            class={`coc-icon-btn${secretOpen ? ' is-open' : ''}`}
            aria-pressed={secretOpen}
            aria-label={secretOpen ? 'Hide my secret' : unseen ? 'Show my secret (something new)' : 'Show my secret'}
            onClick={() => {
              setSecretOpen((x) => !x);
              setUnseen(false);
            }}
          >
            {secretOpen ? <EyeOff size={19} aria-hidden="true" /> : <Eye size={19} aria-hidden="true" />}
            {unseen && !secretOpen && <span class="coc-new" aria-hidden="true" />}
          </button>
          {playing && <Timer deadline={view.deadline} total={view.phaseMs} quiet={view.phase === 'audience'} />}
        </div>
      </div>
      {!tv && playing && <MiniVault view={view} />}
      {secretOpen && <SecretDrawer view={view} you={you} lobby={lobby} />}
      {guideOpen && <GuideModal phase={view.phase} onClose={() => setGuideOpen(false)} />}
      {historyOpen && <HistoryModal view={view} you={you} lobby={lobby} secret={secretOpen} onClose={() => setHistoryOpen(false)} />}
    </>
  );

  const hand = (pick?: { selected: 0 | 1 | null; onPick: (i: 0 | 1) => void; disabled?: boolean; corner?: ComponentChildren }) => (
    <div class="coc-hand" role={pick ? 'radiogroup' : undefined} aria-label="Your relics">
      {([0, 1] as const).map((i) => (
        <RelicTile
          key={i}
          relic={you.hand[i]}
          showMark={secretOpen}
          selected={pick?.selected === i}
          disabled={pick?.disabled}
          onPick={pick ? () => pick.onPick(i) : undefined}
          corner={pick?.corner}
        />
      ))}
    </div>
  );

  // 1. PROMENADE
  if (view.phase === 'promenade') {
    const trade = you.activeTrade;

    // 1a. A trade is open: pick the relic you hand over.
    if (trade) {
      const partner = nameOf(lobby, trade.partnerId);
      const locked = trade.myPicked !== null;
      const pick = locked ? trade.myPicked : tradePick;
      return (
        <div class="coc-phone g-fill">
          {header}
          <div class="coc-trade-head">
            <DoneWall lobby={lobby} ids={[trade.partnerId]} done={trade.partnerPicked ? [trade.partnerId] : []} size="40px" />
            <p class="coc-instruction">{locked ? `Waiting for ${partner}` : `Pick a relic for ${partner}`}</p>
          </div>
          {hand({ selected: pick, onPick: setTradePick, disabled: locked })}
          {/* Behind the eye only: the partner beside you must not see a Blesser's or Defiler's switch. */}
          {secretOpen && (you.canBless || you.canCurse) && !locked && (
            <PowerSwitch curse={you.canCurse} on={power} onToggle={() => setPower((x) => !x)} />
          )}
          <div class="coc-dock">
            {!locked && (
              <button
                type="button"
                class="btn btn-primary btn-block"
                disabled={tradePick === null}
                onClick={() =>
                  tradePick !== null &&
                  send({
                    type: 'pickTradeRelic',
                    round: view.round,
                    tradeId: trade.id,
                    relicIndex: tradePick,
                    ...(power && secretOpen && you.canBless ? { bless: true } : {}),
                    ...(power && secretOpen && you.canCurse ? { curse: true } : {}),
                  })
                }
              >
                <ArrowLeftRight size={18} aria-hidden="true" />
                <span>{tradePick === null ? 'Pick a relic' : 'Hand it over'}</span>
              </button>
            )}
            <button type="button" class="btn btn-ghost btn-block" onClick={() => send({ type: 'cancelTrade', round: view.round })}>
              Call it off
            </button>
          </div>
        </div>
      );
    }

    // 1b. Walking the hall: your code, your relics, and the code of someone to trade with.
    const isReady = view.promenadeReady.includes(me);
    const enough = you.tradesThisRound >= view.tradeTarget;
    const clean = code.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 3);
    const incoming = you.incomingOffers[0] ?? null;
    const outgoing = you.outgoingOffer;
    const inlineLine =
      clean.length >= 2 && clean === you.code
        ? { text: "That's your own code.", bad: true }
        : offerError
          ? { text: offerError.text, bad: true }
          : notice && !incoming
            ? { text: notice.text, bad: false }
            : null;
    const instruction = incoming
      ? `${nameOf(lobby, incoming.fromId)} wants to trade`
      : outgoing
        ? `Waiting for ${nameOf(lobby, outgoing.toId)}`
        : isReady
          ? 'Ready. Trading is still open'
          : 'Ask someone for their code';

    const submitCode = () => {
      if (clean.length < 2 || clean === you.code) return;
      dismissError();
      send({ type: 'offerTrade', round: view.round, toCode: clean });
      setCode('');
    };

    return (
      <div class="coc-phone g-fill">
        {header}
        <p class="coc-instruction">{instruction}</p>
        <div class="coc-prom-top">
          <div class="coc-codetag">
            <span class="eyebrow coc-codetag-label">Your trading code</span>
            <span class="coc-codetag-hole" aria-hidden="true" />
            <span class="coc-codetag-code" aria-label={`Your code: ${you.code.split('').join(' ')}`}>
              {you.code}
            </span>
            <TradeCount done={you.tradesThisRound} target={view.tradeTarget} />
          </div>
          {incoming ? (
            <div class="coc-offer">
              <Avatar name={nameOf(lobby, incoming.fromId)} color={colorOf(lobby, incoming.fromId)} size="64px" />
              <ArrowLeftRight size={28} class="coc-offer-arrow" aria-hidden="true" />
              <Avatar name={nameOf(lobby, me)} color={colorOf(lobby, me)} size="64px" />
            </div>
          ) : (
            hand()
          )}
        </div>
        <div class="coc-slot">
          {incoming ? (
            <div class="coc-row2">
              <button
                type="button"
                class="btn btn-primary"
                onClick={() => send({ type: 'respondTrade', round: view.round, offerId: incoming.id, accept: true })}
              >
                <Check size={18} aria-hidden="true" /> Trade
              </button>
              <button
                type="button"
                class="btn btn-ghost"
                onClick={() => send({ type: 'respondTrade', round: view.round, offerId: incoming.id, accept: false })}
              >
                <X size={18} aria-hidden="true" /> Decline
              </button>
            </div>
          ) : outgoing ? (
            <button type="button" class="btn btn-ghost btn-block" onClick={() => send({ type: 'cancelTrade', round: view.round })}>
              Take back the offer
            </button>
          ) : (
            <form
              class="coc-code-form"
              onSubmit={(e) => {
                e.preventDefault();
                submitCode();
              }}
            >
              <input
                class="input coc-code-input"
                type="text"
                maxLength={3}
                autoCapitalize="characters"
                autoComplete="off"
                spellcheck={false}
                placeholder="AB"
                aria-label="Their code"
                value={code}
                onInput={(e) => {
                  setCode((e.target as HTMLInputElement).value.toUpperCase());
                  dismissError();
                }}
              />
              <button type="submit" class="btn btn-primary" disabled={clean.length < 2 || clean === you.code}>
                <ArrowLeftRight size={18} aria-hidden="true" />
                <span>Offer</span>
              </button>
            </form>
          )}
          {inlineLine && (
            <p class={`coc-notice${inlineLine.bad ? ' is-bad' : ''}`} role="status">
              {inlineLine.text}
            </p>
          )}
        </div>
        {enough && (
          <div class="coc-dock">
            <button
              type="button"
              class="btn btn-ghost btn-block"
              disabled={isReady}
              onClick={() => send({ type: 'promenadeReady', round: view.round })}
            >
              {isReady ? <Check size={18} aria-hidden="true" /> : null}
              <span>{isReady ? 'Ready' : "I'm ready"}</span>
            </button>
          </div>
        )}
        {lastTrade && (
          <button type="button" class="coc-traded" onClick={dismissTrade} aria-label="Trade done. Close">
            <span class="coc-traded-card">
              <span class="coc-traded-close" aria-hidden="true">
                <X size={22} />
              </span>
              <Avatar name={nameOf(lobby, lastTrade.partnerId)} color={colorOf(lobby, lastTrade.partnerId)} size="52px" label />
              <span class="coc-traded-swap">
                <span class="coc-traded-relic is-gave" aria-label={`You gave ${lastTrade.gave.name}`}>
                  <span class="eyebrow coc-traded-dir">Gave</span>
                  <RelicGlyph icon={lastTrade.gave.icon} size={34} />
                  <span>{lastTrade.gave.name}</span>
                </span>
                <ArrowLeftRight size={26} class="coc-traded-arrow" aria-hidden="true" />
                <span class="coc-traded-relic is-got" aria-label={`You got ${lastTrade.got.name}`}>
                  <span class="eyebrow coc-traded-dir">Got</span>
                  <RelicGlyph icon={lastTrade.got.icon} size={34} />
                  <span>{lastTrade.got.name}</span>
                </span>
              </span>
            </span>
          </button>
        )}
      </div>
    );
  }

  // 2. OFFERING: one relic into the Vault, or inspect one instead.
  if (view.phase === 'offering') {
    const choice = you.myChoice;
    if (choice) {
      const relic = you.hand[choice.index];
      return (
        <div class="coc-phone g-fill">
          {header}
          <p class="coc-instruction">Sealed. The Vault opens soon</p>
          <div class="coc-result is-pending">
            <span class="coc-result-crest">
              {choice.kind === 'inspect' ? <Search size={40} aria-hidden="true" /> : <RelicGlyph icon={relic.icon} size={44} />}
            </span>
            <span class="eyebrow">{choice.kind === 'inspect' ? 'You inspect' : 'You offer'}</span>
            <p class="coc-result-name">{relic.name}</p>
          </div>
          {!tv && <DoneWall lobby={lobby} ids={ids} done={view.submittedPlayers} named={ids.length <= 10} />}
        </div>
      );
    }

    if (inspectMode) {
      return (
        <div class="coc-phone g-fill">
          {header}
          <p class="coc-instruction">Inspect which relic?</p>
          {hand({ selected: offerPick, onPick: setOfferPick, corner: <Search size={18} aria-hidden="true" /> })}
          <div class="coc-dock">
            <button
              type="button"
              class="btn btn-primary btn-block"
              disabled={offerPick === null}
              onClick={() => offerPick !== null && send({ type: 'inspect', round: view.round, relicIndex: offerPick })}
            >
              <Search size={18} aria-hidden="true" />
              <span>{offerPick === null ? 'Pick a relic' : `Inspect ${inLine(you.hand[offerPick].name)}`}</span>
            </button>
            <button
              type="button"
              class="btn btn-ghost btn-block"
              onClick={() => {
                setInspectMode(false);
                setOfferPick(null);
              }}
            >
              <ArrowLeft size={18} aria-hidden="true" />
              <span>Back</span>
            </button>
          </div>
        </div>
      );
    }

    return (
      <div class="coc-phone g-fill">
        {header}
        <p class="coc-instruction">Offer one relic to the Vault</p>
        {hand({ selected: offerPick, onPick: setOfferPick })}
        <button
          type="button"
          class="coc-inspect"
          onClick={() => {
            setInspectMode(true);
            setOfferPick(null);
          }}
        >
          <Search size={22} aria-hidden="true" />
          <span>Inspect one instead</span>
        </button>
        <div class="coc-dock">
          <button
            type="button"
            class="btn btn-primary btn-block"
            disabled={offerPick === null}
            onClick={() => offerPick !== null && send({ type: 'deposit', round: view.round, choice: offerPick })}
          >
            {offerPick === null ? 'Pick a relic' : `Offer ${inLine(you.hand[offerPick].name)}`}
          </button>
        </div>
      </div>
    );
  }

  // 3. AUDIENCE: what your offering really was (or what Inspect read), then talk.
  if (view.phase === 'audience') {
    const isReady = view.audienceReady.includes(me);
    const receipt = you.vaultReceipts.find((r) => r.round === view.round) ?? null;
    const inspect = you.inspections.find((r) => r.round === view.round) ?? null;
    const sum = view.lastOffering;
    return (
      <div class="coc-phone g-fill">
        {header}
        <p class="coc-instruction">The Audience. Talk it over</p>
        {receipt ? (
          <div class={`coc-result is-reveal ${receipt.pure ? 'is-pure' : 'is-cursed'}`}>
            <span class="coc-result-crest">
              <RelicGlyph icon={receipt.icon} size={44} />
            </span>
            <span class="eyebrow">You offered</span>
            <p class="coc-result-name">{receipt.name}</p>
            <span class="coc-stamp">
              <PureIcon pure={receipt.pure} size={16} />
              <span>{receipt.pure ? 'Pure' : 'Cursed'}</span>
            </span>
          </div>
        ) : inspect ? (
          <div class={`coc-result is-reveal ${inspect.readsPure ? 'is-pure' : 'is-cursed'}`}>
            <span class="coc-result-crest">
              <RelicGlyph icon={inspect.icon} size={44} />
            </span>
            <span class="eyebrow">You inspected</span>
            <p class="coc-result-name">{inspect.name}</p>
            <span class="coc-stamp">
              <Search size={16} aria-hidden="true" />
              <span>Shows {inspect.readsPure ? 'Pure' : 'Cursed'}</span>
            </span>
          </div>
        ) : null}
        {!tv && sum && <TallyPair pure={sum.pureAdded} cursed={sum.cursedAdded} />}
        <div class="coc-dock">
          <button
            type="button"
            class="btn btn-primary btn-block"
            disabled={isReady}
            onClick={() => send({ type: 'audienceReady', round: view.round })}
          >
            {isReady ? <Check size={18} aria-hidden="true" /> : <Gavel size={18} aria-hidden="true" />}
            <span>{isReady ? 'Ready' : 'Ready to vote'}</span>
          </button>
        </div>
      </div>
    );
  }

  // 4. VETO: pick, then confirm.
  if (view.phase === 'veto') {
    const voted = you.myVote;
    // A pick whose player has since left can't be sent: drop it.
    const livePick = vetoPick === 'skip' || (vetoPick !== null && ids.includes(vetoPick)) ? vetoPick : null;
    const pick = voted ?? livePick;
    const options: VoteOption[] = [
      { id: 'skip', label: 'Skip the Veto' },
      ...ids
        .filter((id) => id !== me)
        .map((id) => ({
          id,
          label: nameOf(lobby, id),
          color: colorOf(lobby, id),
          disabled: id === view.lastDisgracedId,
          hint: id === view.lastDisgracedId ? 'Safe this round' : undefined,
        })),
    ];
    return (
      <div class="coc-phone g-fill">
        {header}
        <p class="coc-instruction">{voted ? 'Your vote is in' : 'The Royal Veto. Choose someone, or skip'}</p>
        <Vote
          options={options}
          value={pick}
          changeable={!voted}
          disabled={!!voted}
          label="Who do you Veto?"
          onVote={setVetoPick}
        />
        {voted && !tv && <DoneWall lobby={lobby} ids={ids} done={view.votedPlayers} named={ids.length <= 10} />}
        {!voted && (
          <div class="coc-dock is-sticky">
            <button
              type="button"
              class="btn btn-primary btn-block"
              disabled={!livePick}
              onClick={() => livePick && send({ type: 'vetoVote', round: view.round, target: livePick })}
            >
              <Gavel size={18} aria-hidden="true" />
              <span>
                {!livePick ? 'Pick someone' : livePick === 'skip' ? 'Skip the Veto' : `Veto ${nameOf(lobby, livePick)}`}
              </span>
            </button>
          </div>
        )}
      </div>
    );
  }

  // 5. VETO REVEAL
  if (view.phase === 'veto-reveal') {
    if (tv) return <LookUp lobby={lobby} words="Watch the Veto" />;
    const head = vetoHeadline(view, lobby);
    return (
      <div class="coc-phone g-fill">
        {header}
        <p class={`coc-instruction coc-call ${head.team === 'usurpers' ? 'coc-cursed' : head.team ? 'coc-pure' : ''}`}>{head.call}</p>
        <p class="coc-sub">{head.line}</p>
        {view.lastVeto && <VoteGroups votes={view.lastVeto.votes} lobby={lobby} size="28px" />}
      </div>
    );
  }

  // 6. VERDICT / DONE
  if (tv) return <LookUp lobby={lobby} words="See the verdict" />;
  const teams = view.revealedTeams;
  return (
    <div class="coc-phone g-fill">
      {header}
      <p class={`coc-instruction coc-call ${view.winner === 'usurpers' ? 'coc-cursed' : 'coc-pure'}`}>{winCall(view)}</p>
      <StoryList view={view} lobby={lobby} size="30px" />
      {teams && view.revealedRoles && (
        <ul class="coc-phone-teams">
          {view.players.map((id) => (
            <li key={id}>
              <PlayerChip lobby={lobby} id={id} you={id === me} />
              <span class={teams[id] === 'loyalists' ? 'coc-pure' : 'coc-cursed'}>{ROLES[view.revealedRoles![id]].name}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

// ---------- TV (Screen) ----------

function VaultScales({ view }: { view: V }) {
  const pct = (n: number, of: number) => Math.min(100, Math.round((n / Math.max(1, of)) * 100));
  return (
    <div class="coc-scales">
      {([true, false] as const).map((pure) => {
        const n = pure ? view.vaultPure : view.vaultCursed;
        const of = pure ? view.pureTarget : view.cursedTarget;
        return (
          <div key={String(pure)} class={`coc-scale ${pure ? 'is-pure' : 'is-cursed'}`}>
            <div class="coc-scale-top">
              <span class="coc-scale-label">
                <PureIcon pure={pure} /> {pure ? 'Pure' : 'Cursed'}
              </span>
              <span class="coc-scale-val">
                {n} / {of}
              </span>
            </div>
            <div class="coc-scale-track">
              <div class="coc-scale-fill" style={{ width: `${pct(n, of)}%` }} />
            </div>
          </div>
        );
      })}
    </div>
  );
}

function SafeNote({ view, lobby }: { view: V; lobby: Lobby }) {
  const id = view.lastDisgracedId;
  if (!id) return null;
  return (
    <p class="coc-tv-safe">
      <Avatar name={nameOf(lobby, id)} color={colorOf(lobby, id)} size={u(3.6)} />
      <span>{nameOf(lobby, id)} can't be Vetoed this round.</span>
    </p>
  );
}

function Screen({ view, lobby }: ScreenProps<V>) {
  useCourtCues(view);
  const ids = activeIds(view);
  const punch = u(tvPunch(ids.length));
  const named = ids.length <= 12;
  const step = stepFor(view.phase);
  const over = isOver(view.phase);

  const head = (
    <div class="coc-tv-head">
      <h1 class="coc-tv-title">
        <Scale aria-hidden="true" />
        <span>Court of Curses</span>
      </h1>
      {step && (
        <span class="coc-tv-step" aria-label={`Step ${step.num} of 4: ${step.title}`}>
          <StepIcon stepKey={step.key} />
          <span>
            {step.num}/4 · {step.title}
          </span>
        </span>
      )}
      <div class="coc-tv-clock">
        {view.round > 0 && <RoundDots round={view.round} rounds={view.maxRounds} size={u(1.8)} />}
        {!over && (
          <Timer
            deadline={view.deadline}
            total={view.phaseMs}
            size="l"
            quiet={view.phase === 'role' || view.phase === 'audience' || view.phase === 'veto-reveal'}
          />
        )}
      </div>
    </div>
  );

  const frame = (stage: ComponentChildren, scales = true) => (
    <div class="coc-screen">
      {head}
      {scales && <VaultScales view={view} />}
      <div class="coc-tv-stage">{stage}</div>
    </div>
  );

  if (view.phase === 'role') {
    return frame(
      <>
        <Smartphone class="coc-tv-hero" aria-hidden="true" />
        <p class="coc-tv-call">Check your phone</p>
        <p class="coc-tv-sub">
          {plural(view.usurperCount, 'Usurper')} hide among {view.players.length} guests.
        </p>
      </>,
    );
  }

  if (view.phase === 'promenade') {
    return frame(
      <>
        <p class="coc-tv-call">The Promenade</p>
        <p class="coc-tv-sub">
          Guests swap codes and trade relics. Each needs {view.tradeTarget} trades before tapping Ready.
        </p>
        <span class="coc-tv-count" aria-label={`${view.tradeCount} trades so far`}>
          <ArrowLeftRight aria-hidden="true" />
          <strong>{view.tradeCount}</strong>
        </span>
        <DoneWall lobby={lobby} ids={ids} done={view.promenadeReady} size={punch} named={named} />
      </>,
    );
  }

  if (view.phase === 'offering') {
    return frame(
      <>
        <p class="coc-tv-call">The Offering</p>
        <p class="coc-tv-sub">Offer one relic to the Vault, or inspect one.</p>
        <DoneWall lobby={lobby} ids={ids} done={view.submittedPlayers} size={punch} named={named} />
      </>,
    );
  }

  if (view.phase === 'audience') {
    const sum = view.lastOffering;
    return frame(
      <>
        <p class="coc-tv-call">The Audience</p>
        {sum && <TallyPair pure={sum.pureAdded} cursed={sum.cursedAdded} />}
        <p class="coc-tv-sub">The guests talk it over before the Veto.</p>
        <SafeNote view={view} lobby={lobby} />
        <DoneWall lobby={lobby} ids={ids} done={view.audienceReady} size={punch} named={named} />
      </>,
    );
  }

  if (view.phase === 'veto') {
    return frame(
      <>
        <p class="coc-tv-call">The Royal Veto</p>
        <p class="coc-tv-sub">Each guest chooses someone to Veto, or skips.</p>
        <SafeNote view={view} lobby={lobby} />
        <DoneWall lobby={lobby} ids={ids} done={view.votedPlayers} size={punch} named={named} />
      </>,
    );
  }

  if (view.phase === 'veto-reveal') {
    const v = view.lastVeto;
    const h = vetoHeadline(view, lobby);
    const tone = h.team === 'usurpers' ? 'coc-cursed' : h.team ? 'coc-pure' : '';
    return frame(
      <>
        <div class="coc-tv-verdict-line">
          {v?.targetId ? (
            <Avatar name={nameOf(lobby, v.targetId)} color={colorOf(lobby, v.targetId)} size={u(8)} />
          ) : (
            <Gavel class="coc-tv-hero" aria-hidden="true" />
          )}
          <p class={`coc-tv-call ${tone}`}>{h.call}</p>
        </div>
        <p class="coc-tv-sub">
          {v?.targetId && !v.princeCaught && (v.destroyedCursed > 0 || v.destroyedPure > 0) && (
            <span class={`coc-tv-burn ${tone}`}>
              <Ban aria-hidden="true" />
              <PureIcon pure={h.team === 'loyalists'} />
            </span>
          )}
          {h.line}
        </p>
        {v && <VoteGroups votes={v.votes} lobby={lobby} size={u(ids.length > 12 ? 3.4 : 4.2)} />}
      </>,
    );
  }

  // VERDICT / DONE
  const teams = view.revealedTeams;
  const roles = view.revealedRoles;
  const side = (team: Team) => (
    <section class={`coc-tv-team ${team === 'loyalists' ? 'is-loyal' : 'is-usurp'}`} aria-label={team}>
      <h2 class="coc-tv-team-head">{team === 'loyalists' ? 'Loyalists' : 'Usurpers'}</h2>
      <div class="coc-tv-team-grid">
        {view.players
          .filter((id) => teams?.[id] === team)
          .map((id) => (
            <div key={id} class="coc-tv-member">
              <Avatar name={nameOf(lobby, id)} color={colorOf(lobby, id)} size={u(ids.length > 14 ? 3.6 : 4.4)} />
              <span>
                <strong>{nameOf(lobby, id)}</strong>
                <span class="coc-tv-member-role">{roles ? ROLES[roles[id]].name : ''}</span>
              </span>
            </div>
          ))}
      </div>
    </section>
  );
  return frame(
    <>
      <p class={`coc-tv-call ${view.winner === 'usurpers' ? 'coc-cursed' : 'coc-pure'}`}>{winCall(view)}</p>
      {/* A big court needs the room for its two team lists. */}
      <StoryList view={view} lobby={lobby} size={u(3.6)} max={view.players.length > 16 ? 2 : 4} />
      {teams && (
        <div class="coc-tv-teams">
          {side('loyalists')}
          {side('usurpers')}
        </div>
      )}
    </>,
    false,
  );
}

// ---------- Rules ----------

/** What to do right now (ClientGameModule.now). */
const now = (view: V) => (view.phase === 'done' ? null : GUIDE_NOW[view.phase].join(' '));

const steps: HowSteps = [
  { icon: Eye, text: 'Check your phone: loyal, or Usurper traitor?' },
  { icon: ArrowLeftRight, text: 'Swap items, then put one in the vault.' },
  { icon: Vault, text: 'Loyalists want Pure items. Usurpers want Cursed.' },
];

function Rules() {
  const [rolesOpen, setRolesOpen] = useState(false);
  return (
    <div class="g-stack">
      <RulesSheet
        story="Welcome to King Mustard's treasury, honoured guests! Tonight we fill the Royal Vault with Pure heirlooms. Sadly, a few of you are Usurpers who smile, trade like everyone else, and slip Cursed relics in when nobody is looking."
        how={[
          'Your phone tells you your side and your role, and hands you two relics. Loyalists cannot see which relics are Cursed. Usurpers can.',
          'The Promenade: ask a guest for their code and offer a trade. You each pick one relic to hand over. Each guest needs two trades (three in a big court) before tapping Ready.',
          'The Offering: put one relic in the Vault, or inspect one to see whether it shows Pure or Cursed. If you traded enough, your role power tells you something now.',
          'The Audience: the Vault shows how many Pure and Cursed points went in. The guests talk it over.',
          'The Royal Veto: everyone votes for one guest to Veto, or skips. A Vetoed Usurper loses their Cursed offerings, and a Vetoed Loyalist their Pure ones. If the Crowned Prince is Vetoed, the Usurpers win.',
        ]}
        scoring={[
          'Loyalists, 10 points each: the Vault reaches its Pure target.',
          'Usurpers, 10 points each: the Vault reaches its Cursed target.',
          'Usurpers, 10 points each: the court Vetoes the Crowned Prince.',
          'Usurpers, 10 points each: the last round ends before the Vault is filled with Pure.',
        ]}
        note="The Crowned Prince's Pure offerings and the Pretender's Cursed ones count double. A guest who was just Vetoed cannot be Vetoed the next round. Tap the eye on your phone to see your secret: your role, your power and what you know about your relics."
      />
      <div>
        <button type="button" class="coc-drawer-btn" aria-expanded={rolesOpen} onClick={() => setRolesOpen((x) => !x)}>
          <span class="coc-icon-label">
            <BookOpen size={16} aria-hidden="true" />
            <span>The 7 court roles</span>
          </span>
          {rolesOpen ? <ChevronUp size={18} aria-hidden="true" /> : <ChevronDown size={18} aria-hidden="true" />}
        </button>
        {rolesOpen && <RolesList />}
      </div>
    </div>
  );
}

export default { Player: hostPlayer(Player, useHost), Screen: hostScreen(Screen, useHost), Rules, steps, now, welcome: moment } satisfies ClientGameModule;
