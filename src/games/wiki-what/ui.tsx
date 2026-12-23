// Wiki-what UI. Motif: the footnote. Answers carry superscript markers, the real answer is cited in
// mono under a hairline, and at the reveal every fib gets a tilted "HEARSAY" stamp, with its
// author(s) named and its victims shown as punches.
import { useState } from 'preact/hooks';
import { Check, Clock, Library, Pencil, Search, Trophy, Users, VenetianMask, X } from 'lucide-preact';
import {
  Avatar,
  Cameo,
  DoneWall,
  LookUp,
  PointsNote,
  RevealStage,
  RoundDots,
  RulesSheet,
  Timer,
  routine,
  useHostCue,
  type HostCue,
  playerOf,
  sfx,
  u,
  useDraft,
  useRevealStep,
  useSfxCount,
  type CameoCue,
} from '../../client/kit';
import { PRINCE_ART } from '../../client/cast/prince';
import type { ClientGameModule, PlayerProps, ScreenProps } from '../../client/gameModule';
import type { HowSteps } from '../../client/kit';
import type { Lobby } from '../../shared/types';
// Type-only imports from logic.ts: a value import would pull zod and the game logic into this chunk.
import type { RevealOpt, WikiAction, WikiView } from './logic';
import { BLANK, MAX_FIB_LEN, normalize } from './rules';
import { moment, type MomentName } from './cast';
import { play } from './sfx';
import './ui.css';

/** The footnote number of an answer, as a small badge (a tabbed tag, not faint brackets). */
function Mark({ i }: { i: number }) {
  return (
    <span class="ww-badge" aria-hidden="true">
      {i + 1}
    </span>
  );
}
const revealStepMs = (revealMs: number, count: number) => Math.max(400, Math.round((revealMs * 0.6) / Math.max(1, count)));
/** TV columns for `n` answers: up to 6 in two (bigger type), more in three. */
const guessCols = (n: number) => (n <= 6 ? 2 : 3);
/** TV type size tier of the guess tiles: more answers or longer ones (a guest can write 80 characters) get smaller type. */
const longest = (options: string[]) => Math.max(...options.map((o) => o.length));
const isLong = (options: string[]) => longest(options) > 34;
function guessTier(options: string[]): number {
  const n = options.length;
  const len = longest(options);
  // Seven or more: the pack's own answers (31 characters at most) keep a big tier; a long fib steps down.
  if (n > 6) return len > 34 ? 3 : len > 24 ? 2 : 1;
  return (n > 4 ? 1 : 0) + (len > 34 ? 1 : 0);
}
/** TV columns of the reveal: a stack for few answers, a grid for many. */
const revealCols = (n: number) => (n <= 4 ? 1 : n <= 6 ? 2 : 3);

const nameOf = (lobby: Lobby, id: string) => playerOf(lobby, id)?.name ?? 'Someone';
const colorOf = (lobby: Lobby, id: string) => playerOf(lobby, id)?.color ?? '#9aa5b1';
const activeIds = (view: WikiView) => view.players.filter((id) => !view.gone.includes(id));

/** The moment a page opens with: the first is the curtain's welcome (app/Curtain.tsx), the last breaks the rhythm (cast.ts). */
function phaseMoment(view: WikiView, room: string): HostCue<MomentName> | null {
  if (view.phase === 'write') {
    if (view.qi === 0) return null;
    if (view.qi === view.questions - 1) return { name: 'lastPage', sure: true };
    return { name: 'write' };
  }
  if (view.phase === 'guess' || view.phase === 'reveal') return routine(room, 'wiki-what', view.phase);
  return view.phase === 'done' ? { name: 'winner', sure: true } : null;
}

/**
 * Sound (room audio device only): a tick per fib sent or pick made, and the Prince's line as each
 * phase opens (cast.ts). `cameo` (the TV only) receives the figure or title card to show.
 */
function useWikiCues(view: WikiView, room: string, cameo?: (cue: CameoCue) => void) {
  useSfxCount(view.voted.length);
  useHostCue(moment, `${view.phase}:${view.qi}`, () => phaseMoment(view, room), cameo);
}

/** The truth turning over: a sound, and now and then a word from the Prince (always when it fooled everyone). */
function playTruth(o: RevealOpt) {
  play('right');
  moment('truth', { sure: !o.pickers.length });
}

/** Where we are, as symbols: a dot per question, a trophy at the end. */
function Header({ view, big }: { view: WikiView; big?: boolean }) {
  const total = view.phase === 'write' ? view.writeMs : view.phase === 'guess' ? view.guessMs : view.revealMs;
  return (
    <div class="g-spread ww-head">
      <span class="ww-lead-row">
        {view.phase === 'done' ? (
          <Trophy class="ww-trophy" aria-label="Final count" />
        ) : (
          <RoundDots round={view.qi + 1} rounds={view.questions} noun="Question" size={big ? u(1.8) : undefined} />
        )}
      </span>
      {view.phase !== 'done' && <Timer deadline={view.deadline} total={total} size={big ? 'l' : 'm'} urgentAt={5} quiet={view.phase === 'reveal'} />}
    </div>
  );
}

/** The prompt, with its blank drawn as a gap to fill. */
/** `compact` is the phone's strip for the pages whose job is the answers below it. */
function Prompt({ text, big, small, compact }: { text: string; big?: boolean; small?: boolean; compact?: boolean }) {
  const [before, ...rest] = text.split(BLANK);
  return (
    <div class={`g-panel ww-q${big ? ' ww-q-l' : ''}${small ? ' ww-q-s' : ''}${compact ? ' ww-q-p' : ''}`}>
      <p class="ww-q-text">
        {before}
        <span class="ww-blank" role="img" aria-label="blank" />
        {rest.join(BLANK)}
      </p>
    </div>
  );
}

/** One answer. On the phone it is a button; on the TV it is a big numbered tile. */
function Choice({ i, text, state, onPick }: { i: number; text: string; state: 'open' | 'mine' | 'own' | 'locked'; onPick?: () => void }) {
  return (
    <button type="button" class={`g-entry ww-choice is-${state}${state === 'mine' ? ' is-on' : ''}`} disabled={state === 'own' || state === 'locked'} onClick={onPick} aria-pressed={state === 'mine'}>
      <Mark i={i} />
      <span class="ww-choice-text">{text}</span>
      {state === 'mine' && <Check class="ww-choice-icon" strokeWidth={3} aria-label="Your pick" />}
      {state === 'own' && <Pencil class="ww-choice-icon" aria-label="Your fib" />}
    </button>
  );
}

// ---------- write ----------

function WriteForm({ view, send }: { view: WikiView; send(a: WikiAction): void }) {
  const you = view.you!;
  const [text, setText] = useState(you.draft);
  // The "real answer" line shows until the fib is changed again.
  const [edited, setEdited] = useState(false);
  const t = text.trim();
  // A half-typed fib is sent when the page hides and just before time is up, and submitted for you then.
  useDraft(t, (d) => send({ type: 'draft', q: view.qi, text: d }), { deadline: view.deadline });
  const submit = (e: Event) => {
    e.preventDefault();
    if (!normalize(t)) return;
    setEdited(false);
    send({ type: 'write', q: view.qi, text: t });
  };
  const refused = you.refused && !edited;
  return (
    <>
      <p class={`ww-instruct${refused ? ' is-refused' : ''}`} role={refused ? 'alert' : undefined}>
        {refused ? 'That’s the real answer! Write a fib.' : 'Write a fib.'}
      </p>
      <Prompt text={view.prompt!} />
      <form class="ww-dock" onSubmit={submit}>
        <input
          class="input ww-input"
          type="text"
          value={text}
          maxLength={MAX_FIB_LEN}
          placeholder="Your fib"
          autocomplete="off"
          autocapitalize="sentences"
          enterkeyhint="done"
          aria-label="Your fib"
          onInput={(e) => {
            setText((e.target as HTMLInputElement).value);
            setEdited(true);
          }}
        />
        <button type="submit" class="btn btn-primary btn-block ww-next" disabled={!normalize(t)}>
          <Check aria-hidden="true" /> Done
        </button>
      </form>
    </>
  );
}

// ---------- reveal ----------

/** Fibs first (the ones nobody fell for, then the most convincing), the real answer last. */
function revealOrder(options: RevealOpt[]): number[] {
  const idx = options.map((_, i) => i);
  const fibs = idx.filter((i) => !options[i].truth).sort((a, b) => options[a].pickers.length - options[b].pickers.length);
  return [...fibs, ...idx.filter((i) => options[i].truth)];
}

/** The reveal's own clock: which card is up, and whether the real answer has landed yet. */
function useRevealClock(view: WikiView) {
  const count = view.reveal?.options.length ?? 0;
  const interval = revealStepMs(view.revealMs, count);
  const startAt = (view.deadline ?? 0) - view.revealMs;
  const step = useRevealStep(startAt, interval, count);
  return { count, interval, startAt, truthShown: count > 0 && step >= count - 1 };
}

/** Who wrote the fib: one punch, or several overlapping; the real answer gets a check; a house fib a shelf of books. */
function CardLead({ o, lobby, size }: { o: RevealOpt; lobby: Lobby; size: string }) {
  if (o.truth)
    return (
      <span class="ww-lead ww-lead-real" role="img" aria-label="The real answer">
        <Check strokeWidth={3} />
      </span>
    );
  if (!o.by.length)
    return (
      <span class="ww-lead ww-lead-house" role="img" aria-label="A house fib">
        <Library />
      </span>
    );
  return (
    <span class="ww-lead ww-authors" role="img" aria-label={`${o.by.map((id) => nameOf(lobby, id)).join(' and ')}’s fib`}>
      {o.by.map((id) => (
        <Avatar key={id} name={nameOf(lobby, id)} color={colorOf(lobby, id)} size={size} />
      ))}
    </span>
  );
}

/** TV card sizes by column count: [author punch, fooled-guest punch] in `--u`. */
const CARD_PUNCH: Record<number, [number, number]> = { 1: [6.4, 4.2], 2: [5.4, 3.6], 3: [4.4, 3] };

function RevealCard({ o, i, lobby, me, cols }: { o: RevealOpt; i: number; lobby: Lobby; me?: string; cols?: number }) {
  const big = cols !== undefined;
  const [leadSize, whoSize] = CARD_PUNCH[cols ?? 1];
  const mine = me !== undefined && o.by.includes(me);
  const who = o.pickers.map((p) => (p === me ? 'you' : nameOf(lobby, p)));
  const fooled = `${o.truth ? 'Found by' : 'Fooled'} ${who.join(', ')}`;
  const none = who.length ? fooled : o.truth ? 'Nobody found it' : 'Fooled nobody';
  return (
    <div class={`g-entry ww-card ${o.truth ? 'is-truth' : 'is-fib'}${mine ? ' is-mine' : ''}`}>
      <CardLead o={o} lobby={lobby} size={big ? u(leadSize) : '36px'} />
      <p class="ww-card-text">
        <Mark i={i} />
        {o.text}
      </p>
      {big ? (
        // The TV: the guests who fell for it, as punches. Nothing when nobody did.
        <div class="ww-card-who" aria-label={none}>
          {o.pickers.map((id) => (
            <Avatar key={id} name={nameOf(lobby, id)} color={colorOf(lobby, id)} size={u(whoSize)} />
          ))}
        </div>
      ) : (
        <span class="ww-count" role="img" aria-label={none}>
          <Users aria-hidden="true" /> {o.pickers.length}
        </span>
      )}
      {!o.truth && (
        <span class="ww-stamp" aria-hidden="true">
          hearsay
        </span>
      )}
    </div>
  );
}

/** A phone with a TV, once the TV has reached the real answer: your verdict, then where points came from. */
function MyResult({ view, lobby }: { view: WikiView; lobby: Lobby }) {
  const r = view.reveal!;
  const pick = view.you?.pick ?? null;
  const picked = pick !== null ? (r.options[pick] ?? null) : null;
  // Hold the verdict until the TV has reached the real answer, so the phone never spoils the reveal.
  const clock = useRevealClock(view);
  if (!clock.truthShown) return <LookUp lobby={lobby} words="Watch the screen" />;
  const meta = picked ? (picked.truth ? 'The truth!' : picked.by.length ? `${picked.by.map((id) => nameOf(lobby, id)).join(' and ')}’s fib` : 'A palace fib') : '';
  return (
    <div class="ww-mine">
      <div class="ww-pick-verdict">
        {picked ? (
          <div class={`ww-verdict ${picked.truth ? 'is-right' : 'is-wrong'}`} role="img" aria-label={picked.truth ? 'You found the real answer' : 'You missed the real answer'}>
            {picked.truth ? <Check strokeWidth={3.5} /> : <X strokeWidth={3.5} />}
          </div>
        ) : (
          <div class="ww-verdict is-missed" role="img" aria-label="No answer picked">
            <Clock strokeWidth={2.5} />
          </div>
        )}
        {picked && (
          <div class={`g-notice ww-picked-card${picked.truth ? ' is-truth' : ''}`}>
            <span class="eyebrow">{meta}</span>
            <p class="ww-picked-text">
              <Mark i={pick!} />
              {picked.text}
            </p>
          </div>
        )}
      </div>
      <PointsNote lines={view.you?.note ?? []} />
    </div>
  );
}

function Reveal({ view, lobby, me, big }: { view: WikiView; lobby: Lobby; me?: string; big?: boolean }) {
  const r = view.reveal!;
  const order = revealOrder(r.options);
  const clock = useRevealClock(view);
  const cols = revealCols(order.length);
  const items = order.map((i) => <RevealCard key={i} o={r.options[i]} i={i} lobby={lobby} me={me} cols={big ? cols : undefined} />);
  return (
    <div class={`ww-reveal${big ? ` is-l cols-${cols}${isLong(order.map((i) => r.options[i].text)) ? ' is-long' : ''}` : ''}`} style={{ '--cols': cols }}>
      <RevealStage
        key={view.qi}
        items={items}
        startAt={clock.startAt}
        interval={clock.interval}
        sound={(step) => {
          const o = r.options[order[step]];
          if (o.truth) playTruth(o);
          else if (o.pickers.length) play('fooled');
          else sfx.play('reveal');
        }}
      />
      {clock.truthShown && (
        <p class="ww-cite">
          Source: Wikipedia, "{r.article}"{r.fact ? <span class="ww-fact"> {r.fact}</span> : null}
        </p>
      )}
    </div>
  );
}

// ---------- views ----------

function Player({ view, send, lobby, me }: PlayerProps<WikiView, WikiAction>) {
  useWikiCues(view, lobby.code);
  const you = view.you;
  const room = lobby.screenConnected;
  const options = view.options;

  return (
    <section class="g-stack ww-player">
      <Header view={view} />

      {view.phase === 'write' &&
        view.prompt &&
        (you?.writer && !you.sent ? (
          <WriteForm key={view.qi} view={view} send={send} />
        ) : room ? (
          <LookUp lobby={lobby} words={you?.sent ? 'Fib is in' : undefined} />
        ) : (
          <>
            <h2 class="g-title">{you?.sent ? 'Fib is in!' : 'Fibs are being written'}</h2>
            <DoneWall lobby={lobby} ids={view.writers.filter((id) => !view.gone.includes(id))} done={view.voted} size="36px" />
          </>
        ))}

      {view.phase === 'guess' && view.prompt && options && (
        <>
          <p class="ww-instruct">Pick the true answer.</p>
          <Prompt text={view.prompt} compact />
          <div class={`ww-choices${options.length > 6 ? ' is-many' : ''}`}>
            {options.map((c, i) => (
              <Choice
                key={i}
                i={i}
                text={c}
                state={you?.own === i ? 'own' : you?.pick === i ? 'mine' : 'open'}
                onPick={() => send({ type: 'pick', q: view.qi, choice: i })}
              />
            ))}
          </div>
          {!room && <DoneWall lobby={lobby} ids={activeIds(view)} done={view.voted} size="32px" />}
        </>
      )}

      {view.phase === 'reveal' &&
        view.prompt &&
        view.reveal &&
        (room ? (
          <MyResult view={view} lobby={lobby} />
        ) : (
          <>
            <Prompt text={view.prompt} compact />
            <Reveal view={view} lobby={lobby} me={me} />
            <PointsNote lines={you?.note ?? []} />
          </>
        ))}
    </section>
  );
}

function Screen({ view, lobby }: ScreenProps<WikiView>) {
  const [cameo, setCameo] = useState<CameoCue | null>(null);
  useWikiCues(view, lobby.code, setCameo);
  const options = view.options;
  return (
    <section class="g-stack ww-screen">
      <Cameo cue={cameo} preload={PRINCE_ART} />
      <Header view={view} big />
      {view.phase === 'write' && view.prompt && (
        <div class="ww-stage ww-stage-write">
          <Prompt text={view.prompt} big />
          <DoneWall lobby={lobby} ids={view.writers.filter((id) => !view.gone.includes(id))} done={view.voted} size={u(8)} />
        </div>
      )}
      {view.phase === 'guess' && view.prompt && options && (
        <div class="ww-stage ww-stage-guess">
          <Prompt text={view.prompt} big small={options.length > 4 || view.prompt.length > 100} />
          <div class={`ww-choices ww-choices-l${['', ' is-some', ' is-many', ' is-dense'][guessTier(options)]}`} style={{ '--cols': guessCols(options.length) }}>
            {options.map((c, i) => (
              <Choice key={i} i={i} text={c} state="locked" />
            ))}
          </div>
          <DoneWall lobby={lobby} ids={activeIds(view)} done={view.voted} size={u(options.length > 4 ? 4.4 : 6)} />
        </div>
      )}
      {view.phase === 'reveal' && view.prompt && view.reveal && (
        <div class="ww-stage ww-stage-reveal">
          <Prompt text={view.prompt} big small />
          <Reveal view={view} lobby={lobby} big />
        </div>
      )}
    </section>
  );
}

const steps: HowSteps = [
  { icon: VenetianMask, text: 'Make up a fake answer for the blank.' },
  { icon: Search, text: 'Tap the answer you think is real.' },
  { icon: Trophy, text: 'Win points: guess right, or fool friends.' },
];

/** What to do right now, per phase (ClientGameModule.now): the same words for everyone. */
const NOW: Record<WikiView['phase'], string | null> = {
  write: 'Make up a fake answer for the blank.',
  guess: 'Tap the answer you think is the real one.',
  reveal: 'Watch the fake answers unmasked, then the real one.',
  done: null,
};
/** In a big court only some guests write each time. */
const now = (view: WikiView) =>
  view.phase === 'write' && view.writers.length < activeIds(view).length ? 'Some guests make up a fake answer this time. Everyone else waits.' : NOW[view.phase];

function Rules() {
  return (
    <RulesSheet
      story="The royal library holds facts so strange that King Mustard swears I made them up. On every page, the answer has gone missing. Fill the gap with a fib so fine it could pass for the truth, then hunt for the real answer among your friends' fibs. (The King has never found it. Not once.)"
      how={[
        'Read the prompt and write a fib to fill the blank.',
        'Every fib and the real answer come back in one numbered list. Tap the one you trust. Your own fib is marked, so you cannot pick it.',
        'We unmask every fib, then show the real answer.',
      ]}
      scoring={['Pick the real answer: +2', 'Every guest who falls for your fib: +1 for you']}
      note="Typed the real answer by accident? The Prince will ask for another fib. Fibs that read the same become one answer, shared by the guests who wrote it."
    />
  );
}

export default { Player, Screen, Rules, steps, now, welcome: moment } satisfies ClientGameModule;
