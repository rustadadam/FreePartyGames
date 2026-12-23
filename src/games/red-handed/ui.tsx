// Red Handed UI: Phone, Screen, and Rules.
// Only type imports from logic.ts so zod stays out of the browser bundle.
import { Coins, DoorOpen, Eye, Flame, MessagesSquare, ShieldCheck, Skull, TrendingDown, TrendingUp } from 'lucide-preact';
import {
  Avatar,
  DoneWall,
  PlayerChip,
  PointsNote,
  PromptCard,
  RevealStage,
  RoundDots,
  RulesSheet,
  Timer,
  playerOf,
  sfx,
  u,
  useServerNow,
  useSfxCount,
  useSfxCue,
} from '../../client/kit';
import type { ClientGameModule, PlayerProps, ScreenProps } from '../../client/gameModule';
import type { HowSteps } from '../../client/kit';
import { hostPlayer, hostScreen } from '../../client/cast/withHost';
import { moment, useHost } from './cast';
import type { Lobby } from '../../shared/types';
import type { BailReveal, Clue, LedgerEntry, OutcomeReveal, RHAction, RHView } from './logic';
import {
  BAIL_CIRCLE_MS,
  MAX_DEATH_PCT,
  SABOTAGE_COST,
  SABOTAGE_STEP_PCT,
  clueBounds,
} from './rules';
import { play } from './sfx';
import './ui.css';

function StampMark({ class: cls }: { class?: string }) {
  return (
    <svg class={cls} viewBox="0 0 36 36" aria-hidden="true" focusable="false">
      <circle cx="18" cy="18" r="15" fill="none" stroke="currentColor" stroke-width="2.5" stroke-dasharray="4 2" />
      <path
        fill="currentColor"
        d="M18 7c1.4 0 2.5 1.1 2.5 2.5v5.8c.7-.3 1.5-.1 2 .5.5-.3 1.2-.3 1.8.1.7.5 1.2 1.3 1.2 2.2V22c0 4.1-3.3 7.5-7.5 7.5S10.5 26.1 10.5 22v-6.5c0-1.1.9-2 2-2 .4 0 .8.1 1.1.3V10.5C13.6 9.1 14.7 8 16.1 8c.6 0 1.2.2 1.6.6.1-.9.2-1.6.3-1.6z"
      />
    </svg>
  );
}

function clueText(clue: Clue): string {
  if (clue.kind === 'triple') {
    const [a, b, c] = clue.values;
    return `Busting is ${a}%, ${b}% or ${c}% likely`;
  }
  if (clue.kind === 'trend') {
    return clue.dir === 'higher' ? 'Bust % is HIGHER than last step' : 'Bust % is LOWER than last step';
  }
  if (clue.kind === 'half') return `Closer to ${clue.side === 'low' ? clue.lo : clue.hi}% than ${clue.side === 'low' ? clue.hi : clue.lo}%`;
  return clue.op === 'min' ? `At least ${clue.pct}% bust chance` : `Under ${clue.pct}% bust chance`;
}

function ClueBody({ clue }: { clue: Clue }) {
  if (clue.kind === 'triple') return <p class="rh-triple-text">{clueText(clue)}</p>;
  if (clue.kind === 'trend') {
    const Icon = clue.dir === 'higher' ? TrendingUp : TrendingDown;
    return (
      <div class="rh-clue-row">
        <Icon class="rh-clue-icon" size={22} strokeWidth={2.4} aria-hidden="true" />
        <span>{clueText(clue)}</span>
      </div>
    );
  }
  // Over/under and "closer to" clues: the graph lights up every number the bust chance could be.
  const range = clueBounds(clue)!;
  return (
    <div class="rh-clue-body">
      <span>{clueText(clue)}</span>
      <div class="rh-band-wrap" aria-hidden="true">
        <div class="rh-band-track">
          <div
            class="rh-band-fill"
            style={{ left: `${(range.lo / MAX_DEATH_PCT) * 100}%`, width: `${((range.hi - range.lo) / MAX_DEATH_PCT) * 100}%` }}
          />
        </div>
        <div class="rh-band-scale">
          <span>0%</span>
          <span>45%</span>
          <span>90%</span>
        </div>
      </div>
    </div>
  );
}

function PhoneHeader({ view }: { view: RHView }) {
  const you = view.you;
  return (
    <div class="g-spread">
      <span class="rh-head-left">
        <StampMark class="rh-mark" />
        <RoundDots round={view.round} rounds={view.rounds} />
      </span>
      {you && (
        <div class="rh-chips">
          <span class="rh-pill rh-pill-accent" aria-label={`${you.banked} banked points`}>
            <Coins size={14} strokeWidth={2.4} aria-hidden="true" />
            {you.banked}
          </span>
          <span class="rh-pill" aria-label={`Pot ${view.pot}`}>
            Pot {view.pot}
          </span>
        </div>
      )}
      <Timer deadline={view.deadline} total={view.phaseTotalMs} urgentAt={5} quiet={view.phase !== 'decide'} />
    </div>
  );
}

function useBailPayoutReady(startAt: number | null, bailCount: number): boolean {
  const now = useServerNow(150);
  if (startAt === null || bailCount <= 0) return false;
  return now >= startAt + bailCount * BAIL_CIRCLE_MS;
}

function BailRevealBody({
  bail,
  startAt,
  lobby,
  screen,
}: {
  bail: BailReveal;
  startAt: number | null;
  lobby: Lobby;
  screen?: boolean;
}) {
  const payoutShown = useBailPayoutReady(startAt, bail.bailedIds.length);
  useSfxCue(payoutShown, (ready) => ready && sfx.play('score'));

  return (
    <>
      <RevealStage
        key={startAt ?? 0}
        class={screen ? 'rh-screen-circle-row' : 'rh-circle-row'}
        layout="row"
        startAt={startAt ?? undefined}
        interval={BAIL_CIRCLE_MS}
        sound={() => play('bail')}
        items={bail.bailedIds.map((id) => {
          const p = playerOf(lobby, id);
          return <Avatar key={id} name={p?.name ?? '?'} color={p?.color ?? 'currentColor'} size={screen ? u(9) : '54px'} label pop />;
        })}
      />
      {payoutShown && (
        <div class="rh-payout-box">
          <p class={screen ? 'rh-screen-payout-big' : 'rh-payout-big'}>
            +{bail.sharePerBailer} {bail.sharePerBailer === 1 ? 'point' : 'points'} each
          </p>
          <p class={screen ? 'rh-screen-payout-sub' : 'rh-payout-sub'}>
            {bail.potBeforeSplit} pot ÷ {bail.bailedIds.length} bailed
            {bail.remainder > 0 ? ` (${bail.remainder} rolls over)` : ''}
          </p>
        </div>
      )}
    </>
  );
}

function OutcomeRevealBody({
  out,
  lobby,
  screen,
}: {
  out: OutcomeReveal;
  lobby: Lobby;
  screen?: boolean;
}) {
  return (
    <>
      <p class="g-call" style={{ color: out.busted ? 'var(--accent)' : 'var(--ok)' }}>
        {out.busted ? 'BUSTED!' : 'SAFE!'}
      </p>
      <div class={screen ? 'rh-screen-circle-row' : 'rh-circle-row'}>
        {out.stayers.map((id) => {
          const p = playerOf(lobby, id);
          return <Avatar key={id} name={p?.name ?? '?'} color={p?.color ?? 'currentColor'} size={screen ? u(9) : '52px'} label pop />;
        })}
      </div>
      {out.busted ? (
        <p class={screen ? 'rh-screen-zero-pts' : 'rh-zero-pts'}>+0 points</p>
      ) : (
        <p class="g-muted" style={{ margin: 0 }}>
          Still alive · pot grows for next step
        </p>
      )}
      {out.sabotaged && (
        <span class="rh-tamper-badge">
          <Flame size={screen ? u(2.6) : 15} strokeWidth={2.5} aria-hidden="true" />
          Tampering detected!
        </span>
      )}
    </>
  );
}

/** How many steps of the round's death-odds reveal are visible right now (1-indexed). */
function useLedgerShownCount(startAt: number | null, stepMs: number, count: number): number {
  const now = useServerNow(150);
  if (startAt === null || count <= 0) return 0;
  const t = now - startAt;
  if (t < 0) return 1;
  return Math.min(count, Math.floor(t / stepMs) + 1);
}

/** Past this many bailed guests the newest card lays their chips out in even columns, to stay short. */
const LEDGER_CROWD = { phone: 4, screen: 10 };
/** Past this many earlier steps the TV lists them in two columns. */
const LEDGER_ONE_COLUMN = 3;

/** One step of the recap: the newest is a full card, earlier ones a single compact line. */
function LedgerStepRow({
  entry,
  lobby,
  newest,
  screen,
}: {
  entry: LedgerEntry;
  lobby: Lobby;
  newest?: boolean;
  screen?: boolean;
}) {
  // The big number is the chance the clues were about; sabotage sits beside it, never folded in.
  const sabotage = entry.totalPct - entry.basePct;
  const outcomeText =
    entry.stayerCount === 0
      ? 'Everyone bailed'
      : entry.busted
        ? `BUST (${entry.roll})`
        : `SAFE (${entry.roll})`;
  const outcomeClass = entry.stayerCount === 0 ? 'rh-outcome-bail' : entry.busted ? 'rh-outcome-bust' : 'rh-outcome-safe';
  const step = <span class="eyebrow">Step {entry.step}</span>;
  const outcome = <span class={`rh-lede ${outcomeClass}`}>{outcomeText}</span>;

  if (!newest) {
    return (
      <div class="rh-ledger-row is-old">
        {step}
        <span class="rh-ledger-pct">
          {entry.basePct}%
          {sabotage > 0 && (
            <span class="rh-ledger-sab">
              <Flame size={screen ? u(2.2) : 11} strokeWidth={2.5} aria-hidden="true" />+{sabotage}%
              <span class="sr-only"> sabotage</span>
            </span>
          )}
        </span>
        <span class="rh-ledger-faces">
          {entry.bailedIds.map((id) => {
            const p = playerOf(lobby, id);
            return <Avatar key={id} name={p?.name ?? '?'} color={p?.color ?? 'currentColor'} size={screen ? u(3) : '18px'} />;
          })}
        </span>
        {outcome}
      </div>
    );
  }

  return (
    <div class="rh-ledger-row is-newest">
      <div class="rh-ledger-row-head">
        {step}
        <span class="rh-ledger-pct">
          {entry.basePct}%{sabotage > 0 && <span class="rh-ledger-sab"> +{sabotage}% sabotage</span>}
        </span>
        {outcome}
      </div>
      <div class={`rh-ledger-bailed${entry.bailedIds.length > LEDGER_CROWD[screen ? 'screen' : 'phone'] ? ' is-crowded' : ''}`}>
        <span class="eyebrow">Bailed:</span>
        {entry.bailedIds.length > 0 ? (
          entry.bailedIds.map((id) => <PlayerChip key={id} lobby={lobby} id={id} size={screen ? u(4) : '24px'} />)
        ) : (
          <span class="g-muted">None</span>
        )}
      </div>
    </div>
  );
}

function LedgerReveal({ view, lobby, screen }: { view: RHView; lobby: Lobby; screen?: boolean }) {
  const entries = view.ledger ?? [];
  const shown = useLedgerShownCount(view.ledgerStartAt, view.ledgerStepMs, entries.length);
  useSfxCue(shown, (n) => n > 1 && play('ledger'));
  // Newest revealed step on top, earlier ones below it. What does not fit is the oldest, and the
  // list drops it whole (ui.css): the recap never scrolls.
  const [latest, ...older] = entries.slice(0, shown).reverse();

  return (
    <>
      <RoundDots round={shown} rounds={entries.length} noun="Step" size={screen ? u(2.2) : undefined} />
      <div class={screen ? 'rh-screen-ledger-col' : 'rh-ledger-col'} aria-live="polite">
        {latest && <LedgerStepRow key={latest.step} entry={latest} lobby={lobby} newest screen={screen} />}
        {older.length > 0 && (
          <div class={`rh-ledger-older${screen && older.length > LEDGER_ONE_COLUMN ? ' is-two' : ''}`}>
            {older.map((e) => (
              <LedgerStepRow key={e.step} entry={e} lobby={lobby} screen={screen} />
            ))}
          </div>
        )}
      </div>
    </>
  );
}

function activePresentIds(view: RHView): string[] {
  return view.players.filter((id) => !view.gone.includes(id) && view.status[id] === 'active');
}

function Player({ view, send, lobby, me }: PlayerProps<RHView, RHAction>) {
  const you = view.you;
  useSfxCount(view.lockedIds.length);
  useSfxCue(view.phase, (p) => {
    if (p === 'revealOutcome' && view.outcomeReveal) {
      if (view.outcomeReveal.busted) play('bust');
      else play('survive');
    } else if (p === 'ledger') {
      play('ledger');
    }
  });

  if (!you) return null;

  if (view.phase === 'decide') {
    const stepLabel = `Step ${view.step} · Pot ${view.pot}`;
    return (
      <section class="rh-phone">
        <PhoneHeader view={view} />
        <span class="eyebrow">{stepLabel}</span>

        {you.status === 'active' && (
          <>
            <p class="rh-lede">{you.locked ? `Locked in: ${you.choice === 'stay' ? 'STAY' : 'BAIL'}` : 'Talk it out, then stay or bail'}</p>
            {you.clue && (
              <PromptCard key={`${view.round}-${view.step}`} eyebrow="Your secret odds clue" secret>
                <ClueBody clue={you.clue} />
              </PromptCard>
            )}
            {(!lobby.screenConnected || you.locked) && (
              <DoneWall lobby={lobby} ids={activePresentIds(view)} done={view.lockedIds} size="30px" />
            )}
            <div class="rh-dock">
              <div class="rh-choice-row">
                <button type="button" class="btn btn-primary" disabled={you.locked} onClick={() => send({ type: 'pick', round: view.round, step: view.step, choice: 'stay' })}>
                  Stay
                </button>
                <button
                  type="button"
                  class="btn rh-btn-bail"
                  disabled={you.locked}
                  onClick={() => {
                    play('bail');
                    send({ type: 'pick', round: view.round, step: view.step, choice: 'bail' });
                  }}
                >
                  Bail (split {view.pot})
                </button>
              </div>
            </div>
          </>
        )}

        {you.status === 'bailed' && (
          <>
            <div class="g-panel rh-status-card">
              <ShieldCheck size={36} strokeWidth={2.2} class="rh-outcome-safe" aria-hidden="true" />
              <h2 class="rh-status-title is-safe">Safely bailed</h2>
              <p class="g-muted">You’re out for this round. Mess with the survivors if you want.</p>
            </div>
            {!lobby.screenConnected && <DoneWall lobby={lobby} ids={activePresentIds(view)} done={view.lockedIds} size="28px" />}
            <div class="rh-dock">
              {you.canSabotage ? (
                <div class="rh-choice-row">
                  <button
                    type="button"
                    class="btn rh-btn-sabotage"
                    onClick={() => {
                      play('sabotage');
                      send({ type: 'sabotage', round: view.round, step: view.step });
                    }}
                  >
                    <Flame size={18} strokeWidth={2.4} aria-hidden="true" />
                    +{SABOTAGE_STEP_PCT}% ({SABOTAGE_COST} pt)
                  </button>
                  <button type="button" class="btn btn-ghost" onClick={() => send({ type: 'pass', round: view.round, step: view.step })}>
                    Hold fire
                  </button>
                </div>
              ) : (
                <p class="g-muted" style={{ textAlign: 'center', margin: 0 }}>
                  {you.bystanderPassedThisStep
                    ? 'Holding fire this step'
                    : you.sabotagedThisRound
                      ? `Sabotage used (+${SABOTAGE_STEP_PCT}% rigged this round)`
                      : `Need ${SABOTAGE_COST} banked point to sabotage`}
                </p>
              )}
            </div>
          </>
        )}

        {you.status === 'busted' && (
          <>
            <div class="g-panel rh-status-card">
              <Skull size={36} strokeWidth={2.2} class="rh-outcome-bust" aria-hidden="true" />
              <h2 class="rh-status-title is-bust">Busted this round</h2>
              <p class="g-muted">Wait for the survivors to cash out or blow up.</p>
            </div>
            {!lobby.screenConnected && <DoneWall lobby={lobby} ids={activePresentIds(view)} done={view.lockedIds} size="28px" />}
          </>
        )}
      </section>
    );
  }

  if (view.phase === 'revealBail' && view.bailReveal) {
    const bail = view.bailReveal;
    const iBailed = bail.bailedIds.includes(me);
    return (
      <section class="rh-phone">
        <PhoneHeader view={view} />
        <p class="rh-lede">Bailed this step</p>
        <div class="g-panel rh-status-card">
          <BailRevealBody bail={bail} startAt={view.bailRevealStartAt} lobby={lobby} />
        </div>
        {iBailed && (
          <div class="rh-dock">
            <PointsNote lines={[{ pts: bail.sharePerBailer, why: `${bail.potBeforeSplit} pot ÷ ${bail.bailedIds.length} bailed` }]} />
          </div>
        )}
      </section>
    );
  }

  if (view.phase === 'revealOutcome' && view.outcomeReveal) {
    const out = view.outcomeReveal;
    const iStayed = out.stayers.includes(me);
    return (
      <section class="rh-phone">
        <PhoneHeader view={view} />
        <div class="g-panel rh-status-card">
          <OutcomeRevealBody out={out} lobby={lobby} />
        </div>
        {iStayed && out.busted && (
          <div class="rh-dock">
            <PointsNote lines={[{ pts: 0, why: 'busted on this step' }]} />
          </div>
        )}
      </section>
    );
  }

  if (view.phase === 'ledger' && view.ledger) {
    return (
      <section class="rh-phone rh-phone-ledger g-fill">
        <PhoneHeader view={view} />
        <p class="rh-lede">Round {view.round} True Death Odds</p>
        <LedgerReveal view={view} lobby={lobby} />
      </section>
    );
  }

  if (view.phase === 'roundEnd' && view.scores) {
    const ids = Object.keys(view.scores).sort((a, b) => view.scores![b] - view.scores![a]);
    return (
      <section class="rh-phone">
        <PhoneHeader view={view} />
        <p class="rh-lede">End of Round {view.round}</p>
        <RevealStage
          items={ids.map((id) => (
            <PlayerChip key={id} lobby={lobby} id={id} you={id === me} trailing={view.scores![id]} />
          ))}
          interval={90}
        />
        <div class="rh-dock">
          <button
            type="button"
            class={`btn btn-block ${you.ready ? 'btn-ghost' : 'btn-primary'}`}
            onClick={() => send({ type: 'ready', round: view.round })}
            disabled={you.ready}
          >
            {you.ready ? 'Waiting for room…' : 'Next round'}
          </button>
        </div>
      </section>
    );
  }

  return null;
}

function Screen({ view, lobby }: ScreenProps<RHView>) {
  useSfxCount(view.lockedIds.length);
  useSfxCue(view.phase, (p) => {
    if (p === 'revealOutcome' && view.outcomeReveal) {
      if (view.outcomeReveal.busted) play('bust');
      else play('survive');
    } else if (p === 'ledger') {
      play('ledger');
    }
  });

  const seatTag = (id: string) => {
    const st = view.status[id];
    if (st === 'busted') return 'Busted';
    if (st === 'bailed') return 'Bailed';
    if (view.phase === 'decide' && view.lockedIds.includes(id)) return 'Locked';
    return 'In';
  };

  return (
    <section class="rh-screen">
      <div class="rh-screen-head">
        <div class="rh-screen-meta">
          <StampMark class="rh-screen-mark" />
          <RoundDots round={view.round} rounds={view.rounds} />
          <span class="rh-screen-pill">Step {view.step}</span>
          <span class="rh-screen-pill rh-screen-pot">Pot {view.pot}</span>
        </div>
        <Timer deadline={view.deadline} total={view.phaseTotalMs} urgentAt={5} quiet={view.phase !== 'decide'} />
      </div>

      <div class="rh-screen-stage">
        {view.phase === 'decide' && (
          <>
            <p class="g-call rh-screen-call">
              <span class="rh-screen-share">Share clues.</span> Stay or bail?
            </p>
            <div class="rh-screen-roster">
              {view.players
                .filter((id) => !view.gone.includes(id))
                .map((id) => {
                  const p = playerOf(lobby, id);
                  const st = view.status[id];
                  const locked = st === 'active' && view.lockedIds.includes(id);
                  const cls = st === 'busted' ? 'is-busted' : st === 'bailed' ? 'is-bailed' : locked ? 'is-locked' : '';
                  return (
                    <div key={id} class={`rh-screen-seat ${cls}`}>
                      <Avatar name={p?.name ?? '?'} color={p?.color ?? 'currentColor'} size={u(6)} label />
                      <span class="rh-seat-tag">{seatTag(id)}</span>
                    </div>
                  );
                })}
            </div>
          </>
        )}

        {view.phase === 'revealBail' && view.bailReveal && (
          <>
            <p class="g-title">Who bailed?</p>
            <BailRevealBody bail={view.bailReveal} startAt={view.bailRevealStartAt} lobby={lobby} screen />
          </>
        )}

        {view.phase === 'revealOutcome' && view.outcomeReveal && <OutcomeRevealBody out={view.outcomeReveal} lobby={lobby} screen />}

        {view.phase === 'ledger' && view.ledger && (
          <>
            <p class="g-title">Round {view.round} True Odds</p>
            <LedgerReveal view={view} lobby={lobby} screen />
          </>
        )}

        {view.phase === 'roundEnd' && view.scores && (
          <>
            <p class="g-title">Round {view.round} Standings</p>
            <RevealStage
              items={Object.keys(view.scores)
                .sort((a, b) => view.scores![b] - view.scores![a])
                .map((id) => (
                  <PlayerChip key={id} lobby={lobby} id={id} trailing={view.scores![id]} size={u(5)} />
                ))}
              interval={100}
            />
          </>
        )}
      </div>
    </section>
  );
}

const steps: HowSteps = [
  { icon: Eye, text: 'Read your secret clue about the trap.' },
  { icon: MessagesSquare, text: 'Tell the others your clue, or lie.' },
  { icon: DoorOpen, text: 'Leave (Bail) before the trap to score.' },
];

/** What to do right now, per phase (ClientGameModule.now): the same words for everyone. */
const NOW: Record<RHView['phase'], string | null> = {
  decide: 'Still inside? Choose Stay or Bail. Bailed safely? You may pay to rig the trap.',
  revealBail: 'See who bailed and what share each one takes.',
  revealOutcome: 'See whether the trap caught those still inside.',
  ledger: 'See the true trap odds for each step of this round.',
  roundEnd: 'See the scores, then tap Next round.',
  done: null,
};
const now = (view: RHView) => NOW[view.phase];

function Rules() {
  return (
    <RulesSheet
      story="King Mustard's treasury is open tonight, though I'm afraid he has rigged the vault. Each guest has glimpsed a single clue about how close the trap is to springing, and nobody has the full picture. Trade what you know, bluff a little, and slip out with your share of the purse before the doors slam shut."
      how={[
        'We play a few rounds. In each one, the treasure grows with every step the guests survive.',
        'Every step, the vault might spring its trap. Each guest gets a private hint on their phone about how dangerous it is. Share it aloud, or fib!',
        'Tap Bail to slip out with a share of the treasure. Stay too long and the trap takes you. If your time to choose runs out, you bail.',
        'Once you’ve bailed, you can spend a point to make the trap a little more likely for those still inside. Mischief is allowed.',
      ]}
      scoring={[
        'Bail in time: you split the treasure with everyone else who bailed on that step.',
        'Caught inside when the trap springs: nothing this round.',
      ]}
      note="After each round, the Death Ledger reveals the true odds, so you can see who was honest."
    />
  );
}

export default { Player: hostPlayer(Player, useHost), Screen: hostScreen(Screen, useHost), Rules, steps, now, welcome: moment } satisfies ClientGameModule;
