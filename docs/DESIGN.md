# Design system

Free Party Games is played on a couch at night: one laptop or TV that everyone looks at, and a
handful of phones held in one hand. The single job of every screen is to get people from
"here's the code" to "we're playing" without anyone asking "wait, what do I tap?".

This file is the token plan. Build from it; don't invent new colors or faces inside a game.
The tokens live in `src/client/styles/tokens.css`; the shared components are in `src/client/kit/`
(see **Kit** below), and styling pitfalls to avoid are recorded in `docs/LESSONS.md`. Screenshots of the shell are in `docs/screenshots/`.

## Subject and signature

**Subject.** Royal crimson cloth and gilded gold: rich burgundy-crimson velvet drapery,
gilded gold highlights, aged parchment invitations, and crimson wax seals. Joining a room
is "opening your invitation".

**Signature: the written royal letter.** The room code is set large in the display face on an
aged parchment letter (`--parchment`) framed in gilded gold (`--crown`) and crimson (`--wax`),
with brown edge shading and tea-stain mottling, an antique inner gold-and-red hairline border,
faint ruled stationery lines, an opened envelope V-flap topped by a centered crimson wax stamp
(`src/client/assets/royal-stamp.png`), a large red-ink royal seal (`src/client/assets/royal-seal.png`)
watermarked across the bottom-left background at roughly half the letter's width, and a crisp fold
crease above the QR or RSVP half. It is tilted slightly, like an invitation laid on velvet cloth.
The same letter is the hero on the home page (the code input *is* the letter), the centrepiece
of the screen lobby, and shrinks to a small gold-and-crimson sealed parchment tag in the phone
header. Players are round "punches": a filled circle in their seat color with their initial.

Everything else stays quiet—unselected game cards and host options share the calm crimson-velvet
cloth surface with tactile button depth, lighting up in gilded gold only when chosen—while major
display titles carry gold-and-crimson royal accents.

## Voice and theme

The whole platform is a **royal court**, and every word of copy plays along. The visuals are above;
this is how it sounds.

**The host is the Prince.** Think Prince Charming: kind, good-natured, a little theatrical, quick
to laugh and fond of wholesome jokes (never mean, never sarcastic at a player's expense). He
welcomes the players as "honoured guests" and cheers them on. His father is **King Mustard**, who
can be mentioned, blamed or teased in copy (the royal treasury, the royal soup pot). Keep him
affectionate and silly, not a villain.

**Setting.** Palace, ball, banquet, gallery, treasury, vault, guards, invitations, wax seals. Pick the
court setting that fits the game, and let guests, the purse, the realm and so on replace modern
words where it costs no clarity.

**Structure of a game's copy** (see `RulesSheet`): title; a one-line plain tagline; one story
paragraph that sets the scene in the Prince's voice; then the rules.

**Rules are short and plain.**
- Say what to do, in order, in a few lines. Players learn the rest by playing.
- Don't explain the math, the odds, the timers or the settings. No percentages, caps or formulas
  unless a player must act on the number.
- Scoring is one line per way to win points. Fine print goes in `note`.
- Rules text must still match what the logic really does.

**The host announces, he doesn't narrate (owner decision).** What annoys players is repetition,
more than how often a character talks, so the Prince works like a game's "bark" system (Left 4
Dead, Hades): variety, chance and a cooldown. In every game:
- **Teach once per room.** He explains a game once per room, in under 10 seconds, while players can
  already act (practise, write the first answer); a replay in the same room gets a short "welcome
  back". The first time the room reaches each phase, he says in one short line what to do now
  ("Now, which one is real?"), in his own voice: warm, a little formal, embarrassed by Father.
- **Always announce surprises.** Events players can't predict or that change the game always get a
  line: the golden sceptre, someone going out, the duel, the final round, a result that fools
  everyone, the winner.
- **Routine only now and then.** A phase that comes every round gets a line only about one time in
  three (`chance: ROUTINE_CHANCE`), so it never becomes a beat. Never narrate each action in the
  rush of play: sound effects carry that.
- **No repeats.** Every line has several takes, and no take plays again until the others for that
  moment have (a shuffled bag), so the same line never plays twice in a row.
- **Cooldown.** After he speaks or pops up, he stays quiet for at least 5 seconds once he is gone.
  A moment in that gap plays its sound effects only. A phase change always plays and cuts him off.
- **Quiet while players race.** He talks in lulls and reveals, not while players race a timer.
- **He never covers the game (owner decision).** Over results, timers or anything players read,
  he pops up small (`small()` in `src/client/cast/prince.ts`) and briefly, or speaks voice only;
  a game shows its information after his opening when both would share the screen (Put It Back's
  first feast waits for his welcome), or keeps its results up a few seconds longer.
- **Pop-ups are rarer than lines.** He pops up while teaching at the start and at a few natural
  moments (the final round, someone going out, a winner), from the side, always facing the middle
  of the screen. The opening takes turns between his stool and his proclamation. King Mustard
  (`KING`, from the left) slips in rarely, taking turns with the Prince at a mishap. Most lines are voice only.
- **Title cards** (a parchment banner sweeping across the stage, "The Grand Conspiracy") mark the
  biggest phases only: two or three per game at most.
- **Suspense.** A result worth waiting for gets a breath first: his line, then the reveal on every
  screen at once.
The kit's `defineMoments` and `firstTimeInRoom` (`src/client/kit/moments.ts`) and defineClips' take
bag hold these rules, so a game only lists its moments. Every game has a `cast.ts` (its moments
and a `useHost` hook keyed on its phases) and a `clips.ts` (its lines, plus the final-round and
winner lines all games share, `src/client/cast/host.ts`). A game wires him in with one line,
`hostPlayer(Player, useHost)` and `hostScreen(Screen, useHost)` (`src/client/cast/withHost.tsx`),
which runs the hook on every device and shows his pop-ups on the TV. Royal Decree keeps its own
wiring for its suspense and duel timing.

**Tone checks.** Second person, concrete, literal. Warm and playful, never cryptic ("AI speech").
One light joke per paragraph at most.

## Palette

The 30 player colors (set by the engine, `PLAYER_COLORS`, one per seat in a room of 30) include white,
yellow and grey, so the shell is dark: every player color has to read on it (4.5:1 or better, and the
initial on it too), and no two are closer than 0.08 in OKLab (`tests/engine.test.ts`). The dark is a grape night rather than
neutral black, so the neon-on-black look stays free for Cave Rave.

| Token | Hex | Name | Use |
|---|---|---|---|
| `--night` | `#1A1033` | Midnight plum | Page background (layered with crimson velvet & gilded chandelier glows) |
| `--velvet` | `#35163E` | Crimson velvet | Cards, sheets, inputs (rich royal cloth) |
| `--seam` | `#63305E` | Gilded seam | Borders, dividers (derived) |
| `--chalk` | `#FDF8EE` | Candlelight ivory | Body text, icons |
| `--haze` | `#D1BDDB` | Soft lavender | Secondary text, captions |
| `--crown` | `#FFD23F` | Gilded gold | Brand: primary buttons, letter trim, royal titles |
| `--wax` | `#D62849` | Royal crimson | Wax stamp seal, letter outer ring, title drop shadow |
| `--ruby` | `#B81D3C` | Deep crimson cloth | Letter Join button fill (`>= 5.1:1` with ivory) |
| `--parchment` | `#F6E8C4` | Aged parchment | The written invitation letter & mini tag |
| `--ink` | `#22143A` | Royal ink | Text on parchment |
| `--marquee` | `#FFD447` | Marquee gold | Highlights: picked game, host crown, winner, focus ring, "your turn" |

Semantic aliases (use these in components, not the raw names): `--bg`, `--surface`,
`--surface-2`, `--line`, `--text`, `--muted`, `--accent`, `--accent-ink` (text on accent),
`--accent-2`, `--highlight`, `--danger`, `--ok`. A game re-skins by overriding `--accent`,
`--accent-ink`, `--accent-2` and `--stage` (see **Games**).

Podium steps use three medal tokens, only on the results page: `--gold` `#FFD447` (= marquee), `--silver` `#CFD6EA`, `--bronze` `#E09A62`.

Contrast: chalk on night 16:1, haze on night 8.8:1, night on crown 9.4:1, night on marquee 12:1, ink on parchment 13.8:1, chalk on ruby 5.1:1.

## Type

| Role | Face | Token | Notes |
|---|---|---|---|
| Display | **Fraunces** 800 | `--font-display` | Bold soft-serif with storybook warmth; reads cleanly from 3 m. Room codes, titles, the big call ("TAP!"), winner names. Never for paragraphs or buttons. |
| Body / UI | **Atkinson Hyperlegible Next** 400, 700 | `--font-body` | Built for low-vision legibility: right for couch distance and small phones. Everything readable. |
| Utility | **Martian Mono** 500 | `--font-mono` | Labels, eyebrows, timers, scores, the letter address/serial. Tabular by nature. Uppercase + tracking for eyebrows. |

All three are self-hosted from `@fontsource/*` (latin subset only, imported in `src/client/fonts.ts`), about 60 KB woff2 in total.

Scale (phone / screen). Inside `.view-screen` the same tokens switch to `--u` values, so text
keeps its size relative to the TV, not to its pixel count. `--u` is `min(1vh, 0.75vw)` (`1vh`
from 4:3 through 16:9+ landscape, so a 4:3 iPad mirroring to a TV fills the whole frame instead
of letterboxing), and switches to `min(1vh, 0.85vw)` on portrait or near-square frames (`max-aspect-ratio: 6/5`)
where stacked layouts take over.

**Unit convention.** TV sizes use `calc(N * var(--u))`, never `Nvh`; from TSX (an avatar `size`, an
inline style) write it with the kit helper `u(N)`, which returns that string. Phones keep `px` (and `vh`
where they already use it). Full-frame heights (`height: 100vh`, `100dvh`, `min-height` of a
whole frame, `max-height` that caps an overlay to the viewport) stay `vh`, since they are the frame,
not something drawn in it.

| Step | Phone | Screen | Use |
|---|---|---|---|
| `--t-mega` | 64px | 16u | Room code, the big call |
| `--t-xl` | 36px | 7u | Titles, winner |
| `--t-l` | 24px | 4.4u | Prompts, card titles |
| `--t-m` | 18px | 3u | Body, buttons |
| `--t-s` | 14px | 2.2u | Captions, eyebrows (minimum on the screen view) |

Nothing on the screen view is smaller than `--t-s` (about 24px at 1080p): that is the 3 m floor.

## Layout concept

**Phone: "the stub in your hand".** A slim header stub (room code + your punch), content in the
middle, and the one primary action docked at the bottom in thumb reach, padded by
`env(safe-area-inset-bottom)`. Tap targets are at least 56px tall (`--tap`). No hover-only
affordances anywhere.

```
+----------------------+
| [ABCD]      (A) you  |  <- header stub
|                      |
|   prompt / canvas /  |
|   vote / waiting     |
|                      |
| [ Primary action  ]  |  <- action dock (safe-area padded)
+----------------------+
```

**Fill mode.** A game page that needs the whole phone (a canvas, the lanes) puts `.g-fill` on its
root; the shell then makes the body and stage flex columns the root grows into and tightens the
padding. `--fill-h` is the free height on every phone page, for sizes computed from it. The shell
owns these numbers (header `--phone-head-h`, 65px), so a game never subtracts the header itself.
See **Filling the phone** in `docs/ADDING_A_GAME.md`.

**Screen: "the marquee board".** Landscape (4:3 through 16:9+), or stacked vertically on portrait
and square frames (`max-aspect-ratio: 6/5`). In the landscape lobby, the ticket takes the left
third (code, QR stub, link; two-fifths on a 4:3 screen) and the guests, the game list and Next up
fill the right; on portrait/square frames,
a horizontal ticket sits across the top above the full-width wall and picker. In a game, the game
owns the full stage; a thin rail along the bottom keeps the code and link visible so late arrivals
can still join.

**The curtain (owner decision).** Start lowers a stage curtain on every device (phase `curtain`,
`src/client/app/Curtain.tsx`): two velvet halves sweep shut, the game's name hangs on the bill
between them, and the Prince gives the game's welcome in front of it (`welcome` the room's first
time with the game, `back` after; each game's module exports its `moment` as `welcome`). The game
itself waits. The room's first time with it, the curtain stays shut until the host presses Start
again, which is accepted once the parting would not begin the game before `CURTAIN_MS` (10 s) after
the lobby's Start (`curtain.opensAt` is null until then). A replay opens on its own after
`CURTAIN_BACK_MS` (5.5 s). The halves part `CURTAIN_OPEN_MS`
(1.6 s) before the game begins, so its first screen is revealed. The valance is drawn up as they part.

On the room's first time the TV puts the game's three steps, large, under the title, kept to the
middle so the Prince stands clear; the Start button appears under them on the host's devices once it
counts (docked on a host's phone), and nothing stands there before, not even a greyed button. A
replay shows the title alone. Phones show the curtain as a band across the top with How to play
under it. Steps and buttons on the velvet are gold in every game. A game's own `useHost` no longer
plays an opening: its first phase starts after the welcome. Skip ahead leaves the curtain alone;
End game drops it and goes back to the lobby. Scripts (smoke, sim) send `start` with `now: true`,
which only a dev room honours, to open any curtain at once; a plain Start is the same everywhere.

**Pause (owner decision).** Only the host pauses. Game time stands still: every deadline, `Timer`,
reveal and song holds, ticks and cues are silent, and all of it carries on with the same time left.
The host's pause button sits beside the gear (`src/client/app/Pause.tsx`). While paused nothing of
the game shows: the TV sweeps the curtain shut over the board (so nobody can study it) with
"Paused", the three steps and Resume; a phone lays an opaque page under its header with the pause
mark, "Paused", How to play and, for the host, a docked Resume. The game stays mounted and inert
underneath, so typed text and drawings survive, and the keyboard closes. It stays inert for 300 ms
after the resume, so a second tap on Resume never lands in it; the clock runs at once. The TV's
menu opens over the curtains (`.screen-stage` is its own stacking layer).

**How to play (owner decision).** One component (`src/client/app/HowToPlay.tsx`): the game's three
steps, then **Full rules**, folded, which unfolds its `Rules`. The long text is never shown unasked.
It is in a phone's Next up card, under a phone's curtain, on the pause page, and behind the **info
button** (lucide `Info`) beside the gear: during a game and its results on every device (watchers
too), and in the TV lobby for the picked game. It is the only such button: no game draws its own.
The button opens a sheet over the page (a modal `<dialog>`: close button, Escape or a tap outside),
which pauses nothing and leaves the game mounted. A change of phase closes it.

**Right now (owner decision).** In play the sheet leads with the eyebrow "Right now" and the game's
`now(view)` line set large, following the view as the game moves on, then one **Full rules** that
unfolds the three steps and the `Rules` text. With no line (the lobby, results, a finished game, or
someone watching without a seat) it shows the game's name and the three steps as above.

**Lobby, the playbill (owner decision).** The lobby's right side is set like a printed evening
programme on the velvet, not as boxes, so it never fights the background. Games are printed
entries, each on a faint gilt rule (`--rule`); the picked one is Fraunces italic in the accent over
a 2px accent rule. Next up is the programme's notice under a gilt rule: a gilt eyebrow, the name in
italic, the tagline, then its settings, each line over a dotted rule (`--rule-dot`) with outlined
gilt steppers. Start is the curtain: `--curtain` crimson lettered in parchment, in a gilt frame
with a second rule just outside it. No cards, fills or shadows behind the list or Next up.

**Games follow the playbill too.** A game's screens draw the kit's playbill pieces instead of their
own boxes: `g-notice` (a prompt, question, secret or verdict between two gilt rules; `PromptCard`
and `g-panel` are notices) and `g-entry` (one printed line on a gilt rule, for answers, picks and
rows; `.is-on` is the chosen one, gold italic over an accent rule; `Vote` options are entries).
A game keeps its palette and the parts that are truly its own (a canvas, a pad, a board, tiles).
Frames it still needs use a 1px `--rule`, never 2px `--line` borders or offset "brick" shadows;
`tests/styles.test.ts` enforces that.

**Lobby, Next up (owner decision).** The TV's Next up is one line under the game list: the game's
name, its manifest tagline cut to one line, and Start at the end; the settings run the full width
below. The players and time are on the picked entry above, so the host's TV leaves them out (a TV
without host controls keeps them). The steps are not on it: they are on the curtain before the game
and in How to play on every phone. The TV has no info button (owner decision): its sheet would cover
the screen everyone is watching. Every phone, the remote's included, has How to play in its Next up
card; on the host's or remote's phone that card also holds the game's settings to change.

**The full playbill (owner decision, replaces the classics shelf).** The game list shows every game
at once, with no More games button, so the whole room sees what's on and any game starts in two
taps (pick, then Start). The order is the programme: fewest players first, then by name
(`programme()` in `app/Lobby.tsx`), whatever order the registry lists them in. Each entry is the
game's name behind a small diamond in its own accent, and a mono line with a guests icon, the seat
range and the minutes. A game the room can't seat yet stays pickable but dims and reads "needs N
more" in place of that line. The TV sets the list three across at about 33 px at 1920, and four
across once a second row of guests takes the height; a name too long for its column ends in an
ellipsis. A 4:3 screen keeps three across, lets a long name wrap, and in a crowded room drops the
mono line so Start stays on screen. A phone sets it two across, and the picked game's Next up
unfolds under its row (a dense grid flow lets the next game fill the cell beside it). The manifest's
`classic` flag no longer changes the lobby.

**Lobby, phone.** No hint lines: the remote is marked by the controller glyph by its name, and
tapping a punch (host only) opens its actions. The picked game is scrolled into view above the
docked Start when it is picked, on this phone or on the TV, and when the phone turns. Any other new
page (a phase change, a new game) starts at its top, under an opaque header.

```
Lobby                                   In game
+--------------+----------------------+ +-------------------------------------+
|  ~~TICKET~~  |  Who's here (6/30)   | |                                     |
|   A B C D    |  (A)(B)(C)(D)(E)(F)  | |          game stage                 |
|  [QR] stub   |                      | |                                     |
|  site/ABCD   |  Next up: Tap Duel   | +-------------------------------------+
+--------------+----------------------+ | ABCD  join at site/ABCD    controls |
                                        +-------------------------------------+
```

**Motion.** One orchestrated moment: punches pop in (scale with a small overshoot) as people
join, and the same easing drives `RevealStage`. Everything else is a 150 ms fade. Under
`prefers-reduced-motion: reduce` all of it becomes an instant swap.

**Quality floor.** Visible focus (`--marquee` 3px outline, offset 3px) on every interactive
element; safe-area insets on all four sides; `touch-action: manipulation` on controls (no
double-tap zoom); `touch-action: none` only on drawing surfaces.

## UI principles: keep every page simple

A phone is held in one hand, in a loud room, by someone half-listening. Every page has to be
understood in one glance. Check each screen against these before shipping it.

1. **One job per page.** A phone page asks for one thing: one input, one choice, or one tap.
   If a page needs two jobs, it is two phases.
2. **One primary action, docked.** The single main button sits in the dock at the bottom.
   Secondary actions go in the gear menu or stay small and quiet.
3. **Say what to do once, in plain words.** One short instruction line at the top ("Draw a
   pancake", "Tap the words someone matched"). Rules and explanations live in the Rules sheet,
   not on the play page.
4. **Show only what this player needs now.** Your own things on your phone; shared things on
   the TV. A phone shows shared state only when no TV is connected.
5. **Count the things on the page.** Under the header, a phone page holds at most about five
   distinct elements (instruction, card, input, footer, button). If it holds more, cut or split it.
6. **Points always come with a reason.** When a player earns points, show where they came from
   in a small `PointsNote` footer ("+3 · pizza matched"). One line per source, never a table.
7. **Never lose work.** A half-typed word or half-finished drawing is submitted when time runs
   out (see **Drafts** in `docs/ADDING_A_GAME.md` and `useDraft` under **Kit**).
8. **Secrets are shown privately, first.** A hidden-role game opens each round with a 5-second
   `RoleCard` on every phone, the same layout for every role, so a glance cannot spot the odd one out.
9. **The shell owns the ending.** Every game ends on the shell's podium (top three) and then the
   full ranking on every phone. A game does not build its own final-standings page.
10. **Works from 3 to 30.** Player lists, walls and vote grids wrap. Nothing assumes a fixed count.
11. **The main thing is the main thing.** Every working page has one surface the player works on
    (the drawing canvas, the plate). It gets as much of the screen as the page can give, and
    everything else shrinks around it. Anything that competes with it for space moves to its own
    step. A name is the exception: it is a one-line button above the work that turns into a field,
    and while it is being typed the tools, tray and primary button step aside.
12. **One meaning per control.** A control shows one thing. A brush size is a dot of that size,
    not a dot plus a word. If a control needs a label to be understood, rethink the control.
13. **Symbols over words.** Tools, states and counts are shown as symbols: an undo arrow, a check
    for done, a dot per prop left. Words are kept for the one instruction line, the primary
    button and content the player wrote. Every icon-only control still carries an `aria-label`.

## Results: the podium

Every game ends on the shell's results page (`src/client/app/Results.tsx`); a game never draws its
own. Both views show the same thing in the same order.

- **Podium.** The top three places as steps, 2nd - 1st - 3rd left to right, each with the avatar,
  name and this game's points. The steps rise 3rd, 2nd, then 1st (the `reveal` cue per step and
  `score` on 1st, after the shell's `fanfare`); the winner line and the ranking wait for 1st. Under
  `prefers-reduced-motion` everything is instant and silent.
- **Places are dense.** Equal scores share a place and the next score is the next place (1, 1, 2),
  so a tie stacks its players on one step and no step is ever empty. Past 4 players on a step
  (6 on the TV) it shows "+n". Places with 0 points get no step; with fewer than three scorers the
  podium has fewer steps; when nobody scored there is no podium, the headline says "Nobody scored"
  and the places show "-".
- **Phone** (portrait): podium, then the whole ranking for every player (this game's points, room
  total, on one line), your row highlighted with "(you)". Scrolls for 30 players, ending above the
  dock. The header already names the game, so there is no "Game · final" eyebrow. On short phones
  (720px tall or less) the podium is lower, the punches smaller, and the game's summary line is
  dropped when a TV is connected (the TV keeps it; a phone-only room keeps it), so with a handful of players your own row is in view without scrolling.
  In landscape the heading and a capped podium sit left and the ranking right.
- **Timing.** 1st place lands about 4.1 s after results open (`START_MS`, `GAP_MS`, `LAST_BEAT_MS`
  in `Results.tsx`, plus the 620 ms rise). The simulator waits for the page's animations to finish
  before shooting, so a contact sheet never shows the podium mid-rise.
- **TV** (landscape): the heading on the left, the podium on the right, and under them only the
  players who are not on the podium, in 1 to 4 columns so 30 players fit at 1080p without
  scrolling. The summary line stays under the headline.

## Plan review

First pass was near-black with neon pink and cyan: "party at night" done the obvious way,
and it would have flattened Cave Rave, which needs exactly that look. Revised to a grape-night
base with a warm pink and a marquee yellow, and moved the personality into the ticket (shape,
perforation, tilt, display type) instead of into glow effects. The first type pick was a
condensed grotesque display; it lost legibility at 3 m, so the display face became the fat
rounded Bagel Fat One, with Atkinson Hyperlegible for body because legibility at distance is the
actual constraint here.

## Games

Each game sets `data-game="<manifest id>"` on its root (the shell does this for you around
`Player`, `Screen` and `Rules`). The attribute swaps four tokens: `--accent`, `--accent-ink`,
`--accent-2`, `--stage` (the game's tinted surface). Kit components already use these tokens,
so a game is themed by doing nothing. Each game also owns one motif: one recurring shape that
says which game this is. Draw it with CSS or SVG in the game's folder; keep it to one motif.

| Game (id) | `--accent` | `--accent-2` | `--stage` | Motif |
|---|---|---|---|---|
| Forgery (`forgery`) | Gallery red `#FF4F4F` | Gilt `#E9B949` | `#221A33` | The gallery frame: the shared canvas sits in a double frame with a brass name plate. The reveal stamps a gilt wax seal reading FORGED on the forger's punch. |
| Comic Chaos (`comic-strip-club`) | Process cyan `#36C5F4` | Process yellow `#FFE14D` | `#1C1A3A` | Halftone dots and thick ink gutters: panels are white paper (`#FFFDF7`) in 3-up strips with 6px ink (`#14101F`) gutters; prompts sit in speech-tail captions. |
| Cracked Cookbook (`cracked-cookbook`) | Chestnut `#C28458` | Basil `#6CCB5F` | `#2A1A2E` | The recipe card and tape: drawings sit on index cards with a torn masking-tape corner; props become die-cut stickers (white 4px outline, soft drop shadow) on a gingham plate; the cook only places stickers and names the dish. |
| Wiki-what (`wiki-what`) | Hyperlink `#7AA2FF` | Citation earth `#C58B5A` | `#17183A` | The footnote: answers carry superscript markers `[1] [2] [3] ...` (up to nine), the prompt's blank is a gap with an accent rule under it, the real answer is cited in `--font-mono` under a hairline once it has landed, and at the reveal every fib gets a "HEARSAY" rubber stamp, tilted, in `--accent-2`. Each card names the fib's author (overlapping punches when several guests wrote the same fib) and shows who fell for it as a row of punches (avatars); a house fib shows a shelf of books. With five or more answers the TV reveal becomes a two- or three-column grid. Your own fib shows dashed and locked while guessing. |
| Second Witness (`second-witness`) | Royal gold `#FFD447` | Verdigris `#63D2BD` | `#261820` | The chapter and its verses, on the playbill: the prompt is a chapter heading printed between two gilt rules with a temple faint behind it, and every answer is a gilt-ruled line with a small gilt-ringed count of how many wrote it. Your own group reads gold italic. In the reveal the shared groups turn over with their writers' faces, a pair alone on an answer in italic. The kindred-spirits board is five gilt-ruled rows, each pair's bond a gilt thread; rows climb from last round's place, and a new leading pair swells in with the accent and a glow. |
| Alphabet Soup (`alphabet-soup`) | Herb `#4CD468` | Cranberry `#D9475B` | `#2A1A1F` | The bowl: your letters float as bobbing noodle tiles in your group's color above a bowl's rim; on the TV each group is a bowl outline that fills with its color when the group solves. Group colors (Red, Blue, Yellow, Green, Purple, Teal, Pink) live in `rules.ts` and always come with their name. |
| Royal Decree (`royal-decree`) | Orchid `#E58BFF` | Marquee gold `#FFD447` | `#2A1240` | The sceptre: it marks whoever holds it. On the holder's phone the whole page is one gesture pad that flashes as the sceptre lands, with one huge symbol per move and a draining bar; a traced shape shows as a dashed guide with the finger's line over it. Matching tiles use four inks (red, blue, yellow, white), each also named in the decree. Spelling uses the same tiles with one letter each, dimmed once tapped. A knocked-out guest's comeback chance is the golden sceptre: the card and pad turn gold (`--accent-2`). On the TV each card stands green or red with the result, drains a time bar along its bottom edge, and echoes the holder's finger (a ripple, a swipe streak, a traced line) and tiles. |
| Put It Back (`put-it-back`) | Mustard `#E3AE1C` | Ketchup `#F26A4B` | Oak hall `#2B1D16` | The owner's paintings of King Mustard's court, shown whole at 4:3. Objects are coloured coin discs (an icon on a filled disc with a white rim, a thin dark edge and a shadow) so they read on the busy art and on plain white; a colour is always named ("Blue key"). Rings carry a light and a dark edge. Mustard is darker and more ochre than the gold of Second Witness and the shell's `--crown`: the King's robe, not the crown. Contrast: accent 8.9:1 on `--night`, 7.7:1 on `--velvet`, 6.6:1 on `--surface-2`; `--accent-ink` on accent 8.8:1; ketchup 5.2:1 on `--velvet`. |
| Conspiracy Board (`conspiracy-board`) | Manila kraft `#E8BE78` | Thread crimson `#FF6370` | Corkroom `#28181C` | The pinned Polaroid on cork: square photos sit inside warm white Polaroid frames (`#FAF6ED`) with a thicker bottom chin, a torn strip of manila tape or crimson pushpin at the top edge, and SVG crimson string connecting pinned cards across a toasted corkboard (`#3B2519`). Red-marker circles and arrows are drawn in `--accent-2` / `#C81E32` directly over the photo (with a soft light/dark halo so strokes read on any photo), and reveals slam a tilted rectangular Operation Stamp in crimson ink onto the corner. Contrast: accent 10.3:1 on `--night`, 9.0:1 on `--velvet`, 9.7:1 on `--stage`; `--accent-ink` (`#221408`) on accent 10.3:1; `--accent-2` 6.2:1 on `--night`, 5.4:1 on `--velvet`, 4.96:1 on cork. |
| Court of Curses (`court-of-curses`) | Relic jade `#48D1B5` | Curse rose `#FF6B8B` | Vault slate `#181A2E` | The brass-tagged vault relic: each heirloom sits on an antique brass-riveted tag with a crisp icon, and the TV balances twin opposing Royal Vault scales (Pure Jade vs. Cursed Rose). Contrast: accent 10.8:1 on `--night`, 9.4:1 on `--velvet`, 10.4:1 on `--stage`; `--accent-ink` (`#08241E`) on accent 10.4:1; `--accent-2` 6.7:1 on `--night`, 6.4:1 on `--stage`. |
| Library Liars (`library-liars`) | Candle orange `#FF9A3D` | Ribbon lilac `#B9A4FF` | Reading-room green `#16241F` | The ribbon bookmark: the article's title sits on a book cover (a double gold-orange rule on reading-room green) with a lilac swallowtail ribbon hanging from its top edge. The stand's card is the article title, as big as the card allows (longer titles step down), on both faces; face down it adds only a fingertip glyph to hold, held it adds the briefing (the Scholar) or a mask and "Bluff" (a bluffer). On the TV a book sits on each stand avatar in `brief`, and in `ask` one big question bubble leads the voters' large DoneWall dots. At the reveal a tile not yet unmasked shows "?", a bluffer gets a big slanted "Bluffed" rubber stamp in `--danger`, and the Scholar gets the ribbon dropped from the top of their tile, with the briefing and "Source: Wikipedia, ..." under the tiles. Contrast: accent 8.5:1 on `--night`, 7.4:1 on `--velvet`, 7.6:1 on `--stage`; `--accent-ink` (`#2A1500`) on accent 8.2:1; `--accent-2` 8.4:1 on `--night`, 7.5:1 on `--stage`; the stamp's `--danger` 6.3:1 on `--stage`. |
| Tap Duel (`tap-duel`, dev template) | Raffle (default) | Marquee (default) | Velvet | None: it is the plain reference. |

If a game's final id differs from the table, rename the selector in `tokens.css`; don't add a
second one.

## Kit

Everything below is exported from `src/client/kit/index.ts`:

```ts
import { Timer, Vote, HowStepsList, KeepsakeButton, PromptCard, ExpandableText, RoleCard, PointsNote, DrawingCanvas, StrokeView, PlayerChip, DoneWall, RoundDots, LookUp, u, useAssets, useDraft } from '../../client/kit';
```

Kit styles load once with the shell; a game never imports kit CSS. Preview every component
with sample data at `/dev/kit.html` under `npm run dev` (add `?game=forgery` to see a
sub-palette). `src/games/_template/ui.tsx` is the worked example.

### Rules of the road for game UIs

- **Import only types from `logic.ts`** (`import type { ... }`). A value import drags zod and
  the game logic into the client chunk.
- **Put deadlines in the view** as server-ms timestamps (e.g. `ctx.timerAt('round')`) and hand
  them to `Timer`. Never send "seconds left".
- **Views carry ids, the lobby carries people.** Resolve names and colors with `PlayerChip`
  / `playerOf(lobby, id)`.
- **Theming is automatic.** The shell wraps `Player`, `Screen` and `Rules` in
  `data-game="<id>"`; use `var(--accent)`, `var(--accent-2)`, `var(--stage)`, never hex.
- **Screen sizes.** Inside `Screen` the type tokens (`--t-*`, `--tap`, `--gutter`) are already
  `--u`-based. For your own sizes on the screen use `calc(N * var(--u))` in CSS and `u(N)` in TSX
  (`<Avatar size={u(8)} />`), not `vh`, and keep text
  at `--t-s` (2.2u) or larger. Only full-frame heights stay `vh`. Check 1366×657 and 1024×768 as
  well as 1080p.
- **Game CSS** goes in a `ui.css` next to `ui.tsx` (imported from it); it ships in the game's
  lazy chunk. Prefix your classes with a short game prefix (`tap-`, `fg-`, ...).
- **No-screen play.** When `lobby.screenConnected` is false, the `Player` view must also show
  the shared state the TV would have shown.

### Components

**`<Avatar name color size? label? host? away? bot? pop? />`**: a player "punch" (seat-colored
circle with the initial). `size` is a CSS length (default `44px`; use `calc(N * var(--u))` on the screen).
`host` adds the marquee ring, `away` dims it with a dashed ring, `bot` adds a tag, `label` shows
the name under it, and `pop` animates it in. Helpers: `inkOn(hex)` returns readable text color on
a seat color; `initialOf(name)`.

**`<PlayerChip lobby id trailing? size? you? />`**: inline avatar + name for an id from a
view. `trailing` renders right-aligned (a score). `playerOf(lobby, id)` returns the `LobbyPlayer`.

**`<DoneWall lobby ids done size? named? />`**: who has acted (submitted, voted, tapped Done). One
punch per id in `ids` (who should act, in your order; leave out players who left), wrapping for 3
to 30. A punch whose id is in `done` is lit with a green check on its shoulder; the rest are dimmed.
There is no count text: the wall is the count (principle 13), and screen readers get "3 of 5 done".
`size` is the punch size (default `36px`; `u(n)` on the TV). `named` adds names under the punches,
for small rooms or when the names matter. Use it for every "who's in" row and every "2 of 4 done"
counter, on the phone (when no TV is connected) and on the TV:

```tsx
<DoneWall lobby={lobby} ids={view.players.filter((id) => !view.gone.includes(id))} done={view.voted} size={u(8)} />
```

**`<RoundDots round rounds size? noun? />`**: where we are in the game, as one dot per round: past
rounds small and filled, the current one larger in the accent, rounds to come hollow. Replaces
"Round 2 of 5" text in game headers; screen readers get "Round 2 of 5" (`noun` changes the word:
`noun="Strip"`). Dots follow the surrounding font size (`0.7em`); `size` overrides it.

```tsx
<RoundDots round={view.round} rounds={view.rounds} />
```

**`<LookUp lobby words? eyebrow? />`**: the phone page while the TV shows the thing (a reveal, a tally, a
song, a game you sit out): one big TV glyph in the game accent and at most three words ("Watch the
strips"). Without a TV (`lobby.screenConnected` false, or not a TV room) the glyph hides and only
the words stay, so the same call works in both rooms. In landscape the glyph and words sit side by
side. Never add a paragraph about the screen under it. The shell's spectator page uses it too.

**`u(n)`**: returns `calc(n * var(--u))`, the TV unit, for sizes set from TSX inside `Screen`
(`size={u(8)}`).

**`<Timer deadline total? size? urgentAt? onExpire? label? quiet? />`**: a countdown to a
**server-time** deadline using the room's clock offset, so every device agrees. `total` (ms)
draws the ring; `urgentAt` (default 5 s) turns it marquee yellow; `onExpire` fires once
locally (the server stays the authority). `deadline` null hides it. It ticks through the last
5 s and buzzes at zero (see **Sound**); pass `quiet` on countdowns nobody acts against (a reveal,
a results pause), so the room only hears the clock when it matters.

**`<PromptCard eyebrow? secret? hidden? size? tone? footer? quiet?>children</PromptCard>`**: the card
a prompt, category or word sits on (display face, punched corner). `secret` adds a Hide/Show
toggle against shoulder-surfing (`hidden` starts it hidden). `tone="accent"` fills it with the
game accent. `size="l"` for screen prompts. `footer` is a mono footnote line (citations). It flicks
(`card`) when it appears, unless `quiet`.

**`<ExpandableText text defaultOpen? lines? class? label? />`**: a text box that starts expanded
by default (`defaultOpen = true` across all games) and only shows a bottom `ChevronUp` / `ChevronDown`
button (from `lucide-preact`) when the text overflows `lines` (default 1). Use `lucide-preact` for
all UI icons across every game (e.g. `ChevronUp` / `ChevronDown` for vertical text collapse/expand,
`Maximize2` / `X` for media preview expand/close).

**`<RoleCard eyebrow? role body? peek? back? detail? deadline? total? />`**: the full-page private card that opens a
round of a hidden-role game (principle 8). `role` is the big call ("You are the Forger"), `eyebrow`
the small line above it ("Round 2 · your role"), `detail` one plain line under the card (the word, or
what to do). `deadline` (server ms) + `total` (ms) draw a quiet progress bar so the player sees it
moves on by itself. There is deliberately no tone or style prop: every role renders with the same
layout, size and colors, so keep each role's text a similar length. `body` puts smaller text inside the card under the role (a briefing). `peek` lays the card face down and shows its face only while it is held (a finger or Space); nothing of the face is in the page while it is down, and `back` (default: a lock) is the same for every role. Library Liars uses `peek` for the stand during questioning. Games add a 5-second `role` phase
and render this in it; the TV shows a neutral "Check your phone" instead. Forgery is the reference
use: detail `Category: X · Word: Y` for artists and `Category: X · Word: none` for the forger, so both
cards have the same structure.

**`<PointsNote lines total? size? />`**: the small "where did my points come from" footer
(principle 6). `lines: { pts, why }[]`, one line per source (`+3 pizza matched`); `total` adds a
closing Total line. Renders nothing for an empty list. Put it as the last child of the page body, just
above the dock. `size="l"` for the TV. Never a table. Compute the lines in `logic.ts` and put
only the viewer's own lines in that viewer's view (e.g. `you.earned`); a line that names a secret role
waits until that role is revealed.

**`<HowStepsList steps size? />`**: a game in three steps, the short version of its `Rules`: a big
symbol in the game's accent with one line beside it, between gilt rules, no boxes. `steps` is the
game module's `steps` (`HowSteps`: exactly three `{ icon, text }`; the writing rules are in **Three
steps**, `docs/ADDING_A_GAME.md`). It is sized by `--u` inside `.view-screen`. `size="l"` where the
steps are the main thing on the page. The shell always draws it through **How to play**.

**`<RulesSheet story how scoring? note? />`**: the body of every game's `Rules`. `story` is one
scene-setting paragraph in the storyteller's voice; `how` is the steps of play, in order; `scoring`
is one line per way to win points; `note` is the small print. The shell supplies the game's title
and tagline above it, so the tagline is the one-line description and the story never repeats it.

**`<Vote options value? onVote? disabled? changeable? layout? label? counts? />`**: pick one.
`options: { id, label, hint?, color?, media?, disabled? }[]`. Pass `value` from the view so the
pick survives reconnects. It locks after a pick unless `changeable`. `layout="grid"` gives two
columns for `media` (drawings). `counts` (`id -> n`) shows tallies after the reveal.

**`<RevealStage items step? startAt? interval? layout? onDone? sound? />`**: step-through reveal
with the shared pop motion. Three drivers:
1. `step` (controlled): the game puts the index in its view; all devices follow.
2. `startAt` (server ms) + `interval` (ms): each device computes the step from the server
   clock, so the screen and phones stay in sync with no extra messages. Use this for reveals.
3. `interval` alone: local auto-advance from mount.

`layout`: `stack` (accumulate), `row` (side by side, comic panels), or `single` (the current item only).
`sound`: the cue per new step (see **Sound**). Default `reveal`, or `count` when steps are under
400 ms apart (a list popping in). Pass a shared name, `(step) => play('mine')` for your own, or
`false`.

**`<DrawingCanvas strokes? onChange? onStroke? onStrokeProgress? aspect? colors? widths? maxStrokes? singleStroke? disabled? underlay? paper? tools? label?>overlay</DrawingCanvas>`**:
vector drawing input.
- Controlled with `strokes` + `onChange(strokes)`, or uncontrolled.
- `onStroke(stroke, all)` fires when a stroke ends.
- The toolbar has an eraser beside Undo: it cuts out what the finger rubs over (`eraseStrokes`,
  `src/shared/strokes.ts`), sized by the brush buttons. Picking a color goes back to drawing, and Undo
  brings back what was rubbed out. It suits any ink set, including drawings on a transparent ground.
- `onStrokeProgress(newPoints, strokeSoFar)` fires about every 50 ms while drawing. Send these as
  an action, and have the game rebroadcast them with `ctx.broadcastEphemeral`, for live strokes.
- `singleStroke`: one continuous stroke, then the canvas locks with no eraser or undo (Forgery).
  `maxStrokes` caps the count.
- `colors`: the ink set. One color hides the palette (pass the seat color).
- `widths`: brush sizes in virtual units (default `[6, 14, 32]`).
- `underlay`: read-only strokes drawn beneath, for other players' strokes, live or finished.
- `paper`: background (default `#fffdf7`; use `var(--stage)` for a dark canvas, since seat colors
  are designed to read on dark).
- Children render as an overlay with `pointer-events: none` by default. That's where Cracked
  Cookbook's stickers go.
- Points are thinned, and input stops at the format caps.
Exports `DEFAULT_COLORS` and `DEFAULT_WIDTHS`.

**`<StrokeView drawing? strokes? aspect? paper? animate? label? />`**: read-only SVG renderer
(crisp on a TV). Give it a stored `Drawing` (from `useAsset`) or bare `strokes`. `animate`
(`true` = 1.2 s, or total ms) draws the strokes on in order, which is good for reveals.
`paper="transparent"` for stickers.

**`<KeepsakeButton make label class? />`**: the share button for a keepsake (see **Keepsakes** below).
A 44 px outlined circle, icon only (share on phones that can share files, download elsewhere),
with a busy spinner, a check when done and a red mark if drawing failed. It never throws into the
UI. Always a small secondary action: tuck it at the end of a card or in the dock, never as the
screen's main button, and never give it a text label (the `label` is its accessible name: say what
is shared, "Share this strip").

**`<Cameo cue preload? />`**: a character popping up from the bottom edge of the TV stage for a
moment, like a puppet over a theatre's edge, then sinking back. A `cue` is `{ id, shots, title?, holdMs? }`:
one or two `shots` (`{ src, side: 'left' | 'right', faces? }`), shown for `holdMs` (default 1800 ms);
`faces` is where the figure looks in its drawing, and a figure that would look off-screen is
mirrored so it always faces the middle;
bump `id` for every cue, and a newer cue replaces the one up. Only transform and opacity animate,
`preload` decodes every image on mount, it never takes taps, and under reduced motion it simply
appears and goes. TV only: render it inside a game's `Screen` (the shell's stage is its box). Use it
for the cast (the Prince, King Mustard) at a game's big moments, never as decoration on a loop.
Cues come from `defineMoments` (see **The host announces, he doesn't narrate**). Royal Decree is the reference:
`src/games/royal-decree/cast.ts` lists each moment's sounds, the Prince's line and his pose.
A cue can also carry a `title`, the parchment title card. The Prince's poses are shared by every
game (`src/client/cast/prince.ts`, cut-out WebPs about 900 px tall in `src/client/cast/art/`).

**`<QR value size? ecc? fg? bg? label? />`**: QR code as SVG from the in-house encoder
(`kit/qrEncode.ts`: byte mode, v1-10, verified against a decoder). No external service.

### Keepsakes

Things players made are the best way the site spreads: a picture dropped into a group chat with
the site's address on it. `src/client/kit/keepsake.ts` does everything except the game's own
picture:

```ts
import { KeepsakeButton, drawStrokesBox, wrapText, type KeepsakeSpec } from '../../client/kit';

// In the game's keepsake.ts (client only): describe the picture, the kit does the rest.
const spec: KeepsakeSpec = {
  width: 1200, height: 900,            // the picture; the kit adds the footer below it
  filename: 'my-thing.png', title: 'Something from My Game',
  draw: (ctx, w, h) => { drawStrokesBox(ctx, drawing, 40, 40, w - 80); /* ... */ },
};
<KeepsakeButton label="Share this thing" make={() => spec} />
```

- **The stamp.** Every keepsake ends with the same footer: a ticket stub (perforated tear line,
  raffle-pink punch) with "Free Party Games" in the display face and `location.host` in mono, so
  the address is right on any deploy. Draw above it; do not add your own site name.
- **Sharing.** The PNG goes to the system share sheet when `navigator.canShare({ files })` allows
  it (phones), otherwise it downloads. Closing the share sheet is not an error.
- **Helpers.** `drawStrokesBox(ctx, drawingOrStrokes, x, y, w, { aspect?, paper? })` draws a vector
  drawing with the same smoothing as `StrokeView` and returns its height; `wrapText(ctx, text, maxW, maxLines)`
  wraps with an ellipsis; `renderKeepsake(spec)` returns the PNG `Blob`; `makeKeepsake(spec)` renders then
  shares or downloads; `canShareFiles()`, `keepsakeHost()`.
- **Fonts.** Set `ctx.font = keepsakeFont('display' | 'body' | 'mono', px)` so the picture uses the
  shell's faces (Fraunces, Atkinson, Martian Mono). `KeepsakeButton` loads them before it calls
  `make`, so measuring text there is accurate; call `loadKeepsakeFonts()` yourself if you measure elsewhere.
- **Where.** On the phone, at the moment the thing is finished and only from the data already in the
  view and assets (a strip in the tally and in "who applauded your strips", never on the vote screen; the drawing at the Forgery reveal; a dish at the
  Cookbook reveal, the Conspiracy board at the finale). If the TV shows it, the phone still gets the
  button: phones are what share. Never behind a TV-only view.

### Hooks

| Hook | Returns |
|---|---|
| `useServerClock()` | The room's `ServerClock`: `now()` (server ms, on game time: it stands still while paused), `toLocal(serverMs)` (schedule audio and animations on this device), `at(serverMs, fn)` (returns cancel), `paused`, `offset`, `rtt`, `synced`, `subscribe(fn)`. NTP-style: a burst of 5 pings on join, then one every 60 s; the lowest-rtt sample of the last 8 wins, and every reconnect starts over. Outside a room it falls back to local time. Time anything that follows a server timestamp with `at`, never a bare `setTimeout`, so it holds through a pause. |
| `usePaused()` | True while the host has paused the game. |
| `useServerNow(everyMs = 250)` | Server ms, re-rendering on an interval (0 = no ticking). |
| `useAssets(ids)` | The page-wide asset map. Missing ids are requested once (batched, shared across games and rooms, since ids are content hashes) and appear when they arrive. The `assets` prop that `Player` and `Screen` receive is the same map. |
| `useAsset<T>(id)` | One asset, or `undefined` while loading. |
| `useDraft(value, send, opts?)` | Autosave for half-typed text or a half-finished drawing, without server load. Calls `send(value)` only when the page is hidden (`visibilitychange` / `pagehide`) once `leadMs` (default 1500) before the server-time `deadline`, and when the host skips the phase, skipping an empty value, an unchanged one, `enabled: false` (already submitted) and anything after unmount. `opts`: `{ deadline?, enabled?, leadMs?, isEmpty? }`. The game side is in `docs/ADDING_A_GAME.md`, **Drafts (autosave)**. |
| `useRevealStep(startAt, interval, count, enabled = true)` | The index of the last visible reveal item, from the server clock: -1 before `startAt` (server ms), one more every `interval` ms, capped at `count - 1`. It is the timer inside `RevealStage`; use it when a game draws its own reveal (markers placed absolutely on a picture) and can't use `RevealStage`'s flow layout. Every device stays in step with no extra messages. `startAt` omitted counts from mount; `interval` omitted shows everything. It plays no sound: cue each new step yourself. |
| `useEphemeral(handler)` | Subscribes to `ephemeral` messages (live, unstored traffic) while mounted. |

### Sound

Sound works the way a game show's does: short, punchy, cartoony cues that mark a *moment*
(someone joined, time is up, the forger is caught), never a constant bed of noise. Every effect
is synthesized at play time with Web Audio (oscillators, filtered noise, envelopes): no audio
files, no samples, nothing to download. Repeats get a little random pitch so they don't grate.

**One device plays.** The TV plays the room's music and effects, or the host's phone when no TV
is connected. Every other phone stays silent: `sfx.play` there does nothing, so call it freely
from `Player` and `Screen`. The one exception is a cue meant only for the person holding that
phone (Royal Decree's "the sceptre is yours" chime): call `sfx.armLocal()` from a tap, then play
it with `{ local: true }`. Keep it rare, and always pair it with something visible. Audio starts after the first tap anywhere (browser rule). A TV that
rejoins mid-game in Safari stays silent until someone taps it.

**Settings, two places (owner decision).** Settings live where people already look, so finding
them adds no click for anyone playing. **Game settings** (the rules of the picked game, its
`settingsFields`) are part of the game's **Next up** card, one component with its name and
tagline: the host edits them there (TV, or the host's phone, where Next up unfolds right under
the picked game; tapping the picked game again clears the pick, in the lobby; `GameSettingsEditor` in `src/client/app/Settings.tsx`, drawn inside `SelectedGame`), and
everyone else reads them there as one line. After a game, the host's phone shows Next up under
the results, so the host can change them before Play again. They are hidden during a game. **Room settings**
(sound, voices, pop-ups, room actions) are in the gear menu, which reads **Settings** next to the
gear in the lobby so it is easy to find.

**Header buttons.** Beside the gear, in one row and one style (`.tool-btn`): **info** then the host's
**pause**. On a phone they are 48px (44px at 380px wide or less) and the game's title takes what
is left: whole, on up to two lines, or not at all (never cut off). Whoever watches a game without a
seat reads its name on the page instead, over "You're up next".

**Menu.** One gear on every device (`RoomMenu`, `src/client/app/RoomMenu.tsx`, icon from
`lucide-preact`) opens one panel, top to bottom: **Custom pack** (the host's
phone only, when the game declares `packSlots`: the house pack, packs saved on the device, and a
full-screen editor, see **Custom packs** in `docs/ADDING_A_GAME.md`), **Room settings** (the **Music**,
**Sound effects**, **Voices** and **Pop-ups** switches, only on the audio device) and the device's room actions (phone: share,
skip ahead, end game, leave room; TV: skip ahead and end game, for the host). Skip ahead is only
there while a game runs unpaused; How to play is not in this menu (see **How to play**). The gear sits in the
phone header, top-right of the TV lobby, and at the end of the TV's footer rail in a game, where the
panel opens upward. The sound switches are on by default and saved on that device (`fpg:music`,
`fpg:sfx`, `fpg:voices`), so choices made in the lobby carry into games. Game settings live in the room, not on
the device: see **Game settings** in `docs/ADDING_A_GAME.md`.

**Two audio contexts** (`src/client/audio/engine.ts`). Music plays through its own, with a long
output buffer (`latencyHint: 'playback'`), so a busy or slow TV doesn't drop beats. Effects, clips
and game synths keep a short one so they land on time. Keep them apart: connect nothing but music
to `musicCtx()`.

**Music loop and changes** (`music.ts`). A song starts again where it stops being audible (measured
from the file, -40 dBFS), not where the file ends. A new song is at full level in 0.2 s while the
old one fades over 1.5 s.

**Ducking.** A big stinger (`start`, `fanfare`, a game's verdict sting) drops the music to half for
the length of the sting, and a spoken line to 45% while it lasts: down in 0.15 s, back over 0.6 s.
A new duck never cuts short or lifts one still holding.

**Shared cues** (`sfx.play(name)`; the shell and kit already fire the ones marked *auto*):

| Name | Fires | Sound |
|---|---|---|
| `join` | *auto*: a player joins | Bubble pop, pitched by seat so a wave of joins plays a tune |
| `leave` | *auto*: a player leaves | Soft falling blip |
| `pick` | *auto*: the host picks a game | Two-step click, up |
| `start` | *auto*: a game starts | Rising whoosh into a major stab (ducks) |
| `fanfare` | *auto*: results | Three-note run into a held chord (ducks) |
| `back` | *auto*: back to the lobby | Two-note settle, down |
| `tick` / `timeUp` | *auto*: `Timer`, last 5 s / zero | Woodblock tick, climbing / cartoon buzzer |
| `reveal` | *auto*: each `RevealStage` step | Whoosh into a low thump |
| `count` | *auto*: fast `RevealStage` staggers | Coin tick climbing the scale |
| `card` | *auto*: a `PromptCard` appears | Papery flick |
| `lockIn` | `useSfxCount(n)` | Soft glassy tick: someone answered, voted, locked in |
| `score` | points land | Three quick rising dings |
| `award` | podium 3rd / 2nd | Rising award flourish (pitched up for 2nd) |
| `winner` | podium 1st | Full fanfare with shimmer (ducks) |

**API** (all from the kit):

```ts
import { sfx, defineSfx, useSfxCount, useSfxCue, useSfxHold } from '../../client/kit';

useSfxCount(view.voted.length);                     // lockIn tick, climbing, each time it goes up
useSfxCue(view.phase, (p) => p === 'tally' && play('rimshot')); // on change, never on mount
useSfxHold(view.phase === 'play');                  // silence effects while true
sfx.play('score', { delay: 1700 });                 // options: pitch (semitones), delay (ms), vol, n
```

Derive cues from the view on the client (a count that went up, a phase that changed). Game logic
never knows about sound. Call the hooks at the top of both `Player` and `Screen`, so the cue
plays whichever one the audio device is showing.

**A game's own cues.** Put them in the game's folder (`src/games/<id>/sfx.ts`), so the synth
code ships in the game's chunk:

```ts
import { defineSfx } from '../../client/kit';
export const play = defineSfx({
  caught: { duck: 1.2, vary: 0, play(v) { v.tone({ f: 660, to: 990, dur: 0.3, type: 'triangle' }); } },
});
// play('caught') is typed: a misspelt name doesn't compile.
```

A recipe's `play(v)` calls `v.tone({ f, to?, type?, at?, dur, vol?, attack?, lp?, wobble? })`
and `v.noise({ at?, dur, vol?, filter?, freq?, to?, q? })`; `v.n` is the `n` option (a count).
Recipe options: `duck` (seconds), `vary` (random ± semitones, default 0.4), `gap` (skip a repeat
within this many ms, default 60). Keep effects under a second and quieter than you think: they
sit just under the music. Audition everything on `/dev/kit.html` (Sounds).

**Recorded clips.** For what a synth can't carry (the Prince speaking, a crowd, a splash), a game
puts short MP3s in `src/games/<id>/audio/` and names them with `defineClips` in `clips.ts`:

```ts
const URLS = import.meta.glob('./audio/*.mp3', { eager: true, query: '?url', import: 'default' }) as Record<string, string>;
export const clips = defineClips(URLS, {
  hit: { files: ['hit-1', 'hit-2'], voice: true, priority: 2 }, // the Prince (two takes, picked at random)
  splash: { files: ['sfx-splash'], vol: 0.8 },                  // a recorded effect
});
```

Clips pass the same gate as synth cues (audio device only, the Sound effects setting, holds) and
are fetched only once this device becomes the audio device. Voice lines (`voice: true`) share one
voice: a line never starts over another unless its `priority` is higher, in which case it cuts the
other off, and lines duck the music. When a line plays is the game's moment table's call
(`defineMoments`), not the clip's. The **Voices** switch silences voice lines only; recorded
effects follow **Sound effects**. The **Pop-ups** switch hides the host's figures on the TV (title
cards still show). Turning Voices off hides him too; turning Pop-ups off leaves his voice (owner
decision). Keep lines under about 3 seconds, trimmed and loudness-matched (mono, 64 kbps). Every file
must be named by a spec and every name must exist (`tests/clips.test.ts`). Royal Decree is the
reference: the Prince's lines were made in ElevenLabs with one saved voice, "The Prince".

| Game | Signature cues |
|---|---|
| Forgery | `busted` (gallery alarm when the vote lands), `stamp` (the FORGED seal), `caught` / `escaped` (last reveal step) |
| Comic Chaos | `flip` (each panel in the reveal), `rimshot` (the tally), `award` (2nd/3rd place), `winner` (1st place) |
| Cracked Cookbook | `serve` (service bell: a dish submitted, each dish revealed), `sticker` (a prop placed) |
| Wiki-what | `fooled` (a fake that fooled someone is unmasked), `right` (the real answer is shown) |
| Second Witness | `witness` (a shared group turns over in the reveal: a chime that grows with its size), `twins` (a new pair leads the kindred-spirits board, or the final board: two bells answering, then a chord) |
| Alphabet Soup | `solved` (a spoon on a bowl: your group got its word; on the TV, each group that solves), `miss` (a soft plop on a wrong guess) |
| Royal Decree | `land` (two bells: the sceptre lands), `obey` (the chain is obeyed), `hit` (a life lost), `out` (knocked out: a falling wah-wah-wah), `golden` (the golden sceptre: a snare roll into a shimmer), `revive` (a life won back), `boom` (the duel reveal) |
| Put It Back | `drop` (objects land on the painting), `catch` (a ring catches the true spot at the reveal), `miss` (a marker that missed every ring) |
| Court of Curses | `trade` (wax-seal chime), `offering` (vault latch), `veto` (gavel slam), `disgrace` (shattering seal), `verdict` (court trumpet) |
| Library Liars | `bell` (questioning opens: a desk bell), `bluffed` (a bluffer is unmasked: a rubber stamp), `scholar` (the Scholar and the true story: a book opening, a warm chord) |

### Stroke format (`src/shared/strokes.ts`, `src/shared/strokeSchema.ts`)

```ts
interface Stroke { c: '#rrggbb'; w: number /* 2..80 units */; p: number[] /* flat [x0,y0,x1,y1,...] ints */ }
interface Drawing { v: 1; aspect: number /* w/h */; strokes: Stroke[] }
```

- The virtual box is `STROKE_UNITS` (1000) wide and `1000 / aspect` tall.
- Caps: `MAX_STROKE_POINTS` (1000 per stroke), `MAX_STROKES` (300), `MAX_DRAWING_POINTS`
  (5000). The largest drawing fits in one 64 KB message (`tests/strokes.test.ts`).
- `strokes.ts` is zod-free: types, caps, `makeDrawing`, `countPoints`, `strokeBounds`.
  Everything is re-exported from the kit.
- Game logic validates with `StrokeSchema`, `StrokesSchema` or `DrawingSchema` from
  `strokeSchema.ts` inside its `actionSchema`, then calls `ctx.putAsset(drawing)` and puts the id
  in views.

### Layout helpers (CSS classes)

| Class | Use |
|---|---|
| `g-stack` | Vertical stack with `--s4` gaps |
| `g-center` | Centred column that fills the stage (screen calls) |
| `g-row` / `g-spread` | Wrapping row / space-between row |
| `g-call` | The big display call in the accent (`--t-mega`) |
| `g-title` | Display title (`--t-xl`) |
| `g-muted` | Secondary text |
| `g-panel` | Card on the game's `--stage` color |
| `g-list` | Unstyled list of surface rows |
| `g-hit` | The giant full-width phone button (pressed state included) |
| `g-fill` | On a phone page's root: fill mode, the page takes the phone's whole free height (see **Fill mode**) |
| `eyebrow` | Mono uppercase label |
| `btn`, `btn-primary`, `btn-ghost`, `btn-danger`, `btn-block`, `btn-s` | Buttons (56px tall; `btn-s` is 44px). A disabled `btn-primary` is a dashed outline in the accent over a faint tint, at full opacity: clearly a button that isn't ready yet, never a muddy half-faded fill. Don't restyle it per game. |
| `input`, `field` | Text inputs |

