// Alphabet Soup UI. Motif: the bowl. Letters float like soup noodles, in the group's color, in a
// panel shaped like a bowl; on the TV each group is a bowl card that fills when it solves.
//
// The phone is deliberately plain: page one is your letters and one Guess button; the guess box is
// its own step (like cracked-cookbook's NameStep), so the letters never share a page with the keyboard.
import { useState } from "preact/hooks";
import { ArrowLeft, Check, Clock, Flame, Snowflake, Tv } from "lucide-preact";
import {
  Avatar,
  PointsNote,
  RevealStage,
  RoundDots,
  RulesSheet,
  Timer,
  playerOf,
  u,
  useSfxCue,
  type PointsLine,
} from "../../client/kit";
import type {
  ClientGameModule,
  PlayerProps,
  ScreenProps,
} from "../../client/gameModule";
import type { Lobby } from "../../shared/types";
// Type-only imports from logic.ts: a value import would pull zod and the game logic into this chunk.
import type { ASAction, ASView, GroupView } from "./logic";
import {
  FIRST_BONUS,
  GROUP_COLORS,
  MAX_WORD,
  REVEAL_MS,
  ROUND_MS,
} from "./rules";
import { play } from "./sfx";
import "./ui.css";

const colorOf = (i: number) => GROUP_COLORS[i] ?? GROUP_COLORS[0];
const grp = (i: number) => ({ "--grp": colorOf(i).hex });
const ordinal = (n: number) =>
  `${n}${n % 10 === 1 && n % 100 !== 11 ? "st" : n % 10 === 2 && n % 100 !== 12 ? "nd" : n % 10 === 3 && n % 100 !== 13 ? "rd" : "th"}`;

/** Solved groups by place, then the ones that ran out of time. */
const byPlace = (groups: GroupView[]) =>
  groups
    .map((g, i) => ({ g, i }))
    .sort((a, b) => (a.g.place ?? 99) - (b.g.place ?? 99));

/** Why a group earned its points: seconds left, plus the first-to-solve bonus. */
function pointsLines(g: GroupView): PointsLine[] {
  if (!g.solved) return [];
  const bonus = g.place === 1 ? FIRST_BONUS : 0;
  const lines: PointsLine[] = [{ pts: g.points - bonus, why: "seconds left" }];
  if (bonus) lines.push({ pts: bonus, why: "first to solve" });
  return lines;
}

/** Round dots, and the clock while the round is on. */
function Header({ view, size }: { view: ASView; size?: string }) {
  return (
    <div class="g-spread as-head">
      <RoundDots round={view.round} rounds={view.rounds} size={size} />
      {view.phase === "play" ? (
        <Timer deadline={view.deadline} total={view.roundMs} urgentAt={10} />
      ) : null}
    </div>
  );
}

/** A check for a group that solved, a clock for one that ran out of time. */
function Status({ solved }: { solved: boolean }) {
  return solved ? (
    <Check class="as-status is-solved" strokeWidth={3.5} aria-label="Solved" />
  ) : (
    <Clock class="as-status" strokeWidth={3} aria-label="Out of time" />
  );
}

/** Letters floating in the soup: one tile each, bobbing out of step. */
function Noodles({
  letters,
  size,
}: {
  letters: string[];
  size?: "s" | "l" | "tv";
}) {
  return (
    <div
      class={`as-noodles${size ? ` is-${size}` : ""}`}
      style={{ "--n": letters.length }}
      aria-label={letters.join(" ").toUpperCase()}
    >
      {letters.map((c, i) => (
        <span
          key={`${i}${c}`}
          class="as-noodle"
          style={{ "--i": i }}
          aria-hidden="true"
        >
          {c.toUpperCase()}
        </span>
      ))}
    </div>
  );
}

/** Blank slots, one per letter of the word. */
function Slots({
  len,
  filled,
  class: cls,
}: {
  len: number;
  filled?: string;
  class?: string;
}) {
  return (
    <div
      class={`as-slots${cls ? ` ${cls}` : ""}`}
      style={{ "--n": len }}
      aria-hidden="true"
    >
      {Array.from({ length: len }, (_, i) => (
        <span
          key={i}
          class={`as-slot${filled && i === filled.length ? " is-next" : ""}`}
        >
          {filled?.[i]?.toUpperCase() ?? ""}
        </span>
      ))}
    </div>
  );
}

// ---------- phone ----------

/** Step two: the guess. One slot per letter, a Guess button, and a way back to the letters. */
function GuessStep({
  view,
  send,
  onBack,
}: {
  view: ASView;
  send(a: ASAction): void;
  onBack(): void;
}) {
  const [text, setText] = useState("");
  const fb = view.you?.feedback ?? null;
  useSfxCue(fb?.n ?? null, () => play("miss"));
  const len = view.wordLen;
  const ready = text.length === len;
  const submit = (e: Event) => {
    e.preventDefault();
    if (!ready) return;
    send({ type: "guess", word: text });
    setText("");
  };
  return (
    <section
      class="as-phone as-guess-page"
      style={
        view.you?.group != null
          ? grp(view.groups[view.you.group].color)
          : undefined
      }
    >
      <Header view={view} />
      <form class="as-guess" onSubmit={submit}>
        <div class="as-feedback-slot">
          {fb && (
            <p
              key={fb.n}
              class={`as-feedback is-${fb.verdict === "wrong" ? "warm" : "cold"}`}
              role="status"
            >
              {fb.verdict === "wrong" ? (
                <Flame strokeWidth={2.5} aria-hidden="true" />
              ) : (
                <Snowflake strokeWidth={2.5} aria-hidden="true" />
              )}
              <span>{fb.guess.toUpperCase()}</span>
              <span class="sr-only">
                {fb.verdict === "wrong"
                  ? " uses your group’s letters, but it isn’t the word."
                  : " doesn’t use your group’s letters."}
              </span>
            </p>
          )}
        </div>
        <label class="as-entry">
          <Slots len={len} filled={text} />
          <input
            class="as-input"
            type="text"
            value={text}
            maxLength={len}
            autoFocus
            autocomplete="off"
            autocapitalize="characters"
            autocorrect="off"
            spellcheck={false}
            enterkeyhint="send"
            aria-label={`Your group's ${len}-letter word`}
            onInput={(e) => {
              const v = Array.from((e.target as HTMLInputElement).value)
                .filter((c) => /\p{L}/u.test(c))
                .join("")
                .slice(0, len);
              (e.target as HTMLInputElement).value = v;
              setText(v);
            }}
          />
        </label>
        <div class="as-guess-btns">
          <button
            type="button"
            class="btn as-back"
            aria-label="Back to your letters"
            onClick={onBack}
          >
            <ArrowLeft aria-hidden="true" />
          </button>
          <button
            type="submit"
            class="btn btn-primary as-go"
            disabled={!ready}
            data-must-see
          >
            Guess
          </button>
        </div>
      </form>
    </section>
  );
}

function Solved({
  view,
  lobby,
  me,
}: {
  view: ASView;
  lobby: Lobby;
  me: string;
}) {
  const you = view.you!;
  const g = view.groups[you.group!];
  const waiting = view.groups.filter((x) => !x.solved);
  const by =
    you.solvedBy === me
      ? "You typed it."
      : `${playerOf(lobby, you.solvedBy)?.name ?? "A teammate"} typed it.`;
  return (
    <>
      <div class="as-solved" style={grp(g.color)}>
        <p class="eyebrow">Solved · {ordinal(g.place ?? 1)} place</p>
        <Noodles letters={(you.word ?? "").split("")} size="s" />
        <p class="as-solved-pts">+{g.points}</p>
        <p class="as-solved-by">{by}</p>
      </div>
      {waiting.length > 0 && (
        <div class="as-waiting">
          <p class="g-muted">Still stirring:</p>
          <div class="as-dots">
            {waiting.map((x) => (
              <span key={x.color} class="as-dot" style={grp(x.color)}>
                {colorOf(x.color).name}
              </span>
            ))}
          </div>
        </div>
      )}
    </>
  );
}

function PlayPhone({ view, send, lobby, me }: PlayerProps<ASView, ASAction>) {
  const [guessing, setGuessing] = useState(false);
  const you = view.you;
  useSfxCue(you?.word ?? null, () => play("solved"));
  if (!you || you.group === null) {
    return (
      <section class="as-phone">
        <Header view={view} />
        <p class="g-call as-sitout">You'll be dealt in next round.</p>
      </section>
    );
  }
  const g = view.groups[you.group];
  if (g.solved) {
    return (
      <section class="as-phone">
        <Header view={view} />
        <Solved view={view} lobby={lobby} me={me} />
      </section>
    );
  }
  if (guessing)
    return (
      <GuessStep view={view} send={send} onBack={() => setGuessing(false)} />
    );
  return (
    <section class="as-phone" style={grp(g.color)}>
      <Header view={view} />
      <div class="as-bowl">
        {/* The one place the color is named: colour-blind players need the word. */}
        <p class="as-you">{colorOf(g.color).name}</p>
        {you.letters.length ? (
          <Noodles letters={you.letters} />
        ) : (
          <p class="as-handed">Your letters went to a teammate.</p>
        )}
      </div>
      <div class="as-dock">
        <button
          type="button"
          class="btn btn-primary btn-block"
          data-must-see
          onClick={() => setGuessing(true)}
        >
          Guess
        </button>
      </div>
    </section>
  );
}

/** Reveal on a phone. With a TV, only your own word, big; without one, every group, compactly. */
function RevealPhone({
  view,
  lobby,
  me,
}: {
  view: ASView;
  lobby: Lobby;
  me: string;
}) {
  const mine = view.you?.group ?? null;
  const mg = mine !== null ? view.groups[mine] : null;
  const tv = lobby.screenConnected;
  if (tv && !mg) {
    return (
      <section class="as-phone">
        <Header view={view} />
        <div class="as-lookup">
          <Tv aria-hidden="true" />
          <p class="g-call">Watch the screen</p>
        </div>
      </section>
    );
  }
  const note = mg ? (
    <PointsNote
      lines={pointsLines(mg)}
      total={pointsLines(mg).length > 1 ? mg.points : undefined}
    />
  ) : null;
  if (tv && mg) {
    return (
      <section class="as-phone" style={grp(mg.color)}>
        <Header view={view} />
        <div class="as-mine">
          <Noodles letters={(mg.word ?? "").split("")} size="l" />
          <Status solved={mg.solved} />
        </div>
        {note}
      </section>
    );
  }
  return (
    <section class="as-phone">
      <Header view={view} />
      <ol class="as-results">
        {byPlace(view.groups).map(({ g, i }) => (
          <li
            key={i}
            class={`as-result${i === mine ? " is-you" : ""}`}
            style={grp(g.color)}
            aria-current={i === mine ? "true" : undefined}
          >
            <span class="as-result-word">{(g.word ?? "").toUpperCase()}</span>
            <Status solved={g.solved} />
          </li>
        ))}
      </ol>
      {note}
    </section>
  );
}

function Player(props: PlayerProps<ASView, ASAction>) {
  if (props.view.phase === "play") return <PlayPhone {...props} />;
  if (props.view.phase === "reveal")
    return <RevealPhone view={props.view} lobby={props.lobby} me={props.me} />;
  return null; // 'done': the shell's podium takes over
}

// ---------- screen ----------

/** One card per group: its color, one blank slot per letter, one dot per person. */
function Bowls({ view }: { view: ASView }) {
  return (
    <div class="as-bowls" style={{ "--cards": view.groups.length }}>
      {view.groups.map((g, i) => (
        <div
          key={i}
          class={`as-tvbowl${g.solved ? " is-solved" : ""}`}
          style={grp(g.color)}
        >
          <span class="as-tvbowl-name">{colorOf(g.color).name}</span>
          {g.solved ? (
            <div class="as-tvbowl-done">
              <Check strokeWidth={3.5} aria-label="Solved" />
              <span class="as-tvbowl-mark">{ordinal(g.place!)}</span>
              <span class="as-tvbowl-pts">+{g.points}</span>
            </div>
          ) : (
            <Slots len={view.wordLen} class="as-tvslots" />
          )}
          <div
            class="as-tvbowl-people"
            role="img"
            aria-label={`${g.size} people`}
          >
            {Array.from({ length: g.size }, (_, k) => (
              <span key={k} class="as-person" />
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

function Screen({ view, lobby }: ScreenProps<ASView>) {
  const solvedCount = view.groups.filter((g) => g.solved).length;
  useSfxCue(view.phase === "play" && solvedCount ? solvedCount : null, () =>
    play("solved"),
  );
  if (view.phase === "done") return null;
  if (view.phase === "reveal") {
    return (
      <section class="as-screen">
        <Header view={view} size={u(1.6)} />
        <div class="as-reveal" style={{ "--rows": view.groups.length }}>
          <RevealStage
            class="as-reveal-list"
            interval={700}
            startAt={(view.deadline ?? 0) - REVEAL_MS + 400}
            items={byPlace(view.groups).map(({ g, i }) => (
              <div key={i} class="as-tvrow" style={grp(g.color)}>
                <Noodles letters={(g.word ?? "").split("")} size="tv" />
                <div class="as-tvrow-who">
                  {(g.members ?? []).map((id) => {
                    const p = playerOf(lobby, id);
                    return (
                      <Avatar
                        key={id}
                        name={p?.name ?? "?"}
                        color={p?.color ?? "#9aa5b1"}
                        size={u(5)}
                      />
                    );
                  })}
                </div>
                <span class="as-tvrow-pts">
                  <Status solved={g.solved} />
                  {g.solved ? <b>+{g.points}</b> : null}
                </span>
              </div>
            ))}
          />
        </div>
      </section>
    );
  }
  return (
    <section class="as-screen">
      <Header view={view} size={u(1.6)} />
      <Bowls view={view} />
    </section>
  );
}

function Rules() {
  return (
    <RulesSheet
      story="Someone knocked the soup pot over, and the noodle letters landed on everyone's phones. Each color is one word that got spilled, and the people who share your color hold the rest of yours. Find them before the soup gets cold."
      how={[
        `Your phone shows your color and one or two letters. Without saying your color, try to find the other people who share your color to form your group. Groups have 3 to 6 people, and the groups change every round.`,
        `Together your letters spell one word of up to ${MAX_WORD} letters. Every group's word has the same length this round.`,
        `Anyone in the group can tap Guess and type the word. You can guess as often as you like. If a guess is wrong, a flame means it used your group's letters, and a snowflake means it didn't.`,
        `The round ends when every group has its word, or when time runs out (${ROUND_MS / 1000} seconds, unless the host changed it). Then all the words are shown, and new colors and letters are dealt.`,
      ]}
      scoring={[
        "Everyone in a group that solves its word gets 1 point for each second left on the clock.",
        `The first group to solve also gets ${FIRST_BONUS} bonus points each.`,
        "A group that runs out of time gets 0 points.",
      ]}
      note="If someone leaves, their letters go to a teammate so the group can still finish. Someone who comes back mid-round is dealt in next round."
    />
  );
}

export default { Player, Screen, Rules } satisfies ClientGameModule;
