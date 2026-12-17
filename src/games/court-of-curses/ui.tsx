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
  { key: 'promenade', num: 1, title: 'Promenade' },
  { key: 'offering', num: 2, title: 'Offering' },
  { key: 'audience', num: 3, title: 'Audience' },
  { key: 'veto', num: 4, title: 'Royal Veto' },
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

function activeStepFor(phase: Phase) {
  switch (phase) {
    case 'promenade': return ROUND_STEPS[0];
    case 'offering': return ROUND_STEPS[1];
    case 'audience': return ROUND_STEPS[2];
    case 'veto':
    case 'veto-reveal': return ROUND_STEPS[3];
    default: return null;
  }
}

function phaseDoneInfo(view: V): { label: string; done: string[] } | null {
  switch (view.phase) {
    case 'promenade': return { label: 'Ready for Vault', done: view.promenadeReady };
    case 'offering': return { label: 'Offerings sealed', done: view.submittedPlayers };
    case 'audience': return { label: 'Ready to Vote', done: view.audienceReady };
    case 'veto': return { label: 'Votes in', done: view.votedPlayers };
    default: return null;
  }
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

function CourtModal({ view, lobby, onClose }: { view: V; lobby: Lobby; onClose: () => void }) {
  const [rolesOpen, setRolesOpen] = useState(false);
  const purePct = Math.min(100, Math.round((view.vaultPure / Math.max(1, view.pureTarget)) * 100));
  const cursedPct = Math.min(100, Math.round((view.vaultCursed / Math.max(1, view.cursedTarget)) * 100));
  const step = activeStepFor(view.phase);
  const doneInfo = phaseDoneInfo(view);
  const ids = activeIds(view);
  const sum = view.lastOffering;
  const veto = view.lastVeto;

  return (
    <div class="cc-modal-backdrop" onClick={onClose}>
      <div
        class="cc-modal"
        role="dialog"
        aria-modal="true"
        aria-label="Court Overview"
        onClick={(e) => e.stopPropagation()}
      >
        <div class="cc-modal-head">
          <span class="cc-icon-label">
            <Scale size={20} style={{ color: 'var(--accent)' }} aria-hidden="true" />
            <strong>Court Overview</strong>
          </span>
          <button
            type="button"
            class="btn btn-ghost btn-s"
            aria-label="Close court overview"
            onClick={onClose}
          >
            <X size={18} aria-hidden="true" />
          </button>
        </div>

        <div class="cc-modal-meta-row">
          <span class="cc-step-pill">
            {step ? (
              <>
                <StepIcon stepKey={step.key} size={14} />
                <span>Round {view.round}/{view.maxRounds} · {step.num}. {step.title}</span>
              </>
            ) : (
              <span>Round {view.round} of {view.maxRounds}</span>
            )}
          </span>
          <span class="cc-team-counts">
            <span class="cc-tag-pure">{view.loyalistCount} Loyal</span>
            {' · '}
            <span class="cc-tag-cursed">{view.usurperCount} Usurpers</span>
          </span>
        </div>

        <div class="cc-modal-scales">
          <div class="cc-modal-scale is-pure">
            <div class="cc-modal-scale-top">
              <span class="cc-icon-label"><Sparkles size={14} aria-hidden="true" /> Pure Vault</span>
              <strong>{view.vaultPure}/{view.pureTarget}</strong>
            </div>
            <div class="cc-modal-track">
              <div class="cc-modal-fill" style={{ width: `${purePct}%` }} />
            </div>
          </div>
          <div class="cc-modal-scale is-cursed">
            <div class="cc-modal-scale-top">
              <span class="cc-icon-label"><Skull size={14} aria-hidden="true" /> Cursed Vault</span>
              <strong>{view.vaultCursed}/{view.cursedTarget}</strong>
            </div>
            <div class="cc-modal-track">
              <div class="cc-modal-fill" style={{ width: `${cursedPct}%` }} />
            </div>
          </div>
        </div>

        {view.lastDisgracedId && (
          <div class="cc-notice-pill">
            <ShieldAlert size={16} aria-hidden="true" />
            <span>{nameOf(lobby, view.lastDisgracedId)} is immune from Veto this round.</span>
          </div>
        )}

        {sum && (
          <div class="cc-modal-section">
            <span class="eyebrow">Round {sum.round} Vault Tally</span>
            <div class="cc-recap-pills" style={{ marginTop: 0 }}>
              <span class="cc-recap-pill is-pure">
                <Sparkles size={14} aria-hidden="true" /> +{sum.pureAdded} Pure
              </span>
              <span class="cc-recap-pill is-cursed">
                <Skull size={14} aria-hidden="true" /> +{sum.cursedAdded} Cursed
              </span>
              <span class="cc-recap-pill">
                <Archive size={14} aria-hidden="true" /> {sum.depositedCount} Deposited
              </span>
              <span class="cc-recap-pill">
                <Lock size={14} aria-hidden="true" /> {sum.heldCount} Held
              </span>
            </div>
          </div>
        )}

        {veto && (
          <div class="cc-modal-section">
            <span class="eyebrow">Round {veto.round} Veto</span>
            <p class="cc-sub" style={{ color: 'var(--text)' }}>
              {!veto.targetId
                ? 'No Veto — the Court stayed its hand.'
                : veto.princeCaught
                  ? `${nameOf(lobby, veto.targetId)} was The Crowned Prince!`
                  : `${nameOf(lobby, veto.targetId)} was Disgraced (-${veto.destroyedPure} Pure, -${veto.destroyedCursed} Cursed).`}
            </p>
          </div>
        )}

        {doneInfo && (
          <div class="cc-modal-section">
            <span class="eyebrow">{doneInfo.label}</span>
            <DoneWall lobby={lobby} ids={ids} done={doneInfo.done} named={ids.length <= 8} />
          </div>
        )}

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
              <RolesListContent loyalistCount={view.loyalistCount} usurperCount={view.usurperCount} />
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function SenseLedger({
  shadowSense,
  roleClue,
}: {
  shadowSense: number;
  roleClue: RoleClue | null;
}) {
  return (
    <div class={`cc-sense-ledger${shadowSense === 0 ? ' is-clear' : ''}`}>
      <div class="cc-sense-ledger-head">
        <span class="eyebrow">Shadow Sense</span>
        <span class={`cc-shadow-pill${shadowSense === 0 ? ' is-clear' : ''}`}>
          {shadowSense === 0 ? <ShieldCheck size={14} aria-hidden="true" /> : <Eye size={14} aria-hidden="true" />}
          <span>
            {shadowSense === 0
              ? '0 Shadows · All Clear'
              : `${shadowSense} Shadow${shadowSense > 1 ? 's' : ''} among traders`}
          </span>
        </span>
      </div>
      {roleClue && (
        <p class="cc-clue-line">
          <RoleClueGlyph kind={roleClue.kind} />
          <span>{roleClue.text}</span>
        </p>
      )}
    </div>
  );
}

// ---------- Phone (Player) ----------

function Player({ view, lobby, me, send }: PlayerProps<V, CourtAction>) {
  useCourtCues(view);
  const you = view.you;
  const [roleOpen, setRoleOpen] = useState(false);
  const [courtOpen, setCourtOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [pickedRelic, setPickedRelic] = useState<0 | 1 | null>(null);
  const [partnerCode, setPartnerCode] = useState('');
  const [dismissedErrorSeq, setDismissedErrorSeq] = useState(0);
  const [offeringPick, setOfferingPick] = useState<0 | 1 | 'hold' | null>(null);

  useEffect(() => {
    setOfferingPick(null);
    setPartnerCode('');
    setDismissedErrorSeq(0);
    setPickedRelic(null);
    if (view.phase === 'role' || view.phase === 'verdict' || view.phase === 'done') {
      setHistoryOpen(false);
      setCourtOpen(false);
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
        eyebrow={you.team === 'loyalists' ? 'Loyalists · Secret Role' : 'Usurpers · Secret Role'}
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
            class={`cc-icon-btn${courtOpen ? ' is-open' : ''}`}
            onClick={() => setCourtOpen(true)}
            aria-label="Court Vault & status"
          >
            <Scale size={18} aria-hidden="true" />
          </button>
          <button
            type="button"
            class={`cc-icon-btn${roleOpen ? ' is-open' : ''}`}
            onClick={() => setRoleOpen((x) => !x)}
            aria-expanded={roleOpen}
            aria-label={roleOpen ? 'Hide your secret role' : 'Show your secret role'}
          >
            {roleOpen ? <EyeOff size={18} aria-hidden="true" /> : <Eye size={18} aria-hidden="true" />}
          </button>
          {showClock && (
            <Timer deadline={view.deadline} total={view.phaseMs} quiet={view.phase === 'audience'} />
          )}
        </div>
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
      {courtOpen && (
        <CourtModal view={view} lobby={lobby} onClose={() => setCourtOpen(false)} />
      )}
      {historyOpen && (
        <HistoryModal view={view} lobby={lobby} onClose={() => setHistoryOpen(false)} />
      )}
      {showMiniVault && <MiniVault view={view} />}
    </>
  );

  // 1. PROMENADE
  if (view.phase === 'promenade') {
    // 1a. Active accepted trade: focus solely on picking a relic to send
    if (you.activeTrade) {
      const trade = you.activeTrade;
      const partnerName = nameOf(lobby, trade.partnerId);
      const locked = trade.myPicked !== null;

      return (
        <div class="cc-phone g-fill">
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

    // 1b. Normal Promenade: clear top instruction, code + Sense pips, incoming request, hand strip, code entry
    const senseDone = you.tradesThisRound >= view.senseTarget;
    const isReady = view.promenadeReady.includes(me);
    const cleanCode = partnerCode.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 3);
    const incoming = you.incomingOffers[0] ?? null;
    const inlineError =
      cleanCode === you.code
        ? 'That is your own code.'
        : you.offerError && you.offerError.seq !== dismissedErrorSeq
          ? you.offerError.text
          : null;
    const promptLine = you.outgoingOffer
      ? `Waiting for ${nameOf(lobby, you.outgoingOffer.toId)}`
      : senseDone
        ? 'Sense full — keep trading or lock in'
        : 'Ask a guest for their code';

    return (
      <div class="cc-phone g-fill">
        {header}
        <p class="cc-instruction">{promptLine}</p>

        <div class="cc-sense-row">
          <div>
            <span class="eyebrow" style={{ display: 'block' }}>Your code</span>
            <span class="cc-code-badge">{you.code}</span>
          </div>
          <div
            class="cc-sense-meter"
            aria-label={`Sense Bar: ${Math.min(you.tradesThisRound, view.senseTarget)} of ${view.senseTarget} trades`}
          >
            <Eye size={16} class={senseDone ? 'cc-sense-eye is-ready' : 'cc-sense-eye'} aria-hidden="true" />
            <div class="cc-sense-dots">
              {Array.from({ length: view.senseTarget }, (_, i) => (
                <span key={i} class={`cc-sense-dot${i < you.tradesThisRound ? ' is-filled' : ''}`}>
                  {i < you.tradesThisRound && <Check size={12} strokeWidth={3} aria-hidden="true" />}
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
            <div class="cc-code-form">
              <input
                class="input cc-code-input"
                type="text"
                maxLength={3}
                autoCapitalize="characters"
                placeholder="AB"
                aria-label="Partner trade code"
                value={partnerCode}
                onInput={(e) => {
                  setPartnerCode((e.target as HTMLInputElement).value.toUpperCase());
                  if (you.offerError) setDismissedErrorSeq(you.offerError.seq);
                }}
              />
              <button
                type="button"
                class="btn btn-primary"
                style={{ flex: '1 1 0' }}
                disabled={cleanCode.length < 2 || cleanCode === you.code}
                onClick={() => {
                  if (cleanCode.length >= 2 && cleanCode !== you.code) {
                    setDismissedErrorSeq(0);
                    send({ type: 'offerTrade', round: view.round, toCode: cleanCode });
                    setPartnerCode('');
                  }
                }}
              >
                <ArrowLeftRight size={18} aria-hidden="true" />
                <span>Offer Trade</span>
              </button>
            </div>
            {inlineError && (
              <p class="cc-offer-error" role="alert">
                <ShieldAlert size={15} aria-hidden="true" />
                <span>{inlineError}</span>
              </p>
            )}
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

  // 2. OFFERING (Private Readout + Vault Deposit)
  if (view.phase === 'offering') {
    const submitted = you.myChoice !== null;
    const offeredRelic =
      submitted && you.myChoice !== 'hold' && you.myChoice !== null
        ? you.hand[you.myChoice]
        : null;

    return (
      <div class="cc-phone g-fill">
        {header}

        {submitted ? (
          <>
            <div class="cc-vault-card is-pending">
              <div class="cc-vault-crest">
                {offeredRelic ? (
                  <RelicGlyph icon={offeredRelic.icon} size={42} />
                ) : (
                  <Lock size={34} class="cc-relic-icon" aria-hidden="true" />
                )}
              </div>
              <span class="eyebrow">Offering sealed</span>
              <p class="cc-vault-title">
                {offeredRelic ? offeredRelic.name : 'Held both relics'}
              </p>
              <span class="cc-verdict-stamp is-pending">
                <Hourglass size={15} aria-hidden="true" />
                <span>Awaiting Vault tally…</span>
              </span>
            </div>
            {you.shadowSense !== null && (
              <SenseLedger shadowSense={you.shadowSense} roleClue={you.roleClue} />
            )}
            {!lobby.screenConnected && (
              <DoneWall
                lobby={lobby}
                ids={activeIds(view)}
                done={view.submittedPlayers}
                named={activeIds(view).length <= 8}
              />
            )}
            <HistoryButton view={view} onOpen={() => setHistoryOpen(true)} />
          </>
        ) : (
          <>
            <p class="cc-instruction">Offer 1 relic or Hold</p>
            {you.shadowSense !== null ? (
              <SenseLedger shadowSense={you.shadowSense} roleClue={you.roleClue} />
            ) : (
              <span class="cc-shadow-pill is-muted">
                <EyeOff size={15} aria-hidden="true" />
                <span>Sense unfilled ({you.tradesThisRound}/{view.senseTarget})</span>
              </span>
            )}
            <div class="cc-relics">
              {([0, 1] as const).map((idx) => (
                <button
                  key={idx}
                  type="button"
                  class={`cc-relic${offeringPick === idx ? ' is-selected' : ''}`}
                  onClick={() => setOfferingPick(idx)}
                >
                  <RelicGlyph icon={you.hand[idx].icon} size={28} />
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
              <span>Hold both relics</span>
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

  // 3. AUDIENCE (Dramatic Offering Reveal at top + Shadow Sense + History + Ready)
  if (view.phase === 'audience') {
    const isReady = view.audienceReady.includes(me);
    const sum = view.lastOffering;
    const thisRoundReceipt = you.vaultReceipts.find((r) => r.round === view.round) ?? null;
    const thisRoundHeld = !thisRoundReceipt && you.heldRounds.includes(view.round);
    return (
      <div class="cc-phone g-fill">
        {header}

        {thisRoundReceipt ? (
          <div
            class={`cc-vault-card is-reveal ${thisRoundReceipt.pure ? 'is-pure' : 'is-cursed'}`}
            aria-label={`You offered ${thisRoundReceipt.name}: ${thisRoundReceipt.pure ? 'Pure' : 'Defiled and Cursed'}`}
          >
            <div class="cc-vault-crest">
              <RelicGlyph icon={thisRoundReceipt.icon} size={46} />
            </div>
            <span class="eyebrow">You offered</span>
            <p class="cc-vault-title">{thisRoundReceipt.name}</p>
            <span class={`cc-verdict-stamp ${thisRoundReceipt.pure ? 'is-pure' : 'is-cursed'}`}>
              {thisRoundReceipt.pure ? (
                <>
                  <Sparkles size={16} aria-hidden="true" />
                  <span>Pure · +{thisRoundReceipt.points} Pure</span>
                </>
              ) : (
                <>
                  <Skull size={16} aria-hidden="true" />
                  <span>Defiled · +1 Cursed</span>
                </>
              )}
            </span>
          </div>
        ) : thisRoundHeld ? (
          <div class="cc-vault-card is-held">
            <div class="cc-vault-crest">
              <Lock size={32} class="cc-relic-icon" aria-hidden="true" />
            </div>
            <span class="eyebrow">You held both relics</span>
            <p class="cc-vault-title">Nothing entered the Vault</p>
          </div>
        ) : null}

        <div>
          <p class="cc-instruction">Debate in the Audience</p>
          {!lobby.screenConnected && sum && (
            <div class="cc-recap-pills" aria-label="Round recap">
              <span class="cc-recap-pill is-pure">
                <Sparkles size={14} aria-hidden="true" /> +{sum.pureAdded} Pure
              </span>
              <span class="cc-recap-pill is-cursed">
                <Skull size={14} aria-hidden="true" /> +{sum.cursedAdded} Cursed
              </span>
              <span class="cc-recap-pill">
                <Archive size={14} aria-hidden="true" /> {sum.depositedCount} Deposited
              </span>
              <span class="cc-recap-pill">
                <Lock size={14} aria-hidden="true" /> {sum.heldCount} Held
              </span>
            </div>
          )}
        </div>

        {you.shadowSense !== null && (
          <SenseLedger shadowSense={you.shadowSense} roleClue={you.roleClue} />
        )}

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
        .filter((id) => id !== view.lastDisgracedId && id !== me)
        .map((id) => ({
          id,
          label: nameOf(lobby, id),
          color: colorOf(lobby, id),
        })),
      { id: 'skip', label: 'Skip Veto', hint: 'Spare everyone this round' },
    ];

    return (
      <div class="cc-phone g-fill">
        {header}
        <div>
          <p class="cc-instruction cc-icon-label">
            <Gavel size={22} aria-hidden="true" />
            <span>The Royal Veto</span>
          </p>
          {view.lastDisgracedId && (
            <p class="cc-sub">
              {nameOf(lobby, view.lastDisgracedId)} is immune this round.
            </p>
          )}
        </div>
        <Vote
          options={options}
          value={you.myVote}
          label="Vote to Veto a player or Skip"
          onVote={(target) => send({ type: 'vetoVote', round: view.round, target })}
        />
        <HistoryButton view={view} onOpen={() => setHistoryOpen(true)} />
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
      <div class="cc-phone g-fill">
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
    <div class="cc-phone g-fill">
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

function TvStepBadge({ phase }: { phase: Phase }) {
  const step = activeStepFor(phase);
  if (!step) return null;
  return (
    <div class="cc-tv-step-badge" aria-label={`Step ${step.num} of 4: ${step.title}`}>
      <StepIcon stepKey={step.key} size={u(2.1)} />
      <span>Step {step.num} of 4 · {step.title}</span>
    </div>
  );
}

function Screen({ view, lobby }: ScreenProps<V>) {
  useCourtCues(view);
  const ids = activeIds(view);
  const namedWall = ids.length <= 8;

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

  if (view.phase === 'promenade') {
    return (
      <div class="cc-screen">
        {stageHeader}
        <VaultScales view={view} />
        <TvStepBadge phase={view.phase} />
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
          </div>
          <DoneWall lobby={lobby} ids={ids} done={view.promenadeReady} size={u(6.4)} named={namedWall} />
        </div>
      </div>
    );
  }

  if (view.phase === 'offering') {
    return (
      <div class="cc-screen">
        {stageHeader}
        <VaultScales view={view} />
        <TvStepBadge phase={view.phase} />
        <div class="cc-tv-stage">
          <p class="cc-tv-call">The Vault Offering</p>
          <p class="cc-tv-sub">
            Check your phones — deposit 1 relic or Hold.
          </p>
          <DoneWall lobby={lobby} ids={ids} done={view.submittedPlayers} size={u(6.4)} named={namedWall} />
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
        <TvStepBadge phase={view.phase} />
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
            </div>
          )}
          {view.lastDisgracedId && (
            <div class="cc-tv-notice">
              <ShieldAlert size={u(2.8)} aria-hidden="true" />
              <span>{nameOf(lobby, view.lastDisgracedId)} is Disgraced and cannot be Vetoed this round.</span>
            </div>
          )}
          <DoneWall lobby={lobby} ids={ids} done={view.audienceReady} size={u(6.4)} named={namedWall} />
        </div>
      </div>
    );
  }

  if (view.phase === 'veto') {
    return (
      <div class="cc-screen">
        {stageHeader}
        <VaultScales view={view} />
        <TvStepBadge phase={view.phase} />
        <div class="cc-tv-stage">
          <p class="cc-tv-call">The Royal Veto</p>
          <p class="cc-tv-sub">
            Vote on your phones — beware the Crowned Prince!
          </p>
          {view.lastDisgracedId && (
            <div class="cc-tv-notice">
              <ShieldAlert size={u(2.8)} aria-hidden="true" />
              <span>{nameOf(lobby, view.lastDisgracedId)} is immune this round.</span>
            </div>
          )}
          <DoneWall lobby={lobby} ids={ids} done={view.votedPlayers} size={u(6.4)} named={namedWall} />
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
        <TvStepBadge phase={view.phase} />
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
  const loyalIds = view.revealedRoles
    ? view.players.filter((id) => ROLES[view.revealedRoles![id]].team === 'loyalists')
    : [];
  const usurpIds = view.revealedRoles
    ? view.players.filter((id) => ROLES[view.revealedRoles![id]].team === 'usurpers')
    : [];

  return (
    <div class="cc-screen">
      {stageHeader}
      <VaultScales view={view} />
      <div class="cc-tv-stage">
        <p class="cc-tv-call" style={{ color: view.winner === 'loyalists' ? 'var(--accent)' : 'var(--accent-2)' }}>
          {view.winner === 'loyalists' ? 'Loyalists Fill the Royal Vault!' : 'Usurpers Seize the Court!'}
        </p>
        {view.revealedRoles && (
          <div class="cc-verdict-teams">
            <div class="cc-verdict-team is-loyal">
              <div class="cc-verdict-team-head">
                <Sparkles size={u(2.2)} aria-hidden="true" />
                <span>Loyalists</span>
              </div>
              <div class="cc-verdict-grid">
                {loyalIds.map((id) => (
                  <div key={id} class="cc-verdict-card is-loyal">
                    <Avatar name={nameOf(lobby, id)} color={colorOf(lobby, id)} size={u(4.6)} />
                    <div>
                      <strong>{nameOf(lobby, id)}</strong>
                      <span class="cc-verdict-role">{ROLES[view.revealedRoles![id]].name}</span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
            <div class="cc-verdict-team is-usurp">
              <div class="cc-verdict-team-head">
                <Skull size={u(2.2)} aria-hidden="true" />
                <span>Usurpers</span>
              </div>
              <div class="cc-verdict-grid">
                {usurpIds.map((id) => (
                  <div key={id} class="cc-verdict-card is-usurp">
                    <Avatar name={nameOf(lobby, id)} color={colorOf(lobby, id)} size={u(4.6)} />
                    <div>
                      <strong>{nameOf(lobby, id)}</strong>
                      <span class="cc-verdict-role">{ROLES[view.revealedRoles![id]].name}</span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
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
          'Receive your secret team, role, and two mystery relics (one Pure, one Cursed—hidden until offered).',
          'During The Promenade, walk around, ask guests for their 2-letter code, and offer a trade. Once they accept, both pick a relic to swap.',
          'Fill your Sense Bar to see how many trade partners read as Shadow (Usurpers or the Prince) and unlock your role clue, then deposit 1 relic or Hold.',
          'Review the Vault tally and your own receipts, then debate in The Audience.',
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
