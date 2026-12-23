// Alphabet Soup UI. Motif: the bowl. Letters float like soup noodles, in the group's color, in a
// panel shaped like a bowl; on the TV each group is a bowl card that fills when it solves.
//
// Phone play keeps your color, letters, and letter-slot text box on one screen so you can type
// straight in without leaving your letters.
import { useState } from "preact/hooks";
import { Check, Clock, Flame, Footprints, Puzzle, Snowflake, Zap } from "lucide-preact";
import {
  Avatar,
  LookUp,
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
import type { HowSteps } from "../../client/kit";
import { hostPlayer, hostScreen } from "../../client/cast/withHost";
import { moment, useHost } from "./cast";
import type { Lobby } from "../../shared/types";
// Type-only imports from logic.ts: a value import would pull zod and the game logic into this chunk.
import type { ASAction, ASView, GroupView } from "./logic";
import {
  FIRST_BONUS,
  GROUP_COLORS,
  REVEAL_MS,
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
      style={{ "--n": letters.length, "--half": Math.ceil(letters.length / 2) }}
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
          class={`as-slot${filled !== undefined && i === filled.length ? " is-next" : ""}`}
        >
          {filled?.[i]?.toUpperCase() ?? ""}
        </span>
      ))}
    </div>
  );
}

// ---------- phone ----------

/** Inline guess entry on the same screen as your letters: type the full word to submit. */
function GuessBox({
  view,
  send,
}: {
  view: ASView;
  send(a: ASAction): void;
}) {
  const [text, setText] = useState("");
  const fb = view.you?.feedback ?? null;
  useSfxCue(fb?.n ?? null, () => play("miss"));
  const len = view.wordLen;
  const submitWord = (word: string) => {
    if (word.length !== len) return;
    send({ type: "guess", word });
    setText("");
  };
  return (
    <form
      class="as-guess"
      onSubmit={(e) => {
        e.preventDefault();
        submitWord(text);
      }}
    >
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
      <label class="as-entry" data-must-see="">
        <span class="as-entry-hint">Type the {len}-letter word</span>
        <Slots len={len} filled={text} />
        <input
          class="as-input"
          type="text"
          value={text}
          maxLength={len}
          autocomplete="off"
          autocapitalize="characters"
          autocorrect="off"
          spellcheck={false}
          enterkeyhint="send"
          aria-label={`Your group's ${len}-letter word`}
          onInput={(e) => {
            const input = e.currentTarget;
            const v = Array.from(input.value)
              .filter((c) => /[a-z]/i.test(c))
              .join("")
              .slice(0, len);
            if (v.length === len) {
              input.value = "";
              submitWord(v);
            } else {
              input.value = v;
              setText(v);
            }
          }}
        />
      </label>
    </form>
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
      ? "You cracked it!"
      : `${playerOf(lobby, you.solvedBy)?.name ?? "A teammate"} cracked it!`;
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
          <p class="g-muted">Still simmering:</p>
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
  const you = view.you;
  useSfxCue(you?.word ?? null, () => play("solved"));
  if (!you || you.group === null) {
    return (
      <section class="as-phone">
        <Header view={view} />
        <p class="g-call as-sitout">Take a breather—you’re dealt in next round!</p>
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
  return (
    <section class="as-phone" style={grp(g.color)}>
      <Header view={view} />
      <div class="as-bowl">
        {/* The one place the color is named: colour-blind players need the word. */}
        <p class="as-you">{colorOf(g.color).name}</p>
        {you.letters.length ? (
          <Noodles letters={you.letters} />
        ) : (
          <p class="as-handed">Your letters hopped over to a teammate.</p>
        )}
      </div>
      <GuessBox key={`${view.round}-${view.wordLen}`} view={view} send={send} />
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
        <LookUp lobby={lobby} words="Watch the screen" />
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
              <div key={i} class="g-entry as-tvrow" style={grp(g.color)}>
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

const steps: HowSteps = [
  { icon: Footprints, text: 'Walk around and find players with your colour.' },
  { icon: Puzzle, text: 'Use everyone’s letters to spell one word.' },
  { icon: Zap, text: 'Type the word. Faster teams score more.' },
];

/** What to do right now, per phase (ClientGameModule.now): the same words for everyone. */
const NOW: Record<ASView['phase'], string | null> = {
  play: 'Find the players with your colour, spell your word together, and type it.',
  reveal: 'See every team’s word and points.',
  done: null,
};
const now = (view: ASView) => NOW[view.phase];

function Rules() {
  return (
    <RulesSheet
      story="Oh dear, King Mustard has knocked over the royal soup pot again, and the noodle letters have spilled onto everyone's phones! Each colour is one word, and the guests wearing your colour hold the rest of your letters. Find each other before the soup gets cold!"
      how={[
        'Your phone shows a colour and a letter or two. Call out your colour and find the guests who share it!',
        'Put your letters together to spell your team’s word. Anyone on the team can type it in, and you may try as often as you like.',
        'The round ends when every team has its word, or when the clock runs out. Then fresh soup is served!',
      ]}
      scoring={[
        'Everyone on a team that solves its word scores, and the faster the better.',
        `The first team to finish earns a ${FIRST_BONUS}-point royal bonus each!`,
        'Out of time? No points, warm smiles, and a fresh bowl next round.',
      ]}
      note="If a guest steps out mid-round, their letters pass to a teammate so nobody is ever stuck."
    />
  );
}

export default { Player: hostPlayer(Player, useHost), Screen: hostScreen(Screen, useHost), Rules, steps, now, welcome: moment } satisfies ClientGameModule;
