// Cave Rave UI. Phones run the song and judge locally (highway.tsx); the server only sees one
// score per duel. The screen shows the bracket, a live score race and the sabotage feed.
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { Check, CloudFog, Crown, FlipHorizontal2, Gauge, Music, Vibrate, Volume2, VolumeX } from 'lucide-preact';
import type { LucideIcon } from 'lucide-preact';
import { Avatar, DoneWall, LookUp, PlayerChip, PointsNote, RoundDots, RulesSheet, Timer, playerOf, u, useEphemeral, useServerNow, useSfxCount, useSfxCue, useSfxHold } from '../../client/kit';
import type { ClientGameModule, PlayerProps, ScreenProps } from '../../client/gameModule';
import type { PointsLine } from '../../client/kit/PointsNote';
import type { Lobby } from '../../shared/types';
import { audioState, click, ctxToPerf, loadOffset, medianOffset, perfToCtx, saveOffset, unlockAudio } from './audio';
import { makeChart } from './chart';
import { Highway, runFor } from './highway';
import { CHAMPION_BONUS, EFFECTS, EFFECT_MS, POINTS_PER_ROUND, READY_FIRST_MS, READY_MS, SAB_COOLDOWN_MS, type CRView, type DuelView, type Effect, type LivePayload, type SabEvent } from './rules';
// Type-only import from logic.ts keeps zod out of this chunk.
import type { CRAction } from './logic';
import { play } from './sfx';
import './ui.css';

const fmt = (n: number) => n.toLocaleString('en-US');
const nameOf = (lobby: Lobby, id: string | null | undefined) => playerOf(lobby, id)?.name ?? 'Someone';

const EFFECT_INFO: Record<Effect, { name: string; hint: string; verb: string; Icon: LucideIcon }> = {
  fog: { name: 'Fog', hint: `Hides the notes for ${EFFECT_MS.fog / 1000} s`, verb: 'fogged', Icon: CloudFog },
  mirror: { name: 'Mirror', hint: `Flips left and right for ${EFFECT_MS.mirror / 1000} s`, verb: 'mirrored', Icon: FlipHorizontal2 },
  wobble: { name: 'Wobble', hint: `Gives their floor a wobble for ${EFFECT_MS.wobble / 1000} s`, verb: 'wobbled', Icon: Vibrate },
};

function useChart(view: CRView) {
  return useMemo(() => makeChart(view.chart.seed, view.chart.level), [view.chart.seed, view.chart.level]);
}

/** Live scores from the ephemeral ticker, reset each round. */
function useLiveScores(round: number): Record<string, number> {
  const [live, setLive] = useState<Record<string, number>>({});
  useEffect(() => setLive({}), [round]);
  useEphemeral((p) => {
    const m = p as Partial<LivePayload> | null;
    if (m && m.cr === 'live' && typeof m.id === 'string' && typeof m.score === 'number') {
      const { id, score } = m;
      setLive((cur) => (cur[id] === score ? cur : { ...cur, [id]: score }));
    }
  });
  return live;
}

// ---------- shared pieces ----------

/**
 * Sound on the room's audio device. During the song every effect is held, so nothing ever
 * plays over a phone's beat; only the TV's sabotage cue (Screen) cuts through.
 */
function useCaveCues(view: CRView) {
  useSfxHold(view.phase === 'play');
  useSfxCount(view.ready.length);
  useSfxCue(view.phase, (p) => p === 'reveal' && play('advance'));
}

/** The cave's ceiling: an irregular stalactite edge with an ultraviolet glow. */
function Stalactites() {
  const teeth = [3, 7, 4, 9, 5, 2, 8, 4, 6, 3, 10, 5, 3, 7, 2, 6, 9, 4, 5, 3];
  const w = 100 / teeth.length;
  const d = teeth.map((h, i) => `L${(i * w + w / 2).toFixed(2)} ${h} L${((i + 1) * w).toFixed(2)} 0`).join(' ');
  return (
    <svg class="cr-stalactites" viewBox="0 0 100 10" preserveAspectRatio="none" aria-hidden="true">
      <path d={`M0 0 ${d} Z`} />
    </svg>
  );
}

/** My own point sources so far, from the public bracket history: one line per round cleared, plus the crown. */
function myPoints(view: CRView, lobby: Lobby, me: string): PointsLine[] {
  const lines: PointsLine[] = [];
  for (const r of view.history) {
    const d = r.duels.find((x) => x.winner === me);
    if (!d) continue;
    const when = r.round === view.rounds ? 'the final' : `round ${r.round}`;
    const rival = d.a === me ? d.b : d.a;
    lines.push({ pts: POINTS_PER_ROUND, why: rival ? `beat ${nameOf(lobby, rival)} in ${when}` : `bye in ${when}` });
  }
  // The final's reveal is when the crown is won; the shell's podium follows it.
  if (view.phase === 'reveal' && view.round === view.rounds && view.duels.some((d) => d.winner === me)) lines.push({ pts: CHAMPION_BONUS, why: 'cave champion' });
  return lines;
}

function DuelCard({ duel, lobby, me, live, view, size }: { duel: DuelView; lobby: Lobby; me?: string; live?: Record<string, number>; view: CRView; size: string }) {
  const side = (id: string) => {
    const done = duel.done.includes(id);
    const sc = duel.scores?.[id]?.score ?? live?.[id];
    const won = duel.winner === id;
    const lost = !!duel.winner && !won;
    const pct = view.chart.max ? Math.min(100, ((sc ?? 0) / view.chart.max) * 100) : 0;
    return (
      <div class={`cr-side${won ? ' is-won' : ''}${lost ? ' is-lost' : ''}`}>
        {won && <Crown class="cr-crown" aria-label="Winner" strokeWidth={2.5} />}
        <PlayerChip lobby={lobby} id={id} you={id === me} size={size} trailing={sc != null ? fmt(sc) : done ? <Check class="cr-in" aria-label="Score in" strokeWidth={3.5} /> : null} />
        {view.phase === 'play' && <span class="cr-bar" style={{ width: `${pct}%` }} />}
      </div>
    );
  };
  if (!duel.b)
    return (
      <div class={`cr-duel is-bye${duel.winner ? ' is-decided' : ''}`}>
        {side(duel.a)}
        <Check class="cr-bye" aria-label="Bye: moves on" strokeWidth={3.5} />
      </div>
    );
  return (
    <div class={`cr-duel${duel.winner ? ' is-decided' : ''}`}>
      {side(duel.a)}
      <span class="cr-vs" aria-hidden="true">
        vs
      </span>
      {side(duel.b)}
    </div>
  );
}

/** Avatar size per duel row on the TV: fewer duels, bigger rows. */
function rowSize(n: number): { size: string; cols: number } {
  if (n <= 2) return { size: u(11), cols: 1 };
  if (n <= 4) return { size: u(8.5), cols: 1 };
  if (n <= 6) return { size: u(7), cols: 1 };
  if (n <= 10) return { size: u(5.5), cols: 2 };
  return { size: u(4.5), cols: 3 };
}

function Duels({ view, lobby, me, live, big }: { view: CRView; lobby: Lobby; me?: string; live?: Record<string, number>; big?: boolean }) {
  const { size, cols } = big ? rowSize(view.duels.length) : { size: '32px', cols: 1 };
  return (
    <div class="cr-duels" style={big ? { '--cr-cols': cols } : undefined}>
      {view.duels.map((d) => (
        <DuelCard key={d.id} duel={d} lobby={lobby} me={me} live={live} view={view} size={size} />
      ))}
    </div>
  );
}

/** Who sabotaged whom, as symbols: saboteur, the trick, the target. */
function SabFeed({ feed, lobby, now, size }: { feed: SabEvent[]; lobby: Lobby; now: number; size: string }) {
  if (!feed.length) return null;
  return (
    <ul class="g-list cr-feed" aria-label="Sabotage">
      {feed
        .slice()
        .reverse()
        .map((e) => {
          const { Icon, verb } = EFFECT_INFO[e.effect];
          const who = playerOf(lobby, e.by);
          const to = playerOf(lobby, e.target);
          return (
            <li key={`${e.by}${e.at}`} class={now < e.until ? 'is-on' : ''} aria-label={`${nameOf(lobby, e.by)} ${verb} ${nameOf(lobby, e.target)}`}>
              <Avatar name={who?.name ?? '?'} color={who?.color ?? '#9aa5b1'} size={size} />
              <Icon class="cr-fx-icon" aria-hidden="true" strokeWidth={2.5} />
              <Avatar name={to?.name ?? '?'} color={to?.color ?? '#9aa5b1'} size={size} />
            </li>
          );
        })}
    </ul>
  );
}

// ---------- phone ----------

function Calibrate({ onDone, onCancel }: { onDone(ms: number): void; onCancel(): void }) {
  const CLICKS = 8;
  const GAP = 0.6;
  const [stage, setStage] = useState<'idle' | 'run' | 'fail'>('idle');
  const [taps, setTaps] = useState(0);
  const clicks = useRef<number[]>([]);
  const tapTimes = useRef<number[]>([]);
  const timer = useRef<ReturnType<typeof setTimeout>>();
  useEffect(() => () => clearTimeout(timer.current), []);

  const start = () => {
    unlockAudio();
    tapTimes.current = [];
    setTaps(0);
    const t0 = perfToCtx(performance.now()) + 1.2;
    clicks.current = [];
    for (let i = 0; i < CLICKS; i++) {
      click(t0 + i * GAP);
      clicks.current.push(ctxToPerf(t0 + i * GAP));
    }
    setStage('run');
    timer.current = setTimeout(
      () => {
        const off = medianOffset(clicks.current, tapTimes.current);
        if (off === null) setStage('fail');
        else onDone(off);
      },
      1200 + CLICKS * GAP * 1000 + 400,
    );
  };

  return (
    <section class="g-stack cr-cal">
      <span class="eyebrow">Tune your rhythm</span>
      <h2 class="g-title">Tap along to {CLICKS} beats</h2>
      <p class="g-muted">Turn your volume up and tap the pad on each click. This measures your phone’s audio delay so every note counts right on the beat.</p>
      {stage === 'run' ? (
        <button
          type="button"
          class="g-hit cr-cal-pad"
          onPointerDown={(e) => {
            e.preventDefault();
            const now = performance.now();
            tapTimes.current.push(e.timeStamp > 0 && Math.abs(now - e.timeStamp) < 1000 ? e.timeStamp : now);
            setTaps((n) => n + 1);
          }}
        >
          <span class="cr-cal-dots" aria-label={`${taps} taps`}>
            {Array.from({ length: CLICKS }, (_, i) => (
              <i key={i} class={i < taps ? 'is-on' : ''} />
            ))}
          </span>
          Tap
        </button>
      ) : (
        <>
          {stage === 'fail' && <p class="cr-warn">Missed a few beats there—turn up your sound and give it another try!</p>}
          <button type="button" class="btn btn-primary btn-block" onClick={start}>
            {stage === 'fail' ? 'Try again' : 'Start'}
          </button>
          <button type="button" class="btn btn-ghost btn-block" onClick={onCancel}>
            Skip for now
          </button>
        </>
      )}
    </section>
  );
}

/** Setup is two icon buttons: sound and timing. A check on each once it is done. */
function SoundAndTiming({ offset, onCalibrate }: { offset: number | null; onCalibrate(): void }) {
  const [sound, setSound] = useState(audioState());
  const soundOn = sound === 'running';
  // Any tap on the page (Ready included) may unlock the sound, so look again after one.
  useEffect(() => {
    if (soundOn) return;
    let t: ReturnType<typeof setTimeout>;
    const again = () => {
      clearTimeout(t);
      t = setTimeout(() => setSound(audioState()), 100);
    };
    document.addEventListener('pointerup', again, true);
    return () => {
      document.removeEventListener('pointerup', again, true);
      clearTimeout(t);
    };
  }, [soundOn]);
  const tuned = offset !== null;
  return (
    <div class="cr-setup">
      <button
        type="button"
        class={`cr-setup-btn${soundOn ? ' is-done' : ''}`}
        aria-label={soundOn ? 'Sound is on' : 'Sound is off. Turn on sound'}
        onClick={() => {
          unlockAudio();
          setTimeout(() => setSound(audioState()), 100);
        }}
      >
        {soundOn ? <Volume2 aria-hidden="true" strokeWidth={2.2} /> : <VolumeX aria-hidden="true" strokeWidth={2.2} />}
        {soundOn && <Check class="cr-setup-check" aria-hidden="true" strokeWidth={4} />}
      </button>
      <button
        type="button"
        class={`cr-setup-btn${tuned ? ' is-done' : ''}`}
        aria-label={tuned ? `Timing tuned: ${offset >= 0 ? '+' : ''}${Math.round(offset)} ms. Retune` : 'Timing not tuned yet. Tune (10 s)'}
        onClick={onCalibrate}
      >
        <Gauge aria-hidden="true" strokeWidth={2.2} />
        {tuned && <Check class="cr-setup-check" aria-hidden="true" strokeWidth={4} />}
      </button>
    </div>
  );
}

function Meddle({ view, send, lobby }: { view: CRView; send(a: CRAction): void; lobby: Lobby }) {
  const now = useServerNow(200);
  const [effect, setEffect] = useState<Effect>('fog');
  const you = view.you!;
  const running = view.startAt !== null && view.endAt !== null && now >= view.startAt && now < view.endAt;
  const wait = Math.max(0, you.sabReadyAt - now);
  const ready = running && wait === 0;
  const charge = running ? 100 - (wait / SAB_COOLDOWN_MS) * 100 : 0;
  return (
    <section class="g-stack cr-meddle">
      <p class="g-title cr-meddle-line">{running ? 'Pick a trick, then tap a dancer' : 'Tricks unlock once the music starts'}</p>
      <div class="cr-tricks" role="radiogroup" aria-label="Trick">
        {EFFECTS.map((e) => {
          const { Icon, name, hint } = EFFECT_INFO[e];
          return (
            <button key={e} type="button" role="radio" aria-checked={effect === e} aria-label={`${name}: ${hint}`} class={`cr-trick${effect === e ? ' is-on' : ''}${ready ? ' is-ready' : ''}`} onClick={() => setEffect(e)}>
              <span class="cr-trick-fill" style={{ height: `${charge}%` }} aria-hidden="true" />
              <Icon aria-hidden="true" strokeWidth={2} />
            </button>
          );
        })}
      </div>
      <div class="cr-targets">
        {you.targets.map((id) => {
          const p = playerOf(lobby, id);
          return (
            <button key={id} type="button" class="cr-target" disabled={!ready} onClick={() => send({ type: 'sabotage', target: id, effect })}>
              <Avatar name={p?.name ?? '?'} color={p?.color ?? '#9aa5b1'} size="40px" />
              <span>{p?.name ?? 'Someone'}</span>
            </button>
          );
        })}
      </div>
      {!lobby.screenConnected && <SabFeed feed={view.feed} lobby={lobby} now={now} size="28px" />}
    </section>
  );
}

function PlayRun({ view, send, lobby, offset }: { view: CRView; send(a: CRAction): void; lobby: Lobby; offset: number }) {
  const you = view.you!;
  const chart = useChart(view);
  const practice = you.role !== 'duel';
  const run = runFor(`${you.duel ?? 'x'}:${view.chart.seed}`, chart);
  const submit = () => {
    if (practice || !you.duel) return;
    run.sent = true;
    send({ type: 'score', duel: you.duel, score: run.score, hits: run.hits, misses: Math.max(0, chart.notes.length - run.hits) });
  };
  // If the phone slept through the end (no frames), the server's "song over" sends it.
  useEffect(() => {
    if (view.chartOver && !you.submitted && !practice) submit();
  }, [view.chartOver, you.submitted]);
  return (
    <section class="cr-play g-fill">
      <div class="cr-play-head">
        {practice ? (
          <span class="cr-opp" role="img" aria-label="Practice run. It doesn't count">
            <Music size={28} aria-hidden="true" />
          </span>
        ) : (
          <span class="cr-opp" role="img" aria-label={`Against ${nameOf(lobby, you.opponent)}`}>
            <Avatar name={nameOf(lobby, you.opponent)} color={playerOf(lobby, you.opponent)?.color ?? '#9aa5b1'} size="36px" />
          </span>
        )}
      </div>
      <Highway
        chart={chart}
        run={run}
        startAt={view.startAt!}
        offsetMs={offset}
        effects={you.effects}
        onFinish={() => submit()}
        onLive={practice || !you.duel ? undefined : (score) => send({ type: 'live', duel: you.duel!, score })}
      />
    </section>
  );
}

function Player({ view, send, lobby, me }: PlayerProps<CRView, CRAction>) {
  useCaveCues(view);
  const [offset, setOffset] = useState<number | null>(() => loadOffset());
  const [calibrating, setCalibrating] = useState(false);
  // The song starting cancels a calibration in progress.
  useEffect(() => {
    if (view.phase === 'play') setCalibrating(false);
  }, [view.phase]);
  const you = view.you;
  if (!you)
    return (
      <LookUp lobby={lobby} words={lobby.screenConnected ? 'Watch the screen' : 'You play next'} />
    );

  if (calibrating && view.phase !== 'play')
    return (
      <Calibrate
        onDone={(ms) => {
          saveOffset(ms);
          setOffset(ms);
          setCalibrating(false);
        }}
        onCancel={() => setCalibrating(false)}
      />
    );

  const myDuel = view.duels.find((d) => d.id === you.duel);

  if (view.phase === 'play') {
    if ((you.role === 'duel' && !you.submitted) || you.role === 'bye') return <PlayRun view={view} send={send} lobby={lobby} offset={offset ?? 0} />;
    if (you.role === 'out') return <Meddle view={view} send={send} lobby={lobby} />;
    return (
      <section class="g-stack">
        <p class="g-title">Score tucked in! Waiting for the other dancers.</p>
        <Timer deadline={view.deadline} />
        {!lobby.screenConnected && <Duels view={view} lobby={lobby} me={me} />}
      </section>
    );
  }

  if (view.phase === 'ready') {
    const isDuel = you.role === 'duel';
    return (
      <section class="g-stack cr-ready">
        <div class="g-spread">
          <RoundDots round={view.round} rounds={view.rounds} />
          <Timer deadline={view.deadline} total={view.round === 1 ? READY_FIRST_MS : READY_MS} />
        </div>
        {isDuel ? (
          <div class="cr-face">
            <PlayerChip lobby={lobby} id={me} you size="44px" />
            <span class="cr-vs">vs</span>
            <PlayerChip lobby={lobby} id={you.opponent} size="44px" />
          </div>
        ) : (
          <p class="g-title">{you.role === 'bye' ? 'A lucky bye! You advance—warm up with a practice dance.' : 'You’re in the royal box! Once the music starts, send playful tricks to the dancers.'}</p>
        )}
        <SoundAndTiming offset={offset} onCalibrate={() => setCalibrating(true)} />
        {!lobby.screenConnected && <Duels view={view} lobby={lobby} me={me} />}
        {isDuel && (
          <div class="dock cr-dock">
            <button
              type="button"
              class="btn btn-primary btn-block"
              disabled={you.ready}
              onClick={() => {
                unlockAudio(); // the tap that readies you also unlocks the sound
                send({ type: 'ready' });
              }}
            >
              {you.ready ? 'Ready! Waiting for the dance floor' : "I'm ready"}
            </button>
          </div>
        )}
      </section>
    );
  }

  if (view.phase === 'reveal') {
    const mine = myDuel?.scores;
    const won = myDuel?.winner === me;
    const final = view.round === view.rounds;
    const points = myPoints(view, lobby, me);
    return (
      <section class="g-stack cr-reveal">
        {myDuel?.b ? (
          <>
            <p class={`g-call cr-call ${won ? 'is-won' : 'is-lost'}`}>{won ? (final ? "You're the champion!" : 'Onward you dance!') : 'Off the floor—time for tricks!'}</p>
            {mine && (
              <p class="cr-versus">
                {fmt(mine[me]?.score ?? 0)} <span class="g-muted">vs</span> {fmt(mine[you.opponent ?? '']?.score ?? 0)}
              </p>
            )}
          </>
        ) : myDuel ? (
          <p class="g-title">A graceful bye—you move on!</p>
        ) : (
          <p class="g-title">Round results</p>
        )}
        <Timer deadline={view.deadline} quiet />
        {!lobby.screenConnected && <Duels view={view} lobby={lobby} me={me} />}
        <PointsNote lines={points} total={points.length > 1 ? points.reduce((n, l) => n + l.pts, 0) : undefined} />
      </section>
    );
  }

  // 'done' only exists for result(): the shell moves straight on to its podium, so nothing is drawn.
  return null;
}

// ---------- screen ----------

function SongProgress({ view, now }: { view: CRView; now: number }) {
  if (view.phase !== 'play' || view.startAt === null || view.endAt === null) return <div class="cr-progress is-idle" aria-hidden="true" />;
  const pct = Math.max(0, Math.min(100, ((now - view.startAt) / (view.endAt - view.startAt)) * 100));
  return (
    <div class="cr-progress" aria-hidden="true">
      <span style={{ width: `${pct}%` }} />
    </div>
  );
}

function Screen({ view, lobby }: ScreenProps<CRView>) {
  useCaveCues(view);
  const last = view.feed[view.feed.length - 1];
  useSfxCue(last ? `${last.by}${last.at}` : null, () => play('sabotage', { through: true }));
  const now = useServerNow(100);
  const live = useLiveScores(view.round);
  const counting = view.phase === 'play' && view.startAt !== null && now < view.startAt;
  let call: string;
  if (view.phase === 'ready') call = view.round === view.rounds ? 'The grand finale!' : 'Places, everyone';
  else if (view.phase === 'play') call = counting ? '' : view.chartOver ? 'Tallying the steps…' : 'Dance!';
  else if (view.round === view.rounds) call = `${nameOf(lobby, view.duels[0]?.winner)} rules the dance floor!`;
  else call = 'Round results';
  const duelists = view.duels.flatMap((d) => (d.b ? [d.a, d.b] : [d.a]));

  return (
    <section class={`cr-screen phase-${view.phase}`}>
      <Stalactites />
      <header class="cr-screen-head">
        <RoundDots round={view.round} rounds={view.rounds} size={u(2.4)} />
        <p key={call} class="g-call cr-screen-call">
          {call}
        </p>
        <Timer deadline={view.deadline} size="l" quiet={view.phase !== 'ready'} />
      </header>
      <SongProgress view={view} now={now} />
      <div class={`cr-screen-body${view.feed.length ? ' has-feed' : ''}`}>
        <div class="cr-screen-main">
          {counting ? (
            <p key={Math.ceil((view.startAt! - now) / 1000)} class="g-call cr-count" role="timer" aria-live="off">
              {Math.max(1, Math.ceil((view.startAt! - now) / 1000))}
            </p>
          ) : (
            <Duels view={view} lobby={lobby} live={live} big />
          )}
          {view.phase === 'ready' && <DoneWall lobby={lobby} ids={duelists} done={view.ready} size={u(7)} />}
        </div>
        {view.feed.length > 0 && (
          <aside class="cr-meddlers">
            <SabFeed feed={view.feed} lobby={lobby} now={now} size={u(6)} />
          </aside>
        )}
      </div>
    </section>
  );
}

function Rules() {
  return (
    <RulesSheet
      story="Tucked beneath the palace hills is a glowing crystal cave, and tonight the Prince moved the dance floor underground. Face off in friendly rhythm duels, note by note—and if you get knocked out, head up to the balcony and send harmless tricks to keep the dancers on their toes!"
      how={[
        "Before your first duel, tune your timing by tapping along to 8 clicks so your phone's sound matches your taps.",
        'Each round pairs guests in head-to-head rhythm duels, all dancing to the exact same song at the exact same moment.',
        'Notes fall down three lanes. Tap left, middle, or right as each note reaches the line. Perfect scores 100; Good scores 50.',
        'Higher score takes the duel (better accuracy breaks ties). With an odd number of guests, one lucky dancer gets a bye straight through.',
        <>Moved to the balcony? The party isn’t over! Every {SAB_COOLDOWN_MS / 1000} seconds, send a playful fog, mirror, or wobble trick to a dancer still on the floor.</>,
      ]}
      scoring={['Every round you clear (by duel or bye): +2', 'Last dancer standing: +3 champion bonus']}
    />
  );
}

export default { Player, Screen, Rules } satisfies ClientGameModule;
