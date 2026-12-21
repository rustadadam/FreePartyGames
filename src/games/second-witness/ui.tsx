// Second Witness UI. Motif: the chapter and its verses, on the playbill. The prompt is a chapter heading
// between gilt rules, answers are gilt-ruled lines, and a temple sits quietly behind the prompt.
//
// Each round has three pages: write (your one answer), group (every answer, grouped; move yours onto the
// group it really matches, then Done) and the reveal (the groups turn over smallest first, with who wrote
// them; the biggest group scores and a lone witness gets King Mustard's soggy pie). The header shows the
// round as dots and, on a phone, your points so far.
import { useEffect, useState } from 'preact/hooks';
import { CakeSlice, Check, Split, Star } from 'lucide-preact';
import { Avatar, DoneWall, PromptCard, RoundDots, RulesSheet, Timer, playerOf, u, useDraft, useSfxCount } from '../../client/kit';
import type { ClientGameModule, PlayerProps, ScreenProps } from '../../client/gameModule';
import { hostPlayer, hostScreen } from '../../client/cast/withHost';
import { isTold, moment, useHost } from './cast';
import type { Lobby } from '../../shared/types';
// Type-only imports from logic.ts: a value import would pull zod and the game logic into this chunk.
import type { SWAction, SWGroup, SWView } from './logic';
import { HERD_POINTS, MAX_ANSWER_LEN } from './rules';
import { play } from './sfx';
import './ui.css';

function Temple({ class: cls }: { class?: string }) {
  return (
    <svg class={`sw-temple${cls ? ` ${cls}` : ''}`} viewBox="0 0 48 54" aria-hidden="true" focusable="false">
      <path fill="currentColor" d="M24 1l3.2 11v18H20.8V12zM8 17l3 9v14H5V26zM40 17l3 9v14h-6V26zM4 36h40v12H4zM1 48h46v5H1z" />
    </svg>
  );
}

function Header({ view, lobby }: { view: SWView; lobby: Lobby }) {
  const you = view.you;
  const sofar = you ? you.banked + you.scored : null;
  const total = view.phase === 'write' ? view.writeMs : view.groupMs;
  return (
    <div class="g-spread sw-head">
      <span class="sw-head-id">
        <Temple />
        {view.rounds > 1 && <RoundDots round={view.round} rounds={view.rounds} />}
      </span>
      {view.pie && <PieHolder lobby={lobby} id={view.pie} />}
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

/** Who holds the soggy pie, in the header. */
function PieHolder({ lobby, id }: { lobby: Lobby; id: string }) {
  const name = playerOf(lobby, id)?.name ?? 'Someone';
  return (
    <span class="sw-pie-holder" role="img" aria-label={`${name} holds the soggy pie`}>
      <CakeSlice size={16} strokeWidth={2.2} aria-hidden="true" />
      <span class="sw-pie-name">{name}</span>
    </span>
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

/** A group's spellings as one line: "Pie / Apple pie". */
const label = (g: SWGroup): string => g.answers.join(' / ');

// ---------- write ----------

function WriteForm({ view, send }: { view: SWView; send(a: SWAction): void }) {
  const [a, setA] = useState(view.you?.draft ?? '');
  const ta = a.trim();
  // A half-typed answer is sent when the page hides and just before time is up, and submitted for you then.
  useDraft(ta, (answer) => send({ type: 'draft', round: view.round, answer }), { deadline: view.deadline, isEmpty: (v) => !v });
  const lock = (e: Event) => {
    e.preventDefault();
    if (ta) send({ type: 'submit', round: view.round, answer: ta });
  };
  return (
    <>
      <p class="sw-lede">Write what most of the room will write</p>
      <form id="sw-form" class="sw-form" onSubmit={lock}>
        <input
          class="input sw-input"
          type="text"
          value={a}
          maxLength={MAX_ANSWER_LEN}
          autocomplete="off"
          autocapitalize="sentences"
          enterkeyhint="done"
          aria-label="Your answer"
          onInput={(e) => setA((e.target as HTMLInputElement).value)}
        />
      </form>
      <div class="sw-dock">
        <button type="submit" form="sw-form" class="btn btn-primary btn-block" disabled={!ta}>
          Submit answer
        </button>
      </div>
    </>
  );
}

function WritePlayer({ view, send, lobby }: { view: SWView; send(a: SWAction): void; lobby: Lobby }) {
  const mine = view.you?.answer;
  return (
    <section class="sw-phone">
      <Header view={view} lobby={lobby} />
      <Chapter view={view} />
      {mine ? (
        <>
          <p class="g-entry is-on sw-ans">
            <span class="sw-ans-text">{mine}</span>
            <Check class="sw-ans-check" size={26} strokeWidth={3} aria-hidden="true" />
          </p>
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
  const mine = view.groups.find((g) => g.id === you.group);
  const join = (group: number | null) => send({ type: 'join', round: view.round, group });
  return (
    <section class="sw-phone">
      <Header view={view} lobby={lobby} />
      <Strip view={view} />
      {mine ? (
        <>
          <p class="sw-lede">Tap the group your answer really matches</p>
          <div class="sw-groups" role="group" aria-label="Every answer, grouped">
            {view.groups.map((g) => {
              const yours = g.id === you.group;
              return (
                <button
                  key={g.id}
                  type="button"
                  class={`g-entry sw-group${yours ? ' is-on' : ''}`}
                  aria-pressed={yours}
                  disabled={yours}
                  onClick={() => join(g.id)}
                >
                  <span class="sw-group-text">{label(g)}</span>
                  <span class="sw-count" aria-label={`${g.count} wrote it`}>
                    {g.count}
                  </span>
                </button>
              );
            })}
          </div>
          {mine.count > 1 && (
            <button type="button" class="btn btn-ghost sw-split" onClick={() => join(null)}>
              <Split size={18} strokeWidth={2.2} aria-hidden="true" />
              Mine is different: split it off
            </button>
          )}
        </>
      ) : (
        <p class="sw-lede">You sat out this round</p>
      )}
      {!lobby.screenConnected && <DoneWall lobby={lobby} ids={here(view)} done={view.done} size="26px" />}
      {mine && (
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
  const herd = view.herd.includes(g.id);
  const lone = g.count === 1 && view.lone.length > 0;
  const pie = view.pieNew && g.members?.[0] === view.pie && g.count === 1;
  return (
    <li class={`g-entry sw-reveal-row${turned ? ' is-turned' : ''}${herd ? ' is-on' : ''}${lone ? ' is-lone' : ''}`}>
      <span class="sw-group-text">{turned ? label(g) : '…'}</span>
      {turned && g.members && (
        <span class="sw-faces">
          {g.members.map((id) => {
            const p = playerOf(lobby, id);
            return <Avatar key={id} name={p?.name ?? 'Someone'} color={p?.color ?? '#9aa5b1'} size={size} />;
          })}
        </span>
      )}
      {herd && <span class="sw-tag">+{HERD_POINTS}</span>}
      {pie && <CakeSlice class="sw-tag sw-tag-pie" size={22} strokeWidth={2.2} aria-label="The soggy pie" />}
    </li>
  );
}

/** What the round came to, in a line: the pie, else the herd. */
function verdict(view: SWView, lobby: Lobby): string {
  const name = (id: string) => playerOf(lobby, id)?.name ?? 'Someone';
  if (view.pieNew && view.pie) return `${name(view.pie)} gets the soggy pie!`;
  if (!view.herd.length) return view.lone.length ? 'All alone, every one. No herd this round' : '';
  return view.lone.length > 1 ? 'The herd scores. Too many lone witnesses: the pie stays put' : 'The herd scores!';
}

function RevealPlayer({ view, lobby }: { view: SWView; lobby: Lobby }) {
  const you = view.you!;
  const told = isTold(view);
  let line = 'Watch the groups turn over';
  if (told) {
    // The pie only moves when exactly one guest is alone, so being alone then means it's yours.
    if (view.pieNew && view.groups.some((g) => g.id === you.group && g.count === 1)) line = 'You get the soggy pie!';
    else if (you.scored) line = `You're in the herd! +${you.scored}`;
    else if (you.answer) line = 'Not the biggest group this time';
    else line = 'You sat out this round';
  }
  return (
    <section class="sw-phone">
      <Header view={view} lobby={lobby} />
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

// ---------- shells ----------

function Player({ view, send, lobby }: PlayerProps<SWView, SWAction>) {
  useSfxCount(view.phase === 'write' ? view.locked.length : view.done.length); // a tick per answer in, then per Done
  // Keyed by round, so a new round always starts with an empty input.
  if (view.phase === 'write') return <WritePlayer key={view.round} view={view} send={send} lobby={lobby} />;
  if (view.phase === 'group' && view.you) return <GroupPlayer key={view.round} view={view} send={send} lobby={lobby} />;
  if (view.phase === 'reveal' && view.you) return <RevealPlayer key={view.round} view={view} lobby={lobby} />;
  return null; // 'done': the shell's podium takes over
}

/** The reveal's sounds, on the room's audio device: a chime per group (bigger for more), then the pie. */
function useRevealSounds(view: SWView): void {
  useEffect(() => {
    if (view.phase !== 'reveal' || view.shown < 1) return;
    const g = view.groups[view.shown - 1];
    if (g && g.count > 1) play('witness', { n: g.count });
  }, [view.phase, view.round, view.shown]);
  const told = isTold(view);
  useEffect(() => {
    if (told && view.pieNew) play('pie');
  }, [told, view.round]);
}

function Screen({ view, lobby }: ScreenProps<SWView>) {
  useSfxCount(view.phase === 'write' ? view.locked.length : view.done.length);
  useRevealSounds(view);
  const told = isTold(view);
  return (
    <section class="sw-screen">
      <Header view={view} lobby={lobby} />
      <div class="sw-stage">
        {view.phase === 'reveal' ? <Strip view={view} /> : <Chapter view={view} size="l" />}
        {view.phase === 'write' && (
          <>
            <p class="sw-stage-hint">Write what most of the room will write</p>
            <DoneWall lobby={lobby} ids={here(view)} done={view.locked} size={u(10)} />
          </>
        )}
        {view.phase === 'group' && (
          <>
            <ul class="sw-board" aria-label="Every answer, grouped">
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
          <>
            <ol class="sw-reveal">
              {view.groups.map((g, i) => (
                <RevealRow key={g.id} g={g} i={i} view={view} lobby={lobby} size={u(6)} />
              ))}
            </ol>
            <p class={`sw-stage-hint sw-verdict${told ? ' is-told' : ''}`}>{told ? verdict(view, lobby) : ''}</p>
          </>
        )}
      </div>
    </section>
  );
}

function Rules() {
  return (
    <RulesSheet
      story="There's an old royal rule that a story is proven by witnesses, and King Mustard insists on it, especially about missing pies. Here, the most popular answer wins the day, and whoever thinks of something nobody else did gets the King's soggy pie!"
      how={[
        'Everyone gets the same prompt. Write one answer on your phone, in secret.',
        'Every answer shows up in groups. If yours really matches another group, like "pie" and "apple pie", tap that group.',
        'Tap Done, then watch the groups turn over, smallest first.',
      ]}
      scoring={[
        `Everyone in the biggest group scores ${HERD_POINTS}. A tie for biggest? They all score.`,
        'Alone with your answer? You get the soggy pie, unless someone else is alone too.',
        'Whoever holds the pie at the end can\'t take the crown, whatever their points!',
      ]}
      note="Only you can move your own answer."
    />
  );
}

export default { Player: hostPlayer(Player, useHost), Screen: hostScreen(Screen, useHost), Rules, welcome: moment } satisfies ClientGameModule;
