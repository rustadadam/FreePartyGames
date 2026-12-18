# Free Party Games — Build Plan

## Context

The repo is empty: it holds a `Readme.md`, the game sketches in `Games.md`, and has no commits. The origin is `github.com/rustadadam/FreePartyGames`. The goal is a Jackbox-style party platform for 5–30 friends, built and run for free:

- The host opens the site and gets a room code and a link.
- Friends tap a texted link, or type the code on the home page, and play on their phones.
- Some games use a shared TV or laptop screen. Others run with only a host phone.
- New games plug in through one stable contract.
- The first run builds the platform and all five games in `Games.md`. The run happens in an unattended Claude cloud session. This file is the source of truth for that run.

### Decisions already made (by the owner)

| Area | Decision |
|---|---|
| Realtime and hosting | **Cloudflare Workers with Durable Objects**, on the free plan. One Worker serves the static site and the API. Each room is one SQLite-backed Durable Object that holds WebSockets through the Hibernation API. The server is authoritative. |
| Frontend | **Preact, TypeScript and Vite.** |
| Scope | **The platform and all 5 games.** |
| Budget | **None.** Don't track spend, estimate it, or report it. |
| Design | Follow the `frontend-design` skill, which is committed at `.claude/skills/frontend-design/SKILL.md`. |
| Tests | Lean. Test only the invariants that must not change, especially the game contract, and tests that speed up development. Add no alerting. |

### Why Cloudflare (for the record)

- Vercel and Netlify functions can't hold WebSockets.
- GitHub Pages is static-only.
- With peer-to-peer WebRTC, the game dies when the host's phone locks or switches to Messages to text the link.
- The Durable Objects free tier (100k requests per day) is far beyond friend-group use, and edge WebSockets keep latency low.

## Architecture

Use one npm package, no monorepo tooling.

```
src/
  shared/        protocol.ts (message types + zod schemas), types.ts, roomCode.ts
  core/          engine.ts — pure TS room engine (lobby, seats, host, game lifecycle,
                 timers, per-viewer projection, asset store, bots). No Cloudflare or DOM imports.
  server/        worker.ts (routes + static assets), RoomDO.ts (thin adapter: engine <-> WebSockets,
                 alarms, storage)
  client/        app shell: Home (Host / Join), JoinByLink, Lobby, ScreenView, PlayerView,
                 reconnect banner, wake lock; kit/ (DrawingCanvas, Timer, Vote, PromptCard,
                 RevealStage, Avatar, QR) — shared UI every game reuses
  games/
    _template/   tiny reference game ("Tap Duel"), dev-only, copied to start new games
    <gameId>/    logic.ts (server-safe) + ui.tsx (Preact) + content.ts (prompt packs)
    registry.server.ts, registry.client.ts
tests/           contract.test.ts, engine.test.ts, per-game invariant tests
scripts/smoke.ts wrangler dev + Node ws clients play every game with bots
docs/            ADDING_A_GAME.md, DEPLOY.md
plan/            PLAN.md (this file), LEDGER.md, REPORT.md
```

### Rooms and joining

- `POST /api/rooms` returns a 4-letter code. Use letters only and drop the ambiguous ones (no I, O or L).
- The Durable Object is addressed by `idFromName(code)`.
- `GET /:code` serves the single-page app, which opens the join screen with the code filled in. The home page has a code entry box.
- The host chooses a mode:
  - **Screen**: this device is the shared display and not a player. It shows the code, a QR code and the link.
  - **Host-player**: this phone plays and also holds the host controls.
- If the host-player leaves, host controls move to the next player.
- Identity is a random `playerId` plus a secret token, stored in localStorage per room. Reconnecting with the token restores the seat and the score.
- The room holds 30 players plus one screen. Each game keeps its own `maxPlayers` (20 for the current games). When the room holds more than the selected game's cap, the first `maxPlayers` present players in seat order play (the host-player always, connected humans before bots before players inside the disconnect grace, never away players) and the rest spectate that game like late joiners, then play the next one. The rule lives in `src/shared/seating.ts`.
- Phones use the Screen Wake Lock API, plus a visible reconnect banner with automatic retry.

### Protocol

Validate every message with zod at the boundary.

- **Client to server:**
  - `hello {code, token?, name, role}`
  - `action {payload}`
  - `host {cmd: selectGame|start|skip|kick|returnToLobby|addBots}`
  - `ping {c}` (clock sync)
  - `hb` (heartbeat, every 5 s while visible; the Durable Object answers it at the edge)
  - `assetReq {ids}`
- **Server to client:**
  - `welcome {you, token, serverNow}`
  - `room {lobby}`
  - `view {gameId, gameView}`
  - `ephemeral {payload}`
  - `assets {...}`
  - `pong {c, s}`
  - `hbAck`
  - `error`
- **Full views.** Each viewer gets a full projected view whenever state changes. Views must stay small.
- **Drawings.** Drawings are vector strokes, stored once as content-addressed assets through `ctx.putAsset`. Views reference them by id, and each client fetches and caches them once.
- **Ephemeral messages.** Use the `ephemeral` channel for live, unstored traffic, such as in-progress stroke points in Forgery.

### Game contract (the "easy hookup")

```ts
interface GameDefinition<S, A, Settings> {
  manifest: { id; title; tagline; minPlayers; maxPlayers; screen: 'required'|'optional'|'none';
              estMinutes; hidden?: boolean };
  defaultSettings: Settings;
  actionSchema: ZodType<A>;
  setup(ctx: GameCtx, players: PlayerInfo[], settings: Settings): S;
  onAction(state: S, ctx: GameCtx, playerId: string, action: A): void;   // mutate, engine snapshots
  onTimer?(state: S, ctx: GameCtx, key: string): void;
  onPlayerLeave?/onPlayerReturn?(state, ctx, playerId): void;
  view(state: S, viewer: {kind:'player', id} | {kind:'screen'}): unknown;  // hides secrets
  result(state: S): GameResult | null;   // non-null = game over
  bot: { act(view: unknown, rng: Rng, me: string): A | null };
}
// GameCtx: rng (seeded), now(), setTimer(key, ms), clearTimer, putAsset, broadcastEphemeral, log
// Client side: { Player: FC<{view, send, me, assets}>, Screen: FC<{view, assets}>, Rules: FC }
```

- **Adding a game:** copy `_template/`, then add one line to each registry. `docs/ADDING_A_GAME.md` explains the steps.
- **Bots:** in dev builds, a host button adds bots, so one person can test an 8-player game.
- **No-screen play:** when there's no screen, every phone renders the shared information the game needs. Every game in this run is `screen: 'optional'`. The contract still supports `'required'`.

## Games

Each game is original in name, look and prompt content. Game mechanics follow the sketches in `Games.md`. All prompt packs are written fresh, with no third-party text, art or music.

1. **Forgery** (working name for the "fake artist" sketch: an original hidden-impostor drawing game, not a recreation of the board game, so it uses its own name, art and prompts)
   - Every player except one gets a category and a secret word. The forger sees only the category.
   - Players take turns, two laps. Each turn is one continuous stroke on a shared canvas, in the player's own color, and everyone sees the strokes live.
   - Everyone votes on who the forger is.
   - If the forger is caught, they get one guess at the word and steal the win if they're right.
   - Scoring runs over several rounds, and the forger rotates.

2. **Comic Strip Club**
   - Round 1: each player writes a prompt.
   - Rounds 2–4: each player draws panels 1–3. Each panel can see only the previous item in its chain.
   - Chains rotate so that no player works on the same strip twice in a row, when the player count allows it.
   - The reveal plays each strip panel by panel, on the screen or on every phone in sync. Then everyone votes for a favorite.
   - **Shuffle/remix:** builds new strips from random panels. It's first in the cut order.

3. **Cracked Cookbook**
   - Rounds 1–2: each player draws and names ingredients or scene elements.
   - Round 3: each player gets a meal prompt (Breakfast, Lunch or Dessert, with a twist such as "breakfast for a dragon"). They compose a dish scene with props drawn by other players, placed as movable stickers, plus their own strokes.
   - Everyone votes. The dish creator scores per vote, and each prop artist gets a bonus per vote on any dish that used their prop.

4. **Wiki-what** (`wiki-what`, reworked 2026-12-18; owner decisions unless marked)
   - A bluffing trivia game: everyone writes a believable fib for a strange-but-true fact, then tries to pick the real answer out of everyone's fibs.
   - **Manifest:** title "Wiki-what", 3–16 players, screen optional, about 10 minutes. Tagline and story are rewritten in the Prince's voice (see DESIGN.md voice); the builder writes them.
   - **Loop per question:** `write` → `guess` → `reveal`, then the next question, then `done` (the shell podium). There is no end-of-game bonus phase any more: the old `bonus` phase, the `BONUS_*` constants and `bonusDelays` go.

     | Phase | TV | Phone |
     |---|---|---|
     | `write` | The prompt, `DoneWall`, timer | The prompt and one input "Your fib", docked button. If the fib matches the real answer it is refused and the instruction line becomes "That's the real answer! Write a fib." |
     | `guess` | Prompt and all options as numbered tiles, `DoneWall`, timer | Prompt and option buttons; your own fib marked and locked; pick changeable until the phase ends |
     | `reveal` | Fibs unmasked worst first with author(s) and who fell for each, then the truth with its source article and fun fact | `LookUp` while the TV reveals, then own result + `PointsNote`. With no TV, the full reveal |

   - **Writers:** everyone present writes a fib for every question, up to 8 writers per question. Above 8 players each question gets 8 writers, rotated evenly (a shuffled cycle, so everyone writes about equally). A non-writer's phone in `write` shows `LookUp` or a short wait card.
   - **Options:** the truth plus one per distinct fib. If there are fewer than 4 options, house fibs from the pack top them up to 4.
   - **Truth check** (fixes the "people type the real answer" bug): compare normalized text: lowercase, strip accents and punctuation, collapse spaces, drop a leading "a", "an" or "the", drop a trailing "s" on the last word. A row may also carry `alts` (other accepted spellings of the truth). A `write` that matches is refused, and only that writer's view carries a flag saying so (never the truth text). A draft that matches at the deadline is dropped, not submitted.
   - **Duplicate fibs:** two fibs that normalize the same become one option credited to every author (`by: string[]`). Each author scores for every picker, and none of them can pick it. A fib that matches a house fib removes that house fib from use.
   - **Display:** every option, truth included, is shown trimmed, single-spaced, first letter capitalized and with one trailing full stop removed, so style can't give the truth away.
   - **Scoring:** pick the truth +2 ("you found the truth"); each other player who picks your fib gives +1 to each author. Shown right away in the reveal's `PointsNote`.
   - **Settings:** `questions` (3–10, default 6), `writeSeconds` (20–90, step 5, default 45), `guessSeconds` (10–45, step 5, default 25), `revealSeconds` (6–24, step 2, default 12). Write ends early when every writer has submitted; guess ends early when every present player has picked.
   - **Actions:** `write`, `draft` and `pick`, all carrying `q` (docs/LESSONS.md).
   - **Secrets:** nobody sees another player's fib before `guess`; the truth, article and fact appear in no view before `reveal`; authors stay hidden until `reveal`; the guess view is identical whoever wrote which fib.
   - **Content:** the pack is rewritten as fill-in-the-blank prompts (`___` marks the blank) whose answers can't be guessed from the prompt: 1–5 words, specific, never a famous fact, never named in the prompt, never a two-way choice ("a day or a year"). Each row has an article, a prompt, an answer, three house fibs as believable as the truth, an optional fact and optional `alts`. At least 150 rows. Rows from the source sections given to Library Liars (entry 7) are excluded. Keep facts only as accurate as the current pack; add no new unverified claims.
   - **Tests** (`tests/wiki-what.test.ts`, rewritten): truth match refused and flagged only for its writer; near-matches ("the emus.", "Emu") refused; a matching draft dropped at the deadline; duplicate fibs merged and both authors credited; display normalization; no fib, truth or author in any view before its phase; stale `q` ignored; a leaver never stalls a phase; pack validation (blank present, answer not in prompt, 4 distinct choices, no overlap with Library Liars' articles).

5. **Cave Rave**
   - Single-elimination brackets of rhythm duels. All duels in a bracket round play at the same time, and odd player counts get a bye.
   - Charts are 3 lanes and procedurally generated from a seed. Music is synthesized in the browser with Web Audio (kick, snare, hats, bass), so there are no audio assets.
   - **Low latency by design:** the server sends a start time on the server clock, and each phone estimates its clock offset with NTP-style pings. Each phone plays the chart and judges hits locally. Network latency never affects judging, and the server sanity-checks the scores it receives.
   - In the lobby, a one-time tap-along calibration measures audio output latency. Audio is unlocked by a user tap, which iOS requires.
   - **Sabotage:** eliminated players spend sabotage on any player still in the bracket, on a cooldown. Effects include a lane fog for 2 seconds, mirrored lanes, and a screen wobble.
   - **Drawn beats:** eliminated players paint a beat grid that becomes the next round's chart. This is optional and in the cut order.

6. **Put It Back** (`put-it-back`, added after the first run; owner decisions unless marked)
   - A spatial memory game. Objects sit on a painting of King Mustard's court. Everyone studies it, then each phone gets one object the player did not know about in advance, and they put it back where it was. Closer is better. The rules invite players to ask the room, and others may fib. There is no UI for that.
   - **Manifest:** title "Put It Back", 2–30 players, screen optional, about 5 minutes. **Tagline:** "Study the royal feast, then put your piece back where it was." **Story:** the grand feast has gone wrong and everything must be back before the Queen arrives. The How steps include "Stuck? Ask the room. They might even tell the truth."
   - **Phases per round:** `look` → `place` → `reveal`, then the next round or done.

     | Phase | TV | Phone |
     |---|---|---|
     | `look` | The painting with all objects, timer | `LookUp` ("Watch the picture"). With no TV, the painting with objects |
     | `place` | The painting without objects, `DoneWall`, timer (about 25 s; ends early when all present players have locked) | Own object (disc and name), the painting, three ring sizes, one button **Set it down** |
     | `reveal` | Every object returns; markers land one by one, **worst first**, at least 0.7 s each, each with its ring and a line to the true spot. From the first landing the unwanted objects go, and other players' objects turn grey and smaller | Own `PointsNote`. With no TV, the painting with the reveal too |

   - **Scoring:** true spot inside your ring: small 5, medium 3, wide 1. Dead on: +2. A miss scores 0. The last round is doubled. Board is 1000×750 units; start with ring radii about 70 / 135 / 240 and dead on ≤ 40, all in `rules.ts` for tuning.
   - **Timeout:** a marker that was set (drafted) but not locked counts with the wide ring. No marker scores 0.
   - **Objects:** round 1 has one per player, at least 6, at most 16. Each round adds 3 extras, up to 36 in total. From round 3 some objects come in lookalike pairs (same icon, another colour), at least as many among the unwanted as among the wanted and with singles left among both, so neither a pair nor a single says who is wanted. Over 16 players, players share wanted objects and go head to head. Objects never overlap, stay inside the board and keep clear of the bottom-right corner, where the phone's magnifier sits.
   - **Settings:** `background` (named choices: Grand Feast (default), The Joust, Village Road, Plain White; the hint says white is the hard one; scoring does not change), `rounds` (2–8, default 5), `lookSeconds` (base look time; it grows with the object count).
   - **Secrets:** no object positions in any view during `place`; no assignments in any view during `look`; other players' markers are hidden until `reveal`.
   - **Actions:** `place` and `draft`, both carrying `round`.
   - **Art:** backgrounds are `src/games/put-it-back/backgrounds/{feast,joust,village}.jpg` (the owner's paintings, 1440×1080, already prepared) plus plain white. Show them whole and uncropped at 4:3; no added medallion or corner marks. Import them as URLs so each device downloads only the chosen one.
   - **Objects' look:** about 48 `lucide-preact` icons with distinct silhouettes, 5 colours, each icon on a filled coloured disc with a white rim, a thin dark edge and a shadow so it reads on the busy art and on white. The colour is always named ("Blue key"). Rings need both a light and a dark edge for the same reason.
   - **Phone picture** (owner, after the first build): a tap places the object at either zoom level; the marker can be dragged, and the object can be dragged from the slot under the rings onto the picture. A dragged coin rides above a finger so it stays visible. **Only the magnifier button zooms in and out**; zoomed, native scrolling pans. The same in portrait and landscape.
   - **TV:** the painting takes the full height; timer and `DoneWall` sit beside it.
   - **Sound:** `songs/put-it-back.mp3` (in place). Signature cues in `sfx.ts`: objects drop, ring catches, miss.
   - **Theme:** King Mustard's mustard-yellow accent.
   - **Kit:** `useRevealStep` (the step timer behind `RevealStage`) keeps the markers in sync across devices.
   - **Tests** (`tests/put-it-back.test.ts`): counts grow by round; no secret in any view; ring and dead-on scoring; doubled last round; draft on timeout; stale round ignored; a leaver (including right after `setup`) does not stall the game; objects never overlap; the background setting reaches the view.

7. **Library Liars** (`library-liars`, added 2026-12-18; owner decisions unless marked)
   - A talking bluff game. Each round three guests take the stand. One of them, the Scholar, has read a strange real Wikipedia article; the other two have only its title and must bluff. Everyone else questions them out loud, then votes for the one who really read it.
   - **Manifest:** title "Library Liars" (working title, the owner may rename), 4–16 players, screen optional, about 14 minutes. **Tagline:** "One guest read the article. Two are bluffing. Ask questions and find the real reader." **Story:** in the Prince's voice; the builder writes it.
   - **The stand:** 3 players a round. Stand seats and Scholar turns are dealt as evenly as possible over the game (a shuffled cycle). The Scholar is the stand member with the fewest Scholar turns so far, ties broken by the seeded rng.
   - **Phases per round:** `brief` → `ask` → `reveal`, then the next round or `done`.

     | Phase | TV | Phone |
     |---|---|---|
     | `brief` | The article title large, the three stand players' avatars, timer | Stand: a `RoleCard`, same layout for all three. The Scholar's shows the title and the 2–3 line briefing; a bluffer's shows the title and "You haven't read it. Bluff." Voters: the title and "Get your questions ready." |
     | `ask` | Title, the three stand avatars large, `DoneWall` of voters, timer | Stand: a face-down card; "hold to peek" shows their own card again (same for all three, so a glance at a phone tells nothing). Voters: the three stand avatars as the vote; pick changeable |
     | `reveal` | Each bluffer unmasked ("Bluffed" stamp, fooled voters as punches), then the Scholar with the briefing and "Source: Wikipedia, <article>" | `LookUp` while the TV reveals, then own `PointsNote`. With no TV, the full reveal |

   - **Questioning is out loud.** There is no chat or question UI (owner rule: never show what players can say out loud).
   - **`ask` end:** on its timer, or when every present voter has voted.
   - **Scoring:** a voter who picks the Scholar +2; the Scholar +1 per voter who found them; a bluffer +1 per voter they fooled. A vote for someone who left still counts for the reveal.
   - **Settings:** `rounds` (3–12, default 6), `readSeconds` (15–45, step 5, default 25), `askSeconds` (45–180, step 15, default 90). Reveal is fixed at about 12 s (a constant in `rules.ts`).
   - **Leaving:** a stand player who leaves stays on the stand for that round; a leaving voter is never waited on; a game that drops below 4 present players still finishes on its timers.
   - **Actions:** `vote`, carrying `round`.
   - **Secrets:** who the Scholar is, and the briefing, are in no view but the Scholar's own until `reveal`. Voters' views and the screen are identical whichever stand member is the Scholar; the two bluffers' views are identical to each other.
   - **Content** (`content.ts`): at least 60 articles, each with its title and a 2–3 short-sentence briefing in original wording. Source: the existing Wiki-what pack rows in the sections "Wars, feuds and history's odd moments", "Hoaxes, forgeries and tricks" and "2026-11-29 additions, round 2: drawn from Wikipedia's 'Unusual articles' list" in `src/games/wiki-what/content.ts`. A briefing uses only facts already in its row (question, answer, fun fact), reworded; skip rows too thin for two sentences. Those articles leave Wiki-what's pack.
   - **Look:** its own accent pair and motif, added by the builder (frontend-design skill) as a row in the Games table in `docs/DESIGN.md`. Sound cues in its own `sfx.ts`.
   - **Tests** (`tests/library-liars.test.ts`): stand and Scholar turns even; Scholar secret swap-invariance with `recordViews`/`findLeaks`; scoring; stale `round` ignored; ask ends early when all voters have voted; leavers never stall; pack validation.

## Design direction

- Load and follow `.claude/skills/frontend-design/SKILL.md` before building any UI.
- **Phones first:** portrait, one-handed, with big touch targets. Nothing important sits under the iOS bottom bar.
- **Screen views:** landscape, readable from a couch at about 3 m, with motion on the reveals.
- The site has one strong shared identity, and each game gets its own sub-palette and motif within it.
- Self-host fonts with `@fontsource/*` from npm. Load no third-party font CDN.
- The whole site has to work on mid-range Android over cellular. Watch the bundle size and lazy-load each game's UI.

## Tests (lean, invariant-focused)

- **`tests/contract.test.ts`** is the critical one. For every registered game:
  - the manifest is valid, and the server and client registries have identical id sets;
  - for player counts {min, 8, 20, the game's own maxPlayers} (clamped to the manifest), on 3 seeds each, plus one run with 30 players in the room (the game seats its cap, the rest spectate), bots play to `result()` within a step cap, using a fake clock;
  - nothing throws;
  - every view is JSON-serializable and under a size cap;
  - every action reaching `onAction` passed `actionSchema`.
- **`tests/engine.test.ts`** covers:
  - reconnect with the token keeps the seat and score;
  - the host passes to the next player when the host-player leaves;
  - kick works;
  - return-to-lobby works;
  - the room code alphabet is enforced.
- **Secret leaks:**
  - Forgery: the forger's view never contains the word, and no other player's view names the forger before the reveal.
  - Wiki-what: the Mole's identity and the answer aren't in non-Mole views before the reveal.
- **`npm run smoke`:** starts `wrangler dev` and runs every game end to end over real WebSockets with 6 Node clients and 1 screen. It's a script, not part of `npm test`.
- **CI:** `.github/workflows/ci.yml` runs typecheck, `vitest` and build. Add a `deploy.yml` that only runs on `workflow_dispatch` and needs a `CLOUDFLARE_API_TOKEN` repo secret, which the owner adds.

## Work units (ledger: `plan/LEDGER.md`)

| # | Unit | Agent | Depends on |
|---|---|---|---|
| U0 | Scaffold: package.json, tsconfig, Vite + Preact, wrangler.jsonc (assets + SQLite DO migration), vitest, CI | core-builder | — |
| U1 | Protocol, engine, `_template` game, contract + engine tests (test first) | core-builder | U0 |
| U2 | Worker routes, RoomDO (hibernation, alarms for timers, throttled persistence), smoke script | core-builder | U1 |
| U3 | Design system + client shell (home, join link, lobby with QR, host controls, dev bots, screen/host-player modes, reconnect, wake lock) + `kit/` incl. DrawingCanvas | design-lead | U2 |
| U4 | Review of U1–U3 (protocol safety, reconnect, hibernation, secret projection) and fixes | reviewer | U3 |
| U5–U9 | Forgery, Comic Strip Club, Cracked Cookbook, Wiki-what, Cave Rave, one unit each | game-builder | U4 |
| U10 | Review of games (secrets, contract, phone UX); browser e2e/screenshots if Playwright works | reviewer | U5–U9 |
| U11 | Docs (README play/deploy, DEPLOY.md, ADDING_A_GAME.md), REPORT.md, draft PR | orchestrator | all |

- **Parallel work:** U5–U9 may run in parallel worktrees. Each game owns its own folder. Merge the registry lines by hand.
- **Escalation:** if a Sonnet game-builder fails a unit twice, retry it with Opus. Use Fable only if Opus also fails.
- **If something proves infeasible, cut in this order:**
  1. Cave Rave drawn beats.
  2. Comic shuffle.
  3. Wiki-what live mode.
  4. Cave Rave sabotage variety: keep at least one effect.
  5. Visual polish.

  Never cut the platform, the contract test, or a game's core loop.

## Owner steps after the run (not the session's job)

- Run `npm i && npx wrangler login && npm run deploy`. This gives a free `*.workers.dev` URL. Optionally, add `CLOUDFLARE_API_TOKEN` for the deploy workflow.
- Spot-check the Wiki-what question pack.
- Play-test with real phones on cellular.

## Verification

- **In the cloud run:**
  - `npm run typecheck && npm test` is green, including the contract test across all 5 games plus `_template`;
  - `npm run smoke` completes every game over real WebSockets;
  - screenshots at 390×844 and 1920×1080, if Playwright is available.
- **Owner, after deploy:**
  1. Host on a laptop in Screen mode.
  2. Text the link to 3 phones and join by link and by code.
  3. Play each game.
  4. Lock a phone mid-game and confirm it rejoins in the same seat.
  5. Repeat one game in host-player mode with no screen.
