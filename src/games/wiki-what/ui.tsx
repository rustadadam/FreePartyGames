// Wiki-what UI. Motif: the footnote. Answers carry superscript markers, the real answer is cited in
// mono under a hairline, and at the reveal every fake gets a tilted "citation needed" stamp, with its
// author named and its victims shown as punches.
import { useEffect, useRef, useState } from 'preact/hooks';
import { ArrowRight, Check, Clock, Library, Pencil, Trophy, UserX, Users, X } from 'lucide-preact';
import { Avatar, DoneWall, LookUp, PointsNote, RevealStage, RoundDots, RulesSheet, Timer, playerOf, sfx, u, useDraft, useServerNow, useSfxCount } from '../../client/kit';
import type { ClientGameModule, PlayerProps, ScreenProps } from '../../client/gameModule';
import type { Lobby } from '../../shared/types';
// Type-only imports from logic.ts: a value import would pull zod and the game logic into this chunk.
import type { RevealOpt, WikiAction, WikiView } from './logic';
import { BONUS_MS, BONUS_PTS, MAX_FAKE_LEN, bonusDelays } from './rules';
import { play } from './sfx';
import './ui.css';

const MARKS = ['[1]', '[2]', '[3]', '[4]'];
const revealStepMs = (revealMs: number, count: number) => Math.max(400, Math.round((revealMs * 0.6) / Math.max(1, count)));

const nameOf = (lobby: Lobby, id: string) => playerOf(lobby, id)?.name ?? 'Someone';
const colorOf = (lobby: Lobby, id: string) => playerOf(lobby, id)?.color ?? '#9aa5b1';
const activeIds = (view: WikiView) => view.players.filter((id) => !view.gone.includes(id));

/** Sound (room audio device only): a tick per fake finished or pick made. */
function useWikiCues(view: WikiView) {
  useSfxCount(view.voted.length);
}

/** Where we are, as symbols: a dot per fake while writing, a dot per question after, a trophy at the end. */
function Header({ view, big }: { view: WikiView; big?: boolean }) {
  const total = view.phase === 'write' ? view.writeTotal : view.phase === 'guess' ? view.guessMs : view.phase === 'reveal' ? view.revealMs : BONUS_MS;
  const dots = big ? u(1.8) : undefined;
  let lead = null;
  if (view.phase === 'write') {
    if (!big && view.each > 1) lead = <RoundDots round={Math.min((view.you?.written ?? 0) + 1, view.each)} rounds={view.each} noun="Fake" size={dots} />;
  } else if (view.phase === 'bonus' || view.phase === 'done') {
    lead = <Trophy class="ww-trophy" aria-label="Final count" />;
  } else {
    lead = <RoundDots round={view.qi + 1} rounds={view.questions} noun="Question" size={dots} />;
  }
  return (
    <div class="g-spread ww-head">
      <span class="ww-lead-row">{lead}</span>
      {view.phase !== 'done' && <Timer deadline={view.deadline} total={total} size={big ? 'l' : 'm'} urgentAt={5} quiet={view.phase === 'reveal' || view.phase === 'bonus'} />}
    </div>
  );
}

function Question({ text, big, small }: { text: string; big?: boolean; small?: boolean }) {
  return (
    <div class={`g-panel ww-q${big ? ' ww-q-l' : ''}${small ? ' ww-q-s' : ''}`}>
      <p class="ww-q-text">{text}</p>
    </div>
  );
}

/** One answer. On the phone it is a button; on the TV it is a big numbered tile. */
function Choice({ i, text, state, onPick }: { i: number; text: string; state: 'open' | 'mine' | 'own' | 'locked'; onPick?: () => void }) {
  return (
    <button type="button" class={`ww-choice is-${state}`} disabled={state === 'own' || state === 'locked'} onClick={onPick} aria-pressed={state === 'mine'}>
      <sup class="ww-mark">{MARKS[i]}</sup>
      <span class="ww-choice-text">{text}</span>
      {state === 'mine' && <Check class="ww-choice-icon" strokeWidth={3} aria-label="Your pick" />}
      {state === 'own' && <Pencil class="ww-choice-icon" aria-label="Your fake" />}
    </button>
  );
}


// ---------- write ----------

function WriteForm({ view, send }: { view: WikiView; send(a: WikiAction): void }) {
  const w = view.you!.write!;
  const [text, setText] = useState(w.draft);
  const t = text.trim();
  const last = w.n >= view.each;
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
          enterkeyhint={last ? 'done' : 'next'}
          aria-label="Your fake answer"
          onInput={(e) => setText((e.target as HTMLInputElement).value)}
        />
        <button type="submit" class="btn btn-primary btn-block ww-next" disabled={!t}>
          {last ? (
            <>
              <Check aria-hidden="true" /> Done
            </>
          ) : (
            <>
              Next <ArrowRight aria-hidden="true" />
            </>
          )}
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

/** Who wrote the fake: a big punch (the TV) or a small one; the real answer gets a check; a house fake a shelf of books. */
function CardLead({ o, lobby, big }: { o: RevealOpt; lobby: Lobby; big?: boolean }) {
  if (o.truth)
    return (
      <span class="ww-lead ww-lead-real" role="img" aria-label="The real answer">
        <Check strokeWidth={3} />
      </span>
    );
  if (o.by === null)
    return (
      <span class="ww-lead ww-lead-house" role="img" aria-label="A house fake">
        <Library />
      </span>
    );
  return (
    <span class="ww-lead" role="img" aria-label={`${nameOf(lobby, o.by)}'s fake`}>
      <Avatar name={nameOf(lobby, o.by)} color={colorOf(lobby, o.by)} size={big ? u(5.2) : '36px'} />
    </span>
  );
}

function RevealCard({ o, i, lobby, me, big }: { o: RevealOpt; i: number; lobby: Lobby; me?: string; big?: boolean }) {
  const mine = me !== undefined && o.by === me;
  const who = o.pickers.map((p) => (p === me ? 'you' : nameOf(lobby, p)));
  const fooled = `${o.truth ? 'Found by' : 'Fooled'} ${who.join(', ')}`;
  return (
    <div class={`ww-card ${o.truth ? 'is-truth' : 'is-fake'}${mine ? ' is-mine' : ''}`}>
      <CardLead o={o} lobby={lobby} big={big} />
      <p class="ww-card-text">
        <sup class="ww-mark">{MARKS[i]}</sup> {o.text}
      </p>
      {big ? (
        // The TV: the players who fell for it, as punches. Nothing when nobody did.
        <div class="ww-card-who" aria-label={who.length ? fooled : o.truth ? 'Nobody found it' : 'Fooled nobody'}>
          {o.pickers.map((id) => (
            <Avatar key={id} name={nameOf(lobby, id)} color={colorOf(lobby, id)} size={u(4)} />
          ))}
        </div>
      ) : (
        <span class="ww-count" role="img" aria-label={who.length ? fooled : o.truth ? 'Nobody found it' : 'Fooled nobody'}>
          <Users aria-hidden="true" /> {o.pickers.length}
        </span>
      )}
      {!o.truth && (
        <span class="ww-stamp" aria-hidden="true">
          citation needed
        </span>
      )}
    </div>
  );
}

/** With a TV, a phone always shows X/Checkmark above your selected answer, plus your fake below if you wrote one. */
function MyResult({ view, lobby, me }: { view: WikiView; lobby: Lobby; me?: string }) {
  const r = view.reveal!;
  const own = view.you?.own ?? null;
  const pick = view.you?.pick ?? null;
  const picked = pick !== null ? (r.options[pick] ?? null) : null;
  const mine = own !== null ? r.options[own] : null;
  const n = mine ? mine.pickers.length : 0;
  // Hold the verdict until the TV has reached the real answer, so the phone never spoils the reveal.
  const now = useServerNow(250);
  const stepMs = revealStepMs(view.revealMs, r.options.length);
  const tvAtTruth = now >= (view.deadline ?? 0) - view.revealMs + (r.options.length - 1) * stepMs;
  if (!tvAtTruth) return <LookUp lobby={lobby} words="Look at the screen" />;
  const pickMeta = picked
    ? picked.truth
      ? 'Real answer'
      : picked.by
        ? `${nameOf(lobby, picked.by)}’s fake`
        : 'House fake'
    : 'No answer picked';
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
        <div class={`ww-picked-card${picked?.truth ? ' is-truth' : ''}`}>
          <span class="eyebrow">Your answer · {pickMeta}</span>
          {picked ? (
            <p class="ww-picked-text">
              <sup class="ww-mark">{MARKS[pick!]}</sup> {picked.text}
            </p>
          ) : (
            <p class="g-muted ww-picked-text">Time ran out before you picked.</p>
          )}
        </div>
      </div>
      {mine && (
        <div class="ww-card is-fake is-mine ww-card-mine">
          <span class="ww-lead" role="img" aria-label="Your fake">
            <Avatar name={nameOf(lobby, me ?? '')} color={colorOf(lobby, me ?? '')} size="44px" />
          </span>
          <p class="ww-card-text">
            <span class="eyebrow ww-mine-tag">Your fake · </span>
            <sup class="ww-mark">{MARKS[own!]}</sup> {mine.text}
          </p>
          {n > 0 ? (
            <b class="ww-plus" aria-label={`Your fake fooled ${n}`}>
              +{n}
            </b>
          ) : (
            <UserX class="ww-nobody" aria-label="Fooled nobody" />
          )}
          {n > 0 && (
            <ul class="ww-mine-pickers" aria-label="Players fooled">
              {mine.pickers.map((id) => (
                <li key={id} class="ww-picker-chip">
                  <Avatar name={nameOf(lobby, id)} color={colorOf(lobby, id)} size="24px" />
                  <span>{nameOf(lobby, id)}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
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
        startAt={(view.deadline ?? 0) - view.revealMs}
        interval={revealStepMs(view.revealMs, r.options.length)}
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

type BonusRow = NonNullable<WikiView['bonus']>[number];

function BonusLine({ r, lobby, me, big, named = true }: { r: BonusRow; lobby: Lobby; me?: string; big?: boolean; named?: boolean }) {
  return (
    <li class={r.id === me ? 'is-you' : ''}>
      <Avatar name={nameOf(lobby, r.id)} color={colorOf(lobby, r.id)} size={big ? u(7) : '44px'} />
      {named ? <span class="ww-rank-name">{nameOf(lobby, r.id)}</span> : <span />}
      <span class="ww-rank-right" role="img" aria-label={`${r.right} right`}>
        <Check strokeWidth={3} /> {r.right}
      </span>
      <b class="ww-rank-pts">+{r.pts}</b>
    </li>
  );
}

/** The TV, or a phone with no TV, shows a top-anchored last-to-first stack; a phone with a TV shows its own line once revealed. */
function Bonus({ view, lobby, me, big, own }: { view: WikiView; lobby: Lobby; me?: string; big?: boolean; own?: boolean }) {
  const top = (view.bonus ?? []).filter((r) => r.pts > 0);
  // Reveal order: lowest bonus scorer first, winner last.
  const order = [...top].reverse();
  const delays = bonusDelays(order.length);
  const now = useServerNow(100);
  let step = -1;
  if (order.length) {
    if (view.phase === 'done' || !view.deadline) {
      step = order.length - 1;
    } else {
      const elapsed = now - (view.deadline - BONUS_MS);
      step = 0;
      for (let i = 1; i < delays.length; i++) {
        if (elapsed >= delays[i]) step = i;
      }
    }
  }
  const prev = useRef(-1);
  useEffect(() => {
    if (step <= prev.current || step < 0 || !order.length) return;
    const isFresh = view.phase === 'bonus' && view.deadline && now - (view.deadline - BONUS_MS) < (delays[step] ?? 0) + 1200;
    if (isFresh && step < order.length) {
      const row = order[step];
      if (step === order.length - 1) sfx.play('winner');
      else sfx.play('award', { pitch: row.pts === BONUS_PTS[1] ? 2 : 0 });
    }
    prev.current = step;
  }, [step]);

  const mine = top.find((r) => r.id === me);
  const mineIdx = mine ? order.indexOf(mine) : -1;
  if (own) {
    return mine && step >= mineIdx ? (
      <ol class="ww-ranks ww-ranks-own">
        <BonusLine r={mine} lobby={lobby} me={me} named={false} />
      </ol>
    ) : (
      <LookUp lobby={lobby} words="Look at the screen" />
    );
  }
  // Top-anchored stack: each newly revealed row goes to the top, pushing earlier rows down.
  const visible = step >= 0 ? order.slice(0, step + 1).reverse() : [];
  return (
    <div class={`g-stack ww-bonus${big ? ' is-l' : ''}`}>
      <h2 class="g-title">{top.length ? 'Best eyes for the truth' : 'Nobody found a real answer'}</h2>
      <ol class="ww-ranks">
        {visible.map((r) => (
          <BonusLine key={r.id} r={r} lobby={lobby} me={me} big={big} />
        ))}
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
            {room ? <LookUp lobby={lobby} words={you ? 'Fakes are in' : undefined} /> : <h2 class="g-title">{you ? 'Fakes are in' : 'Writing fakes'}</h2>}
            {!room && <DoneWall lobby={lobby} ids={activeIds(view)} done={view.voted} size="36px" />}
          </>
        ))}

      {view.phase === 'guess' && q && (
        <>
          <p class="ww-instruct">Pick the real answer.</p>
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
          {!room && <DoneWall lobby={lobby} ids={activeIds(view)} done={view.voted} size="32px" />}
        </>
      )}

      {view.phase === 'reveal' && q && view.reveal && (
        <>
          {room ? (
            <MyResult view={view} lobby={lobby} me={me} />
          ) : (
            <>
              <Question text={q.text} />
              <Reveal view={view} lobby={lobby} me={me} />
              <PointsNote lines={you?.note ?? []} />
            </>
          )}
        </>
      )}

      {(view.phase === 'bonus' || view.phase === 'done') && <Bonus view={view} lobby={lobby} me={me} own={room} />}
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
        <div class="g-center ww-write-tv">
          <h2 class="g-call">Write your fakes</h2>
          <DoneWall lobby={lobby} ids={activeIds(view)} done={view.voted} size={u(10)} />
        </div>
      )}
      {view.phase === 'guess' && q && (
        <div class="ww-stage ww-stage-guess">
          <Question text={q.text} big />
          <div class="ww-choices ww-choices-l" style={{ '--cols': q.options.length <= 1 ? 1 : q.options.length <= 4 ? 2 : 3 }}>
            {q.options.map((c, i) => (
              <Choice key={i} i={i} text={c} state="locked" />
            ))}
          </div>
          <DoneWall lobby={lobby} ids={activeIds(view)} done={view.voted} size={u(6)} />
        </div>
      )}
      {view.phase === 'reveal' && q && view.reveal && (
        <div class="ww-stage ww-stage-reveal">
          <Question text={q.text} big small />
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
