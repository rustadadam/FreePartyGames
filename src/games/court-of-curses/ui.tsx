// Court of Curses UI: Player (phone-first), Screen (3m TV), and Rules.
import { useEffect, useState } from 'preact/hooks';
import {
  Archive,
  ArrowLeftRight,
  BookOpen,
  Check,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Crown,
  Eye,
  EyeOff,
  Flame,
  Footprints,
  Gavel,
  Gem,
  Hourglass,
  KeyRound,
  Lock,
  MessageSquare,
  Scale,
  ScrollText,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Skull,
  Sparkles,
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
  useServerNow,
  useSfxCount,
  useSfxCue,
} from '../../client/kit';
import type { VoteOption } from '../../client/kit';
import type { ClientGameModule, PlayerProps, ScreenProps } from '../../client/gameModule';
import type { Lobby } from '../../shared/types';
import type { CourtAction, CourtView, Phase, RoleClue } from './logic';
import { ROLES, type RelicIcon, type RoleId } from './relics';
import { play } from './sfx';
import './ui.css';

type V = CourtView;
const GREY = '#9aa5b1';
const ROLE_ORDER: RoleId[] = [
  'prince',
  'blesser',
  'wizard',
  'appraiser',
  'medium',
  'defiler',
  'illusionist',
  'spy',
  'hypnotist',
];

const ROUND_STEPS = [
  { key: 'promenade', num: 1, title: 'Promenade', desc: 'Walk around, ask for codes & swap relics' },
  { key: 'offering', num: 2, title: 'Offering', desc: 'Read your Sense clue & deposit 1 relic or Hold' },
  { key: 'audience', num: 3, title: 'Audience', desc: 'Check what hit the Vault & debate suspects' },
  { key: 'veto', num: 4, title: 'Royal Veto', desc: 'Vote to Disgrace a suspect — spare the Prince' },
] as const;

const nameOf = (lobby: Lobby, id: string | null | undefined): string => playerOf(lobby, id)?.name ?? 'Guest';
const colorOf = (lobby: Lobby, id: string): string => playerOf(lobby, id)?.color ?? GREY;
const activeIds = (view: V): string[] => view.players.filter((id) => !view.gone.includes(id));
const shortRelicName = (name: string): string => name.replace(/^The\s+/i, '');

function StepIcon({ stepKey, size = 18 }: { stepKey: (typeof ROUND_STEPS)[number]['key']; size?: number | string }) {
  const props = { size, strokeWidth: 2.2, 'aria-hidden': true as const };
  switch (stepKey) {
    case 'promenade': return <Footprints {...props} />;
    case 'offering': return <Archive {...props} />;
    case 'audience': return <MessageSquare {...props} />;
    case 'veto': return <Gavel {...props} />;
  }
}

function RelicGlyph({ icon, size = 26 }: { icon: RelicIcon; size?: number }) {
  const props = { size, strokeWidth: 2.1, class: 'cc-relic-icon', 'aria-hidden': true as const };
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

function RoleClueGlyph({ kind }: { kind: RoleClue['kind'] }) {
  const props = { size: 17, strokeWidth: 2.2, 'aria-hidden': true as const };
  switch (kind) {
    case 'blesser': return <Sparkles {...props} />;
    case 'wizard': return <Scale {...props} />;
    case 'appraiser':
    case 'medium': return <Gem {...props} />;
    case 'spy':
    case 'hypnotist': return <Eye {...props} />;
  }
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

function PhaseProgressBar({ deadline, total }: { deadline: number | null; total: number }) {
  const now = useServerNow(200);
  if (!deadline || !total) return null;
  const frac = Math.max(0, Math.min(1, (deadline - now) / total));
  return (
    <div class="cc-progress-bar" role="progressbar" aria-label="Time until next step" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(frac * 100)}>
      <span style={{ transform: `scaleX(${frac})` }} />
    </div>
  );
}

function RolesListContent({ loyalistCount, usurperCount }: { loyalistCount?: number; usurperCount?: number }) {
  const loyalists = ROLE_ORDER.filter((id) => ROLES[id].team === 'loyalists');
  const usurpers = ROLE_ORDER.filter((id) => ROLES[id].team === 'usurpers');

  const renderGroup = (title: string, ids: RoleId[], isLoyal: boolean) => (
    <div class="cc-roles-group">
      <div class={`cc-roles-group-head ${isLoyal ? 'is-loyal' : 'is-usurp'}`}>
        {isLoyal ? <Sparkles size={16} aria-hidden="true" /> : <Skull size={16} aria-hidden="true" />}
        <span>{title}</span>
      </div>
      <ul class="cc-roles-list">
        {ids.map((id) => {
          const r = ROLES[id];
          return (
            <li key={id} class="cc-roles-item">
              <div class="cc-roles-item-top">
                <strong>{r.name}</strong>
                <span class={`cc-read-badge ${r.readsAs === 'Clear' ? 'is-clear' : 'is-shadow'}`}>
                  {r.readsAs === 'Clear' ? <ShieldCheck size={13} aria-hidden="true" /> : <Eye size={13} aria-hidden="true" />}
                  {r.readsAs}
                </span>
              </div>
              <p>{r.summary}</p>
            </li>
          );
        })}
      </ul>
    </div>
  );

  return (
    <div class="cc-roles-content">
      {loyalistCount !== undefined && usurperCount !== undefined && (
        <div class="cc-team-split">
          <span class="cc-tag-pure">
            <Sparkles size={14} aria-hidden="true" /> {loyalistCount} Loyalists
          </span>
          <span class="cc-tag-cursed">
            <Skull size={14} aria-hidden="true" /> {usurperCount} Usurpers
          </span>
        </div>
      )}
      {renderGroup('Loyalists · Fill Vault with Pure', loyalists, true)}
      {renderGroup('Usurpers · Corrupt Vault or Veto Prince', usurpers, false)}
    </div>
  );
}

function MiniVault({ view }: { view: V }) {
  return (
    <div class="cc-mini-vault" aria-label="Royal Vault progress">
      <div class="cc-mini-meter is-pure">
        <span class="cc-icon-label">
          <Sparkles size={14} aria-hidden="true" /> Pure
        </span>
        <strong>{view.vaultPure}/{view.pureTarget}</strong>
      </div>
      <div class="cc-mini-meter is-cursed">
        <span class="cc-icon-label">
          <Skull size={14} aria-hidden="true" /> Cursed
        </span>
        <strong>{view.vaultCursed}/{view.cursedTarget}</strong>
      </div>
    </div>
  );
}

function VaultScales({ view }: { view: V }) {
  const purePct = Math.min(100, Math.round((view.vaultPure / Math.max(1, view.pureTarget)) * 100));
  const cursedPct = Math.min(100, Math.round((view.vaultCursed / Math.max(1, view.cursedTarget)) * 100));
  return (
    <div class="cc-scales">
      <div class="cc-scale-card is-pure">
        <div class="cc-scale-top">
          <span class="cc-scale-label">
            <Sparkles size={u(2.4)} aria-hidden="true" /> Pure Vault
          </span>
          <span class="cc-scale-val">{view.vaultPure} / {view.pureTarget}</span>
        </div>
        <div class="cc-scale-track">
          <div class="cc-scale-fill" style={{ width: `${purePct}%` }} />
        </div>
      </div>
      <div class="cc-scale-card is-cursed">
        <div class="cc-scale-top">
          <span class="cc-scale-label">
            <Skull size={u(2.4)} aria-hidden="true" /> Cursed Vault
          </span>
          <span class="cc-scale-val">{view.vaultCursed} / {view.cursedTarget}</span>
        </div>
        <div class="cc-scale-track">
          <div class="cc-scale-fill" style={{ width: `${cursedPct}%` }} />
        </div>
      </div>
    </div>
  );
}

type PlayerViewData = NonNullable<V['you']>;

function hasHistory(you: PlayerViewData): boolean {
  return (
    you.tradeLog.length > 0 ||
    you.vaultReceipts.length > 0 ||
    you.roundClues.length > 0 ||
    you.heldRounds.length > 0
  );
}

function collectHistoryRounds(you: PlayerViewData): number[] {
  const rounds = new Set<number>();
  for (const t of you.tradeLog) rounds.add(t.round);
  for (const v of you.vaultReceipts) rounds.add(v.round);
  for (const c of you.roundClues) rounds.add(c.round);
  for (const r of you.heldRounds) rounds.add(r);
  return [...rounds].sort((a, b) => b - a);
}

function HistoryButton({ view, onOpen }: { view: V; onOpen: () => void }) {
  const you = view.you;
  if (!you || !hasHistory(you)) return null;
  const roundsCount = collectHistoryRounds(you).length;
  const tradeCount = you.tradeLog.length;
  const meta = [
    roundsCount > 0 ? `${roundsCount} round${roundsCount === 1 ? '' : 's'}` : '',
    tradeCount > 0 ? `${tradeCount} swap${tradeCount === 1 ? '' : 's'}` : '',
  ]
    .filter(Boolean)
    .join(' · ');

  return (
    <button type="button" class="cc-drawer-btn" onClick={onOpen}>
      <span class="cc-icon-label">
        <ScrollText size={16} aria-hidden="true" />
        <span class="cc-drawer-title">History</span>
      </span>
      <span class="cc-drawer-meta">
        <span>{meta}</span>
        <ChevronRight size={17} aria-hidden="true" />
      </span>
    </button>
  );
}

function HistoryModal({ view, lobby, onClose }: { view: V; lobby: Lobby; onClose: () => void }) {
  const you = view.you;
  if (!you) return null;
  const rounds = collectHistoryRounds(you);

  return (
    <div class="cc-modal-backdrop" onClick={onClose}>
      <div
        class="cc-modal"
        role="dialog"
        aria-modal="true"
        aria-label="Your Court History"
        onClick={(e) => e.stopPropagation()}
      >
        <div class="cc-modal-head">
          <strong>Your History</strong>
          <button
            type="button"
            class="btn btn-ghost btn-s"
            aria-label="Close history"
            onClick={onClose}
          >
            <X size={18} aria-hidden="true" />
          </button>
        </div>

        <div class="cc-hist-list">
          {rounds.map((r) => {
            const receipt = you.vaultReceipts.find((v) => v.round === r) ?? null;
            const held = !receipt && you.heldRounds.includes(r);
            const clue = you.roundClues.find((c) => c.round === r) ?? null;
            const trades = you.tradeLog.filter((t) => t.round === r);

            return (
              <section key={r} class="cc-hist-round" aria-label={`Round ${r} history`}>
                <div class="cc-hist-round-head">
                  <span class="cc-hist-round-title">
                    <strong>Round {r}</strong>
                    {r === view.round && <span class="cc-hist-now">Now</span>}
                  </span>
                  {receipt ? (
                    receipt.destroyedRound !== null ? (
                      <span class="cc-hist-outcome is-burned">
                        <Flame size={13} aria-hidden="true" />
                        <span>Burned R{receipt.destroyedRound}</span>
                      </span>
                    ) : receipt.pure ? (
                      <span class="cc-hist-outcome is-pure">
                        <Sparkles size={13} aria-hidden="true" />
                        <span>{receipt.points > 1 ? `Pure ×${receipt.points}` : 'Pure'}</span>
                      </span>
                    ) : (
                      <span class="cc-hist-outcome is-cursed">
                        <Skull size={13} aria-hidden="true" />
                        <span>Cursed</span>
                      </span>
                    )
                  ) : held ? (
                    <span class="cc-hist-outcome is-held">
                      <Lock size={13} aria-hidden="true" />
                      <span>Held</span>
                    </span>
                  ) : r === view.round ? (
                    <span class="cc-hist-outcome is-live">In progress</span>
                  ) : null}
                </div>

                {receipt && (
                  <div class="cc-hist-offering">
                    <span class="cc-hist-label">Offered</span>
                    <span class="cc-hist-relic">
                      <RelicGlyph icon={receipt.icon} size={16} />
                      <span>{shortRelicName(receipt.name)}</span>
                    </span>
                    {receipt.destroyedRound !== null && (
                      <span class="cc-hist-was">({receipt.pure ? 'was Pure' : 'was Cursed'})</span>
                    )}
                  </div>
                )}

                {clue && (
                  <div class="cc-hist-clue">
                    <span
                      class={`cc-shadow-pill${
                        clue.shadowSense === 0
                          ? ' is-clear'
                          : clue.shadowSense === null
                            ? ' is-muted'
                            : ''
                      }`}
                    >
                      {clue.shadowSense === null ? (
                        <>
                          <EyeOff size={14} aria-hidden="true" />
                          <span>Sense unfilled</span>
                        </>
                      ) : clue.shadowSense === 0 ? (
                        <>
                          <ShieldCheck size={14} aria-hidden="true" />
                          <span>0 Shadows · Clear</span>
                        </>
                      ) : (
                        <>
                          <Eye size={14} aria-hidden="true" />
                          <span>{clue.shadowSense} Shadow{clue.shadowSense > 1 ? 's' : ''}</span>
                        </>
                      )}
                    </span>
                    {clue.roleClue && (
                      <p class="cc-hist-clue-text">
                        <RoleClueGlyph kind={clue.roleClue.kind} />
                        <span>{clue.roleClue.text}</span>
                      </p>
                    )}
                  </div>
                )}

                {trades.length > 0 ? (
                  <ul class="cc-hist-trades" aria-label={`Round ${r} swaps`}>
                    {trades.map((t, i) => {
                      const partnerName = nameOf(lobby, t.partnerId);
                      const partnerColor = colorOf(lobby, t.partnerId);
                      return (
                        <li key={i} class="cc-hist-trade">
                          <div class="cc-hist-partner">
                            <Avatar name={partnerName} color={partnerColor} size="24px" />
                            <strong>{partnerName}</strong>
                          </div>
                          <div class="cc-hist-swap">
                            <span class="cc-hist-dir is-gave">Gave</span>
                            <span class="cc-hist-relic">
                              <RelicGlyph icon={t.sentIcon} size={15} />
                              <span>{shortRelicName(t.sent)}</span>
                            </span>
                            <span class="cc-hist-dir is-got">Got</span>
                            <span class="cc-hist-relic">
                              <RelicGlyph icon={t.receivedIcon} size={15} />
                              <span>{shortRelicName(t.received)}</span>
                            </span>
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                ) : (
                  <p class="cc-hist-empty">No swaps this round.</p>
                )}
              </section>
            );
          })}
        </div>
      </div>
    </div>
  );
}

// ---------- Phone (Player) ----------

function Player({ view, lobby, me, send }: PlayerProps<V, CourtAction>) {
  useCourtCues(view);
  const you = view.you;
  const [roleOpen, setRoleOpen] = useState(false);
  const [rolesGuideOpen, setRolesGuideOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [pickedRelic, setPickedRelic] = useState<0 | 1 | null>(null);
  const [partnerCode, setPartnerCode] = useState('');
  const [offeringPick, setOfferingPick] = useState<0 | 1 | 'hold' | null>(null);

  useEffect(() => {
    setOfferingPick(null);
    setPartnerCode('');
    setPickedRelic(null);
    if (view.phase === 'role' || view.phase === 'verdict' || view.phase === 'done') {
      setHistoryOpen(false);
    }
  }, [view.round, view.phase]);

  useEffect(() => {
    setPickedRelic(null);
  }, [you?.activeTrade?.id]);

  if (!you) {
    return <LookUp lobby={lobby} words="Court in session" />;
  }

  if (view.phase === 'role') {
    return (
      <RoleCard
        eyebrow={you.team === 'loyalists' ? 'Team: Loyalists · Secret Role' : 'Team: Usurpers · Secret Role'}
        role={you.roleName}
        detail={you.cardDetail}
        deadline={view.deadline}
        total={view.phaseMs}
      />
    );
  }

  const showClock =
    view.phase === 'promenade' ||
    view.phase === 'offering' ||
    view.phase === 'audience' ||
    view.phase === 'veto';
  const showMiniVault = !lobby.screenConnected && view.phase !== 'verdict' && view.phase !== 'done';

  const header = (
    <>
      <div class="cc-bar">
        <RoundDots round={view.round} rounds={view.maxRounds} />
        <div class="cc-bar-actions">
          <button
            type="button"
            class={`cc-role-pill${roleOpen ? ' is-open' : ''}`}
            onClick={() => setRoleOpen((x) => !x)}
            aria-expanded={roleOpen}
          >
            {roleOpen ? <EyeOff size={14} aria-hidden="true" /> : <Eye size={14} aria-hidden="true" />}
            <span>{roleOpen ? 'Hide' : 'Role'}</span>
          </button>
          <button
            type="button"
            class="cc-role-pill"
            onClick={() => setRolesGuideOpen(true)}
            aria-label="View all roles"
          >
            <BookOpen size={14} aria-hidden="true" />
            <span>Roles</span>
          </button>
        </div>
        {showClock && (
          <Timer deadline={view.deadline} total={view.phaseMs} quiet={view.phase === 'audience'} />
        )}
      </div>
      {roleOpen && (
        <div class="cc-role-drawer" role="region" aria-label="Your secret role">
          <div class="g-spread">
            <strong>{you.roleName}</strong>
            <span class={`cc-team-badge ${you.team === 'loyalists' ? 'is-loyal' : 'is-usurp'}`}>
              {you.team === 'loyalists' ? <Sparkles size={13} aria-hidden="true" /> : <Skull size={13} aria-hidden="true" />}
              {you.team === 'loyalists' ? 'Loyalists' : 'Usurpers'}
            </span>
          </div>
          <span>{you.roleSummary}</span>
        </div>
      )}
      {rolesGuideOpen && (
        <div class="cc-modal-backdrop" onClick={() => setRolesGuideOpen(false)}>
          <div
            class="cc-modal"
            role="dialog"
            aria-modal="true"
            aria-label="All Court of Curses roles"
            onClick={(e) => e.stopPropagation()}
          >
            <div class="cc-modal-head">
              <strong>Court Roles</strong>
              <button
                type="button"
                class="btn btn-ghost btn-s"
                aria-label="Close roles list"
                onClick={() => setRolesGuideOpen(false)}
              >
                <X size={18} aria-hidden="true" />
              </button>
            </div>
            <RolesListContent loyalistCount={view.loyalistCount} usurperCount={view.usurperCount} />
          </div>
        </div>
      )}
      {historyOpen && (
        <HistoryModal view={view} lobby={lobby} onClose={() => setHistoryOpen(false)} />
      )}
      {showMiniVault && <MiniVault view={view} />}
    </>
  );

  // 0. ROUND TRANSITION
  if (view.phase === 'round-intro') {
    return (
      <div class="cc-phone">
        {header}
        <div>
          <p class="cc-instruction">Round {view.round} of {view.maxRounds}</p>
          <p class="cc-sub">Here is what to do this round:</p>
        </div>
        {view.lastDisgracedId && (
          <div class="cc-notice-pill">
            <ShieldAlert size={16} aria-hidden="true" />
            <span>{nameOf(lobby, view.lastDisgracedId)} is immune from Veto this round.</span>
          </div>
        )}
        <ol class="cc-roadmap">
          {ROUND_STEPS.map((s, idx) => (
            <li key={s.key} class={`cc-roadmap-step${idx === 0 ? ' is-next' : ''}`}>
              <span class="cc-roadmap-icon">
                <StepIcon stepKey={s.key} size={18} />
              </span>
              <div>
                <strong>{s.num}. {s.title}</strong>
                <span>{s.desc}</span>
              </div>
            </li>
          ))}
        </ol>
        <PhaseProgressBar deadline={view.deadline} total={view.phaseMs} />
      </div>
    );
  }

  // 1. PROMENADE
  if (view.phase === 'promenade') {
    // 1a. Active accepted trade: focus solely on picking a relic to send
    if (you.activeTrade) {
      const trade = you.activeTrade;
      const partnerName = nameOf(lobby, trade.partnerId);
      const locked = trade.myPicked !== null;

      return (
        <div class="cc-phone">
          {header}
          <div>
            <p class="cc-instruction cc-icon-label">
              <ArrowLeftRight size={22} aria-hidden="true" />
              <span>Trading with {partnerName}</span>
            </p>
            <p class="cc-sub">
              {locked
                ? `You picked ${you.hand[trade.myPicked!].name}. Waiting for ${partnerName}…`
                : trade.partnerPicked
                  ? `${partnerName} is ready — pick 1 relic to swap.`
                  : 'Choose 1 relic from your hand to swap.'}
            </p>
          </div>

          <div class="cc-relics" role="radiogroup" aria-label="Select a relic to swap">
            {([0, 1] as const).map((idx) => {
              const selected = locked ? trade.myPicked === idx : pickedRelic === idx;
              return (
                <button
                  key={idx}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  disabled={locked}
                  class={`cc-relic${selected ? ' is-selected' : ''}`}
                  onClick={() => setPickedRelic(idx)}
                >
                  <RelicGlyph icon={you.hand[idx].icon} />
                  <span>{you.hand[idx].name}</span>
                </button>
              );
            })}
          </div>

          <div class="cc-dock">
            {!locked && (
              <button
                type="button"
                class="btn btn-primary btn-block"
                disabled={pickedRelic === null}
                onClick={() => {
                  if (pickedRelic !== null) {
                    send({
                      type: 'pickTradeRelic',
                      round: view.round,
                      tradeId: trade.id,
                      relicIndex: pickedRelic,
                    });
                  }
                }}
              >
                {pickedRelic !== null ? `Send ${you.hand[pickedRelic].name}` : 'Pick a relic'}
              </button>
            )}
            <button
              type="button"
              class="btn btn-ghost btn-block"
              onClick={() => send({ type: 'cancelTrade', round: view.round })}
            >
              Cancel Trade
            </button>
          </div>
        </div>
      );
    }

    // 1b. Normal Promenade: show your code + Sense Bar, incoming request, hand strip, code entry
    const senseDone = you.tradesThisRound >= view.senseTarget;
    const isReady = view.promenadeReady.includes(me);
    const cleanCode = partnerCode.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 3);
    const incoming = you.incomingOffers[0] ?? null;

    return (
      <div class="cc-phone">
        {header}

        <div class="cc-sense-row">
          <div>
            <span class="eyebrow" style={{ display: 'block' }}>Your code</span>
            <span class="cc-code-badge">{you.code}</span>
          </div>
          <div style={{ textAlign: 'right' }}>
            <span class="eyebrow" style={{ display: 'block', marginBottom: '4px' }}>
              Sense {Math.min(you.tradesThisRound, view.senseTarget)}/{view.senseTarget}
            </span>
            <div class="cc-sense-dots" aria-label={`${you.tradesThisRound} of ${view.senseTarget} Sense Bar trades`}>
              {Array.from({ length: view.senseTarget }, (_, i) => (
                <span key={i} class={`cc-sense-dot${i < you.tradesThisRound ? ' is-filled' : ''}`}>
                  {i < you.tradesThisRound && <Eye size={11} aria-hidden="true" />}
                </span>
              ))}
            </div>
          </div>
        </div>

        {incoming && (
          <div class="cc-offer-card" role="region" aria-label="Incoming trade offer">
            <div class="cc-offer-head">
              <strong class="cc-icon-label">
                <ArrowLeftRight size={18} aria-hidden="true" />
                <span>{nameOf(lobby, incoming.fromId)} wants to trade</span>
              </strong>
            </div>
            <div class="cc-offer-actions">
              <button
                type="button"
                class="btn btn-primary btn-s"
                onClick={() => send({ type: 'respondTrade', round: view.round, offerId: incoming.id, accept: true })}
              >
                <Check size={16} aria-hidden="true" /> Accept
              </button>
              <button
                type="button"
                class="btn btn-ghost btn-s"
                onClick={() => send({ type: 'respondTrade', round: view.round, offerId: incoming.id, accept: false })}
              >
                <X size={16} aria-hidden="true" /> Decline
              </button>
            </div>
          </div>
        )}

        <div class="cc-hand-strip" aria-label="Your relics">
          {([0, 1] as const).map((idx) => (
            <div key={idx} class="cc-hand-pill">
              <RelicGlyph icon={you.hand[idx].icon} size={18} />
              <span>{you.hand[idx].name}</span>
            </div>
          ))}
        </div>

        {you.outgoingOffer ? (
          <div class="g-panel g-spread">
            <span>
              Offered trade to <strong>{nameOf(lobby, you.outgoingOffer.toId)}</strong>
            </span>
            <button
              type="button"
              class="btn btn-ghost btn-s"
              onClick={() => send({ type: 'cancelTrade', round: view.round })}
            >
              Cancel
            </button>
          </div>
        ) : (
          <div class="cc-offer-box">
            <p class="cc-sub">
              {senseDone
                ? 'Sense Bar full! Keep trading or mark Ready.'
                : 'Walk around and ask someone for their 2-letter code.'}
            </p>
            <div class="cc-code-form">
              <input
                class="input cc-code-input"
                type="text"
                maxLength={3}
                autoCapitalize="characters"
                placeholder="AB"
                aria-label="Partner trade code"
                value={partnerCode}
                onInput={(e) => setPartnerCode((e.target as HTMLInputElement).value.toUpperCase())}
              />
              <button
                type="button"
                class="btn btn-primary"
                style={{ flex: '1 1 0' }}
                disabled={cleanCode.length < 2 || cleanCode === you.code}
                onClick={() => {
                  if (cleanCode.length >= 2 && cleanCode !== you.code) {
                    send({ type: 'offerTrade', round: view.round, toCode: cleanCode });
                    setPartnerCode('');
                  }
                }}
              >
                <ArrowLeftRight size={18} aria-hidden="true" />
                <span>Offer Trade</span>
              </button>
            </div>
          </div>
        )}

        <HistoryButton view={view} onOpen={() => setHistoryOpen(true)} />

        {senseDone && (
          <div class="cc-dock">
            <button
              type="button"
              class="btn btn-ghost btn-block"
              disabled={isReady}
              onClick={() => send({ type: 'promenadeReady', round: view.round })}
            >
              {isReady ? (
                <>
                  <Check size={18} aria-hidden="true" /> Waiting for court…
                </>
              ) : (
                'Ready for Vault'
              )}
            </button>
          </div>
        )}
      </div>
    );
  }

  // 2. OFFERING (Combined Private Readout + Vault Deposit)
  if (view.phase === 'offering') {
    const submitted = you.myChoice !== null;
    const shadowIcon =
      you.shadowSense === null
        ? <EyeOff size={16} aria-hidden="true" />
        : you.shadowSense === 0
          ? <ShieldCheck size={16} aria-hidden="true" />
          : <Eye size={16} aria-hidden="true" />;
    const shadowText =
      you.shadowSense === null
        ? `Sense unfilled (${you.tradesThisRound}/${view.senseTarget})`
        : you.shadowSense === 0
          ? '0 Shadows · All Clear'
          : `${you.shadowSense} Shadow${you.shadowSense > 1 ? 's' : ''} among partners`;

    return (
      <div class="cc-phone">
        {header}
        <div class={`cc-clue-box${you.shadowSense === null ? ' is-empty' : ''}`}>
          <span class={`cc-shadow-pill${you.shadowSense === 0 ? ' is-clear' : ''}`}>
            {shadowIcon}
            <span>{shadowText}</span>
          </span>
          {you.roleClue && (
            <p class="cc-clue-line">
              <RoleClueGlyph kind={you.roleClue.kind} />
              <span>{you.roleClue.text}</span>
            </p>
          )}
        </div>

        {submitted ? (
          <div class="g-stack">
            <p class="cc-instruction">Offering sealed</p>
            <p class="cc-sub">
              {you.myChoice === 'hold' || you.myChoice === null
                ? 'You held both relics.'
                : `You offered ${you.hand[you.myChoice].name} to the Vault.`}
            </p>
            <DoneWall lobby={lobby} ids={activeIds(view)} done={view.submittedPlayers} />
            <HistoryButton view={view} onOpen={() => setHistoryOpen(true)} />
          </div>
        ) : (
          <>
            <div>
              <p class="cc-instruction">Offer 1 relic or Hold</p>
              <p class="cc-sub">Deposited relics are replaced by a fresh draw.</p>
            </div>
            <div class="cc-relics">
              {([0, 1] as const).map((idx) => (
                <button
                  key={idx}
                  type="button"
                  class={`cc-relic${offeringPick === idx ? ' is-selected' : ''}`}
                  onClick={() => setOfferingPick(idx)}
                >
                  <RelicGlyph icon={you.hand[idx].icon} />
                  <span>{you.hand[idx].name}</span>
                </button>
              ))}
            </div>
            <button
              type="button"
              class={`cc-hold-btn${offeringPick === 'hold' ? ' is-selected' : ''}`}
              onClick={() => setOfferingPick('hold')}
            >
              <Lock size={17} aria-hidden="true" />
              <span>Hold both relics (Deposit 0)</span>
            </button>
            <HistoryButton view={view} onOpen={() => setHistoryOpen(true)} />
            <div class="cc-dock">
              <button
                type="button"
                class="btn btn-primary btn-block"
                disabled={offeringPick === null}
                onClick={() => offeringPick !== null && send({ type: 'deposit', round: view.round, choice: offeringPick })}
              >
                {offeringPick === 'hold'
                  ? 'Confirm Hold'
                  : offeringPick !== null
                    ? `Deposit ${you.hand[offeringPick].name}`
                    : 'Choose an offering'}
              </button>
            </div>
          </>
        )}
      </div>
    );
  }

  // 3. AUDIENCE (Debate + Icon Recap + Personal Receipts & Ledger)
  if (view.phase === 'audience') {
    const isReady = view.audienceReady.includes(me);
    const sum = view.lastOffering;
    const thisRoundReceipt = you.vaultReceipts.find((r) => r.round === view.round) ?? null;
    const thisRoundHeld = !thisRoundReceipt && you.heldRounds.includes(view.round);
    return (
      <div class="cc-phone">
        {header}
        <div>
          <p class="cc-instruction">Debate in the Audience</p>
          {sum && (
            <div class="cc-recap-pills" aria-label="Round recap">
              <span class="cc-recap-pill is-pure">
                <Sparkles size={14} aria-hidden="true" /> +{sum.pureAdded} Pure
              </span>
              <span class="cc-recap-pill is-cursed">
                <Skull size={14} aria-hidden="true" /> +{sum.cursedAdded} Cursed
              </span>
              <span class="cc-recap-pill">
                <Archive size={14} aria-hidden="true" /> {sum.depositedCount} Sent
              </span>
              <span class="cc-recap-pill">
                <ArrowLeftRight size={14} aria-hidden="true" /> {sum.tradeCount} Swaps
              </span>
            </div>
          )}
        </div>

        {you.shadowSense !== null && (
          <div class="cc-clue-box">
            <span class={`cc-shadow-pill${you.shadowSense === 0 ? ' is-clear' : ''}`}>
              {you.shadowSense === 0 ? <ShieldCheck size={15} aria-hidden="true" /> : <Eye size={15} aria-hidden="true" />}
              <span>
                {you.shadowSense === 0
                  ? '0 Shadows · All Clear'
                  : `${you.shadowSense} Shadow${you.shadowSense > 1 ? 's' : ''}`}
              </span>
            </span>
            {you.roleClue && (
              <p class="cc-clue-line">
                <RoleClueGlyph kind={you.roleClue.kind} />
                <span>{you.roleClue.text}</span>
              </p>
            )}
          </div>
        )}

        {thisRoundReceipt ? (
          <div class={`cc-your-offering ${thisRoundReceipt.pure ? 'is-pure' : 'is-cursed'}`}>
            <span class="cc-icon-label">
              <RelicGlyph icon={thisRoundReceipt.icon} size={17} />
              <span>
                You offered <strong>{shortRelicName(thisRoundReceipt.name)}</strong>
              </span>
            </span>
            <span class={thisRoundReceipt.pure ? 'cc-tag-pure cc-icon-label' : 'cc-tag-cursed cc-icon-label'}>
              {thisRoundReceipt.pure ? <Sparkles size={14} aria-hidden="true" /> : <Skull size={14} aria-hidden="true" />}
              <span>
                {thisRoundReceipt.pure
                  ? thisRoundReceipt.points > 1
                    ? `Pure ×${thisRoundReceipt.points}`
                    : 'Pure'
                  : 'Cursed'}
              </span>
            </span>
          </div>
        ) : thisRoundHeld ? (
          <div class="cc-your-offering is-held">
            <span class="cc-icon-label">
              <Lock size={16} aria-hidden="true" />
              <span>You held both relics this round</span>
            </span>
          </div>
        ) : null}

        <HistoryButton view={view} onOpen={() => setHistoryOpen(true)} />

        <div class="cc-dock">
          <button
            type="button"
            class="btn btn-primary btn-block"
            disabled={isReady}
            onClick={() => send({ type: 'audienceReady', round: view.round })}
          >
            {isReady ? (
              <>
                <Check size={18} aria-hidden="true" /> Ready · waiting for court…
              </>
            ) : (
              'Ready to Vote'
            )}
          </button>
        </div>
      </div>
    );
  }

  // 4. VETO
  if (view.phase === 'veto') {
    const options: VoteOption[] = [
      ...view.players
        .filter((id) => id !== view.lastDisgracedId)
        .map((id) => ({
          id,
          label: nameOf(lobby, id) + (id === me ? ' (you)' : ''),
          color: colorOf(lobby, id),
        })),
      { id: 'skip', label: 'Skip Veto', hint: 'Spare everyone this round' },
    ];

    return (
      <div class="cc-phone">
        {header}
        <div>
          <p class="cc-instruction cc-icon-label">
            <Gavel size={22} aria-hidden="true" />
            <span>The Royal Veto</span>
          </p>
          <p class="cc-sub">
            {view.lastDisgracedId
              ? `${nameOf(lobby, view.lastDisgracedId)} is immune after last round's Disgrace.`
              : 'Vetoing a Usurper destroys their past deposits. Vetoing the Prince loses the game!'}
          </p>
        </div>
        <HistoryButton view={view} onOpen={() => setHistoryOpen(true)} />
        <Vote
          options={options}
          value={you.myVote}
          label="Vote to Veto a player or Skip"
          onVote={(target) => send({ type: 'vetoVote', round: view.round, target })}
        />
      </div>
    );
  }

  // 5. VETO REVEAL
  if (view.phase === 'veto-reveal') {
    if (lobby.screenConnected) {
      return <LookUp lobby={lobby} words="Watch the Veto" />;
    }
    const v = view.lastVeto;
    return (
      <div class="cc-phone">
        {header}
        <p class="cc-instruction">
          {!v?.targetId
            ? 'No one was Vetoed'
            : v.princeCaught
              ? `${nameOf(lobby, v.targetId)} was The Crowned Prince!`
              : `${nameOf(lobby, v.targetId)} is Disgraced!`}
        </p>
        {v?.targetId && !v.princeCaught && (
          <div class="cc-recap-pills">
            <span class="cc-recap-pill is-pure">
              <Sparkles size={14} aria-hidden="true" /> -{v.destroyedPure} Pure
            </span>
            <span class="cc-recap-pill is-cursed">
              <Skull size={14} aria-hidden="true" /> -{v.destroyedCursed} Cursed
            </span>
          </div>
        )}
      </div>
    );
  }

  // 6. VERDICT / DONE
  if (lobby.screenConnected) {
    return <LookUp lobby={lobby} words="See the Verdict" />;
  }
  return (
    <div class="cc-phone">
      {header}
      <p class="cc-instruction">
        {view.winner === 'loyalists' ? 'Loyalists Triumph!' : 'Usurpers Seize the Court!'}
      </p>
      {view.revealedRoles && (
        <div class="cc-phone-verdict">
          {view.players.map((id) => {
            const role = ROLES[view.revealedRoles![id]];
            return (
              <div key={id} class="cc-phone-verdict-row">
                <PlayerChip lobby={lobby} id={id} you={id === me} />
                <span class={role.team === 'loyalists' ? 'cc-tag-pure' : 'cc-tag-cursed'}>
                  {role.name}
                </span>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

// ---------- TV Screen ----------

function TvRoundStepper({ phase }: { phase: Phase }) {
  const activeStep =
    phase === 'promenade'
      ? 'promenade'
      : phase === 'offering'
        ? 'offering'
        : phase === 'audience'
          ? 'audience'
          : phase === 'veto' || phase === 'veto-reveal'
            ? 'veto'
            : null;
  if (!activeStep) return null;

  const activeIdx = ROUND_STEPS.findIndex((s) => s.key === activeStep);
  return (
    <div class="cc-tv-stepper" aria-label="Round progress">
      {ROUND_STEPS.map((s, idx) => (
        <div
          key={s.key}
          class={`cc-tv-step${idx === activeIdx ? ' is-now' : idx < activeIdx ? ' is-past' : ''}`}
        >
          <StepIcon stepKey={s.key} size={u(2.1)} />
          <span>{s.num}. {s.title}</span>
        </div>
      ))}
    </div>
  );
}

function Screen({ view, lobby }: ScreenProps<V>) {
  useCourtCues(view);

  const stageHeader = (
    <div class="cc-tv-head">
      <div style={{ display: 'flex', alignItems: 'center', gap: u(2.5) }}>
        <Scale size={u(4.5)} style={{ color: 'var(--accent)' }} aria-hidden="true" />
        <h1 class="cc-tv-title">Court of Curses</h1>
      </div>
      <div style={{ display: 'flex', alignItems: 'center', gap: u(3) }}>
        <RoundDots round={view.round} rounds={view.maxRounds} size={u(1.7)} />
        {view.phase !== 'verdict' && view.phase !== 'done' && (
          <Timer
            deadline={view.deadline}
            total={view.phaseMs}
            size="l"
            quiet={
              view.phase === 'role' ||
              view.phase === 'round-intro' ||
              view.phase === 'audience' ||
              view.phase === 'veto-reveal'
            }
          />
        )}
      </div>
    </div>
  );

  if (view.phase === 'role') {
    return (
      <div class="cc-screen">
        {stageHeader}
        <VaultScales view={view} />
        <div class="cc-tv-stage">
          <Eye size={u(6)} style={{ color: 'var(--accent)' }} aria-hidden="true" />
          <p class="cc-tv-call">Check your phones</p>
          <p class="cc-tv-sub">
            Secret teams and roles are being sealed…
          </p>
        </div>
      </div>
    );
  }

  if (view.phase === 'round-intro') {
    return (
      <div class="cc-screen">
        {stageHeader}
        <VaultScales view={view} />
        <div class="cc-tv-stage">
          <p class="cc-tv-call">Round {view.round} of {view.maxRounds}</p>
          <p class="cc-tv-sub">Each round follows these 4 steps — Promenade starts next!</p>
          {view.lastDisgracedId && (
            <div class="cc-tv-notice">
              <ShieldAlert size={u(2.8)} aria-hidden="true" />
              <span>{nameOf(lobby, view.lastDisgracedId)} is immune from Veto this round.</span>
            </div>
          )}
          <div class="cc-tv-roadmap">
            {ROUND_STEPS.map((s, idx) => (
              <div key={s.key} class={`cc-tv-roadcard${idx === 0 ? ' is-next' : ''}`}>
                <span class="cc-tv-roadicon">
                  <StepIcon stepKey={s.key} size={u(3.8)} />
                </span>
                <strong>{s.num}. {s.title}</strong>
                <span>{s.desc}</span>
              </div>
            ))}
          </div>
        </div>
      </div>
    );
  }

  if (view.phase === 'promenade') {
    return (
      <div class="cc-screen">
        {stageHeader}
        <VaultScales view={view} />
        <TvRoundStepper phase={view.phase} />
        <div class="cc-tv-stage">
          <p class="cc-tv-call">The Promenade</p>
          <div class="cc-tv-help">
            <Footprints size={u(3.2)} aria-hidden="true" />
            <span>Walk around the room! Ask guests for their 2-letter code to offer a trade.</span>
          </div>
          <div class="cc-tv-stat-row">
            <div class="cc-tv-stat">
              <ArrowLeftRight size={u(2.8)} aria-hidden="true" />
              <strong>{view.tradeCount}</strong>
              <span>Swaps</span>
            </div>
            <div class="cc-tv-stat">
              <Eye size={u(2.8)} aria-hidden="true" />
              <strong>{view.senseTarget}</strong>
              <span>For Sense Bar</span>
            </div>
          </div>
          <DoneWall lobby={lobby} ids={activeIds(view)} done={view.promenadeReady} size={u(6.4)} />
        </div>
      </div>
    );
  }

  if (view.phase === 'offering') {
    return (
      <div class="cc-screen">
        {stageHeader}
        <VaultScales view={view} />
        <TvRoundStepper phase={view.phase} />
        <div class="cc-tv-stage">
          <p class="cc-tv-call">The Vault Offering</p>
          <p class="cc-tv-sub">
            Check your Shadow Sense on your phone, then deposit 1 relic or Hold.
          </p>
          <div class="cc-tv-stat-row">
            <div class="cc-tv-stat">
              <ArrowLeftRight size={u(2.6)} aria-hidden="true" />
              <strong>{view.tradeCount}</strong>
              <span>Swaps completed</span>
            </div>
          </div>
          <DoneWall lobby={lobby} ids={activeIds(view)} done={view.submittedPlayers} size={u(6.4)} />
        </div>
      </div>
    );
  }

  if (view.phase === 'audience') {
    const sum = view.lastOffering;
    return (
      <div class="cc-screen">
        {stageHeader}
        <VaultScales view={view} />
        <TvRoundStepper phase={view.phase} />
        <div class="cc-tv-stage">
          <p class="cc-tv-call">The Audience</p>
          {sum && (
            <div class="cc-tv-stat-row">
              <div class="cc-tv-stat is-pure">
                <Sparkles size={u(2.8)} aria-hidden="true" />
                <strong>+{sum.pureAdded}</strong>
                <span>Pure</span>
              </div>
              <div class="cc-tv-stat is-cursed">
                <Skull size={u(2.8)} aria-hidden="true" />
                <strong>+{sum.cursedAdded}</strong>
                <span>Cursed</span>
              </div>
              <div class="cc-tv-stat">
                <Archive size={u(2.8)} aria-hidden="true" />
                <strong>{sum.depositedCount}</strong>
                <span>Deposited</span>
              </div>
              <div class="cc-tv-stat">
                <Lock size={u(2.8)} aria-hidden="true" />
                <strong>{sum.heldCount}</strong>
                <span>Held</span>
              </div>
              <div class="cc-tv-stat">
                <ArrowLeftRight size={u(2.8)} aria-hidden="true" />
                <strong>{sum.tradeCount}</strong>
                <span>Swaps</span>
              </div>
            </div>
          )}
          {view.lastDisgracedId && (
            <div class="cc-tv-notice">
              <ShieldAlert size={u(2.8)} aria-hidden="true" />
              <span>{nameOf(lobby, view.lastDisgracedId)} is Disgraced and cannot be Vetoed this round.</span>
            </div>
          )}
          <DoneWall lobby={lobby} ids={activeIds(view)} done={view.audienceReady} size={u(6.4)} />
        </div>
      </div>
    );
  }

  if (view.phase === 'veto') {
    return (
      <div class="cc-screen">
        {stageHeader}
        <VaultScales view={view} />
        <TvRoundStepper phase={view.phase} />
        <div class="cc-tv-stage">
          <p class="cc-tv-call">The Royal Veto</p>
          <p class="cc-tv-sub">
            Vote on your phones to Disgrace a suspect — beware the Crowned Prince!
          </p>
          <DoneWall lobby={lobby} ids={activeIds(view)} done={view.votedPlayers} size={u(6.4)} />
        </div>
      </div>
    );
  }

  if (view.phase === 'veto-reveal') {
    const v = view.lastVeto;
    const grouped: Record<string, string[]> = {};
    if (v) {
      for (const [voterId, targetId] of Object.entries(v.votes)) {
        (grouped[targetId] ??= []).push(voterId);
      }
    }
    const headline = !v?.targetId
      ? 'No Veto — the Court stays its hand'
      : v.princeCaught
        ? `${nameOf(lobby, v.targetId)} was The Crowned Prince!`
        : `${nameOf(lobby, v.targetId)} is Disgraced!`;

    return (
      <div class="cc-screen">
        {stageHeader}
        <VaultScales view={view} />
        <TvRoundStepper phase={view.phase} />
        <div class="cc-tv-stage">
          <div class="cc-tv-hero-icon">
            {!v?.targetId ? (
              <ShieldCheck size={u(5.2)} style={{ color: 'var(--accent)' }} aria-hidden="true" />
            ) : v.princeCaught ? (
              <Crown size={u(5.2)} style={{ color: 'var(--crown)' }} aria-hidden="true" />
            ) : (
              <Gavel size={u(5.2)} style={{ color: 'var(--accent-2)' }} aria-hidden="true" />
            )}
          </div>
          <p class="cc-tv-call">{headline}</p>
          {v?.targetId && !v.princeCaught && (
            <div class="cc-tv-stat-row">
              <div class="cc-tv-stat is-pure">
                <Flame size={u(2.6)} aria-hidden="true" />
                <strong>-{v.destroyedPure}</strong>
                <span>Pure destroyed</span>
              </div>
              <div class="cc-tv-stat is-cursed">
                <Flame size={u(2.6)} aria-hidden="true" />
                <strong>-{v.destroyedCursed}</strong>
                <span>Cursed destroyed</span>
              </div>
            </div>
          )}
          <div class="cc-tv-votes">
            {Object.entries(grouped).map(([targetId, voterIds]) => (
              <div key={targetId} class="cc-tv-vote-col">
                <strong style={{ fontSize: 'var(--t-s)' }}>
                  {targetId === 'skip' ? 'Skip' : nameOf(lobby, targetId)}
                </strong>
                <div class="cc-tv-voters">
                  {voterIds.map((vid) => (
                    <Avatar key={vid} name={nameOf(lobby, vid)} color={colorOf(lobby, vid)} size={u(4.4)} />
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    );
  }

  // VERDICT / DONE
  return (
    <div class="cc-screen">
      {stageHeader}
      <VaultScales view={view} />
      <div class="cc-tv-stage">
        <p class="cc-tv-call" style={{ color: view.winner === 'loyalists' ? 'var(--accent)' : 'var(--accent-2)' }}>
          {view.winner === 'loyalists' ? 'Loyalists Fill the Royal Vault!' : 'Usurpers Seize the Court!'}
        </p>
        {view.revealedRoles && (
          <div class="cc-verdict-grid">
            {view.players.map((id) => {
              const role = ROLES[view.revealedRoles![id]];
              return (
                <div key={id} class={`cc-verdict-card ${role.team === 'loyalists' ? 'is-loyal' : 'is-usurp'}`}>
                  <Avatar name={nameOf(lobby, id)} color={colorOf(lobby, id)} size={u(4.8)} />
                  <div>
                    <strong>{nameOf(lobby, id)}</strong>
                    <span class="cc-verdict-role">{role.name}</span>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}

// ---------- Rules ----------

function Rules() {
  const [rolesOpen, setRolesOpen] = useState(false);

  return (
    <div class="g-stack">
      <RulesSheet
        story="Welcome to King Mustard’s treasury, honoured guests! Loyalists and hidden Usurpers mingle beneath the chandeliers, trading heirlooms before offering them to the Royal Vault. Talk loudly, compare your ledgers, and watch who you trust—the Crowned Prince walks among you."
        how={[
          'Receive your secret team, role, and two named relics (one Pure, one Cursed).',
          'During The Promenade, walk around, ask guests for their 2-letter code, and offer a trade. Once they accept, both of you pick a relic to swap.',
          'Fill your Sense Bar to unlock Shadow Sense and your role clue, then secretly deposit one relic into the Vault (or Hold both).',
          'Review the round’s Vault tally on the screen and your own receipts on your phone, then debate in The Audience.',
          'Vote in The Royal Veto to Disgrace a suspect and destroy all relics they ever deposited—but if the Court Vetoes the Crowned Prince, the Usurpers win immediately!',
        ]}
        scoring={[
          'Loyalists win as soon as the Vault reaches its Pure Relic target.',
          'Usurpers win if the Vault reaches its Cursed target, the Crowned Prince is Vetoed, or the final round ends without a Loyalist win.',
        ]}
        note="A Disgraced player cannot be Vetoed two rounds in a row and stays in the court to trade and debate. If a guest steps out, pending trades with them cancel so the court never stalls."
      />
      <div>
        <button
          type="button"
          class="cc-drawer-btn"
          aria-expanded={rolesOpen}
          onClick={() => setRolesOpen((x) => !x)}
        >
          <span class="cc-icon-label">
            <BookOpen size={16} aria-hidden="true" />
            <span>All 9 Court Roles</span>
          </span>
          {rolesOpen ? <ChevronUp size={18} aria-hidden="true" /> : <ChevronDown size={18} aria-hidden="true" />}
        </button>
        {rolesOpen && (
          <div style={{ marginTop: 'var(--s2)' }}>
            <RolesListContent />
          </div>
        )}
      </div>
    </div>
  );
}

export default { Player, Screen, Rules } satisfies ClientGameModule;
