# Play-robustness and UX audit: plan

## Context

Free Party Games is getting real play from groups who have never used it. Owner-reported problems:
1. Phones sometimes show the wrong game state until refreshed.
2. Cluttered UI: in Cracked Cookbook, players miss that they can name their dish.
3. The TV doesn't fit every screen: the lobby room code falls off, the Comic Strip Club vote tally shows only the top one or two strips, and each strip cuts away too fast after its last panel.
4. Development needs a way to find these problems before real players do.

Goal: robust, lightweight play that works smoothly for a first-time group. Everything stays free (Workers free plan, no paid APIs).

---

## Audit findings (root causes)

### A. Phones stuck on a stale state (most important)
The server pushes a full per-viewer view **only when it changes** (`src/core/engine.ts` `commit()`). A phone whose socket has silently died keeps showing its last view with no banner. A refresh opens a new socket, so it "fixes" it. Causes found in `src/client/net/room.ts`:
- **Slow dead-socket detection.** Pings go out every 15 s and `STALE_MS` is 35 s. A half-open socket (Wi-Fi to cellular handoff, router hiccup, phone dozing while the tab stays visible) can show a stale screen for **up to ~45 s**. People refresh well before that.
- **Retries go to a dead socket.** `ActionOutbox` re-sends an unacknowledged tap over the same dead socket for 20 s, and never treats the missing ack as evidence that the socket is dead.
- **Slow return to the tab.** On `visibilitychange`, the client sends one probe ping and waits 5 s before reconnecting. Meanwhile it shows the old screen with live buttons. iOS often reports a killed socket as OPEN. There is no `pageshow` (bfcache restore) handler.
- **Brief wrong screen when a new game starts.** `commit()` sends `room` before `view`, so a new game's component can render once with the previous game's view. That shows the "hit a snag" boundary, or the wrong screen, for a moment.
- Lower likelihood: game components keep local state, but almost all of it is keyed by round, so this is not the main cause.

### B. The TV doesn't fit every screen
- Every TV size is in `vh`. The layout columns use `fr` and `vw`. On anything narrower than 16:9 (laptops once the browser bar is counted, 16:10, 4:3, small windows) the content comes out wider than its column. The lobby `.ticket-code` is a fixed `19vh` inside a column that is roughly `34vw` wide, so the code spills off the ticket (`src/client/styles/shell.css` ~L785–801).
- Only 1920×1080 and 390×844 were ever screenshotted, so these sizes were never seen.
- Comic Strip Club `Tally` (`src/games/comic-strip-club/ui.tsx` L232) slices to the **top 3**, and stacks each as a **full-width strip**, so only one or two fit on screen. There is no full ranking.
- Comic Strip Club reveal: `STRIP_MS = 10_000` and the 3rd panel lands at 7.2 s (`STEP_MS = 2_400`), so the finished strip stays up for only 2.8 s. The last strip then cuts straight to voting.

### C. Clarity for first-time groups
- Cracked Cookbook `Compose` (`src/games/cracked-cookbook/ui.tsx` L234–343): the name field sits below the plate, with the order text as its placeholder, so it reads as already filled in. It competes with the plate, the size/turn controls and the tray.
- In TV mode the **TV is the host**, so someone has to walk to the laptop to pick and start games. Phone copy says "Waiting for the TV to start".
- Rules only appear in the lobby: in the host's picker, and in the TV's "Next up" card, which is **hidden when the room is crowded**. Nothing explains a game once it starts, and there is no way to reopen the rules mid-game.
- Known open issue: the Start button counts away players.

### On screen mirroring (owner question)
- **Mirroring is the lag, not the page.** Screen mirroring encodes the laptop screen, sends it over Wi-Fi, and decodes it on the TV. That adds roughly 100–300 ms and drops or smears frames on motion. The fine halftone dot textures in Comic Strip Club shimmer after compression.
- The TV page itself is light: almost no blur, and no continuous animation except Cave Rave's wobble and a spinner.
- **Opening the site directly in the TV's own browser** (smart TV, Fire TV Silk, Google TV) renders natively. Game state arrives over the same WebSocket the phones use, so it looks noticeably smoother.
  - That setup has no mouse, so it only works with a **phone remote**.
  - The remote also helps mirroring: nobody has to walk to the laptop.
  - Mirroring stays fully supported and unchanged.
  - Caveat: built-in TV browsers can run old engines (`color-mix` needs Chromium 111+), so check on a real TV. The simulator includes a low-power profile.
- The truly lag-free option is an HDMI cable from the laptop. A true "cast a URL" app would need a paid Cast developer registration, which the free-only rule rules out.

---

## Plan (in build order)

### 1. Browser party simulator: build first, so it can reproduce the stale-state bug before the fix
- New `scripts/sim/` and `npm run sim` / `npm run sim:quick`. This adds `playwright` as a devDependency; its Chromium is already cached on this machine.
- It reuses `scripts/smoke.ts`'s wrangler lifecycle. Factor that into a shared module rather than copying it.
- **Pages:** one TV page plus N phone pages, each in its own browser context.
- **Autopilot:** dev-only `?autopilot=1`. A phone runs its game's existing `bot.act(view)`, imported lazily from `src/games/registry.server.ts` only under `import.meta.env.DEV`, and sends the result through the real `RoomClient.action`. The host sends `skip` once each phase has been captured, so a game takes seconds.
- **Viewports:**
  - TV: 1920×1080, 1366×657 (a laptop with its browser bar), 1280×800, 1024×768, 1280×720.
  - Phone: 360×640, 375×667, 390×844, 430×932, plus 844×390 landscape.
- **Checks** (failures make the run red):
  1. Horizontal overflow, or an element marked `data-must-see` (room code, timer, primary action) outside the viewport.
  2. Console errors, or the GameStage "snag" boundary appearing.
  3. **Sync:** a dev-only `window.__fpg` exposes each page's current phase and view hash. Every page must match within 2 s of a change.
  4. **Chaos:** one phone goes offline for 10 s, and one is frozen for 20 s via CDP `Page.setWebLifecycleState`. Both must match again within 3 s of resuming.
- **Output:** per game, one contact-sheet PNG per device class (phases × viewports), plus `sim-out/index.html`. `sim-out/` is gitignored.
- **Time budget:** `sim:quick` (one game or the lobby) runs in about 1 minute; the full run in about 5. It runs locally and **uses no Claude credits**. Add it to CI later if it proves stable.

### 2. Sync robustness (`src/client/net/room.ts`, `actionOutbox.ts`, `RoomDO.ts`, `protocol.ts`, `engine.ts`)
1. **Ack watchdog:** an action unacknowledged for more than 2.5 s on an "open" socket means the socket is dead, so call `dropSocket()` and reconnect. `ActionOutbox` gets an `overdue` callback. Retries then resend through the existing outbox after the next welcome.
2. **Resume means resync:** when the page becomes visible after at least 2 s hidden, on `pageshow` with `persisted`, and on `online`, reconnect at once rather than probing for 5 s.
   - Add a `syncing` status. Its banner reads "Catching up…" and greys out game controls until `welcome` + `view` arrive.
   - Expose a `resync()` method on `RoomClient`.
3. **A lighter, faster heartbeat:**
   - `RoomDO` sets `ctx.setWebSocketAutoResponse` for a tiny `hb` message. Cloudflare answers it at the edge **without waking the Durable Object**.
   - Clients send `hb` every 5 s while visible and treat 12 s of silence as a dead socket, down from about 45 s worst case.
   - Server-time `ping`/`pong` stays only for the clock-sync burst on join, then every 60 s.
   - Add `hb` to `ClientMsgSchema`, and have the engine answer it too, so local dev and tests behave the same.
4. **Views carry their game:** `view` messages gain `gameId`. `GameStage` shows the loader, not the component, while `view.gameId !== lobby.currentGameId`.
5. **"Refresh my screen"** in `RoomMenu`, for everyone: calls `client.resync()`. It is the safety net, and its use is counted (step 6).
6. Lean tests (`tests/engine.test.ts`): the view's `gameId` is correct across game switches, and `hb` gets an answer. The client paths are covered by the simulator's chaos checks.

### 3. The TV fits any screen
- `src/client/styles/tokens.css`: add `--u: min(1vh, 0.5625vw)` (16:9-safe), and redefine the screen tokens (`--t-*`, `--tap`, `--gutter`) in `--u`.
- Replace literal `Nvh` with `calc(N * var(--u))` **only in screen-scoped rules**:
  - `shell.css` (the `.view-screen` / `screen-*` / `rail` / results-screen sections);
  - each game's screen rules in `src/games/*/ui.css`.
  - Frame heights (`height: 100vh`) and phone rules keep `vh`.
- Document the convention in `docs/DESIGN.md` and `docs/ADDING_A_GAME.md`.
- Lobby ticket: `container-type: inline-size` on `.ticket`, and `.ticket-code { font-size: min(calc(19 * var(--u)), 24cqi) }`.

### 4. Comic Strip Club (`src/games/comic-strip-club/`)
- In `logic.ts`, `STRIP_MS` 10_000 → 12_000 and `REMIX_STRIP_MS` 9_200 → 11_200. That gives a hold of about 4.8 s after the last panel on every strip, including the last one before voting.
- Check `tests/comic-strip-club.test.ts` for any hard-coded timings.
- Replace `Tally` with a ranked grid of **all** strips:
  - a compact `Strip` thumbnail with a vote badge and its place, ties sharing a place;
  - the top strip highlighted;
  - column count chosen like `Results.columnsFor`, so 20 strips fit on the TV;
  - phones with no TV get the full ranked list, scrollable.
- Make sure the vote wall (`.cs-wall`) fits 20 strips with `--u`.

### 5. Cracked Cookbook: naming becomes a step on serve
- Remove the name field from `Compose`. "Serve it up" opens a name step in the same component, with local `naming` state:
  - the timer line stays visible;
  - an autofocused input, with the order as its placeholder;
  - `Serve "<name or order>"` and "Back to plating" buttons.
- `useDraft` keeps sending `title`, so a timeout mid-naming still saves the dish.
- Update the Rules text if it mentions naming.

### 6. Phone remote in TV mode (engine + lobby)
- **Snapshot** gains `remoteId: string | null`. Restore defaults it to null, as `Room.restore` does for `settings`.
- **Who gets it:** in screen mode, the first human to join becomes the remote automatically.
  - The TV keeps its own controls, and `isHost` accepts the screen **or** the remote.
  - The remote passes on like the host-player does, through `nextHost()` in `playerGone`.
  - The TV or the remote can hand it to another player with a new host command, `setRemote {playerId}`. Expose it as "Make remote" on the player wall.
- **Lobby** gains `remoteId`. `RoomClient.isHost` becomes "holds host controls", so `PlayerView` shows the picker, the Start button, Skip and End to the remote with no new UI.
- **Copy:** "Waiting for the TV to start" becomes "Waiting for {remote name} to start".
- **Audio rule** stays as it is: with a TV connected, only the TV plays sound.
- **Tests:** add engine tests for remote assignment, handoff and permission. The contract test is untouched.

### 7. Field telemetry: never touches gameplay
- `src/client/net/telemetry.ts` keeps in-memory counters only:
  - resyncs and the longest stale gap detected;
  - mid-game reloads (a page load with a saved session while the phase is `playing`);
  - snag-boundary hits, action timeouts and manual "Refresh my screen" taps;
  - device class and game id.
- **Nothing is sent during play.** There is one `navigator.sendBeacon('/api/t')` on `pagehide`/hidden or at results.
- In `src/server/worker.ts`, the `/api/t` route validates the payload with zod and calls `writeDataPoint` on the existing Analytics Engine binding. It never touches the DO. It records no names or ids.
- Document it in `docs/ANALYTICS.md`. This is how we confirm in the field that step 2 worked.

### 8. AI first-timer critic: on demand
- `.claude/agents/playtest-critic.md` (Sonnet) reads the simulator's contact sheets for one game (about 2 images) plus that game's Rules text. It reports, phase by phase, what a first-time player would miss, find unclear or not reach.
- Run it only after changing a game's UI, for example "critique cracked-cookbook". The cost stays small and only accrues when you choose to run it. It complements real playtests; it doesn't replace them.

### 9. Smaller first-time-group fixes
- "How to play" in `RoomMenu` for every player, mid-game, using the game's existing `Rules`.
- The TV "Next up" card keeps a one-line rule summary even when the room is crowded.
- Fix `startBlocker` to ignore away players.
- **Later, owner decision:** a skippable 10–15 s "how to play" intro on the TV before `setup()` runs, done in the engine with no contract change. Decide this after the critic's first pass.

---

## Feedback-loop recommendations (summary)
| Loop | Recommend | Cost | Why |
|---|---|---|---|
| Browser party sim | **Yes, first** | No Claude credits; ~1 min quick, ~5 min full | Catches layout, sync and crash bugs on every screen size; reproduces the stale-phone bug |
| AI first-timer critic | **Yes, on demand only** | Small, per run, ~2 images per game | Catches clutter and confusing copy, the class of the dish-name problem |
| Field telemetry | **Yes, minimal** | Free tier; one beacon per device per game; nothing during play | Proves the sync fix works with real phones and networks |
| "Refresh my screen" button | **Yes** | Trivial | User-facing safety net, and a strong signal when counted |

## Architecture changes needing approval (via this plan)
- Protocol: a `hb` message and `gameId` on `view`.
- Engine: snapshot `remoteId`, Lobby `remoteId`, and a `setRemote` host command.
- New `/api/t` Worker route, the `playwright` devDependency, a new `scripts/sim/` folder, and the `playtest-critic` agent.
- CSS convention: TV sizes in `--u`, not `vh`.

## Critical files
`src/client/net/room.ts`, `src/client/net/actionOutbox.ts`, `src/server/RoomDO.ts`, `src/server/worker.ts`, `src/shared/protocol.ts`, `src/shared/types.ts`, `src/core/engine.ts`, `src/client/app/{Room,GameStage,RoomMenu,PlayerView,ScreenView,Lobby}.tsx`, `src/client/styles/{tokens,shell}.css`, `src/games/*/ui.css`, `src/games/comic-strip-club/{logic,ui}.tsx`, `src/games/cracked-cookbook/ui.tsx`, `scripts/smoke.ts` (shared wrangler helper), `tests/engine.test.ts`.

## Verification
1. `npm run typecheck && npm test`: green, with the contract test untouched.
2. `npm run smoke`: every game over real sockets, now including `hb`.
3. `npm run sim`:
   - zero overflow or must-see failures at every TV and phone viewport;
   - the chaos phones resync within 3 s, where before the fix they stay stale for 20–45 s;
   - no snag or console errors.
4. Review the contact sheets by hand:
   - the lobby code at 1024×768 and 1366×657;
   - the full Comic Strip tally with 20 players, and the hold after the 3rd panel;
   - the Cookbook name step.
5. Real devices:
   - the TV's own browser with a phone remote;
   - laptop mirroring still works;
   - lock an iPhone for 30 s mid-game, then unlock: "Catching up…" appears and the correct screen shows within about 1 s;
   - switch Wi-Fi to cellular mid-round.
6. After the next real game night, check the `/api/t` data in Analytics Engine: mid-game reloads and manual resyncs should be near zero.
