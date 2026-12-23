// Forgery UI. Phone: the role card, your secret card, your one stroke, the vote, the reveal.
// Screen: "check your phone", then the canvas in its gilt frame beside the current drawer, the vote
// wall and one big reveal page. With no screen the phone also shows the shared parts itself.
import type { ComponentChildren } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { Ban, Brush, Check, Clock, Equal, Eye, EyeOff, Gavel, Pencil, Repeat2, Smartphone, Trophy, VenetianMask, X } from 'lucide-preact';
import { Avatar, DoneWall, DrawingCanvas, KeepsakeButton, PlayerChip, PointsNote, PromptCard, RoleCard, RoundDots, RulesSheet, StrokeView, Timer, Vote, playerOf, sfx, u, useAssets, useDraft, useEphemeral, useServerNow, useSfxCount, useSfxCue } from '../../client/kit';
import type { Drawing, Stroke } from '../../client/kit';
import type { ClientGameModule, PlayerProps, ScreenProps } from '../../client/gameModule';
import type { HowSteps } from '../../client/kit';
import { hostPlayer, hostScreen } from '../../client/cast/withHost';
import { moment, useHost } from './cast';
import type { Lobby } from '../../shared/types';
// Type-only import from logic.ts: a value import would pull zod and the game logic into this chunk.
import type { ForgeryAction, ForgeryView } from './logic';
import { GUESS_WORDS, normalizeGuess, suggestWords } from './words';
import { ASPECT, GUESS_MS, POINTS, REVEAL_MS, REVEAL_STEP_MS, ROLE_MS, STROKE_W, VOTE_MS, turnQueue } from './rules';
import { forgeryKeepsake } from './keepsake';
import { play } from './sfx';
import './ui.css';

type V = ForgeryView;
const GREY = '#9aa5b1';

const nameOf = (lobby: Lobby, id: string | null | undefined): string => playerOf(lobby, id)?.name ?? 'Someone';
const colorOf = (lobby: Lobby, id: string): string => playerOf(lobby, id)?.color ?? GREY;
const activeIds = (view: V): string[] => view.players.filter((id) => !view.gone.includes(id));

// ---------- canvas ----------

/** Finished strokes of this round, in turn order (each turn is its own asset). */
function useRoundStrokes(view: V): Stroke[] {
  const ids = view.strokes.map((t) => t.id).filter((id): id is string => !!id);
  const assets = useAssets(ids);
  return ids.flatMap((id) => (assets[id] as Drawing | undefined)?.strokes ?? []);
}

interface LiveInk {
  round: number;
  turn: number;
  by: string;
  pts: number[];
}

/** The stroke being drawn right now by someone else, from the ephemeral ink stream. */
function useLiveStroke(view: V, lobby: Lobby): Stroke | null {
  const [live, setLive] = useState<LiveInk | null>(null);
  useEphemeral((raw) => {
    const m = raw as Partial<LiveInk> & { k?: string };
    if (m?.k !== 'ink' || !Array.isArray(m.pts) || typeof m.round !== 'number' || typeof m.turn !== 'number' || typeof m.by !== 'string') return;
    const { round, turn, by, pts } = m as LiveInk;
    setLive((cur) => (cur && cur.round === round && cur.turn === turn && cur.by === by ? { ...cur, pts: cur.pts.concat(pts) } : { round, turn, by, pts: pts.slice() }));
  });
  if (!live || view.phase !== 'draw' || live.round !== view.round || live.turn !== view.turn || live.pts.length < 2) return null;
  return { c: colorOf(lobby, live.by), w: STROKE_W, p: live.pts };
}

/** The shared canvas in its gilt frame. On a phone the category sits on a brass plate; the TV shows it in the header. */
function Gallery({ view, lobby, plate }: { view: V; lobby: Lobby; plate?: boolean }) {
  const done = useRoundStrokes(view);
  const live = useLiveStroke(view, lobby);
  return (
    <figure class="fg-frame">
      <StrokeView strokes={live ? [...done, live] : done} aspect={ASPECT} paper="var(--stage)" label="Shared canvas" />
      {plate && <figcaption class="fg-plate">{view.category}</figcaption>}
    </figure>
  );
}

/** Your turn: one continuous stroke in your seat color, streamed live to everyone. */
function MyStroke({ view, lobby, me, send }: { view: V; lobby: Lobby; me: string; send(a: ForgeryAction): void }) {
  const done = useRoundStrokes(view);
  return (
    <figure class="fg-frame is-mine">
      <DrawingCanvas
        key={`${view.round}-${view.turn}`}
        singleStroke
        tools={false}
        aspect={ASPECT}
        colors={[colorOf(lobby, me)]}
        widths={[STROKE_W]}
        underlay={done}
        paper="var(--stage)"
        label="Draw one line"
        onStrokeProgress={(pts) => {
          for (let i = 0; i < pts.length; i += 200) send({ type: 'ink', pts: pts.slice(i, i + 200) });
        }}
        onStroke={(stroke) => send({ type: 'stroke', round: view.round, turn: view.turn, stroke })}
      />
      <figcaption class="fg-plate">{view.category}</figcaption>
    </figure>
  );
}

// ---------- shared pieces ----------

/** Sound (room audio device only): a tick per line drawn and per vote, the alarm when caught. */
function useForgeryCues(view: V) {
  useSfxCount(view.turn);
  useSfxCount(view.voted.length);
  useSfxCue(view.phase, (p) => p === 'guess' && play('busted'));
}

function phaseTiming(view: V): number {
  const by = { role: ROLE_MS, draw: view.turnMs, vote: VOTE_MS, guess: GUESS_MS, reveal: REVEAL_MS, done: REVEAL_MS };
  return by[view.phase];
}

/** The header: where we are as dots (round, and on the TV the lap), the category on the TV, the clock. */
function Bar({ view, tv, extra }: { view: V; tv?: boolean; extra?: ComponentChildren }) {
  const lap = view.turns.length ? Math.min(view.laps, Math.floor(view.turn / (view.turns.length / view.laps)) + 1) : 1;
  const dot = tv ? u(1.5) : undefined;
  return (
    <div class={`g-spread fg-bar${tv ? ' is-tv' : ''}`}>
      <span class="fg-dots">
        <RoundDots round={view.round} rounds={view.rounds} size={dot} />
        {tv && view.phase === 'draw' && view.laps > 1 && (
          <>
            <Repeat2 class="fg-lap-icon" aria-hidden="true" strokeWidth={2.5} />
            <RoundDots round={lap} rounds={view.laps} size={dot} noun="Lap" />
          </>
        )}
      </span>
      {tv && <span class="fg-cat">{view.category}</span>}
      {extra}
      {view.phase !== 'reveal' && view.phase !== 'done' && <Timer deadline={view.deadline} total={phaseTiming(view)} size={tv ? 'l' : undefined} />}
    </div>
  );
}

/** The TV draw-order queue: all players when they fit, or a rotating window centered on the current drawer. */
function TurnQueue({ view, lobby }: { view: V; lobby: Lobby }) {
  const slots = turnQueue(view.turns, view.turn, view.strokes, view.laps);
  return (
    <div class="fg-queue-wrap">
      <p class="eyebrow fg-queue-head">Drawing order</p>
      <ol class="fg-queue" aria-label="Drawing order">
        {slots.map((slot) => {
          const p = playerOf(lobby, slot.id);
          const color = p?.color ?? GREY;
          const name = p?.name ?? 'Someone';
          const isNow = slot.state === 'now';
          return (
            <li
              key={slot.id}
              class={`fg-q-item is-${slot.state}${slot.skipped ? ' is-skipped' : ''}`}
              style={{ '--seat': color } as never}
              aria-current={isNow ? 'step' : undefined}
            >
              <span class="fg-q-swatch" aria-hidden="true" />
              <span class="fg-drawer-av">
                <Avatar name={name} color={color} size={u(isNow ? 6 : 4.4)} away={view.gone.includes(slot.id)} />
                {isNow && (
                  <span class="fg-pencil fg-q-pencil" aria-hidden="true">
                    <Pencil strokeWidth={2.5} />
                  </span>
                )}
              </span>
              <span class="fg-q-name">{name}</span>
              {slot.state === 'done' && (
                <span class="fg-q-mark" aria-hidden="true">
                  <Check strokeWidth={3} />
                </span>
              )}
              {isNow && <span class="sr-only">drawing now</span>}
            </li>
          );
        })}
      </ol>
    </div>
  );
}
/** The current drawer: their avatar with a pencil on its shoulder. */
function Drawer({ view, lobby, size, named }: { view: V; lobby: Lobby; size: string; named?: boolean }) {
  if (!view.drawer) return null;
  const name = nameOf(lobby, view.drawer);
  return (
    <div class="fg-drawer" style={{ '--pencil': `calc(${size} * 0.42)` } as never}>
      <span class="fg-drawer-av">
        <Avatar name={name} color={colorOf(lobby, view.drawer)} size={size} />
        <span class="fg-pencil" aria-hidden="true">
          <Pencil strokeWidth={2.5} />
        </span>
      </span>
      {named && <span class="fg-drawer-name">{name}</span>}
      <span class="sr-only">{name} is drawing</span>
    </div>
  );
}

/** How the vote went: nobody voted, a tie, or one player with the most. Read from the logic's own tally. */
type VoteCase = 'none' | 'tie' | 'accused';
function voteCase(view: V): VoteCase {
  const r = view.result;
  if (!r) return 'none';
  if (r.accused) return 'accused';
  return Object.keys(r.tally).length ? 'tie' : 'none';
}

/** Vote pips: who voted for whom, most votes at the top. */
function VoteTally({ view, lobby, size = '28px', dense }: { view: V; lobby: Lobby; size?: string; dense?: boolean }) {
  if (!view.result) return null;
  const { votes, tally } = view.result;
  const targets = Object.keys(tally).sort((a, b) => tally[b] - tally[a] || view.players.indexOf(a) - view.players.indexOf(b));
  if (!targets.length) return null;
  return (
    <ul class={`g-list fg-tally${dense && targets.length > 8 ? ' is-dense' : ''}`}>
      {targets.map((t) => (
        <li key={t} class="g-spread">
          <PlayerChip lobby={lobby} id={t} />
          <span class="fg-pips">
            {Object.keys(votes)
              .filter((v) => votes[v] === t)
              .map((v, i) => (
                <span key={v} class="fg-pip" style={{ animationDelay: `${i * 120}ms` }}>
                  <Avatar name={nameOf(lobby, v)} color={colorOf(lobby, v)} size={size} />
                </span>
              ))}
          </span>
        </li>
      ))}
    </ul>
  );
}

/** "Adam was the forger" ("You were the forger" on the forger's own phone). */
function forgerHeading(view: V, lobby: Lobby, me?: string): string {
  const r = view.reveal;
  if (!r) return '';
  return r.forger === me ? 'You were our sneaky Forger!' : `${nameOf(lobby, r.forger)} was the Forger!`;
}

/** Plain status line underneath the forger's circle: whether they got away or not. */
function outcomeStatus(view: V): { text: string; tone: 'escaped' | 'caught' | 'void' } {
  const r = view.reveal!;
  if (r.outcome === 'void') return { text: 'Stepped away mid-round', tone: 'void' };
  if (r.outcome === 'escaped') return { text: 'Slipped right past us!', tone: 'escaped' };
  if (r.outcome === 'stolen') return { text: 'Caught—and still stole the show!', tone: 'escaped' };
  return { text: 'Caught red-handed!', tone: 'caught' };
}

/** The second line of the reveal: a symbol and a few words. TV and phone share it, so they always agree. */
function Verdict({ view, lobby, me }: { view: V; lobby: Lobby; me?: string }) {
  const r = view.reveal;
  if (!r) return null;
  let icon = <Ban />;
  let text = 'Round gracefully skipped';
  if (r.outcome === 'stolen') {
    icon = <Trophy />;
    text = 'Guessed the secret word and stole the win!';
  } else if (r.outcome === 'caught') {
    icon = r.guess ? <X /> : <Clock />;
    text = r.guess ? `Guessed “${r.guess}”—not quite!` : 'Ran out of time before guessing';
  } else if (r.outcome === 'escaped') {
    const accused = view.result?.accused;
    const how = voteCase(view);
    if (how === 'none') {
      icon = <Ban />;
      text = 'Nobody cast a vote';
    } else if (how === 'tie') {
      icon = <Equal />;
      text = 'A dead tie—nobody was accused';
    } else {
      icon = <Gavel />;
      text = accused === me ? 'You took the blame—how noble!' : `${nameOf(lobby, accused)} took the blame!`;
    }
  }
  return (
    <p class="fg-verdict-line">
      <span class="fg-verdict-icon" aria-hidden="true">
        {icon}
      </span>
      <span>{text}</span>
    </p>
  );
}

/**
 * The reveal: shows who got votes first (most votes at the top), then reveals who the forger was
 * at the top with their large circle and whether they got away underneath, plus the secret word.
 */
function RevealPanel({ view, lobby, me, big, keep }: { view: V; lobby: Lobby; me?: string; big?: boolean; keep?: ComponentChildren }) {
  const r = view.reveal;
  if (!r) return null;
  const hasVotes = !!view.result && Object.keys(view.result.tally).length > 0 && r.outcome !== 'void';
  const offset = hasVotes ? 1 : 0;
  const forgerStep = offset;
  const outcomeStep = offset + 1;
  const wordStep = offset + 2;

  const now = useServerNow(150);
  const startAt = (view.deadline ?? 0) - REVEAL_MS;
  const step =
    view.phase === 'done' || !view.deadline
      ? wordStep
      : Math.min(wordStep, Math.max(0, Math.floor((now - startAt) / REVEAL_STEP_MS)));

  const prev = useRef(-1);
  useEffect(() => {
    prev.current = -1;
  }, [view.round]);
  useEffect(() => {
    if (step <= prev.current) return;
    const fresh = view.phase === 'reveal' && !!view.deadline && now - startAt < step * REVEAL_STEP_MS + 1200;
    prev.current = step;
    if (!fresh) return;
    if (hasVotes && step === 0) sfx.play('reveal');
    else if (step === forgerStep) play('stamp');
    else if (step === outcomeStep && r.outcome !== 'void') play(r.outcome === 'caught' ? 'caught' : 'escaped');
    else if (step === wordStep) sfx.play(!big && view.mine.length ? 'score' : 'reveal');
  }, [step]);

  const showForger = step >= forgerStep;
  const showOutcome = step >= outcomeStep;
  const showWord = step >= wordStep;
  const status = outcomeStatus(view);

  return (
    <div class={`fg-reveal${big ? ' is-tv' : ''}${hasVotes ? ' has-votes' : ''}${showForger ? ' has-hero' : ''}`}>
      {showForger && (
        <div class="fg-rv fg-reveal-hero">
          <p class="fg-verdict-who fg-rise">{forgerHeading(view, lobby, me)}</p>
          <div class="fg-seal-wrap fg-rise">
            <Avatar name={nameOf(lobby, r.forger)} color={colorOf(lobby, r.forger)} size={big ? u(19) : '96px'} />
            <span class="fg-seal">FORGED</span>
          </div>
          {showOutcome && (
            <div class="fg-outcome-box fg-rise">
              <p class={`fg-verdict is-${status.tone}`}>{status.text}</p>
              <Verdict view={view} lobby={lobby} me={me} />
            </div>
          )}
          {showWord && (
            <div class="fg-word-box fg-rise">
              <p class="eyebrow">The secret word was</p>
              <p class="fg-word">{r.word}</p>
            </div>
          )}
          {!big && showWord && view.mine.length > 0 && (
            <div class="fg-rise">
              <PointsNote lines={view.mine} total={view.mine.length > 1 ? view.mine.reduce((n, l) => n + l.pts, 0) : undefined} />
            </div>
          )}
          {keep && showWord && <div class="fg-keep fg-rise">{keep}</div>}
        </div>
      )}
      {hasVotes && (
        <div class="fg-rv fg-reveal-votes fg-rise">
          <p class="eyebrow">Who drew suspicion</p>
          <VoteTally view={view} lobby={lobby} size={big ? u(4) : '28px'} dense={big} />
        </div>
      )}
    </div>
  );
}

// ---------- phone ----------

/**
 * The role card that opens every round. Artist: tag "Secret word", the word big, the category small.
 * Forger: tag "Secret role", "Forger" big, the category small. The tags are the same length and the
 * big text is a word in the same style either way, so a glance across the room cannot tell the roles apart.
 */
function RolePage({ view }: { view: V }) {
  const you = view.you;
  if (!you) return <p class="fg-status">Take a breath—the round is about to begin.</p>;
  return (
    <RoleCard
      key={view.round}
      eyebrow={you.role === 'forger' ? 'Secret role' : 'Secret word'}
      role={you.word ?? 'Forger'}
      detail={view.category}
      deadline={view.deadline}
      total={ROLE_MS}
    />
  );
}

/** What your secret card says: the word, or "Forger" (a word in the same slot, same look). */
const secretOf = (view: V): string => view.you?.word ?? 'Forger';

/** One card: the category small, the word big, an eye to hide it. Both roles share one look. */
function SecretCard({ view }: { view: V }) {
  const [shown, setShown] = useState(true);
  if (!view.you) return null;
  return (
    <div class="g-notice fg-secret">
      <div class="fg-secret-text">
        <span class="eyebrow">{view.category}</span>
        <span class="fg-secret-word" aria-hidden={!shown || undefined}>
          {shown ? secretOf(view) : '••••'}
        </span>
      </div>
      <button type="button" class="fg-eye" aria-pressed={!shown} aria-label={shown ? 'Hide the word' : 'Show the word'} onClick={() => setShown(!shown)}>
        {shown ? <EyeOff /> : <Eye />}
      </button>
    </div>
  );
}

/** Vote page: the secret is one eye in the header. Tap to peek, tap again to put it away. */
function PeekEye({ view }: { view: V }) {
  const [open, setOpen] = useState(false);
  if (!view.you) return null;
  return (
    <span class="fg-peek">
      <button type="button" class="fg-eye" aria-expanded={open} aria-label={open ? 'Hide the word' : 'Peek at the word'} onClick={() => setOpen(!open)}>
        {open ? <EyeOff /> : <Eye />}
      </button>
      {open && (
        <span class="fg-peek-card" role="status">
          <span class="eyebrow">{view.category}</span>
          <span class="fg-secret-word">{secretOf(view)}</span>
        </span>
      )}
    </span>
  );
}

/**
 * The forger's last chance: type the word, pick it from the matches, and lock it in. One guess. With a
 * custom pack there is no list to match against, so any text can be sent.
 */
function GuessBox({ view, onGuess, onDraft }: { view: V; onGuess(word: string): void; onDraft(word: string): void }) {
  const [text, setText] = useState('');
  const [sent, setSent] = useState(false);
  const typed = view.freeGuess ? text.trim() : normalizeGuess(text);
  const matches = view.freeGuess ? [] : suggestWords(text);
  const valid = view.freeGuess ? typed !== '' : GUESS_WORDS.includes(typed);
  // A word typed but not yet sent is submitted when time runs out.
  useDraft(valid ? typed : '', onDraft, { deadline: view.deadline, enabled: !sent });
  const submit = () => {
    if (!valid || sent) return;
    setSent(true);
    onGuess(typed);
  };
  return (
    <form
      class="fg-guess"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <input
        class="input"
        aria-label="The secret word"
        value={text}
        disabled={sent}
        onInput={(e) => setText(e.currentTarget.value)}
        maxLength={40}
        placeholder="Type the word…"
        autoComplete="off"
        autoCapitalize="none"
        autoCorrect="off"
        spellcheck={false}
        enterKeyHint="go"
      />
      {!sent && matches.length > 0 && !(matches.length === 1 && matches[0] === typed) && (
        <ul class="fg-matches" aria-label="Matching words">
          {matches.map((w) => (
            <li key={w}>
              <button type="button" class="btn btn-s" onClick={() => setText(w)}>
                {w}
              </button>
            </li>
          ))}
        </ul>
      )}
      <button class="btn btn-primary btn-block" disabled={!valid || sent}>
        {sent ? 'Guess sent' : valid ? `Guess “${typed}”` : view.freeGuess ? 'Type your guess' : 'Pick a word from the matches'}
      </button>
    </form>
  );
}

function Player({ view, send, me, lobby }: PlayerProps<V, ForgeryAction>) {
  useForgeryCues(view);
  const seated = view.players.includes(me);
  const others = view.players.filter((id) => id !== me && !view.gone.includes(id));
  const isForger = view.you?.role === 'forger';
  // With a TV connected the phone shows only what is yours: the canvas, tally and order live there.
  const shared = !lobby.screenConnected;
  const roundStrokes = useRoundStrokes(view);

  // The role card is the whole page: nothing else competes with it, and nobody draws yet.
  if (view.phase === 'role') {
    return (
      <section class="g-stack fg-player">
        <RolePage view={view} />
      </section>
    );
  }

  let body: ComponentChildren = null;
  let barExtra: ComponentChildren = null;
  if (view.phase === 'draw') {
    const mine = view.drawer === me;
    const next = view.turns[view.turn + 1];
    body = mine ? (
      <>
        <p class="fg-status is-me">Your turn—draw one line</p>
        <SecretCard view={view} />
        <MyStroke view={view} lobby={lobby} me={me} send={send} />
      </>
    ) : (
      <>
        <div class="fg-watch">
          <Drawer view={view} lobby={lobby} size="56px" />
          {next === me && <p class="fg-status is-me">Brush ready—you’re up next!</p>}
        </div>
        <SecretCard view={view} />
        {shared && <Gallery view={view} lobby={lobby} plate />}
      </>
    );
  } else if (view.phase === 'vote') {
    barExtra = <PeekEye view={view} />;
    body = (
      <>
        <p class="fg-status">Who is our Forger?</p>
        {shared && <Gallery view={view} lobby={lobby} plate />}
        {seated ? (
          <div class="fg-vote">
            <Vote
              label="Who is the forger?"
              changeable
              value={view.myVote}
              onVote={(id) => send({ type: 'vote', round: view.round, target: id })}
              options={others.map((id) => ({ id, label: nameOf(lobby, id), color: colorOf(lobby, id) }))}
            />
          </div>
        ) : null}
        {shared && <DoneWall lobby={lobby} ids={activeIds(view)} done={view.voted} size="30px" />}
      </>
    );
  } else if (view.phase === 'guess') {
    body = isForger ? (
      <>
        <p class="fg-status is-me">Aha, they spotted you! Name the word to steal the win.</p>
        <GuessBox view={view} onGuess={(word) => send({ type: 'guess', round: view.round, word })} onDraft={(word) => send({ type: 'draft', round: view.round, word })} />
        {shared && <Gallery view={view} lobby={lobby} plate />}
      </>
    ) : (
      <>
        <p class="fg-status">We caught {nameOf(lobby, view.result?.accused)}! If they guess the secret word, they steal the win.</p>
        {shared && <VoteTally view={view} lobby={lobby} />}
        {shared && <Gallery view={view} lobby={lobby} plate />}
      </>
    );
  } else {
    const r = view.reveal;
    body = (
      <RevealPanel
        view={view}
        lobby={lobby}
        me={me}
        keep={
          r && (
            <KeepsakeButton
              label="Share this drawing"
              make={() => forgeryKeepsake({ strokes: roundStrokes, category: view.category, word: r.word, forger: nameOf(lobby, r.forger), outcome: r.outcome })}
            />
          )
        }
      />
    );
  }

  return (
    <section class="g-stack fg-player">
      <Bar view={view} extra={barExtra} />
      {body}
    </section>
  );
}

// ---------- screen ----------

function Screen({ view, lobby }: ScreenProps<V>) {
  useForgeryCues(view);
  if (view.phase === 'role') {
    return (
      <section class="fg-hush">
        <Bar view={view} tv />
        <div class="fg-hush-main">
          <Smartphone class="fg-hush-glyph" aria-hidden="true" strokeWidth={1.5} />
          <p class="fg-call">Peek at your phone!</p>
        </div>
      </section>
    );
  }
  if (view.phase === 'reveal' || view.phase === 'done') {
    return (
      <section class="fg-screen-reveal">
        <Bar view={view} tv />
        <div class="fg-reveal-main">
          <RevealPanel view={view} lobby={lobby} big />
        </div>
      </section>
    );
  }
  const ids = activeIds(view);
  const wall = ids.length > 12 ? u(6) : ids.length > 6 ? u(8) : u(10);
  let rail: ComponentChildren;
  if (view.phase === 'draw') {
    rail = <TurnQueue view={view} lobby={lobby} />;
  } else if (view.phase === 'vote') {
    rail = (
      <>
        <p class="fg-call">Who is the Forger?</p>
        <DoneWall class="g-center" lobby={lobby} ids={ids} done={view.voted} size={wall} named={ids.length <= 12} />
      </>
    );
  } else {
    rail = (
      <>
        <p class="fg-call">Caught!</p>
        <div class="fg-caught">
          <Avatar name={nameOf(lobby, view.result?.accused)} color={colorOf(lobby, view.result?.accused ?? '')} size={u(10)} />
          <span class="fg-caught-name">{nameOf(lobby, view.result?.accused)}</span>
        </div>
        <p class="g-muted">gets one royal guess at the word</p>
        <VoteTally view={view} lobby={lobby} size={u(4)} />
      </>
    );
  }
  return (
    <section class="fg-screen">
      <Bar view={view} tv />
      <div class="fg-screen-main">
        <Gallery view={view} lobby={lobby} />
      </div>
      <aside class="fg-rail g-panel">{rail}</aside>
    </section>
  );
}

const steps: HowSteps = [
  { icon: Eye, text: 'Check your word. One player gets none.' },
  { icon: Brush, text: 'Take turns adding one line to the drawing.' },
  { icon: VenetianMask, text: 'Vote for who doesn’t know the word.' },
];

/** What to do right now, per phase (ClientGameModule.now): the same words for everyone. */
const NOW: Record<V['phase'], string | null> = {
  role: 'Check your secret card, and keep it to yourself.',
  draw: 'Take turns adding one line each to the shared drawing.',
  vote: 'Vote for who you think is the Forger.',
  guess: 'The Forger was caught and gets one guess at the secret word.',
  reveal: 'See who the Forger was, and the secret word.',
  done: null,
};
const now = (view: V) => NOW[view.phase];

function Rules() {
  return (
    <RulesSheet
      story="My honoured guests, welcome to the palace gallery! King Mustard has commissioned a grand royal portrait, and you've all been invited to paint it together. Only one tiny catch: a sneaky Forger slipped past the guards and doesn't know the secret word. Keep an eye out, and try not to look too guilty yourself."
      how={[
        'Everyone sees the category, say, Everyday things. Every true artist also sees the secret word, but the Forger does not.',
        'Take turns adding one brushstroke at a time to the shared canvas, usually two laps, and show you know the word without giving it away.',
        'Time to point a polite finger! Vote for who you suspect is the Forger.',
        'If the Forger is caught, they get one last guess at the secret word.',
      ]}
      scoring={[
        <>The Forger slips away (or the vote ties): Forger +{POINTS.escaped}</>,
        <>The Forger is caught, yet guesses the word: Forger +{POINTS.stolen}</>,
        <>The Forger is caught and misses the word: every artist +{POINTS.caught}</>,
        <>Every artist who voted for the true Forger: +{POINTS.sharpEye}</>,
      ]}
      note="Each round picks a new Forger. If the Forger steps out, we skip straight ahead; if an artist steps out, we gently skip their turn."
    />
  );
}

export default { Player: hostPlayer(Player, useHost), Screen: hostScreen(Screen, useHost), Rules, steps, now, welcome: moment } satisfies ClientGameModule;
