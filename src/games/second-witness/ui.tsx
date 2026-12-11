// Second Witness UI. Motif: the gold plate. The prompt is a chapter heading engraved on a plate, a word
// someone matched goes verdigris with a check, and a temple silhouette sits quietly behind the prompt.
//
// Each round has two pages: write (type your words) and match (your own words only; tap the ones someone
// matched, then Done). The header shows the round as dots and, on a phone, your points so far.
import { useState } from 'preact/hooks';
import { Check, Dices, MessagesSquare, Star } from 'lucide-preact';
import { DoneWall, PointsNote, PromptCard, RoundDots, RulesSheet, Timer, u, useDraft, useSfxCount } from '../../client/kit';
import type { ClientGameModule, PlayerProps, ScreenProps } from '../../client/gameModule';
import type { Lobby } from '../../shared/types';
// Type-only imports from logic.ts: a value import would pull zod and the game logic into this chunk.
import type { SWAction, SWView } from './logic';
import { normalize } from './match';
import { MAX_ANSWER_LEN, POINTS, PROMPT_SET_LABELS, ROUNDS, WRITE_MS } from './rules';
import { play } from './sfx';
import './ui.css';

function Temple({ class: cls }: { class?: string }) {
  return (
    <svg class={`sw-temple${cls ? ` ${cls}` : ''}`} viewBox="0 0 48 54" aria-hidden="true" focusable="false">
      <path fill="currentColor" d="M24 1l3.2 11v18H20.8V12zM8 17l3 9v14H5V26zM40 17l3 9v14h-6V26zM4 36h40v12H4zM1 48h46v5H1z" />
    </svg>
  );
}

function Header({ view }: { view: SWView }) {
  const writing = view.phase === 'write';
  const you = view.you;
  // Points so far: the banked rounds, plus this round's live points while matching.
  const sofar = you ? you.banked + (writing ? 0 : you.points) : null;
  return (
    <div class="g-spread sw-head">
      <span class="sw-head-id">
        <Temple />
        {view.rounds > 1 && <RoundDots round={view.round} rounds={view.rounds} />}
      </span>
      {sofar !== null && view.rounds > 1 && (
        <span class="sw-sofar" role="img" aria-label={`${sofar} points so far`}>
          <Star size={14} strokeWidth={2.5} aria-hidden="true" />
          {sofar}
        </span>
      )}
      <Timer deadline={view.deadline} total={writing ? view.writeMs : view.matchMs} urgentAt={writing ? 10 : 15} quiet={!writing} />
    </div>
  );
}

/** The prompt, engraved on a plate. */
function Chapter({ view, size }: { view: SWView; size?: 'l' }) {
  return (
    <PromptCard eyebrow={view.set} size={size ?? 'm'} tone="accent" class="sw-plate sw-chapter">
      {view.prompt.text}
      <Temple class="sw-watermark" />
    </PromptCard>
  );
}

/** The category shrunk to a one-line strip, once the answers need the room. */
function Strip({ view }: { view: SWView }) {
  return (
    <div class="sw-plate sw-strip">
      <Temple class="sw-strip-temple" />
      <span class="sw-strip-text">{view.prompt.text}</span>
    </div>
  );
}

const here = (view: SWView): string[] => view.players.filter((id) => !view.gone.includes(id));

// ---------- write ----------

function Verses({ answers }: { answers: string[] }) {
  return (
    <ol class="sw-verses">
      {answers.map((t, i) => (
        <li key={i} class="sw-plate sw-ans">
          <span class="sw-ans-text">{t}</span>
          <Check class="sw-ans-check" size={26} strokeWidth={3} aria-hidden="true" />
        </li>
      ))}
    </ol>
  );
}

function WriteForm({ view, send }: { view: SWView; send(a: SWAction): void }) {
  const [a, setA] = useState(view.you?.draft?.[0] ?? '');
  const [b, setB] = useState(view.you?.draft?.[1] ?? '');
  const ta = a.trim();
  const tb = b.trim();
  const list = [ta, tb].filter(Boolean);
  const same = list.length === 2 && normalize(list[0]) === normalize(list[1]);
  const n = same ? 1 : list.length;
  // Half-typed words are sent when the page hides and just before time is up, and submitted for you then.
  useDraft([ta, tb], (answers) => send({ type: 'draft', answers }), { deadline: view.deadline, isEmpty: (v) => !v.some(Boolean) });
  const lock = (e: Event) => {
    e.preventDefault();
    if (list.length) send({ type: 'submit', answers: list });
  };
  return (
    <>
      <p class="sw-lede">Write what the room will write</p>
      <form id="sw-form" class="sw-form" onSubmit={lock}>
        {[
          [a, setA],
          [b, setB],
        ].map(([val, set], i) => (
          <label key={i} class="sw-line">
            {i === 0 ? (
              <span class="sw-vn" aria-hidden="true">
                1
              </span>
            ) : (
              <span class="sw-vn sw-gamble" aria-hidden="true">
                <Dices size={22} strokeWidth={2.2} />
              </span>
            )}
            <input
              class="input sw-input"
              type="text"
              value={val as string}
              maxLength={MAX_ANSWER_LEN}
              autocomplete="off"
              autocapitalize="sentences"
              enterkeyhint={i === 0 ? 'next' : 'done'}
              aria-label={i === 0 ? 'Answer 1' : 'Answer 2, optional gamble'}
              onInput={(e) => (set as (v: string) => void)((e.target as HTMLInputElement).value)}
            />
          </label>
        ))}
      </form>
      {same && <p class="sw-hint is-warn">Matching yourself twice only counts once, clever as that is!</p>}
      <div class="sw-dock">
        <button type="submit" form="sw-form" class="btn btn-primary btn-block" disabled={!list.length}>
          {n === 2 ? 'Submit both answers' : 'Submit answer'}
        </button>
      </div>
    </>
  );
}

function WritePlayer({ view, send, lobby }: { view: SWView; send(a: SWAction): void; lobby: Lobby }) {
  const mine = view.you?.answers;
  return (
    <section class="sw-phone">
      <Header view={view} />
      <Chapter view={view} />
      {mine ? (
        <>
          <Verses answers={mine} />
          {!lobby.screenConnected && <DoneWall lobby={lobby} ids={here(view)} done={view.locked} size="30px" />}
        </>
      ) : (
        <WriteForm view={view} send={send} />
      )}
    </section>
  );
}

// ---------- match ----------

function MatchPlayer({ view, send, lobby }: { view: SWView; send(a: SWAction): void; lobby: Lobby }) {
  const you = view.you!;
  const mine = you.answers ?? [];
  return (
    <section class="sw-phone">
      <Header view={view} />
      <Strip view={view} />
      <p class="sw-lede">{mine.length ? (you.done ? '' : 'Tap any answer a friend matched') : 'You sat out the writing this round'}</p>
      {mine.length > 0 && (
        <div class="sw-words" role="group" aria-label="Your words">
          {mine.map((text, i) => {
            const on = you.matched[i];
            return (
              <button
                key={i}
                type="button"
                class={`sw-plate sw-word${on ? ' is-matched' : ''}${you.done ? ' is-locked' : ''}`}
                aria-pressed={on}
                aria-disabled={you.done}
                onClick={() => {
                  if (you.done) return;
                  send({ type: 'match', word: i, on: !on });
                  if (!on) play('witness', { n: 2 });
                }}
              >
                <span class="sw-word-text">{text}</span>
                <span class="sw-box" aria-hidden="true">
                  {on && <Check size={26} strokeWidth={3.5} />}
                </span>
              </button>
            );
          })}
        </div>
      )}
      {!lobby.screenConnected && <DoneWall lobby={lobby} ids={here(view)} done={view.done} size="26px" />}
      <div class="sw-dock">
        <PointsNote lines={you.why} />
        {mine.length > 0 && (
          <button type="button" class={`btn btn-block ${you.done ? 'btn-ghost' : 'btn-primary'}`} onClick={() => send({ type: 'done', on: !you.done })}>
            {you.done ? 'Done. Tap to undo' : 'Done'}
          </button>
        )}
      </div>
    </section>
  );
}

// ---------- shells ----------

function Player({ view, send, lobby }: PlayerProps<SWView, SWAction>) {
  useSfxCount(view.phase === 'write' ? view.locked.length : view.done.length); // a tick per answer in, then per Done
  // Keyed by round, so a new round always starts with empty inputs.
  if (view.phase === 'write') return <WritePlayer key={view.round} view={view} send={send} lobby={lobby} />;
  if (view.phase === 'match' && view.you) return <MatchPlayer key={view.round} view={view} send={send} lobby={lobby} />;
  return null; // 'done': the shell's podium takes over
}

function Screen({ view, lobby }: ScreenProps<SWView>) {
  useSfxCount(view.phase === 'write' ? view.locked.length : view.done.length);
  const writing = view.phase === 'write';
  return (
    <section class="sw-screen">
      <Header view={view} />
      <div class="sw-stage">
        <Chapter view={view} size="l" />
        {writing ? (
          <p class="sw-stage-hint">Write what the room will write</p>
        ) : (
          <div class="sw-aloud">
            <MessagesSquare size={u(14)} strokeWidth={1.6} aria-hidden="true" />
            <p class="sw-stage-hint">Share your answers aloud!</p>
          </div>
        )}
        <DoneWall lobby={lobby} ids={here(view)} done={writing ? view.locked : view.done} size={u(10)} />
      </div>
    </section>
  );
}

function Rules() {
  return (
    <RulesSheet
      story="There's an old royal rule that a story is proven by two witnesses. Here, an answer only scores if someone else at the ball wrote the same thing! You'll all get the same prompt, jot your answers in secret, and then read them aloud to see who thought alike."
      how={[
        `We play ${ROUNDS} rounds (unless the host changes it), with points carrying across the whole evening. In Game settings, the host can choose the prompt set (${PROMPT_SET_LABELS.join(', ')}).`,
        `A prompt arrives and a ${WRITE_MS / 1000}-second clock starts. Type one or two answers on your phone (up to ${MAX_ANSWER_LEN} characters each). One answer is the steady step; two (the dice row) is a bold gamble.`,
        'Now go around the room and read your answers aloud! Your phone keeps only your own words on screen.',
        'Tap each word that someone else matched—the table agrees together on what counts, so be generous and fair. Your points add up at the bottom as you tap.',
        'Tap Done when you’re set (you can undo it until everyone else is done too). Once the room checks in, on to the next chapter!',
      ]}
      scoring={[
        `One answer matched by another guest: ${POINTS.single} points`,
        `Two answers, both matched: ${POINTS.second} points`,
        `Two answers, only one matched: ${POINTS.half} point`,
        'No match (or no answer): 0 points—better luck next waltz!',
      ]}
      note={`Your words stay private on your phone—never on the big screen. If a guest steps out, the ball keeps rolling without waiting, and matching moves on on its own after a couple of minutes.`}
    />
  );
}

export default { Player, Screen, Rules } satisfies ClientGameModule;
