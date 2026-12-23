// Second Witness UI. Motif: the chapter and its verses, on the playbill. The prompt is a chapter heading
// between gilt rules, answers are gilt-ruled lines, and a temple sits quietly behind the prompt.
//
// Each round has four pages: write (up to three answers), group (every answer, grouped; move yours onto
// the group it really matches, then Done), the reveal (the shared groups turn over, biggest first, with
// who wrote them) and the kindred-spirits board (the five strongest pairs, with a flourish when a new pair
// takes the lead). The header shows the round as dots and, on a phone, your points so far.
import { useEffect, useState } from 'preact/hooks';
import { Check, Link2, PencilLine, Split, Star, Users } from 'lucide-preact';
import { Avatar, DoneWall, PromptCard, RoundDots, RulesSheet, Timer, playerOf, u, useDraft, useSfxCount } from '../../client/kit';
import type { ClientGameModule, PlayerProps, ScreenProps } from '../../client/gameModule';
import type { HowSteps } from '../../client/kit';
import { hostPlayer, hostScreen } from '../../client/cast/withHost';
import { isTold, moment, useHost } from './cast';
import type { Lobby } from '../../shared/types';
// Type-only imports from logic.ts: a value import would pull zod and the game logic into this chunk.
import type { SWAction, SWGroup, SWTwin, SWView } from './logic';
import { normalize } from './match';
import { MATCH_POINTS, MAX_ANSWERS, MAX_ANSWER_LEN, TWIN_BONUS } from './rules';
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
  const you = view.you;
  const sofar = you ? you.banked + you.scored : null;
  const total = view.phase === 'write' ? view.writeMs : view.groupMs;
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
      {view.deadline && <Timer deadline={view.deadline} total={total} urgentAt={view.phase === 'write' ? 10 : 8} quiet={view.phase !== 'write'} />}
    </div>
  );
}

/** The prompt, printed between two gilt rules like a chapter heading. */
function Chapter({ view, size }: { view: SWView; size?: 'l' }) {
  return (
    <PromptCard eyebrow={view.set} size={size ?? 'm'} tone="accent" class="sw-chapter">
      {view.prompt.text}
      <Temple class="sw-watermark" />
    </PromptCard>
  );
}

/** The category shrunk to a one-line strip, once the answers need the room. */
function Strip({ view }: { view: SWView }) {
  return (
    <div class="g-notice sw-strip">
      <Temple class="sw-strip-temple" />
      <span class="sw-strip-text">{view.prompt.text}</span>
    </div>
  );
}

const here = (view: SWView): string[] => view.players.filter((id) => !view.gone.includes(id));
const nameOf = (lobby: Lobby, id: string): string => playerOf(lobby, id)?.name ?? 'Someone';

/** A group's spellings as one line: "Pie / Apple pie". */
const label = (g: SWGroup): string => g.answers.join(' / ');

// ---------- write ----------

function WriteForm({ view, send }: { view: SWView; send(a: SWAction): void }) {
  const [lines, setLines] = useState<string[]>(() => Array.from({ length: MAX_ANSWERS }, (_, i) => view.you?.draft?.[i] ?? ''));
  const trimmed = lines.map((t) => t.trim());
  // The answers that count: filled, and not the same answer twice.
  const list = trimmed.filter((t, i) => t && normalize(t) && trimmed.findIndex((x) => normalize(x) === normalize(t)) === i);
  // Half-typed answers are sent when the page hides and just before time is up, and submitted for you then.
  useDraft(trimmed, (answers) => send({ type: 'draft', round: view.round, answers }), { deadline: view.deadline, isEmpty: (v) => !v.some(Boolean) });
  const lock = (e: Event) => {
    e.preventDefault();
    if (list.length) send({ type: 'submit', round: view.round, answers: list });
  };
  return (
    <>
      <p class="sw-lede">Write what someone else will write</p>
      <form id="sw-form" class="sw-form" onSubmit={lock}>
        {lines.map((val, i) => (
          <label key={i} class="sw-line">
            <span class="sw-vn" aria-hidden="true">
              {i + 1}
            </span>
            <input
              class="input sw-input"
              type="text"
              value={val}
              maxLength={MAX_ANSWER_LEN}
              autocomplete="off"
              autocapitalize="sentences"
              enterkeyhint={i < MAX_ANSWERS - 1 ? 'next' : 'done'}
              aria-label={i === 0 ? 'Answer 1' : `Answer ${i + 1}, optional`}
              onInput={(e) => setLines(lines.map((x, j) => (j === i ? (e.target as HTMLInputElement).value : x)))}
            />
          </label>
        ))}
      </form>
      <div class="sw-dock">
        <button type="submit" form="sw-form" class="btn btn-primary btn-block" disabled={!list.length}>
          {list.length > 1 ? `Submit ${list.length} answers` : 'Submit answer'}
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
          <ol class="sw-verses">
            {mine.map((t, i) => (
              <li key={i} class="g-entry is-on sw-ans">
                <span class="sw-ans-text">{t}</span>
                <Check class="sw-ans-check" size={26} strokeWidth={3} aria-hidden="true" />
              </li>
            ))}
          </ol>
          {!lobby.screenConnected && <DoneWall lobby={lobby} ids={here(view)} done={view.locked} size="30px" />}
        </>
      ) : (
        <WriteForm view={view} send={send} />
      )}
    </section>
  );
}

// ---------- group ----------

function GroupPlayer({ view, send, lobby }: { view: SWView; send(a: SWAction): void; lobby: Lobby }) {
  const you = view.you!;
  const mine = you.answers ?? [];
  // Which of your answers a tap on a group moves.
  const [pick, setPick] = useState(0);
  const at = Math.min(pick, Math.max(0, mine.length - 1));
  const myGroup = you.groups[at];
  const group = view.groups.find((g) => g.id === myGroup);
  const ownGroups = new Set(you.groups);
  return (
    <section class="sw-phone">
      <Header view={view} />
      <Strip view={view} />
      {mine.length ? (
        <>
          <p class="sw-lede">{mine.length > 1 ? 'Pick your answer, then the group it really matches' : 'Tap the group your answer really matches'}</p>
          {mine.length > 1 && (
            <div class="sw-picks" role="radiogroup" aria-label="Your answers">
              {mine.map((t, i) => (
                <button key={i} type="button" role="radio" aria-checked={i === at} class={`sw-pick${i === at ? ' is-on' : ''}`} onClick={() => setPick(i)}>
                  {t}
                </button>
              ))}
            </div>
          )}
          <div class="sw-groups" role="group" aria-label="Every answer, grouped">
            {view.groups.map((g) => {
              const current = g.id === myGroup;
              // Another of your answers is already there: two of yours never share a group.
              const blocked = !current && ownGroups.has(g.id);
              return (
                <button
                  key={g.id}
                  type="button"
                  class={`g-entry sw-group${current ? ' is-on' : ''}${ownGroups.has(g.id) ? ' is-mine' : ''}`}
                  aria-pressed={current}
                  disabled={current || blocked}
                  onClick={() => send({ type: 'join', round: view.round, answer: at, group: g.id })}
                >
                  <span class="sw-group-text">{label(g)}</span>
                  <span class="sw-count" aria-label={`${g.count} wrote it`}>
                    {g.count}
                  </span>
                </button>
              );
            })}
          </div>
          {group && group.count > 1 && (
            <button type="button" class="btn btn-ghost sw-split" onClick={() => send({ type: 'join', round: view.round, answer: at, group: null })}>
              <Split size={18} strokeWidth={2.2} aria-hidden="true" />
              Mine is different: split it off
            </button>
          )}
        </>
      ) : (
        <p class="sw-lede">You sat out this round</p>
      )}
      {!lobby.screenConnected && <DoneWall lobby={lobby} ids={here(view)} done={view.done} size="26px" />}
      {mine.length > 0 && (
        <div class="sw-dock">
          <button type="button" class={`btn btn-block ${you.done ? 'btn-ghost' : 'btn-primary'}`} onClick={() => send({ type: 'done', round: view.round, on: !you.done })}>
            {you.done ? 'Done. Tap to undo' : 'Done'}
          </button>
        </div>
      )}
    </section>
  );
}

// ---------- reveal ----------

/** One turned (or still face-down) group in the reveal list. */
function RevealRow({ g, i, view, lobby, size }: { g: SWGroup; i: number; view: SWView; lobby: Lobby; size: string }) {
  const turned = i < view.shown;
  const shared = g.count > 1;
  return (
    <li class={`g-entry sw-reveal-row${turned ? ' is-turned' : ''}${shared ? ' is-on' : ' is-lone'}${g.count === 2 ? ' is-pair' : ''}`}>
      <span class="sw-group-text">{turned ? label(g) : '…'}</span>
      {turned && g.members && (
        <span class="sw-faces">
          {g.members.map((id) => {
            const p = playerOf(lobby, id);
            return <Avatar key={id} name={p?.name ?? 'Someone'} color={p?.color ?? '#9aa5b1'} size={size} />;
          })}
        </span>
      )}
      {turned && shared && <span class="sw-tag">+{MATCH_POINTS}</span>}
    </li>
  );
}

function RevealPlayer({ view, lobby }: { view: SWView; lobby: Lobby }) {
  const you = view.you!;
  const told = isTold(view);
  const line = !you.answers ? 'You sat out this round' : !told ? 'Watch the answers turn over' : you.scored ? `${you.scored / MATCH_POINTS} of your answers found a witness! +${you.scored}` : 'Nobody shared your answers this time';
  return (
    <section class="sw-phone">
      <Header view={view} />
      <Strip view={view} />
      <p class={`sw-lede${told ? ' sw-told' : ''}`}>{line}</p>
      {!lobby.screenConnected && (
        <ol class="sw-reveal">
          {view.groups.map((g, i) => (
            <RevealRow key={g.id} g={g} i={i} view={view} lobby={lobby} size="26px" />
          ))}
        </ol>
      )}
    </section>
  );
}

// ---------- the kindred-spirits board ----------

/** How a pair moved since the last board: up so many places, new on it, or the same. */
function moved(t: SWTwin, i: number): { text: string; cls: string } {
  if (t.prev === null) return { text: 'New', cls: 'is-new' };
  if (t.prev > i) return { text: `▲ ${t.prev - i}`, cls: 'is-up' };
  if (t.prev < i) return { text: `▼ ${i - t.prev}`, cls: 'is-down' };
  return { text: '', cls: '' };
}

/** The board: the five strongest pairs, each row sliding up from where it stood last round. */
function Board({ view, lobby, size, me }: { view: SWView; lobby: Lobby; size: string; me?: string }) {
  const top = view.board[0]?.bond || 1;
  return (
    <ol class={`sw-board${view.leaderNew ? ' is-new-leader' : ''}`} aria-label="Kindred spirits">
      {view.board.map((t, i) => {
        const m = moved(t, i);
        const mine = me === t.a || me === t.b;
        // A row slides from its old place (or from below the board when it is new).
        const from = (t.prev ?? view.board.length) - i;
        return (
          <li key={`${t.a}|${t.b}`} class={`sw-twin${i === 0 ? ' is-first' : ''}${mine ? ' is-me' : ''}`} style={{ '--from': String(from), '--at': String(i) } as Record<string, string>}>
            <span class="sw-twin-rank">{i + 1}</span>
            <span class="sw-twin-pair">
              {[t.a, t.b].map((id) => {
                const p = playerOf(lobby, id);
                return <Avatar key={id} name={p?.name ?? 'Someone'} color={p?.color ?? '#9aa5b1'} size={size} />;
              })}
              <span class="sw-twin-names">
                {nameOf(lobby, t.a)} &amp; {nameOf(lobby, t.b)}
              </span>
            </span>
            <span class="sw-twin-bond" aria-label={`Bond ${t.bond.toFixed(1)}`}>
              <span class="sw-twin-bar" style={{ '--w': `${Math.round((t.bond / top) * 100)}%` } as Record<string, string>} />
            </span>
            {t.bonus > 0 ? <span class="sw-twin-bonus">+{t.bonus} each</span> : <span class={`sw-twin-move ${m.cls}`}>{m.text}</span>}
          </li>
        );
      })}
    </ol>
  );
}

function boardTitle(view: SWView, lobby: Lobby): string {
  const lead = view.board[0];
  if (!lead) return 'No kindred spirits yet';
  if (view.final) return `Kindred spirits: ${nameOf(lobby, lead.a)} & ${nameOf(lobby, lead.b)}!`;
  if (view.leaderNew) return `New kindred spirits: ${nameOf(lobby, lead.a)} & ${nameOf(lobby, lead.b)}!`;
  return 'Kindred spirits';
}

/** What being the top kindred spirits is worth, shown under every board so the prize is never a surprise. */
function stakeLine(view: SWView): string {
  return view.final ? `The top kindred spirits win +${TWIN_BONUS} points each` : `The top kindred spirits at the end win +${TWIN_BONUS} points each`;
}

function TwinsPlayer({ view, lobby, me }: { view: SWView; lobby: Lobby; me?: string }) {
  const t = view.you?.twin;
  let line = 'No twin for you yet. Keep matching!';
  const bonus = t?.rank != null ? view.board[t.rank]?.bonus ?? 0 : 0;
  if (t?.rank != null) line = `You and ${nameOf(lobby, t.with)} are #${t.rank + 1} kindred spirits${bonus ? `: +${bonus} points each` : ''}`;
  else if (t) line = `Your closest twin: ${nameOf(lobby, t.with)}`;
  return (
    <section class="sw-phone">
      <Header view={view} />
      <p class={`sw-lede sw-told${view.leaderNew ? ' is-new-leader' : ''}`}>{line}</p>
      {!lobby.screenConnected && <Board view={view} lobby={lobby} size="26px" me={me} />}
      <p class="sw-stake">{stakeLine(view)}</p>
    </section>
  );
}

// ---------- shells ----------

function Player({ view, send, lobby, me }: PlayerProps<SWView, SWAction>) {
  useSfxCount(view.phase === 'write' ? view.locked.length : view.done.length); // a tick per answer in, then per Done
  // Keyed by round, so a new round always starts with empty inputs.
  if (view.phase === 'write') return <WritePlayer key={view.round} view={view} send={send} lobby={lobby} />;
  if (view.phase === 'group' && view.you) return <GroupPlayer key={view.round} view={view} send={send} lobby={lobby} />;
  if (view.phase === 'reveal' && view.you) return <RevealPlayer key={view.round} view={view} lobby={lobby} />;
  if (view.phase === 'twins') return <TwinsPlayer key={view.round} view={view} lobby={lobby} me={me} />;
  return null; // 'done': the shell's podium takes over
}

/** The reveal's sounds, on the room's audio device: a chime per shared group (bigger for more). */
function useRevealSounds(view: SWView): void {
  useEffect(() => {
    if (view.phase !== 'reveal' || view.shown < 1) return;
    const g = view.groups[view.shown - 1];
    if (g && g.count > 1) play('witness', { n: g.count });
  }, [view.phase, view.round, view.shown]);
  useEffect(() => {
    if (view.phase === 'twins' && (view.leaderNew || view.final)) play('twins');
  }, [view.phase, view.round]);
}

function Screen({ view, lobby }: ScreenProps<SWView>) {
  useSfxCount(view.phase === 'write' ? view.locked.length : view.done.length);
  useRevealSounds(view);
  return (
    <section class="sw-screen">
      <Header view={view} />
      <div class="sw-stage">
        {view.phase === 'write' || view.phase === 'group' ? <Chapter view={view} size="l" /> : <Strip view={view} />}
        {view.phase === 'write' && (
          <>
            <p class="sw-stage-hint">Write what someone else will write</p>
            <DoneWall lobby={lobby} ids={here(view)} done={view.locked} size={u(10)} />
          </>
        )}
        {view.phase === 'group' && (
          <>
            <ul class="sw-cards" aria-label="Every answer, grouped">
              {view.groups.map((g) => (
                <li key={g.id} class="g-notice sw-card">
                  <span class="sw-card-text">{label(g)}</span>
                  <span class="sw-card-count">{g.count}</span>
                </li>
              ))}
            </ul>
            <DoneWall lobby={lobby} ids={here(view)} done={view.done} size={u(8)} />
          </>
        )}
        {view.phase === 'reveal' && (
          <ol class="sw-reveal">
            {view.groups.map((g, i) => (
              <RevealRow key={g.id} g={g} i={i} view={view} lobby={lobby} size={u(6)} />
            ))}
          </ol>
        )}
        {view.phase === 'twins' && (
          <>
            <p class={`sw-stage-hint sw-verdict is-told${view.leaderNew || view.final ? ' is-new-leader' : ''}`}>{boardTitle(view, lobby)}</p>
            <Board view={view} lobby={lobby} size={u(7)} />
            <p class="sw-stake">{stakeLine(view)}</p>
          </>
        )}
      </div>
    </section>
  );
}

const steps: HowSteps = [
  { icon: PencilLine, text: 'Write up to three answers in secret.' },
  { icon: Link2, text: 'Tap a group that matches your answer.' },
  { icon: Users, text: 'Same answer as someone else? You both score.' },
];

/** What to do right now, per phase (ClientGameModule.now): the same words for everyone. */
const NOW: Record<SWView['phase'], string | null> = {
  write: 'Write up to three answers to the prompt, in secret.',
  group: 'Put your answers with any that mean the same, then tap Done.',
  reveal: 'Watch the answers turn over. Shared answers score.',
  twins: 'See which pairs think most alike.',
  done: null,
};
const now = (view: SWView) => NOW[view.phase];

function Rules() {
  return (
    <RulesSheet
      story="There's an old royal rule that a story is proven by a second witness, and King Mustard insists on it, especially about missing pies. Here, every answer someone else also wrote scores, and the two guests who think most alike become the ball's kindred spirits!"
      how={[
        `Everyone gets the same prompt. Write up to ${MAX_ANSWERS} answers on your phone, in secret.`,
        'Every answer shows up in groups. If yours really matches another group, like "pie" and "apple pie", tap that group.',
        'Tap Done, then watch the answers turn over and the kindred-spirits board change.',
      ]}
      scoring={[
        `Each of your answers that anyone else wrote too scores ${MATCH_POINTS}, however many wrote it.`,
        'Every shared answer builds a bond between the guests who wrote it. It is strongest when only the two of you wrote it.',
        `At the end the top pair of kindred spirits wins a bonus of ${TWIN_BONUS} points each.`,
      ]}
      note="Only you can move your own answers."
    />
  );
}

export default { Player: hostPlayer(Player, useHost), Screen: hostScreen(Screen, useHost), Rules, steps, now, welcome: moment } satisfies ClientGameModule;
