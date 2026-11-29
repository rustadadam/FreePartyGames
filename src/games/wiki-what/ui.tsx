// Wiki-what UI. Motif: the footnote. Answers carry superscript markers, the real answer is cited in
// mono under a hairline, and at the reveal every fake gets a tilted "citation needed" stamp, with its
// author named and its victims shown as punches.
import { useState } from 'preact/hooks';
import { Avatar, PointsNote, RevealStage, RulesSheet, Timer, playerOf, sfx, useDraft, useSfxCount, useSfxCue } from '../../client/kit';
import type { ClientGameModule, PlayerProps, ScreenProps } from '../../client/gameModule';
import type { Lobby } from '../../shared/types';
// Type-only imports from logic.ts: a value import would pull zod and the game logic into this chunk.
import type { RevealOpt, WikiAction, WikiView } from './logic';
import { BONUS_MS, BONUS_PTS, MAX_FAKE_LEN, REVEAL_MS } from './rules';
import { play } from './sfx';
import './ui.css';

const MARKS = ['[1]', '[2]', '[3]', '[4]'];
/** The reveal steps through the four answers in the first part of REVEAL_MS, leaving time to read. */
const STEP_MS = 1_800;

const nameOf = (lobby: Lobby, id: string) => playerOf(lobby, id)?.name ?? 'Someone';
const waitingFor = (view: WikiView) => Math.max(0, view.players.filter((p) => !view.gone.includes(p) && !view.voted.includes(p)).length);

/** Sound (room audio device only): a tick per fake finished or pick made; points at the bonus. */
function useWikiCues(view: WikiView) {
  useSfxCount(view.voted.length);
  useSfxCue(view.phase, (p) => p === 'bonus' && view.bonus?.length && sfx.play('score', { delay: 400 }));
}

function Header({ view, big }: { view: WikiView; big?: boolean }) {
  const total = view.phase === 'write' ? view.writeTotal : view.phase === 'guess' ? view.guessMs : view.phase === 'reveal' ? REVEAL_MS : BONUS_MS;
  const label =
    view.phase === 'write'
      ? big
        ? 'Writing fakes'
        : `Your fakes · ${Math.min(view.you?.written ?? 0, view.each)} of ${view.each} written`
      : view.phase === 'bonus' || view.phase === 'done'
        ? 'Final count'
        : `Question ${view.qi + 1} of ${view.questions}`;
  return (
    <div class="g-spread ww-head">
      <span class="eyebrow">{label}</span>
      {view.you && view.phase !== 'write' && (
        <span class="ww-score">
          <b>{view.you.right}</b> right
        </span>
      )}
      {view.phase !== 'done' && <Timer deadline={view.deadline} total={total} size={big ? 'l' : 'm'} urgentAt={5} quiet={view.phase === 'reveal' || view.phase === 'bonus'} />}
    </div>
  );
}

function Question({ text, big }: { text: string; big?: boolean }) {
  return (
    <div class={`g-panel ww-q${big ? ' ww-q-l' : ''}`}>
      <p class="ww-q-text">{text}</p>
    </div>
  );
}

function Choice({ i, text, state, onPick }: { i: number; text: string; state: 'open' | 'mine' | 'own' | 'locked'; onPick?: () => void }) {
  const tag = state === 'mine' ? 'Your pick' : state === 'own' ? 'Your fake' : null;
  return (
    <button type="button" class={`ww-choice is-${state}`} disabled={state === 'own' || state === 'locked'} onClick={onPick} aria-pressed={state === 'mine'}>
      <sup class="ww-mark">{MARKS[i]}</sup>
      <span class="ww-choice-text">{text}</span>
      {tag && <span class="ww-tag">{tag}</span>}
    </button>
  );
}

function Pills({ ids, lobby, voted, size, label }: { ids: string[]; lobby: Lobby; voted: string[]; size: string; label: string }) {
  return (
    <div class="ww-pills" aria-label={label}>
      {ids.map((id) => {
        const p = playerOf(lobby, id);
        return (
          <span key={id} class={`ww-pill${voted.includes(id) ? ' is-in' : ''}`}>
            <Avatar name={p?.name ?? '?'} color={p?.color ?? '#9aa5b1'} size={size} />
          </span>
        );
      })}
    </div>
  );
}

// ---------- write ----------

function WriteForm({ view, send }: { view: WikiView; send(a: WikiAction): void }) {
  const w = view.you!.write!;
  const [text, setText] = useState(w.draft);
  const t = text.trim();
  // A half-typed fake is sent when the page hides and just before time is up, and submitted for you then.
  useDraft(t, (d) => send({ type: 'draft', q: w.q, text: d }), { deadline: view.deadline });
  const submit = (e: Event) => {
    e.preventDefault();
    if (t) send({ type: 'write', q: w.q, text: t });
  };
  return (
    <>
      <p class="ww-instruct">Write a fake answer that sounds real.</p>
      <Question text={w.text} />
      <form class="ww-dock" onSubmit={submit}>
        <input
          class="input ww-input"
          type="text"
          value={text}
          maxLength={MAX_FAKE_LEN}
          placeholder="Your fake answer"
          autocomplete="off"
          autocapitalize="sentences"
          enterkeyhint="send"
          aria-label="Your fake answer"
          onInput={(e) => setText((e.target as HTMLInputElement).value)}
        />
        <button type="submit" class="btn btn-primary btn-block" disabled={!t}>
          {w.n < view.each ? 'Submit and write the next' : 'Submit fake'}
        </button>
      </form>
    </>
  );
}

// ---------- reveal ----------

/** Fakes first (the ones nobody fell for, then the most convincing), the real answer last. */
function revealOrder(options: RevealOpt[]): number[] {
  const idx = options.map((_, i) => i);
  const fakes = idx.filter((i) => !options[i].truth).sort((a, b) => options[a].pickers.length - options[b].pickers.length);
  return [...fakes, ...idx.filter((i) => options[i].truth)];
}

function RevealCard({ o, i, lobby, me, big }: { o: RevealOpt; i: number; lobby: Lobby; me?: string; big?: boolean }) {
  const mine = me !== undefined && o.pickers.includes(me);
  const who = o.pickers.map((p) => (p === me ? 'you' : nameOf(lobby, p)));
  return (
    <div class={`ww-card ${o.truth ? 'is-truth' : 'is-fake'}${mine ? ' is-mine' : ''}`}>
      {!o.truth && (
        <span class="ww-stamp" aria-hidden="true">
          citation needed
        </span>
      )}
      <p class="ww-card-text">
        <sup class="ww-mark">{MARKS[i]}</sup> {o.text}
      </p>
      <p class="ww-card-by">
        {o.truth ? (
          <span class="ww-real">The real answer</span>
        ) : o.by === null ? (
          'A house fake'
        ) : o.by === me ? (
          'Your fake'
        ) : (
          `${nameOf(lobby, o.by)}'s fake`
        )}
      </p>
      {/* Who picked it, as punches; the names are there for screen readers. */}
      <div class="ww-card-who" aria-label={who.length ? `${o.truth ? 'Found by' : 'Fooled'} ${who.join(', ')}` : o.truth ? 'Nobody found it' : 'Fooled nobody'}>
        {o.pickers.length ? (
          o.pickers.map((id) => {
            const p = playerOf(lobby, id);
            return <Avatar key={id} name={p?.name ?? '?'} color={p?.color ?? '#9aa5b1'} size={big ? '4.6vh' : '28px'} />;
          })
        ) : (
          <span class="ww-none">{o.truth ? 'Nobody found it' : 'Fooled nobody'}</span>
        )}
      </div>
    </div>
  );
}

function Reveal({ view, lobby, me, big }: { view: WikiView; lobby: Lobby; me?: string; big?: boolean }) {
  const r = view.reveal!;
  const order = revealOrder(r.options);
  const items = order.map((i) => <RevealCard key={i} o={r.options[i]} i={i} lobby={lobby} me={me} big={big} />);
  return (
    <div class={`ww-reveal${big ? ' is-l' : ''}`}>
      <RevealStage
        key={view.qi}
        items={items}
        startAt={(view.deadline ?? 0) - REVEAL_MS}
        interval={STEP_MS}
        sound={(step) => {
          const o = r.options[order[step]];
          if (o.truth) play('right');
          else if (o.pickers.length) play('fooled');
          else sfx.play('reveal');
        }}
      />
      <p class="ww-cite">
        Source: Wikipedia, "{r.article}"{r.fact ? <span class="ww-fact"> {r.fact}</span> : null}
      </p>
    </div>
  );
}

// ---------- bonus ----------

function Bonus({ view, lobby, me, big }: { view: WikiView; lobby: Lobby; me?: string; big?: boolean }) {
  const rows = view.bonus ?? [];
  const top = rows.filter((r) => r.pts > 0);
  return (
    <div class={`g-stack ww-bonus${big ? ' is-l' : ''}`}>
      <h2 class="g-title">{top.length ? 'Best eyes for the truth' : 'Nobody found a real answer'}</h2>
      {top.length > 0 && (
        <p class="g-muted">
          Most right guesses: +{BONUS_PTS[0]}, then +{BONUS_PTS[1]}, then +{BONUS_PTS[2]}.
        </p>
      )}
      <ol class="ww-ranks">
        {top.map((r) => {
          const p = playerOf(lobby, r.id);
          return (
            <li key={r.id} class={r.id === me ? 'is-you' : ''}>
              <Avatar name={p?.name ?? '?'} color={p?.color ?? '#9aa5b1'} size={big ? '7vh' : '36px'} />
              <span class="ww-rank-name">
                {p?.name ?? 'Someone'}
                {r.id === me ? ' (you)' : ''}
              </span>
              <span class="ww-rank-right">{r.right} right</span>
              <b class="ww-rank-pts">+{r.pts}</b>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

// ---------- views ----------

function Player({ view, send, lobby, me }: PlayerProps<WikiView, WikiAction>) {
  useWikiCues(view);
  const you = view.you;
  const room = lobby.screenConnected;
  const q = view.q;

  return (
    <section class="g-stack ww-player">
      <Header view={view} />

      {view.phase === 'write' &&
        (you?.write ? (
          <WriteForm key={you.write.q} view={view} send={send} />
        ) : (
          <>
            <h2 class="g-title">Your fakes are in</h2>
            <p class="g-muted">Waiting for {waitingFor(view)} more. Next, everyone tries to pick the real answers.</p>
            {!room && <Pills ids={view.players} lobby={lobby} voted={view.voted} size="28px" label="Who has written all their fakes" />}
          </>
        ))}

      {view.phase === 'guess' && q && (
        <>
          <p class="ww-instruct">{you?.pick != null ? `Picked. You can still change it. Waiting for ${waitingFor(view)} more.` : 'Pick the real answer.'}</p>
          <Question text={q.text} />
          <div class="ww-choices">
            {q.options.map((c, i) => (
              <Choice
                key={i}
                i={i}
                text={c}
                state={you?.own === i ? 'own' : you?.pick === i ? 'mine' : 'open'}
                onPick={() => send({ type: 'pick', choice: i })}
              />
            ))}
          </div>
          {!room && <Pills ids={view.players} lobby={lobby} voted={view.voted} size="28px" label="Who has picked" />}
        </>
      )}

      {view.phase === 'reveal' && q && view.reveal && (
        <>
          {!room && <Question text={q.text} />}
          <Reveal view={view} lobby={lobby} me={me} />
          <PointsNote lines={you?.note ?? []} />
        </>
      )}

      {(view.phase === 'bonus' || view.phase === 'done') && (
        <>
          <Bonus view={view} lobby={lobby} me={me} />
          <PointsNote lines={you?.note ?? []} />
        </>
      )}
    </section>
  );
}

function Screen({ view, lobby }: ScreenProps<WikiView>) {
  useWikiCues(view);
  const q = view.q;
  return (
    <section class="g-stack ww-screen">
      <Header view={view} big />
      {view.phase === 'write' && (
        <div class="g-center">
          <h2 class="g-call">Write your fakes</h2>
          <p class="ww-lede">Everyone is writing fake answers on their phone. Make them sound real.</p>
          <Pills ids={view.players} lobby={lobby} voted={view.voted} size="9vh" label="Who has written all their fakes" />
        </div>
      )}
      {view.phase === 'guess' && q && (
        <div class="ww-stage">
          <Question text={q.text} big />
          <div class="ww-choices ww-choices-l">
            {q.options.map((c, i) => (
              <Choice key={i} i={i} text={c} state="locked" />
            ))}
          </div>
          <Pills ids={view.players} lobby={lobby} voted={view.voted} size="6vh" label="Who has picked" />
        </div>
      )}
      {view.phase === 'reveal' && q && view.reveal && (
        <div class="ww-stage">
          <Question text={q.text} big />
          <Reveal view={view} lobby={lobby} big />
        </div>
      )}
      {(view.phase === 'bonus' || view.phase === 'done') && (
        <div class="g-center">
          <Bonus view={view} lobby={lobby} big />
        </div>
      )}
    </section>
  );
}

function Rules() {
  return (
    <RulesSheet
      story="Somewhere in Wikipedia, every one of these questions has a real, strange answer. Your job is to bury it. Make up answers convincing enough that your friends pick yours instead, and keep your own eyes open for the truth."
      how={[
        'Write: your phone shows you a few questions, one at a time. Write a fake answer for each that sounds like it could be true. You never see the real answer. Every player writes the same number of fakes, and each question gets fakes from three players.',
        'Guess: the questions come back one at a time with four answers: the real one and three fakes. Pick the one you think is real. Your own fake is marked and you cannot pick it. You can change your pick until time runs out.',
        'Reveal: each fake is shown with who wrote it and who fell for it, then the real answer and where it comes from.',
        'If a fake is missing, a ready-made one from the game takes its place.',
      ]}
      scoring={[
        'Every player who picks your fake: +1 for you',
        'Picking the real answer scores nothing by itself, but it counts toward the bonus',
        `At the end, most right picks: +${BONUS_PTS[0]}, second most: +${BONUS_PTS[1]}, third most: +${BONUS_PTS[2]} (ties share a place)`,
      ]}
      note="A fake that happens to match the real answer stays in as its own option, so two answers can read the same. Only one of them is real."
    />
  );
}

export default { Player, Screen, Rules } satisfies ClientGameModule;
