// Forgery UI. Phone: the role card, your secret card, your one stroke, the vote, the reveal.
// Screen: "check your phone", then the canvas in its gilt frame beside the current drawer, the vote
// wall and one big reveal page. With no screen the phone also shows the shared parts itself.
import type { ComponentChildren } from 'preact';
import { useState } from 'preact/hooks';
import { Ban, Clock, Equal, Eye, EyeOff, Gavel, Pencil, Repeat2, Smartphone, Trophy, X } from 'lucide-preact';
import { Avatar, DoneWall, DrawingCanvas, PlayerChip, PointsNote, PromptCard, RevealStage, RoleCard, RoundDots, RulesSheet, StrokeView, Timer, Vote, playerOf, sfx, u, useAssets, useDraft, useEphemeral, useSfxCount, useSfxCue } from '../../client/kit';
import type { Drawing, Stroke } from '../../client/kit';
import type { ClientGameModule, PlayerProps, ScreenProps } from '../../client/gameModule';
import type { Lobby } from '../../shared/types';
// Type-only import from logic.ts: a value import would pull zod and the game logic into this chunk.
import type { ForgeryAction, ForgeryView } from './logic';
import { GUESS_WORDS, normalizeGuess, suggestWords } from './words';
import { ASPECT, GUESS_MS, LAPS, POINTS, REVEAL_MS, REVEAL_STEP_MS, ROLE_MS, STROKE_W, VOTE_MS } from './rules';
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
        onStroke={(stroke) => send({ type: 'stroke', stroke })}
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
  const lap = view.turns.length ? Math.min(LAPS, Math.floor(view.turn / (view.turns.length / LAPS)) + 1) : 1;
  const dot = tv ? u(1.5) : undefined;
  return (
    <div class={`g-spread fg-bar${tv ? ' is-tv' : ''}`}>
      <span class="fg-dots">
        <RoundDots round={view.round} rounds={view.rounds} size={dot} />
        {tv && view.phase === 'draw' && (
          <>
            <Repeat2 class="fg-lap-icon" aria-hidden="true" strokeWidth={2.5} />
            <RoundDots round={lap} rounds={LAPS} size={dot} noun="Lap" />
          </>
        )}
      </span>
      {tv && <span class="fg-cat">{view.category}</span>}
      {extra}
      {view.phase !== 'reveal' && view.phase !== 'done' && <Timer deadline={view.deadline} total={phaseTiming(view)} size={tv ? 'l' : undefined} />}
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

/** Vote pips: who voted for whom, popping in. Only while the forger is being caught. */
function VoteTally({ view, lobby, size = '28px' }: { view: V; lobby: Lobby; size?: string }) {
  if (!view.result) return null;
  const { votes, tally } = view.result;
  const targets = Object.keys(tally).sort((a, b) => tally[b] - tally[a]);
  if (!targets.length) return null;
  return (
    <ul class="g-list fg-tally">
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

/** "[Name] was the forger and escaped": the headline of the reveal ("You were ..." on the forger's own phone). */
function headline(view: V, lobby: Lobby, me?: string): string {
  const r = view.reveal;
  if (!r) return '';
  const you = r.forger === me;
  const who = you ? 'You were' : `${nameOf(lobby, r.forger)} was`;
  if (r.outcome === 'void') return `${who} the forger and left`;
  if (r.outcome === 'escaped') return `${who} the forger and escaped`;
  return `${who} the forger and ${you ? 'were' : 'was'} caught`;
}

/** The second line of the reveal: a symbol and a few words. TV and phone share it, so they always agree. */
function Verdict({ view, lobby, me }: { view: V; lobby: Lobby; me?: string }) {
  const r = view.reveal;
  if (!r) return null;
  let icon = <Ban />;
  let text = 'Round skipped';
  if (r.outcome === 'stolen') {
    icon = <Trophy />;
    text = 'Guessed the word and stole the win';
  } else if (r.outcome === 'caught') {
    icon = r.guess ? <X /> : <Clock />;
    text = r.guess ? `Guessed “${r.guess}”, wrong` : 'Ran out of time to guess';
  } else if (r.outcome === 'escaped') {
    const accused = view.result?.accused;
    const how = voteCase(view);
    if (how === 'none') {
      icon = <Ban />;
      text = 'Nobody voted';
    } else if (how === 'tie') {
      icon = <Equal />;
      text = 'The vote tied';
    } else {
      icon = <Gavel />;
      text = accused === me ? 'You took the blame' : `${nameOf(lobby, accused)} took the blame`;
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
 * The reveal: the wax seal stamps the forger, then the word, then how it went. The TV shows it as
 * one big page (`big`); a phone adds your own points. Both read the same copy.
 */
function RevealPanel({ view, lobby, me, big }: { view: V; lobby: Lobby; me?: string; big?: boolean }) {
  const r = view.reveal;
  if (!r) return null;
  const startAt = (view.deadline ?? 0) - REVEAL_MS;
  const items: ComponentChildren[] = [
    <div class="fg-rv" key="forger">
      <div class="fg-seal-wrap">
        <Avatar name={nameOf(lobby, r.forger)} color={colorOf(lobby, r.forger)} size={big ? u(20) : '84px'} />
        <span class="fg-seal" aria-label="Forged">
          FORGED
        </span>
      </div>
      <p class="fg-verdict">{headline(view, lobby, me)}</p>
    </div>,
    <div class="fg-rv" key="word">
      <p class="fg-word">{r.word}</p>
    </div>,
    <div class="fg-rv" key="how">
      <Verdict view={view} lobby={lobby} me={me} />
    </div>,
  ];
  if (!big && view.mine.length) {
    const total = view.mine.reduce((n, l) => n + l.pts, 0);
    items.push(
      <div class="fg-rv" key="mine">
        <PointsNote lines={view.mine} total={view.mine.length > 1 ? total : undefined} />
      </div>,
    );
  }
  // The seal stamps on the forger; the last step stings with how the round went.
  const sound = (i: number) => {
    if (i === 0) play('stamp');
    else if (i === 2 && r.outcome !== 'void') play(r.outcome === 'caught' ? 'caught' : 'escaped');
    else sfx.play('reveal');
  };
  return <RevealStage class={`fg-reveal${big ? ' is-tv' : ''}`} items={items} startAt={startAt} interval={REVEAL_STEP_MS} layout="stack" sound={sound} />;
}

// ---------- phone ----------

/**
 * The role card that opens every round. Artist: tag "Secret word", the word big, the category small.
 * Forger: tag "Secret role", "Forger" big, the category small. The tags are the same length and the
 * big text is a word in the same style either way, so a glance across the room cannot tell the roles apart.
 */
function RolePage({ view }: { view: V }) {
  const you = view.you;
  if (!you) return <p class="fg-status">The round is about to start.</p>;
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
    <div class="fg-secret">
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

/** The forger's last chance: type the word, pick it from the matches, and lock it in. One guess. */
function GuessBox({ view, onGuess, onDraft }: { view: V; onGuess(word: string): void; onDraft(word: string): void }) {
  const [text, setText] = useState('');
  const [sent, setSent] = useState(false);
  const typed = normalizeGuess(text);
  const matches = suggestWords(text);
  const valid = GUESS_WORDS.includes(typed);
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
        {sent ? 'Guess sent' : valid ? `Guess “${typed}”` : 'Pick a word from the matches'}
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
        <p class="fg-status is-me">Draw one line</p>
        <SecretCard view={view} />
        <MyStroke view={view} lobby={lobby} me={me} send={send} />
      </>
    ) : (
      <>
        <div class="fg-watch">
          <Drawer view={view} lobby={lobby} size="56px" />
          {next === me && <p class="fg-status is-me">You are up next</p>}
        </div>
        <SecretCard view={view} />
        {shared && <Gallery view={view} lobby={lobby} plate />}
      </>
    );
  } else if (view.phase === 'vote') {
    barExtra = <PeekEye view={view} />;
    body = (
      <>
        <p class="fg-status">Who is the forger?</p>
        {shared && <Gallery view={view} lobby={lobby} plate />}
        {seated ? (
          <div class="fg-vote">
            <Vote
              label="Who is the forger?"
              changeable
              value={view.myVote}
              onVote={(id) => send({ type: 'vote', target: id })}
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
        <p class="fg-status is-me">They found you. Type the word to steal the win.</p>
        <GuessBox view={view} onGuess={(word) => send({ type: 'guess', word })} onDraft={(word) => send({ type: 'draft', word })} />
        {shared && <Gallery view={view} lobby={lobby} plate />}
      </>
    ) : (
      <>
        <p class="fg-status">{nameOf(lobby, view.result?.accused)} is the forger. If they guess the word, they steal the win.</p>
        {shared && <VoteTally view={view} lobby={lobby} />}
        {shared && <Gallery view={view} lobby={lobby} plate />}
      </>
    );
  } else {
    body = <RevealPanel view={view} lobby={lobby} me={me} />;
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
          <p class="fg-call">Check your phone</p>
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
    rail = <Drawer view={view} lobby={lobby} size={u(22)} named />;
  } else if (view.phase === 'vote') {
    rail = (
      <>
        <p class="fg-call">Who is the forger?</p>
        <DoneWall class="g-center" lobby={lobby} ids={ids} done={view.voted} size={wall} />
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
        <p class="g-muted">gets one guess at the word</p>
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

function Rules() {
  return (
    <RulesSheet
      story="You and a few distinguished guests have been invited to the world's greatest art challenge. Together, you will paint the next masterpiece, one that will stun the world and make every one of you rich. But one artist was never invited. They slipped in to take your fortune. Find them, or lose it all."
      how={[
        'Each round opens with a role card on your phone for five seconds. Everyone gets a category, like Kitchen tools. Everyone except the forger also gets a secret word from that category. The forger sees only the category.',
        'Take turns drawing one line on the shared canvas, to show you know the word. Go around the table twice.',
        'Vote on who you think the forger is. The player with the most votes is accused. If votes are tied, nobody is.',
        'If the forger is accused, they get one last chance: type the word. A right guess steals the win.',
      ]}
      scoring={[
        <>The forger gets away (or the vote is tied): forger +{POINTS.escaped}</>,
        <>The forger is caught but guesses the word: forger +{POINTS.stolen}</>,
        <>The forger is caught and guesses wrong: every artist +{POINTS.caught}</>,
        <>Each artist who voted for the forger: +{POINTS.sharpEye}</>,
      ]}
      note="Every round has a new forger. If the forger leaves, the round is skipped. If a drawer leaves, their turn is skipped."
    />
  );
}

export default { Player, Screen, Rules } satisfies ClientGameModule;
