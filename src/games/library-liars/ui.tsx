// Library Liars UI. Phones: the stand holds a card (face up while it is read, face down to peek at while
// the room asks questions out loud); everyone else votes for the real reader. The TV makes the title and
// the three guests on the stand the stars. Nothing here asks a question or shows one: questioning is talk.
import { BookOpen, Check, Fingerprint, MessageCircleQuestionMark, VenetianMask, Vote } from 'lucide-preact';
import { useEffect, useRef } from 'preact/hooks';
import { Avatar, DoneWall, LookUp, PointsNote, RoleCard, RoundDots, RulesSheet, Timer, playerOf, u, useRevealStep, useServerClock, useSfxCount, useSfxCue } from '../../client/kit';
import type { ClientGameModule, PlayerProps, ScreenProps } from '../../client/gameModule';
import type { HowSteps } from '../../client/kit';
import { hostPlayer, hostScreen } from '../../client/cast/withHost';
import { moment, useHost } from './cast';
import type { Lobby } from '../../shared/types';
// Type-only imports from logic.ts: a value import would pull zod and the game logic into this chunk.
import type { LLAction, LLView } from './logic';
import { play } from './sfx';
import './ui.css';

/** A beat before the first bluffer is unmasked, then one step per card. The reveal itself lasts about 12 s. */
const BEAT_MS = 700;
const STEP_MS = 2600;
/** Bluffer, bluffer, Scholar. */
const STEPS = 3;

const nameOf = (lobby: Lobby, id: string): string => playerOf(lobby, id)?.name ?? 'Someone';
const colorOf = (lobby: Lobby, id: string): string => playerOf(lobby, id)?.color ?? '#9aa5b1';
const hasTv = (lobby: Lobby): boolean => lobby.mode === 'screen' && lobby.screenConnected;

/** Sounds, from the view alone: the bell when questioning opens, a tick for each vote cast. */
function useCues(view: LLView): void {
  useSfxCue(view.phase, (p) => p === 'ask' && play('bell'));
  useSfxCount(view.voted.length);
}

function Bar({ view, size }: { view: LLView; size?: 'm' | 'l' }) {
  return (
    <div class="ll-bar">
      <RoundDots round={view.round} rounds={view.rounds} />
      <Timer deadline={view.deadline} total={view.total} size={size} quiet={view.phase === 'reveal'} />
    </div>
  );
}

/** The article title on a book cover with a ribbon bookmark: the thing everyone is talking about. */
function Plate({ title, size = 'm' }: { title: string; size?: 's' | 'm' | 'l' }) {
  return (
    <h2 class={`ll-plate ll-plate-${size} ll-len-${title.length <= 12 ? 'a' : title.length <= 22 ? 'b' : title.length <= 30 ? 'c' : 'd'}`}>
      <span class="ll-ribbon" aria-hidden="true" />
      <span class="ll-plate-title">{title}</span>
    </h2>
  );
}

/** The three on the stand. `reading` hangs a book on each: on the TV during `brief`, it says "these three read their phones". */
function Stand({ view, lobby, size, reading }: { view: LLView; lobby: Lobby; size: string; reading?: boolean }) {
  return (
    <ul class="ll-stand" aria-label="On the stand">
      {view.stand.map((id) => (
        <li key={id} class="ll-seat">
          <span class="ll-seat-face">
            <Avatar name={nameOf(lobby, id)} color={colorOf(lobby, id)} size={size} away={!playerOf(lobby, id)?.connected} />
            {reading && (
              <span class="ll-seat-book" role="img" aria-label="Reading their card">
                <BookOpen aria-hidden="true" strokeWidth={2.2} />
              </span>
            )}
          </span>
          <span class="ll-seat-name">{nameOf(lobby, id)}</span>
        </li>
      ))}
    </ul>
  );
}

// ---------- reveal (the TV, and the phone when there is no TV) ----------

/** Who each stand guest fooled (bluffers) or who found them (the Scholar), from the public votes. */
const pickedBy = (votes: Record<string, string>, id: string): string[] => Object.entries(votes).filter(([, pick]) => pick === id).map(([voter]) => voter);

function useRevealSteps(view: LLView): number {
  const startAt = (view.reveal?.startAt ?? 0) + BEAT_MS;
  const step = useRevealStep(startAt, STEP_MS, STEPS, !!view.reveal);
  const clock = useServerClock();
  const heard = useRef<number | null>(null);
  useEffect(() => {
    const was = heard.current;
    heard.current = step;
    if (step < 0 || was === step) return;
    // A step is heard when it lands while mounted, not when a late joiner arrives mid-reveal.
    if (was === null && clock.now() - (startAt + step * STEP_MS) > 600) return;
    play(step === STEPS - 1 ? 'scholar' : 'bluffed');
  }, [step]);
  return step;
}

function Punches({ ids, lobby, size }: { ids: string[]; lobby: Lobby; size: string }) {
  if (!ids.length) return null;
  return (
    <ul class="ll-punches">
      {ids.map((id) => (
        <li key={id}>
          <Avatar name={nameOf(lobby, id)} color={colorOf(lobby, id)} size={size} />
        </li>
      ))}
    </ul>
  );
}

function RevealBoard({ view, lobby, step, tv }: { view: LLView; lobby: Lobby; step: number; tv: boolean }) {
  const r = view.reveal;
  if (!r) return null;
  const order = [...view.stand.filter((id) => id !== r.scholar), r.scholar];
  const face = tv ? u(10) : '44px';
  const punch = tv ? u(5.5) : '28px';
  const last = step >= STEPS - 1;
  const story = useRef<HTMLDivElement>(null);
  // On a phone with no TV the briefing lands below the tiles: bring it into view when the Scholar is unmasked.
  useEffect(() => {
    if (!tv && last) story.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [last]);
  return (
    <div class={`ll-board${tv ? ' is-tv' : ''}`}>
      <ul class="ll-tiles">
        {view.stand.map((id) => {
          const shown = step >= order.indexOf(id);
          const scholar = id === r.scholar;
          return (
            <li key={id} class={`ll-tile ${!shown ? 'is-hidden' : scholar ? 'is-scholar' : 'is-bluffer'}`}>
              <div class="ll-tile-who">
                <Avatar name={nameOf(lobby, id)} color={colorOf(lobby, id)} size={face} />
                <span class="ll-tile-name">{nameOf(lobby, id)}</span>
              </div>
              <div class="ll-tile-mark">
                {!shown && (
                  <span class="ll-closed" role="img" aria-label="Not yet unmasked">
                    ?
                  </span>
                )}
                {shown && scholar && <span class="ll-ribbon ll-ribbon-big" role="img" aria-label="The Scholar" />}
                {shown && !scholar && <span class="ll-stamp">Bluffed</span>}
              </div>
              {shown && <Punches ids={pickedBy(r.votes, id)} lobby={lobby} size={punch} />}
            </li>
          );
        })}
      </ul>
      <div ref={story} class={`ll-story${last ? ' is-on' : ''}`} aria-live="polite" aria-hidden={last ? undefined : 'true'}>
        <p class="ll-story-text">{r.briefing}</p>
        {r.source && <p class="ll-source">Source: {r.source}</p>}
      </div>
    </div>
  );
}

// ---------- phone ----------

/** The article title, the one thing a bluffer must keep in mind: the biggest thing on the card. Longer titles step down so all fit. */
function CardTitle({ title }: { title: string }) {
  const size = title.length <= 14 ? 'big' : title.length <= 26 ? 'mid' : 'long';
  return <span class={`ll-card-title ll-card-title-${size}`}>{title}</span>;
}

/** The stand's card. The title is public, so it is on both faces: a held card adds the briefing (or the mask), a face-down card adds only the hold glyph. */
function StandPhone({ view }: { view: LLView }) {
  const card = view.you?.card;
  const asking = view.phase === 'ask';
  return (
    <section class="ll-page">
      {asking && <Bar view={view} />}
      <RoleCard
        key={view.phase}
        role={<CardTitle title={view.title} />}
        body={
          card?.kind === 'read' ? (
            <span class="ll-read">
              <span class="ll-brief">{card.briefing}</span>
              <span class="ll-facts" role="list" aria-label="More to say">
                {card.facts.map((f) => (
                  <span key={f} class="ll-fact" role="listitem">
                    {f}
                  </span>
                ))}
              </span>
            </span>
          ) : (
            <span class="ll-bluff" role="img" aria-label="You have not read it. Bluff.">
              <VenetianMask aria-hidden="true" strokeWidth={1.75} />
              <span aria-hidden="true">Bluff</span>
            </span>
          )
        }
        peek={asking}
        back={
          <>
            <CardTitle title={view.title} />
            <Fingerprint class="ll-hold" aria-hidden="true" strokeWidth={1.4} />
          </>
        }
        deadline={asking ? null : view.deadline}
        total={view.total}
      />
    </section>
  );
}

function VoterBrief({ view, lobby }: { view: LLView; lobby: Lobby }) {
  return (
    <section class="ll-page">
      <Bar view={view} />
      <Plate title={view.title} />
      <p class="ll-line">Get your questions ready.</p>
      {!hasTv(lobby) && <Stand view={view} lobby={lobby} size="56px" />}
    </section>
  );
}

function VoterAsk({ view, send, lobby }: { view: LLView; send(a: LLAction): void; lobby: Lobby }) {
  const mine = view.you?.vote ?? null;
  return (
    <section class="ll-page">
      <Bar view={view} />
      <Plate title={view.title} size="s" />
      <ul class="ll-picks" aria-label="Who read it?">
        {view.stand.map((id) => (
          <li key={id}>
            <button
              type="button"
              class={`g-entry ll-pick${mine === id ? ' is-picked is-on' : ''}`}
              aria-pressed={mine === id}
              onClick={() => mine !== id && send({ type: 'vote', round: view.round, pick: id })}
            >
              <Avatar name={nameOf(lobby, id)} color={colorOf(lobby, id)} size="64px" away={!playerOf(lobby, id)?.connected} />
              <span class="ll-pick-name">{nameOf(lobby, id)}</span>
              {mine === id && <Check class="ll-pick-check" aria-label="Your pick" strokeWidth={3} />}
            </button>
          </li>
        ))}
      </ul>
      {!hasTv(lobby) && <DoneWall lobby={lobby} ids={view.voters} done={view.voted} size="30px" />}
    </section>
  );
}

function RevealPhone({ view, lobby }: { view: LLView; lobby: Lobby }) {
  const step = useRevealSteps(view);
  return (
    <section class="ll-page">
      <Plate title={view.title} size="s" />
      <RevealBoard view={view} lobby={lobby} step={step} tv={false} />
      {step >= STEPS - 1 && <PointsNote lines={view.you?.earned ?? []} />}
    </section>
  );
}

/** A TV room: the phone looks up while the reveal plays, then shows what it earned. */
function RevealWatch({ view, lobby }: { view: LLView; lobby: Lobby }) {
  const step = useRevealStep(view.reveal ? view.reveal.startAt + BEAT_MS : undefined, STEP_MS, STEPS, !!view.reveal);
  const done = step >= STEPS - 1;
  return (
    <section class="ll-page ll-watch">
      <LookUp lobby={lobby} words="Watch the stand" />
      <div class="ll-earned">{done && <PointsNote lines={view.you?.earned ?? []} />}</div>
    </section>
  );
}

function Player({ view, send, lobby }: PlayerProps<LLView, LLAction>) {
  useCues(view);
  const you = view.you;
  if (view.phase === 'done') return null; // the shell's podium takes over
  if (!you) return <LookUp lobby={lobby} words="Watch the stand" />;
  if (view.phase === 'reveal') return hasTv(lobby) ? <RevealWatch key={view.round} view={view} lobby={lobby} /> : <RevealPhone key={view.round} view={view} lobby={lobby} />;
  if (you.role === 'stand') return <StandPhone view={view} />;
  return view.phase === 'brief' ? <VoterBrief view={view} lobby={lobby} /> : <VoterAsk view={view} send={send} lobby={lobby} />;
}

// ---------- TV ----------

function RevealScreen({ view, lobby }: { view: LLView; lobby: Lobby }) {
  const step = useRevealSteps(view);
  return (
    <section class="ll-screen">
      <RoundDots round={view.round} rounds={view.rounds} />
      <Plate title={view.title} size="m" />
      <RevealBoard view={view} lobby={lobby} step={step} tv />
    </section>
  );
}

function Screen({ view, lobby }: ScreenProps<LLView>) {
  useCues(view);
  if (view.phase === 'done') return null;
  if (view.phase === 'reveal') return <RevealScreen key={view.round} view={view} lobby={lobby} />;
  const asking = view.phase === 'ask';
  return (
    <section class={`ll-screen ll-screen-${view.phase}`}>
      <div class="ll-bar">
        <RoundDots round={view.round} rounds={view.rounds} />
        <Timer deadline={view.deadline} total={view.total} size="l" />
      </div>
      <Plate title={view.title} size="l" />
      <Stand view={view} lobby={lobby} size={u(asking && view.voters.length > 9 ? 13 : 16)} reading={!asking} />
      {asking && (
        <div class="ll-ask">
          <MessageCircleQuestionMark class="ll-ask-icon" role="img" aria-label="Question the stand, then vote" strokeWidth={2} />
          <DoneWall lobby={lobby} ids={view.voters} done={view.voted} size={u(view.voters.length <= 6 ? 10 : view.voters.length <= 9 ? 8.5 : 7.5)} />
        </div>
      )}
    </section>
  );
}

const steps: HowSteps = [
  { icon: BookOpen, text: 'Three players answer. Only one read the article.' },
  { icon: MessageCircleQuestionMark, text: 'Ask them questions. Two are only pretending.' },
  { icon: Vote, text: 'Vote for who really read it.' },
];

/** What to do right now, per phase (ClientGameModule.now): the same words for everyone. */
const NOW: Record<LLView['phase'], string | null> = {
  brief: 'The three on the stand read their cards. Everyone else thinks of questions.',
  ask: 'The three on the stand answer questions. Everyone else votes for the real reader.',
  reveal: 'See who was bluffing, who really read it, and the true story.',
  done: null,
};
const now = (view: LLView) => NOW[view.phase];

function Rules() {
  return (
    <RulesSheet
      story="Splendid news, honoured guests: King Mustard has left the royal library in my care, and one of its strangest books has wandered off. Three of you will take the stand, but only one has actually read the real story behind the title. The other two are bluffing with admirable confidence."
      how={[
        'Three guests take the stand. One privately reads a briefing, with a few more facts, on a real article. The other two get only its title.',
        'Everyone else questions the stand out loud. There is nothing to type.',
        'Everyone else votes for the guest they think read it.',
        'On the stand, hold your card to peek at it again.',
        'The bluffers are unmasked first, then the Scholar and the true story.',
      ]}
      scoring={['Find the Scholar: 2 points.', 'The Scholar: 1 point for each guest who found them.', 'A bluffer: 1 point for each guest fooled.']}
      note="Turns on the stand are shared out as evenly as we can. A guest who leaves keeps their seat for the round, and nobody waits for them."
    />
  );
}

export default { Player: hostPlayer(Player, useHost), Screen: hostScreen(Screen, useHost), Rules, steps, now, welcome: moment } satisfies ClientGameModule;
