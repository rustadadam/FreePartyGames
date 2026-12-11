// Red Handed UI: Phone, Screen, and Rules.
// Only type imports from logic.ts so zod stays out of the browser bundle.
import { AlertTriangle, Coins, Flame, MessagesSquare, ShieldCheck, Skull, TrendingDown, TrendingUp } from 'lucide-preact';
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
  u,
  useSfxCount,
  useSfxCue,
} from '../../client/kit';
import type { ClientGameModule, PlayerProps, ScreenProps } from '../../client/gameModule';
import type { Lobby } from '../../shared/types';
import type { Clue, LedgerEntry, RHAction, RHView } from './logic';
import { DEFAULT_MAX_STEPS, DEFAULT_ROUNDS, DEFAULT_STEP_SECONDS, MAX_DEATH_PCT, SABOTAGE_COST, SABOTAGE_STEP_PCT } from './rules';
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

function clueText(clue: Clue, lobby: Lobby): string {
  if (clue.kind === 'band') return `Bust chance is between ${clue.lo}% and ${clue.hi}%`;
  if (clue.kind === 'vsPlayer') {
    const name = playerOf(lobby, clue.targetId)?.name ?? 'another player';
    return clue.dir === 'higher' ? `Bust % is MORE than ${name}’s score` : `Bust % is LESS than ${name}’s score`;
  }
  if (clue.kind === 'trend') {
    return clue.dir === 'higher' ? 'Bust % is HIGHER than last step' : 'Bust % is LOWER than last step';
  }
  return clue.op === 'min' ? `At least ${clue.pct}% bust chance` : `Under ${clue.pct}% bust chance`;
}

function ClueBody({ clue, lobby }: { clue: Clue; lobby: Lobby }) {
  const text = clueText(clue, lobby);
  if (clue.kind === 'band') {
    const leftPct = (clue.lo / MAX_DEATH_PCT) * 100;
    const widthPct = ((clue.hi - clue.lo) / MAX_DEATH_PCT) * 100;
    return (
      <div class="rh-clue-body">
        <span>{text}</span>
        <div class="rh-band-wrap" aria-hidden="true">
          <div class="rh-band-track">
            <div class="rh-band-fill" style={{ left: `${leftPct}%`, width: `${widthPct}%` }} />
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
  const Icon =
    clue.kind === 'vsPlayer'
      ? MessagesSquare
      : clue.kind === 'trend'
        ? clue.dir === 'higher'
          ? TrendingUp
          : TrendingDown
        : AlertTriangle;
  return (
    <div class="rh-clue-row">
      <Icon class="rh-clue-icon" size={22} strokeWidth={2.4} aria-hidden="true" />
      <span>{text}</span>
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
          {you.status === 'active' && (
            <span class="rh-pill" aria-label={`${you.stash} unbanked stash`}>
              +{you.stash} stash
            </span>
          )}
        </div>
      )}
      <Timer deadline={view.deadline} total={view.phaseTotalMs} urgentAt={5} quiet={view.phase !== 'decide'} />
    </div>
  );
}

function LedgerTable({ entries }: { entries: LedgerEntry[] }) {
  return (
    <div class="rh-ledger-wrap">
      <table class="rh-ledger-table">
        <thead>
          <tr>
            <th>Step</th>
            <th>Base</th>
            <th>Rig</th>
            <th>Death</th>
            <th>Outcome</th>
          </tr>
        </thead>
        <tbody>
          {entries.map((e) => (
            <tr key={`${e.round}-${e.step}`}>
              <td>
                R{e.round}·S{e.step}
              </td>
              <td>{e.basePct}%</td>
              <td>{e.sabotagePct > 0 ? `+${e.sabotagePct}%` : '—'}</td>
              <td>{e.totalPct}%</td>
              <td class={e.stayerCount === 0 ? 'rh-outcome-bail' : e.busted ? 'rh-outcome-bust' : 'rh-outcome-safe'}>
                {e.stayerCount === 0 ? 'ALL BAILED' : e.busted ? `BUST (${e.roll})` : `SAFE (${e.roll})`}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function activePresentIds(view: RHView): string[] {
  return view.players.filter((id) => !view.gone.includes(id) && view.status[id] === 'active');
}

function Player({ view, send, lobby, me }: PlayerProps<RHView, RHAction>) {
  const you = view.you;
  useSfxCount(view.lockedIds.length);
  useSfxCue(view.phase, (p) => {
    if (p === 'reveal' && view.lastOutcome) {
      if (view.lastOutcome.busted) play('bust');
      else if (view.lastOutcome.stayers.length > 0) play('survive');
      else play('bail');
    } else if (p === 'ledger') {
      play('ledger');
    }
  });

  if (!you) return null;

  if (view.phase === 'decide') {
    const stepLabel = `Step ${view.step} of ${view.maxSteps} · Pot ${view.stepPot}`;
    return (
      <section class="rh-phone">
        <PhoneHeader view={view} />
        <span class="eyebrow">{stepLabel}</span>

        {you.status === 'active' && (
          <>
            <p class="rh-lede">{you.locked ? `Locked in: ${you.choice === 'stay' ? 'STAY' : 'BAIL'}` : 'Talk it out, then stay or bail'}</p>
            {you.clue && (
              <PromptCard key={`${view.round}-${view.step}`} eyebrow="Your secret odds clue" secret>
                <ClueBody clue={you.clue} lobby={lobby} />
              </PromptCard>
            )}
            {(!lobby.screenConnected || you.locked) && (
              <DoneWall lobby={lobby} ids={activePresentIds(view)} done={view.lockedIds} size="30px" />
            )}
            <div class="rh-dock">
              <div class="rh-choice-row">
                <button
                  type="button"
                  class="btn btn-primary"
                  disabled={you.locked}
                  onClick={() => send({ type: 'pick', choice: 'stay' })}
                >
                  Stay
                </button>
                <button
                  type="button"
                  class="btn rh-btn-bail"
                  disabled={you.locked}
                  onClick={() => {
                    play('bail');
                    send({ type: 'pick', choice: 'bail' });
                  }}
                >
                  Bail (+{you.stash})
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
                      send({ type: 'sabotage' });
                    }}
                  >
                    <Flame size={18} strokeWidth={2.4} aria-hidden="true" />
                    +{SABOTAGE_STEP_PCT}% ({SABOTAGE_COST} pt)
                  </button>
                  <button type="button" class="btn btn-ghost" onClick={() => send({ type: 'pass' })}>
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

  if (view.phase === 'reveal' && view.lastOutcome) {
    const out = view.lastOutcome;
    const iStayed = out.stayers.includes(me);
    const iBailed = out.bailedNow.includes(me);
    const title = out.busted ? 'BUSTED!' : out.stayers.length === 0 ? 'Everyone bailed!' : `SAFE! +${out.gainPerSurvivor}`;
    const noteLines = [];
    if (iBailed) noteLines.push({ pts: out.bankedThisStep[me] ?? 0, why: 'banked safely' });
    else if (iStayed && !out.busted) {
      noteLines.push({ pts: out.gainPerSurvivor, why: 'added to round stash' });
      if (out.bankedThisStep[me] !== undefined) noteLines.push({ pts: out.bankedThisStep[me], why: 'final step banked' });
    }
    return (
      <section class="rh-phone">
        <PhoneHeader view={view} />
        <div class="g-panel rh-status-card">
          <h2 class={`rh-status-title ${out.busted ? 'is-bust' : 'is-safe'}`}>{title}</h2>
          <p class="g-muted">
            {out.busted
              ? `${out.stayers.length} player${out.stayers.length === 1 ? '' : 's'} lost their round stash.`
              : out.stayers.length > 0
                ? `${out.stayers.length} survivor${out.stayers.length === 1 ? '' : 's'} split the pot.`
                : 'Nobody risked the roll.'}
          </p>
          {out.sabotaged && (
            <span class="rh-tamper-badge">
              <Flame size={15} strokeWidth={2.5} aria-hidden="true" />
              Tampering detected!
            </span>
          )}
        </div>
        <div class="rh-dock">
          <PointsNote lines={noteLines} />
        </div>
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
          <button type="button" class={`btn btn-block ${you.ready ? 'btn-ghost' : 'btn-primary'}`} onClick={() => send({ type: 'ready' })} disabled={you.ready}>
            {you.ready ? 'Waiting for room…' : 'Next round'}
          </button>
        </div>
      </section>
    );
  }

  if (view.phase === 'ledger' && view.ledger) {
    return (
      <section class="rh-phone">
        <PhoneHeader view={view} />
        <p class="rh-lede">The True Death Odds</p>
        <LedgerTable entries={view.ledger} />
        <div class="rh-dock">
          <button type="button" class={`btn btn-block ${you.ready ? 'btn-ghost' : 'btn-primary'}`} onClick={() => send({ type: 'ready' })} disabled={you.ready}>
            {you.ready ? 'Waiting for room…' : 'See podium'}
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
    if (p === 'reveal' && view.lastOutcome) {
      if (view.lastOutcome.busted) play('bust');
      else if (view.lastOutcome.stayers.length > 0) play('survive');
      else play('bail');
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
          <span class="rh-screen-pill">
            Step {view.step}/{view.maxSteps}
          </span>
          {view.phase === 'decide' && <span class="rh-screen-pill rh-screen-pot">Pot {view.stepPot}</span>}
        </div>
        <Timer deadline={view.deadline} total={view.phaseTotalMs} urgentAt={5} quiet={view.phase !== 'decide'} />
      </div>

      <div class="rh-screen-stage">
        {view.phase === 'decide' && (
          <>
            <p class="g-call">Stay or Bail?</p>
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
                      <Avatar name={p?.name ?? '?'} color={p?.color ?? '#888'} size={u(6)} label />
                      <span class="rh-seat-tag">{seatTag(id)}</span>
                    </div>
                  );
                })}
            </div>
          </>
        )}

        {view.phase === 'reveal' && view.lastOutcome && (
          <>
            <p class="g-call" style={{ color: view.lastOutcome.busted ? 'var(--accent)' : 'var(--ok)' }}>
              {view.lastOutcome.busted
                ? 'BUSTED!'
                : view.lastOutcome.stayers.length === 0
                  ? 'ALL BAILED!'
                  : `SAFE! +${view.lastOutcome.gainPerSurvivor}`}
            </p>
            {view.lastOutcome.sabotaged && (
              <span class="rh-tamper-badge">
                <Flame size={u(2.6)} strokeWidth={2.5} aria-hidden="true" />
                Tampering detected!
              </span>
            )}
            <div class="rh-screen-roster">
              {view.lastOutcome.bailedNow.map((id) => (
                <PlayerChip
                  key={id}
                  lobby={lobby}
                  id={id}
                  trailing={`+${view.lastOutcome!.bankedThisStep[id] ?? 0} banked`}
                  size={u(5)}
                />
              ))}
            </div>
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

        {view.phase === 'ledger' && view.ledger && (
          <>
            <p class="g-title">The True Death Odds</p>
            <div class="rh-screen-ledger">
              {view.ledger.map((e) => (
                <div
                  key={`${e.round}-${e.step}`}
                  class={`rh-ledger-card ${e.stayerCount === 0 ? '' : e.busted ? 'is-bust' : 'is-safe'}`}
                >
                  <span>
                    R{e.round}·S{e.step}
                  </span>
                  <span>
                    {e.basePct}%{e.sabotagePct > 0 ? ` + ${e.sabotagePct}%` : ''} = {e.totalPct}%
                  </span>
                  <span class={e.stayerCount === 0 ? 'rh-outcome-bail' : e.busted ? 'rh-outcome-bust' : 'rh-outcome-safe'}>
                    {e.stayerCount === 0 ? 'ALL BAILED' : e.busted ? `BUST (${e.roll})` : `SAFE (${e.roll})`}
                  </span>
                </div>
              ))}
            </div>
          </>
        )}
      </div>
    </section>
  );
}

function Rules() {
  return (
    <RulesSheet
      story="Everyone shares the same room, nobody knows the true danger, and everyone has a different piece of the puzzle. Talk it out, bluff your friends, and slip out before the trap snaps shut."
      how={[
        `Each game runs ${DEFAULT_ROUNDS} rounds of up to ${DEFAULT_MAX_STEPS} steps (${DEFAULT_STEP_SECONDS}s per step by default).`,
        'On every step, a random death chance is rolled—starting around a 10% median on Step 1 and climbing ~10% each step, though any step can spike up to 90%.',
        'Every active player gets one private clue on their phone: a 45%-wide band, a floor/ceiling, higher/lower than last step, or higher/lower than another player’s banked score. Share clues aloud—or lie.',
        'Lock in STAY to split the Step Pot with fellow survivors, or BAIL to bank your current round stash safely.',
        `Once you bail, you can spend ${SABOTAGE_COST} banked point once per round to secretly raise the current step’s death chance by +${SABOTAGE_STEP_PCT}% (capped at ${MAX_DEATH_PCT}% total, without alerting stayers).`,
      ]}
      scoring={[
        'Surviving a step splits the Step Pot into your unbanked round stash; busting wipes only your unbanked stash for that round.',
        'At the very end, the full Death Ledger reveals what every step’s real death percentage was before the podium rises.',
      ]}
    />
  );
}

export default { Player, Screen, Rules } satisfies ClientGameModule;
