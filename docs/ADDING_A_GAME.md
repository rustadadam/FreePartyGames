# Adding a game

A game plugs in through one contract, `GameDefinition` in `src/core/game.ts`, and one line in each of two registries. Core never special-cases a game.

## Steps

1. **Copy the template.** `cp -r src/games/_template src/games/my-game`. The template is Tap Duel, a tiny reference game.
2. **Set the manifest** in `logic.ts`: a unique kebab-case `id`, `title`, `tagline`, `minPlayers`, `maxPlayers`, `screen` (`'required' | 'optional' | 'none'`) and `estMinutes`. Leave out `classic: true` (the short list the lobby shows first; which games are on it is the owner's call). Leave out `hidden: true` (that flag only lists a game in dev builds). `maxPlayers` is your game's own cap (at most 30, the room size): `setup` never gets more players than that, and players over it spectate your game and get no view.
3. **Write the logic** in `logic.ts`. It stays pure TypeScript: no DOM, no Cloudflare, no `Math.random` or `Date.now` (use `ctx.rng` and `ctx.now()`).
   - `actionSchema`: a strict zod schema for every action a phone can send. Nothing reaches `onAction` without passing it.
   - `setup(ctx, players, settings, pack)` returns the initial state. State must be plain JSON: it is snapshotted when the room hibernates.
   - `defaultSettings` and `settingsFields`: what the host may change in the lobby (see **Game settings** below).
   - `onAction(state, ctx, playerId, action)` and `onTimer(state, ctx, key)` mutate the state in place.
   - `onPlayerLeave` / `onPlayerReturn`: the game must never wait on a player who left. `onPlayerLeave` can arrive straight after `setup`, for a seated player whose phone is asleep, so anything `setup` hands out (a role, a turn) must cope with its owner being gone and maybe returning.
   - `view(state, viewer)` projects the state for one viewer (`{kind:'player', id}` or `{kind:'screen'}`). **Hide every secret here.** Keep views under 64 KB: reference drawings by asset id.
   - `result(state)` returns `null` until the game is over, then `{scores, summary?}`.
   - `bot.act(view, rng, me)` returns a legal action or `null`. Bots let one person test an 8-player game and let the contract test play your game.
4. **Write the UI** in `ui.tsx`, default-exporting `{Player, Screen, Rules, steps, now}` (see `src/client/gameModule.ts`, **Three steps** and **Right now** below). Import only *types* from `logic.ts`, so zod and the logic stay out of the browser chunk. Reuse `src/client/kit/` (DrawingCanvas, StrokeView, Timer, Vote, PromptCard, RevealStage, Avatar, PlayerChip, DoneWall, RoundDots, LookUp, `u()`, hooks); its props are documented in `docs/DESIGN.md` under **Kit**. Add a `[data-game="my-game"]` sub-palette in `src/client/styles/tokens.css` if you want one. Give the game's classes and keyframes a prefix no other game uses (`cc-`, `coc-`): every stylesheet stays loaded once played, and `tests/styles.test.ts` fails on a shared name. Where players make something worth showing (a drawing, a board, a dish), give the phone a small `KeepsakeButton` that shares it as a picture stamped with the site's address: write the game's picture in a `keepsake.ts` and let the kit do the footer and the sharing (**Keepsakes** in `docs/DESIGN.md`).
5. **Register it** with one line in each registry:
   ```ts
   // src/games/registry.server.ts
   import myGame from './my-game/logic';
   [myGame.manifest.id]: myGame,

   // src/games/registry.client.ts
   'my-game': () => import('./my-game/ui').then((m) => m.default),
   ```
   The lobby lists games in the registry's order, so add yours at the end (before `tap-duel`), in both.
6. **Add music (optional).** Drop an MP3 named after the game id into `songs/` (`songs/my-game.mp3`). The TV, or the host's phone when there's no TV, loops it during the game; the lobby does the same with `songs/lobby.mp3`. A game or the lobby may have several (`my-game2.mp3`, `lobby2.mp3`, ...): one is picked at random each time, never the same twice in a row. A game without a file plays in silence. No code change is needed, and `tests/songs.test.ts` fails if a file's name matches no game. Kit components already make sound (timer ticks, reveal whooshes, card flicks); add a few signature cues from your game's own `sfx.ts` with `defineSfx` (see **Sound** in `docs/DESIGN.md`).
7. **Test it.** `npm test` runs `tests/contract.test.ts` over every registered game. Add `tests/my-game.test.ts` for your game's own rules, and for any secret use `recordViews()` / `findLeaks()` from `src/core/testkit.ts`.
8. **Play it.** `npm run build && npm run worker`, open `http://localhost:8787`, host a room, and use **Add bots**. `npm run smoke` plays every game end to end over real WebSockets.

## Three steps

Players rarely finish reading a game's rules. So every game also tells itself in three `steps`,
shown with the kit's `HowStepsList` on the TV's first curtain, on the pause page and wherever a
phone shows How to play; `Rules` stays as the full text behind them.

```ts
const steps: HowSteps = [
  { icon: Eye, text: 'Look at the picture and remember it.' },
  { icon: MapPin, text: 'Tap where your object was.' },
  { icon: Target, text: 'Pick a ring. Smaller wins more points.' },
];
```

- One `lucide-preact` icon and one line of **at most 8 words** each; all three are read in 10 seconds.
- Plain, literal English that a non-native speaker understands, in play order, saying what **you**
  do. The third usually says how you win.
- No game-only words unless the step itself explains them.
- True to `logic.ts`. No settings, numbers or odds that a host can change.

## Right now

`now(view)` is what the info button on each phone answers first: what everyone does in this phase, in one
or two short plain sentences, or `null` when there is nothing to do (the game is over). Type it on the
game's own phases, so a new phase fails typecheck until it has a line:

```ts
const NOW: Record<MyView['phase'], string | null> = {
  write: 'Make up a fake answer for the blank.',
  done: null,
};
const now = (view: MyView) => NOW[view.phase];
```

- The **same words for every player**, so an open sheet never gives away a role or a secret. Read
  only what every view carries alike (the phase and other public fields), never `view.you`.
- True for the TV, players and watchers, in every step inside the phase. Refine by a public field
  where one phase asks for two different things (a drawing round, a vote's count).
- About 20 words at most. Say the goal of the phase, never strategy.
- A game adds no info button or guide of its own: the shell has the one.

## Game settings

Anything the host might want to tune (rounds, seconds per phase) is a setting. A game declares them; the shell renders them. A game never ships settings UI.

1. **Declare the fields** next to `defaultSettings` in `logic.ts`. Every field is a number the host steps up and down:
   ```ts
   export interface MySettings { rounds: number; answerSeconds: number }

   const settingsFields: SettingField[] = [
     { key: 'rounds', label: 'Rounds', hint: 'One Mole per round', min: 1, max: 5, step: 1 },
     { key: 'answerSeconds', label: 'Answer time', hint: 'Per question', min: 10, max: 60, step: 5, unit: 's' },
   ];

   export default defineGame<MyState, MyAction, MySettings>({
     defaultSettings: { rounds: 3, answerSeconds: 25 },
     settingsFields,
     // ...
   });
   ```
   `SettingField` is in `src/shared/types.ts`: `key` (a key of `defaultSettings`), `label`, optional `hint`, `unit`, and `options`, and `min`, `max`, `step`. Set `options` (with `min: 0`, `max: options.length - 1`, `step: 1`) when a setting picks from named choices instead of a numeric stepper. Every default must sit inside its range and on its step (`min + n * step`). Leave `settingsFields` out for a game with nothing to tune.
2. **Read them in `setup(ctx, players, settings)`** and copy what you need into the state. The room passes `defaultSettings` overlaid with the host's picks, already clamped to the fields, so you never validate against the manifest yourself. Name time settings in seconds and multiply by 1000 once, in `setup`. Keep the old `*_MS` constant as the default (`defaultSettings: { answerSeconds: ASK_MS / 1000 }`).
3. **Put anything the UI needs in the view.** The UI cannot see settings. If a phase length is now a setting, expose it (`askMs: s.askMs`) and give it to `Timer` as `total`. Never hard-code the old constant in `ui.tsx`.
4. **Nothing else.** Core sends the fields and current values to the lobby, validates and clamps the host's `setSetting` command, remembers each game's picks for the life of the room (they survive hibernation and the next game), and refuses changes while a game is running. The game's **Next up** card shows them: the host edits them there (on the TV or their phone, in the lobby and under the results) and everyone else sees a one-line summary.

Keep to a few settings per game: the ones a group would plausibly change (length of the game, time pressure). Not every game needs them.

## Custom packs

A host may want their own prompts, words or questions. A game declares which lists it accepts (`packSlots`, next to `settingsFields`); the shell renders one editor for all games. A game never ships pack UI.

1. **Declare the slots** in `logic.ts`:
   ```ts
   const packSlots: PackSlot[] = [
     // Lines: one item per entry.
     { key: 'prompts', label: 'Prompts', hint: 'Played instead of the built-in set', minEntries: 10, maxEntries: 60,
       itemsPerEntry: { min: 1, max: 1 }, maxItemLength: 80 },
     // Groups: a title, then its items (a category and its words).
     { key: 'categories', label: 'Categories', minEntries: 6, maxEntries: 30,
       itemsPerEntry: { min: 5, max: 13 }, maxItemLength: 30, itemLabels: ['Category', 'Word'] },
   ];
   export default defineGame({ packSlots, /* ... */ });
   ```
   `PackSlot` is in `src/shared/types.ts`. An entry is a `string[]`. A slot with `itemsPerEntry {1,1}` is a list of lines; any other slot is a list of groups (the first item is the title). Set `minEntries` so the game never runs short at its longest settings (Second Witness needs as many prompts as its most rounds); no pack may exceed 16 KB in all, and an item at most 120 characters (`src/shared/limits.ts`).
2. **Read it in `setup(ctx, players, settings, pack)`**. `pack` is `Record<slotKey, string[][]>` or `null` (the built-in content). It only ever fits your slots: the room checks entry counts, items per entry and lengths. Decide whether custom entries replace the built-in content or mix with it, say so in the slot's `hint`, and copy what the game needs into the state (the UI cannot see the pack). If the UI needs some of it, put just that in the view (Comic Strip Club sends at most 20 ideas, in the premise round only). Bots get no pack: they play whatever the view shows, and fall back to generic answers for content they have no samples for.
3. **Nothing else.** The host's menu shows a **Custom pack** section (phone only, between games) with the house pack, the packs saved on that device, and an editor: a name, one box per slot (a line per entry; for groups a title line, its items, and a blank line between groups), live counts, and Save and Share. A saved pack lives in the host's `localStorage`; Share makes a link `https://<site>/#pack=...` that carries the pack, compressed, in the fragment (so no server sees it). Opening one saves it on that device. Choosing a pack sends the host command `setPack {gameId, pack | null}`: zod-validated at the boundary (`PackSchema` in `src/shared/protocol.ts`, built on `parsePack` in `src/shared/pack.ts`), host-only, refused while a game runs, checked against your slots, and kept in the room's state (it survives hibernation and the next game) for the life of the room. The lobby only carries a summary (`Lobby.pack`: the slots, and the active pack's name and counts).

## Filling the phone

Some pages want the whole phone: a canvas as tall as the screen allows, lanes to the bottom edge,
a button docked at the bottom with the work above it. The shell owns the frame, so never measure
its header or padding yourself (no `100dvh - 82px`, no `:has()` rules on `.phone-body` or `.stage`).

- **`.g-fill` on your page's root** puts it in fill mode: the phone body and the stage become flex
  columns, the root grows to the full free height (`flex: 1 0 auto`, at least `--fill-h`), and the
  body's padding tightens (8px in landscape) and makes room for the bottom safe area. Make the root
  a flex column or a grid with a `1fr` row, and give the main surface the free space
  (`flex: 1 1 0; min-height: 0`). It can sit on some pages and not others.
- **`var(--fill-h)`** is the free height itself, set on every phone page: the viewport less the
  header (or the reconnect banner) and the body's padding. Use it when a size has to be computed
  from the height, such as a canvas whose width follows its height in landscape
  (`width: calc(var(--fill-h) * 4 / 3)`). A page no taller than `--fill-h` never scrolls.
- `--phone-head-h` (the header bar) and `--phone-top` (everything above the body) are there too,
  but a game should not need them.

Comic Strip Club (`.cs-root`) uses `.g-fill`; Cracked
Cookbook and Alphabet Soup size their pages with `--fill-h`.

## Drafts (autosave)

A half-typed word or half-finished drawing must not be lost when the timer runs out (principle 7 in `docs/DESIGN.md`). The engine re-projects every viewer's view on every action, so drafts are sent rarely and stay out of every view.

**UI.** Call the kit hook next to the input; it sends only when the page is hidden, about 1.5 s before the deadline and when the host skips the phase (the timer then fires 800 ms later), and skips empty or unchanged values and anything after the real submit:

```ts
const [text, setText] = useState('');
useDraft(text, (t) => send({ type: 'draft', text: t }), { deadline: view.deadline, enabled: !view.submitted });
```

**Logic.** The action is named `draft`; its fields are the game's own (`text`, `strokes`, ...).

- **Same limits as the real submit.** Put `draft` in `actionSchema` and validate it with the same zod schema (max length, stroke caps) as the submit action. A draft is never a way around a limit.
- **Never counts as done.** A draft does not lock the player in, does not change "who has answered" counts, and does not end a phase early. It fires no `lockIn` cue.
- **Never in a view.** Store drafts in the state (e.g. `drafts: Record<playerId, Draft>`) and keep them out of every `view()`. The one allowed exception is the author's own view, to restore an input after a reload.
- **On timeout, submit it.** When the phase ends on its timer (`onTimer`), run the normal submit path for every player who has a draft and no submission, then continue as usual. Ending early because everyone submitted needs no drafts. Skip a draft that fails the submit's own validation.
- **Ignored when stale.** A draft that arrives after the player submitted, or in another phase, is ignored without error (like any stale action). Clear `drafts` when a phase begins.
- **Latest wins.** Each draft replaces the player's previous one.

The contract test's idle-player run never sends drafts; cover the timeout path in your game's own test (a draft, then `onTimer`, then check the submission exists and no view carried the draft). The loop itself is `flushDrafts` (see **Shared helpers**); the submit path stays your game's own.

## Shared helpers

`src/core/phases.ts` holds the bookkeeping nearly every game repeats. Pure TypeScript, so it runs in Node tests. Import what you need; nothing here changes the `GameDefinition` contract. Your state needs `playerIds: string[]` and `gone: string[]` for the presence helpers, and `deadline: number | null` for the timer helpers.

| Helper | Use it when |
| --- | --- |
| `armPhase(s, ctx, ms, { key?, timerMs? })` | A phase starts. Clears and sets the timer (key `'phase'` by default) and sets `s.deadline = now + ms`. Pass `key` when `onTimer` switches on several keys. Pass `timerMs` when the timer should fire at another time than the deadline players see: a grace period (`ms + GRACE_MS`) or a short fuse when nobody is left (`500`). If you also keep the phase length for the timer ring, wrap it: call `armPhase`, then set `s.phaseMs = ms`. |
| `disarmPhase(s, ctx, none, key?)` | The game ends. Clears the timer and sets `s.deadline` to `none` (`0` if your view sends `s.deadline \|\| null`, else `null`). |
| `presentIds(s)` | The seated players who have not left, in seat order. |
| `isPresent(s, id)` | The guard at the top of `onAction`: seated and not gone. |
| `markGone(s, id)` / `markReturned(s, id)` | The body of `onPlayerLeave` / `onPlayerReturn`. `markGone` returns false when they had already left. |
| `allPresent(s, done)` | The early-end check: every present player has submitted, voted or readied (`allPresent(s, (id) => id in s.inbox)`). True when nobody is present. |
| `isStaleRound(current, claimed)` | Actions carry `round` and are ignored when it is not the current one. An action without `round` is never stale. |
| `flushDrafts(s, submit, ids?)` | The phase ended on its timer: runs your own `submit(id, draft)` once per stored draft, then clears `s.drafts`. `submit` skips players who already submitted and drafts that fail validation. `ids` sets the order. |
| `addTo(map, id, n)` | `map[id] += n`, starting from 0 (scores, tallies, counters). |

What stays in your game: `startRound` / `endRound`, who counts as "done", and the submit path. Those differ per game, so they are not shared.

## What the contract test enforces

For every registered game, with and without a screen:

- the manifest is valid, and the server and client registries hold the same ids;
- bots finish the game with the minimum, 8, 20 and its own `maxPlayers` (clamped to the manifest), on 3 seeds, and once more with 30 players in the room (the engine seats only your `maxPlayers`; the rest spectate and get no view);
- nothing throws, every view is JSON-serializable and at most 64 KB, and every action passed `actionSchema`;
- at least two different players act;
- with every player idle, the game still ends on its own timers, so give every phase a deadline;
- the game survives a snapshot and restore every few steps, with identical views afterwards;
- stale or out-of-turn actions don't throw, and a player leaving mid-game doesn't stall it;
- every settings field names a key of `defaultSettings`, every default fits its field, and the game still finishes with every setting at its minimum and at its maximum;
- every pack slot is valid, the fullest generated pack fits the 16 KB cap, and bots finish the game with a generated pack at each slot's fewest and most entries (also at the largest settings, and across snapshot/restore) and with no pack.

Don't weaken this test to get green. Fix the game.

## Rules of thumb

- Put deadlines in views as server timestamps; the kit `Timer` counts down with the phone's clock offset.
- Pause needs nothing from a game. `ctx.now()` and timers run on game time, which stands still while the host has paused, and so does the client's clock: in the UI, time things with `useServerClock().at(serverMs, fn)`, not `setTimeout`. An action already on its way still arrives during a pause, at the frozen time.
- Store drawings with `ctx.putAsset(strokes)` and put the returned id in views. Never store a secret as an asset: ids are content hashes, so they can be guessed.
- Use `ctx.broadcastEphemeral` only for live, public, unstored traffic, such as in-progress stroke points. Spectators receive it too.
- Validate any user-supplied keys (player ids, indices) against your own state.
- Games are original: their own names, art, prompts and music.
- Size TV (`Screen`) CSS in `calc(N * var(--u))`, the 16:9-safe unit, never `vh`, so it fits 4:3 and laptop windows too; from TSX use the kit's `u(N)` (`<Avatar size={u(8)} />`). Phone rules and full-frame heights (`100vh`) keep `vh`. See docs/DESIGN.md, Type.
- Show "who has acted" with the kit's `DoneWall` and the round with `RoundDots`, never "2 of 4 done" or "Round 1 of 5" text (docs/DESIGN.md, principle 13).
- While the TV shows the thing (a reveal, a tally, a song), the phone shows the kit's `LookUp` (a TV glyph and at most three words), never a paragraph about the screen.
