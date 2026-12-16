// Court of Curses UI: Player (phone-first), Screen (3m TV), and Rules.
import { useEffect, useState } from 'preact/hooks';
import {
  Check,
  ChevronDown,
  ChevronUp,
  Crown,
  Eye,
  EyeOff,
  Flame,
  Gem,
  Hourglass,
  KeyRound,
  Scale,
  ScrollText,
  Shield,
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
import type { CourtAction, CourtView } from './logic';
import { ROLES, type RelicIcon } from './relics';
import { play } from './sfx';
import './ui.css';

type V = CourtView;
const GREY = '#9aa5b1';

const nameOf = (lobby: Lobby, id: string | null | undefined): string => playerOf(lobby, id)?.name ?? 'Guest';
const colorOf = (lobby: Lobby, id: string): string => playerOf(lobby, id)?.color ?? GREY;
const activeIds = (view: V): string[] => view.players.filter((id) => !view.gone.includes(id));

function RelicGlyph({ icon, size = 28 }: { icon: RelicIcon; size?: number }) {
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

function MiniVault({ view }: { view: V }) {
  return (
    <div class="cc-mini-vault" aria-label="Royal Vault progress">
      <div class="cc-mini-meter is-pure">
        <span>Pure</span>
        <strong>{view.vaultPure}/{view.pureTarget}</strong>
      </div>
      <div class="cc-mini-meter is-cursed">
        <span>Cursed</span>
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
          <span class="cc-scale-label">Pure Vault Target</span>
          <span class="cc-scale-val">{view.vaultPure} / {view.pureTarget}</span>
        </div>
        <div class="cc-scale-track">
          <div class="cc-scale-fill" style={{ width: `${purePct}%` }} />
        </div>
      </div>
      <div class="cc-scale-card is-cursed">
        <div class="cc-scale-top">
          <span class="cc-scale-label">Cursed Vault Target</span>
          <span class="cc-scale-val">{view.vaultCursed} / {view.cursedTarget}</span>
        </div>
        <div class="cc-scale-track">
          <div class="cc-scale-fill" style={{ width: `${cursedPct}%` }} />
        </div>
      </div>
    </div>
  );
}

function TradeLedgerDrawer({ view, lobby }: { view: V; lobby: Lobby }) {
  const [open, setOpen] = useState(false);
  const you = view.you;
  if (!you) return null;
  if (you.tradeLog.length === 0 && you.vaultReceipts.length === 0) return null;

  return (
    <div>
      <button type="button" class="cc-drawer-btn" onClick={() => setOpen((x) => !x)}>
        <span>Trade Ledger & Vault Receipts ({you.tradeLog.length + you.vaultReceipts.length})</span>
        {open ? <ChevronUp size={18} aria-hidden="true" /> : <ChevronDown size={18} aria-hidden="true" />}
      </button>
      {open && (
        <div class="g-stack" style={{ marginTop: 'var(--s2)' }}>
          {you.vaultReceipts.length > 0 && (
            <ul class="cc-log-list" aria-label="Your Vault receipts">
              {[...you.vaultReceipts].reverse().map((r, i) => (
                <li key={i} class="cc-log-row">
                  <span>R{r.round} Vault: {r.name}</span>
                  <span class={r.destroyedRound !== null ? 'cc-tag-burned' : r.pure ? 'cc-tag-pure' : 'cc-tag-cursed'}>
                    {r.pure ? (r.points > 1 ? `Pure (×${r.points})` : 'Pure') : 'Cursed'}
                    {r.destroyedRound !== null ? ' · Destroyed' : ''}
                  </span>
                </li>
              ))}
            </ul>
          )}
          {you.tradeLog.length > 0 && (
            <ul class="cc-log-list" aria-label="Your trade ledger">
              {[...you.tradeLog].reverse().map((t, i) => (
                <li key={i} class="cc-log-row">
                  <span>R{t.round} w/ {nameOf(lobby, t.partnerId)}</span>
                  <span class="g-muted">{t.sent} → {t.received}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}

// ---------- Phone (Player) ----------

function Player({ view, lobby, me, send }: PlayerProps<V, CourtAction>) {
  useCourtCues(view);
  const you = view.you;
  const [roleOpen, setRoleOpen] = useState(false);
  const [pickedRelic, setPickedRelic] = useState<0 | 1 | null>(0);
  const [partnerCode, setPartnerCode] = useState('');
  const [dirOpen, setDirOpen] = useState(false);
  const [offeringPick, setOfferingPick] = useState<0 | 1 | 'hold' | null>(null);

  useEffect(() => {
    setOfferingPick(null);
    setPartnerCode('');
    setDirOpen(false);
    setPickedRelic(0);
  }, [view.round, view.phase]);

  if (!you) {
    return <LookUp lobby={lobby} words="Court in session" />;
  }

  if (view.phase === 'role') {
    return (
      <RoleCard
        eyebrow="Court of Curses · Your Secret Role"
        role={you.roleName}
        detail={you.cardDetail}
        deadline={view.deadline}
        total={view.phaseMs}
      />
    );
  }

  const showClock = view.phase === 'promenade' || view.phase === 'offering' || view.phase === 'audience' || view.phase === 'veto';
  const showMiniVault = !lobby.screenConnected && view.phase !== 'verdict';

  const header = (
    <>
      <div class="cc-bar">
        <RoundDots round={view.round} rounds={view.maxRounds} />
        <button
          type="button"
          class={`cc-role-pill${roleOpen ? ' is-open' : ''}`}
          onClick={() => setRoleOpen((x) => !x)}
          aria-expanded={roleOpen}
        >
          {roleOpen ? <EyeOff size={16} aria-hidden="true" /> : <Eye size={16} aria-hidden="true" />}
          <span>{roleOpen ? 'Hide role' : 'Role'}</span>
        </button>
        {showClock && (
          <Timer deadline={view.deadline} total={view.phaseMs} quiet={view.phase === 'audience'} />
        )}
      </div>
      {roleOpen && (
        <div class="cc-role-drawer" role="region" aria-label="Your secret role">
          <strong>{you.roleName}</strong>
          <span>{you.roleSummary}</span>
        </div>
      )}
      {showMiniVault && <MiniVault view={view} />}
    </>
  );

  // 1. PROMENADE
  if (view.phase === 'promenade') {
    const senseDone = you.tradesThisRound >= view.senseTarget;
    const isReady = view.promenadeReady.includes(me);
    const cleanCode = partnerCode.toUpperCase().replace(/[^A-Z]/g, '').slice(0, 2);
    const eligibleDirectory = view.directory.filter(
      (d) => d.id !== me && !view.gone.includes(d.id) && !you.partnerIdsThisRound.includes(d.id),
    );
    const matchedPartner = eligibleDirectory.find((d) => d.code === cleanCode);
    const incoming = you.incomingOffers[0] ?? null;

    return (
      <div class="cc-phone">
        {header}
        <div class="cc-sense-row">
          <div>
            <span class="eyebrow" style={{ display: 'block' }}>Your trade code</span>
            <span class="cc-code-badge">{you.code}</span>
          </div>
          <div style={{ textAlign: 'right' }}>
            <span class="eyebrow" style={{ display: 'block', marginBottom: '4px' }}>
              Sense {Math.min(you.tradesThisRound, view.senseTarget)}/{view.senseTarget}
            </span>
            <div class="cc-sense-dots" aria-label={`${you.tradesThisRound} of ${view.senseTarget} Sense Bar trades`}>
              {Array.from({ length: view.senseTarget }, (_, i) => (
                <span key={i} class={`cc-sense-dot${i < you.tradesThisRound ? ' is-filled' : ''}`} />
              ))}
            </div>
          </div>
        </div>

        {incoming && (
          <div class="cc-offer-card" role="region" aria-label="Incoming trade offer">
            <div class="cc-offer-head">
              <strong>{nameOf(lobby, incoming.fromId)} offers a swap</strong>
              <button
                type="button"
                class="btn btn-ghost btn-s"
                onClick={() => send({ type: 'respondTrade', round: view.round, offerId: incoming.id, accept: false })}
              >
                <X size={16} aria-hidden="true" />
              </button>
            </div>
            <div class="cc-offer-actions">
              {([0, 1] as const).map((idx) => (
                <button
                  key={idx}
                  type="button"
                  class="btn btn-primary btn-s"
                  onClick={() =>
                    send({ type: 'respondTrade', round: view.round, offerId: incoming.id, accept: true, relicIndex: idx })
                  }
                >
                  Give {you.hand[idx].name.replace(/^The\s+/i, '')}
                </button>
              ))}
            </div>
          </div>
        )}

        <div>
          <p class="cc-instruction">Swap relics in the hall</p>
          <p class="cc-sub">
            {senseDone
              ? 'Sense Bar full! Keep trading or mark Ready.'
              : `Make ${view.senseTarget - you.tradesThisRound} more trade${view.senseTarget - you.tradesThisRound === 1 ? '' : 's'} to unlock your Sense.`}
          </p>
        </div>

        <div class="cc-relics" role="radiogroup" aria-label="Select a relic to offer">
          {([0, 1] as const).map((idx) => (
            <button
              key={idx}
              type="button"
              role="radio"
              aria-checked={pickedRelic === idx}
              class={`cc-relic${pickedRelic === idx ? ' is-selected' : ''}`}
              onClick={() => setPickedRelic(idx)}
            >
              <RelicGlyph icon={you.hand[idx].icon} />
              <span>{you.hand[idx].name}</span>
            </button>
          ))}
        </div>

        {you.outgoingOffer ? (
          <div class="g-panel g-spread">
            <span>Offering to <strong>{nameOf(lobby, you.outgoingOffer.toId)}</strong> ({you.outgoingOffer.toCode})</span>
            <button
              type="button"
              class="btn btn-ghost btn-s"
              onClick={() => send({ type: 'cancelTrade', round: view.round })}
            >
              Cancel
            </button>
          </div>
        ) : (
          <div class="cc-code-form">
            <input
              class="input cc-code-input"
              type="text"
              maxLength={2}
              placeholder="AB"
              aria-label="Partner 2-letter trade code"
              value={partnerCode}
              onInput={(e) => setPartnerCode((e.target as HTMLInputElement).value.toUpperCase())}
            />
            <button
              type="button"
              class="btn btn-primary"
              style={{ flex: '1 1 0' }}
              disabled={pickedRelic === null || !matchedPartner}
              onClick={() => {
                if (pickedRelic !== null && matchedPartner) {
                  send({ type: 'offerTrade', round: view.round, toCode: matchedPartner.code, relicIndex: pickedRelic });
                  setPartnerCode('');
                }
              }}
            >
              {matchedPartner ? `Offer to ${nameOf(lobby, matchedPartner.id)}` : 'Enter Partner Code'}
            </button>
          </div>
        )}

        <div>
          <button type="button" class="cc-drawer-btn" onClick={() => setDirOpen((x) => !x)}>
            <span>Guest trade codes ({eligibleDirectory.length} available)</span>
            {dirOpen ? <ChevronUp size={18} aria-hidden="true" /> : <ChevronDown size={18} aria-hidden="true" />}
          </button>
          {dirOpen && (
            <div class="cc-directory">
              {view.directory
                .filter((d) => d.id !== me && !view.gone.includes(d.id))
                .map((d) => {
                  const traded = you.partnerIdsThisRound.includes(d.id);
                  return (
                    <button
                      key={d.id}
                      type="button"
                      class="cc-dir-chip"
                      disabled={traded}
                      onClick={() => {
                        setPartnerCode(d.code);
                        setDirOpen(false);
                      }}
                    >
                      <span>{nameOf(lobby, d.id)}</span>
                      <strong>{traded ? 'Done' : d.code}</strong>
                    </button>
                  );
                })}
            </div>
          )}
        </div>

        <TradeLedgerDrawer view={view} lobby={lobby} />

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
    const shadowText =
      you.shadowSense === null
        ? 'Sense Bar unfilled — no Shadow Sense or clue this round.'
        : you.shadowSense === 0
          ? 'Shadow Sense: 0 Shadows among your partners (Clear)'
          : you.shadowSense === 1
            ? 'Shadow Sense: 1 Shadow among your partners'
            : `Shadow Sense: ${you.shadowSense} Shadows among your partners`;

    return (
      <div class="cc-phone">
        {header}
        <div class={`cc-clue-box${you.shadowSense === null ? ' is-empty' : ''}`}>
          <span class={`cc-shadow-pill${you.shadowSense === 0 ? ' is-clear' : ''}`}>
            {shadowText}
          </span>
          {you.roleClue && <p style={{ margin: 0, fontWeight: 700 }}>{you.roleClue.text}</p>}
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
          </div>
        ) : (
          <>
            <div>
              <p class="cc-instruction">Offer 1 relic or Hold</p>
              <p class="cc-sub">Deposited relics are immediately replaced by a fresh draw.</p>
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
              Hold both relics (Deposit 0)
            </button>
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

  // 3. AUDIENCE (Debate + Personal Receipts & Ledger)
  if (view.phase === 'audience') {
    const isReady = view.audienceReady.includes(me);
    const sum = view.lastOffering;
    return (
      <div class="cc-phone">
        {header}
        <div>
          <p class="cc-instruction">Debate in the Audience</p>
          {sum && (
            <p class="cc-sub">
              Round {sum.round}: +{sum.pureAdded} Pure, +{sum.cursedAdded} Cursed · {sum.tradeCount} trades
            </p>
          )}
        </div>

        {you.shadowSense !== null && (
          <div class="cc-clue-box">
            <span class={`cc-shadow-pill${you.shadowSense === 0 ? ' is-clear' : ''}`}>
              {you.shadowSense === 0 ? 'Shadow Sense: 0 Shadows' : `Shadow Sense: ${you.shadowSense} Shadow${you.shadowSense > 1 ? 's' : ''}`}
            </span>
            {you.roleClue && <p style={{ margin: 0 }}>{you.roleClue.text}</p>}
          </div>
        )}

        <TradeLedgerDrawer view={view} lobby={lobby} />

        <div class="cc-dock">
          <button
            type="button"
            class="btn btn-primary btn-block"
            disabled={isReady}
            onClick={() => send({ type: 'audienceReady', round: view.round })}
          >
            {isReady ? 'Ready · waiting for court…' : 'Ready to Vote'}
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
          <p class="cc-instruction">The Royal Veto</p>
          <p class="cc-sub">
            {view.lastDisgracedId
              ? `${nameOf(lobby, view.lastDisgracedId)} is immune after last round's Disgrace.`
              : 'Vetoing a Usurper destroys their past deposits. Vetoing the Prince loses the game!'}
          </p>
        </div>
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
          <p class="cc-sub">
            Destroyed from Vault: {v.destroyedPure} Pure, {v.destroyedCursed} Cursed.
          </p>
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
            quiet={view.phase === 'role' || view.phase === 'audience' || view.phase === 'veto-reveal'}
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
          <p class="cc-tv-call">Check your phones</p>
          <p style={{ margin: 0, fontSize: 'var(--t-m)', color: 'var(--muted)' }}>
            Secret roles are being sealed…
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
        <div class="cc-tv-stage">
          <p class="cc-tv-call">The Promenade</p>
          <div class="cc-tv-stat-row">
            <div class="cc-tv-stat">
              Swaps completed: <strong>{view.tradeCount}</strong>
            </div>
            <div class="cc-tv-stat">
              Sense Bar goal: <strong>{view.senseTarget}</strong>
            </div>
          </div>
          <DoneWall lobby={lobby} ids={activeIds(view)} done={view.promenadeReady} size={u(6.8)} />
        </div>
      </div>
    );
  }

  if (view.phase === 'offering') {
    return (
      <div class="cc-screen">
        {stageHeader}
        <VaultScales view={view} />
        <div class="cc-tv-stage">
          <p class="cc-tv-call">The Vault Offering</p>
          <p style={{ margin: 0, fontSize: 'var(--t-m)', color: 'var(--muted)' }}>
            Guests are reading their Sense and choosing an offering…
          </p>
          <DoneWall lobby={lobby} ids={activeIds(view)} done={view.submittedPlayers} size={u(6.8)} />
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
        <div class="cc-tv-stage">
          <p class="cc-tv-call">The Audience</p>
          {sum && (
            <div class="cc-tv-stat-row">
              <div class="cc-tv-stat" style={{ color: 'var(--accent)' }}>
                +{sum.pureAdded} Pure
              </div>
              <div class="cc-tv-stat" style={{ color: 'var(--accent-2)' }}>
                +{sum.cursedAdded} Cursed
              </div>
              <div class="cc-tv-stat">
                {sum.tradeCount} Trades
              </div>
            </div>
          )}
          {view.lastDisgracedId && (
            <p style={{ margin: 0, fontSize: 'var(--t-m)', color: 'var(--crown)' }}>
              {nameOf(lobby, view.lastDisgracedId)} is Disgraced and cannot be Vetoed this round.
            </p>
          )}
          <DoneWall lobby={lobby} ids={activeIds(view)} done={view.audienceReady} size={u(6.8)} />
        </div>
      </div>
    );
  }

  if (view.phase === 'veto') {
    return (
      <div class="cc-screen">
        {stageHeader}
        <VaultScales view={view} />
        <div class="cc-tv-stage">
          <p class="cc-tv-call">The Royal Veto</p>
          <p style={{ margin: 0, fontSize: 'var(--t-m)', color: 'var(--muted)' }}>
            Cast your votes on your phones — beware the Crowned Prince!
          </p>
          <DoneWall lobby={lobby} ids={activeIds(view)} done={view.votedPlayers} size={u(6.8)} />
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
        <div class="cc-tv-stage">
          <p class="cc-tv-call">{headline}</p>
          {v?.targetId && !v.princeCaught && (
            <p style={{ margin: 0, fontSize: 'var(--t-m)' }}>
              Pulled from Vault: <strong style={{ color: 'var(--accent)' }}>{v.destroyedPure} Pure</strong> ·{' '}
              <strong style={{ color: 'var(--accent-2)' }}>{v.destroyedCursed} Cursed</strong> destroyed
            </p>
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
  return (
    <RulesSheet
      story="Welcome to King Mustard’s treasury, honoured guests! Loyalists and hidden Usurpers mingle beneath the chandeliers, trading heirlooms before offering them to the Royal Vault. Talk loudly, compare your ledgers, and watch who you trust—the Crowned Prince walks among you."
      how={[
        'Receive your secret role and two named relics (one Pure, one Cursed).',
        'During The Promenade, ask guests for their 2-letter code and swap relics—once per partner each round—to fill your Sense Bar.',
        'Check your Shadow Sense and any role clue, then secretly deposit one relic into the Vault (or Hold both). Deposited relics are replaced by a fresh draw.',
        'Review the round’s Vault tally on the screen and your own Vault receipts on your phone, then debate in The Audience.',
        'Vote in The Royal Veto to Disgrace a suspect and destroy all relics they ever deposited—but if the Court Vetoes the Crowned Prince, the Usurpers win immediately!',
      ]}
      scoring={[
        'Loyalists win as soon as the Vault reaches its Pure Relic target.',
        'Usurpers win if the Vault reaches its Cursed target, the Crowned Prince is Vetoed, or the final round ends without a Loyalist win.',
      ]}
      note="A Disgraced player cannot be Vetoed two rounds in a row and stays in the court to trade and debate. If a guest steps out, pending offers with them cancel so the court never stalls."
    />
  );
}

export default { Player, Screen, Rules } satisfies ClientGameModule;
