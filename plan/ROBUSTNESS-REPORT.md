# Robustness report

The unattended run of `plan/ROBUSTNESS.md`, steps 1–9, on branch `claude/robustness-cloud-prompt-d7asmd`. Step-by-step evidence and every decision are in [ROBUSTNESS-LEDGER.md](ROBUSTNESS-LEDGER.md).

## Headline

- **The stale-phone bug is reproduced and fixed.** A phone whose socket dies silently (the field bug) stayed on the wrong screen for **33.7–37.2 s** on the old code (8 of 8 runs failed). It now catches up in **0.05–0.15 s** mid-game and about **2 s** in the lobby.
- **Every TV size fits.** The lobby room code no longer falls off the ticket, and Comic Strip Club's vote wall and tally fit 20 strips at 1024×768 through 1920×1080.
- **First-time groups:** Cracked Cookbook names the dish as its own step. A phone remote means nobody walks to the laptop. "How to play" and "Refresh my screen" are in every menu.
- **Final checks (all green, on a clean `npm ci` install):** typecheck clean; `Tests 418 passed (418)`; `✓ built in 1.52s`; `smoke: all 8 game(s) passed` (each `hb ok`); `sim: chaos offline=0.08s freeze=0.02s halfopen=0.10s` and `sim: all checks passed in 214s`.

## What shipped, per step

### 0. Baseline (not in the plan)
Master did not pass. `npm ci` failed (lockfile out of sync), typecheck failed in `PlayerView.tsx` and `RoomDO.ts`, and a Forgery content test failed (the word `cape` sits inside the view literal `escaped`). Fixed without loosening any test: the lockfile was regenerated, `cape` became `cloak`, and both type errors were fixed. After: `Tests 410 passed (410)`.

### 1. Browser party simulator
- `npm run sim` (lobby + every game, about 4 min), `npm run sim:quick` (lobby about 9 s; `SIM_GAMES=<id>` one game about 25 s), `SIM_CHAOS_ONLY=1 npm run sim` (chaos only, about 30–55 s). Knobs are at the top of `scripts/sim/index.ts`.
- One TV page and four phone pages, each in its own browser context, against `wrangler dev` behind a Vite dev server. The dev-only `?autopilot=1` hook plays each phone with its game's `bot.act`, and `window.__fpg` exposes each page's state. Neither ships: `dist/` holds no `autopilot` or `__fpg`.
- The wrangler lifecycle moved from `scripts/smoke.ts` into `scripts/lib/wrangler.ts`, shared by smoke and sim.
- Checks: horizontal overflow, `data-must-see` elements (room code, timer, Start, Play again, Serve) outside the viewport or spilling off their box, console errors, the snag boundary, sync within 2 s, and chaos resync within 3 s.
- Output: `sim-out/<game>/{tv,phone}.png` contact sheets and `sim-out/index.html`.
- **A third chaos mode was needed.** Chromium keeps the socket through `setOffline` and a CDP freeze, so those two modes pass even on the old code. The added `halfopen` mode silently drops every frame on the phone's socket without closing it, which is the field bug.

**Sim results, before and after the sync fix:**

| Chaos mode | Before (old sync code) | After |
|---|---|---|
| offline 10 s | 0.02–0.05 s | 0.06–0.11 s |
| frozen 20 s (CDP) | 0.01 s | 0.01–0.04 s |
| **halfopen (dead socket)** | **33.7–37.2 s, FAIL** | **0.05–0.15 s in a game; 1.98–1.99 s in the lobby** |

Layout before step 3: the lobby room code spilled off the ticket at 1280×800, 1024×768 and 1280×720 for every wide code, at 1920×1080 for 8 of 9 codes, and at 1366×657 for 3 codes. After: no layout failures.

### 2. Sync robustness
- **Ack watchdog:** an action unacknowledged for 2.5 s on a welcomed socket drops it, but only when nothing at all has arrived since the action was sent. A slow but alive link doesn't churn.
- **Resume means resync:** visible again after ≥ 2 s hidden, `pageshow` with `persisted`, and `online` reconnect at once. The new `syncing` status shows "Catching up…" and makes the game area inert until the view arrives. `RoomClient.resync()` is public.
- **Heartbeat:** the client sends `{"type":"hb"}` every 5 s. `RoomDO` answers it at the edge with `setWebSocketAutoResponse`, without waking the Durable Object, and the engine answers it too. 12 s of silence means a dead socket. Clock-sync pings run as a burst on join, then every 60 s.
- **Views carry their game:** `view` has `gameId`, and `GameStage` shows the loader on a mismatch.
- **"Refresh my screen"** is in the room menu for everyone.
- **Review:** the reviewer agent found and fixed a join the room never answered hanging on "Joining…". The orchestrator then fixed a possible duplicate seat on a resync during the first join, and stacked resume events opening several sockets.

### 3. The TV fits any screen
- `--u: min(1vh, 0.5625vw)` in `tokens.css`; screen tokens and every screen-scoped size in `shell.css`, `kit.css` and each game's `ui.css` use it. Frame heights and phone rules keep `vh`. The convention is in `docs/DESIGN.md` and `docs/ADDING_A_GAME.md`.
- The TV ticket uses `container-type: inline-size`, and the code is `min(calc(19 * var(--u)), 24cqi)`. At 1024×768 the code now sits at x 91–346 inside a ticket at 39–405; before, it ran 74 px past the edge.

### 4. Comic Strip Club
- `STRIP_MS` 12 000 and `REMIX_STRIP_MS` 11 200: each strip holds about 4.8 s after its last panel.
- The tally is a ranked grid of every strip, with place and vote badges, ties sharing a place, and the top highlighted. Phones without a TV get the full list, scrollable.
- With 20 strips, wall and tally bottoms against the play area: 1920×1080 929 and 959 of 984; 1366×657 567 and 584 of 598; 1280×800 620 and 639 of 736; 1024×768 499 and 514 of 716. Before, the wall ended at 1837 of 984 at 1080p.

### 5. Cracked Cookbook
The name field left the plating screen. "Serve it up" opens a name step with the order and timer, an autofocused input with the order as its placeholder, then `Serve "<name>"` and "Back to plating". A timeout while naming still saves the typed name. It fits 360×640 and 390×844 with no scrolling, and the Rules text mentions naming.

### 6. Phone remote
- Engine: `remoteId` in the snapshot (old snapshots restore it as null) and the lobby. In TV mode the first human becomes the remote, never a bot. It passes on via `nextHost()` after the 30 s grace, or on leave or kick. A new `setRemote` host command hands it over.
- Client: `isHost` means "holds host controls", so the remote's phone gets the picker, Start, Skip and End. `isRoomHost` drives sound, so with a TV connected only the TV plays.
- UI: "Make remote" in the player picker on the TV and the remote's phone, a controller marker by the remote's name, "You're the remote" on their phone, "Waiting for {name} to start" on the others, and "or from {name}'s phone" on the TV.
- Review: no path lets a non-remote player run host commands, and `remoteId` never points at a removed or away seat. Fixed after review: a TV whose socket died stops playing sound once it notices, before the server hands sound to a phone.

### 7. Field telemetry
- `src/client/net/telemetry.ts` keeps in-memory counters: resyncs by reason, the longest stale gap, catch-up time, mid-game reloads, snag hits, action timeouts, device class, role and game.
- One `sendBeacon('/api/t')` per game per device: always at results, and on `pagehide` or a between-game hide only if something was counted. Nothing is sent during play.
- `POST /api/t` validates with a shared strict zod schema (1 KB cap, unknown games refused) and writes one Analytics Engine row (`index fpg-telemetry`, `blob1 = 'telemetry'`). It never touches the Durable Object and records no names, ids or room codes. Probed live: valid 204; extra key, unknown game, bad JSON, empty, 5 KB (with or without Content-Length) 400; GET 405; an aborted upload 400.
- Documented in `docs/ANALYTICS.md`, with the queries to run after a game night.

### 8. playtest-critic
`.claude/agents/playtest-critic.md` (Sonnet) reads one game's two contact sheets and its Rules and reports phase by phase. It ran once on Cracked Cookbook; its findings are below.

### 9. Smaller first-time-group fixes
- "How to play" in the room menu for every player and the TV, using the game's own `Rules` through a shared lazy loader.
- The crowded TV "Next up" card keeps the game's tagline on its own row.
- `startBlocker` and the engine's `start()` both count only connected players, through a shared `readyCount()`.
- **Not done (out of scope):** the TV "how to play" intro, which the plan marks as a later owner decision.

## Tests

- **Final:** `Test Files 12 passed (12)`, `Tests 418 passed (418)` (410 at the baseline).
- **Tests written** (all guard silent breakage):
  - a view's `gameId` matches the preceding `room` across game switches;
  - `HB_REQUEST`/`HB_RESPONSE` match the JSON byte for byte, and the engine answers the raw `hb` string;
  - phone remote: assignment (bots never), permission, handoff on leave, kick and grace, `setRemote`, and an old snapshot restoring null;
  - Comic Strip Club `rankStrips` ties.
- **One existing test changed on purpose:** "screen holds host controls in screen mode" now joins a remote phone first, because the first phone now holds host rights.
- **Plan-listed tests left unwritten:** none of the three named ones; all were written in lean form. The "hb answered" check is covered twice, by the engine test above and by smoke's real edge round trip per game.
- `tests/contract.test.ts` is untouched.

## Cut, skipped or unverified

- **Real devices, not checked:**
  - iPhone lock and unlock mid-game ("Catching up…" should appear and the right screen show within about 1 s);
  - Wi-Fi to cellular mid-round;
  - a smart-TV browser with the phone remote, including whether its engine supports `color-mix` (Chromium 111+);
  - laptop mirroring.
- **Live telemetry review:** needs a real game night.
- **Not in the contact sheets:** the Cookbook name step and the vote ballot never appear, because the autopilot acts instantly. The step 5 agent checked the name step with its own screenshots.
- **Known leftovers:**
  - the ack watchdog can still reconnect once per tap on a link slower than 2.5 s round trip with no other traffic;
  - a lobby phone on a dead socket recovers in about 2 s, with about 1 s of margin;
  - a few TSX-set sizes still use `vh` (avatar sizes, `Lobby.tsx` `wallSize`, the `Results.tsx` size map), with no overflow;
  - at 360×640 the Cookbook plate covers the Size/Turn sliders until scrolled (pre-existing);
  - a long name with the remote icon truncates on a 360-wide phone.
- **Cut:** nothing.

## What the owner must do next

1. Review and merge the draft PR. CI runs `npm ci`, and the regenerated lockfile now installs cleanly.
2. Play one real game night with real phones and check the Unverified list above, especially iPhone lock and unlock, and a smart-TV browser with the phone remote.
3. After that night, query the `fpg-telemetry` rows (`docs/ANALYTICS.md`): mid-game reloads and manual resyncs should be near zero.
4. Decide on the TV "how to play" intro, using the critic's findings below.
5. Check the Cookbook critic fixes on a real phone (done after the run, in `7afaeaf`).

## Decisions made

All are in the ledger's Decisions section. The ones the owner may want to revisit:
- Work is on `claude/robustness-cloud-prompt-d7asmd`, not `play-robustness-audit`, because the session's git policy only allows pushing there.
- The sim adds a `halfopen` chaos mode, since the plan's two modes don't reproduce the bug in Chromium.
- Comic Strip Club uses its own column rule (`wallColumns`), not `Results.columnsFor`, and hides artist names on the TV wall and tally above 6 strips.
- With the TV away, the fallback host is the connected remote rather than the first human, and the fallback host may also take the remote.
- The crowded "Next up" summary is the manifest tagline, not a new per-game rule line.
- "How to play" also shows in the lobby and at results once a game is selected.
- The RoomMenu gear always shows, because "Refresh my screen" is for everyone.

## playtest-critic findings: Cracked Cookbook

The sheets covered the lobby, draw, cook, reveal and results. They missed the name step and the vote ballot. These findings are reported as the critic gave them. **Follow-up (owner request, after the run):** items 1–9 were fixed in `7afaeaf` (plating layout, hint copy, Serve state, draw layout and empty name field, larger TV text, a reveal explainer). Item 9 was not a bug: the sim captures the first TV frames during the 1.5 s reveal lead-in. The phone reveal countdown was removed, since players have nothing to do then. Owner follow-up: the brush sizes are plain dots again (no Thin/Medium/Thick labels), the canvas takes the space the name field used (about 312 px square at 360×640, up from about 200), and naming a drawing is its own step after "Done drawing", sharing one `NameStep` component with the dish. Both principles ("The main thing is the main thing", "One meaning per control") are now in `docs/DESIGN.md`.

| # | Phase, device | Problem | Suggested fix |
|---|---|---|---|
| 1 | cook, phone 360/375 and 844×390 | The plate shrinks to a thumbnail. In landscape the plate is clipped and "Serve it up (0/12)" overlaps it. Tray names are cut off ("Kiwi eye…"). | Put the plate and tray side by side in landscape, with larger tray cards that scroll. |
| 2 | cook, phone | The hint says "Tap a prop below" but the Rules say "drag… resize and turn", and the resize and turn controls aren't visible. | Use one verb, and say "tap to add, then drag, resize or turn" once a prop is placed. |
| 3 | cook, phone | "Serve it up (0/12)" looks active on an empty plate, and "0/12" reads like a score. | Disable it until one prop is placed, and write "0 of 12 props". |
| 4 | draw, phone 360/375 | The name field and the undo and tool row are below the fold, and the dark tool icons have no labels. | Keep the name and tools reachable at 360 wide, label the tools, and shorten the canvas. |
| 5 | draw, phone | The name field is pre-filled with the prompt ("Dumpling pouch"), so it looks done. | Leave it empty, with the prompt as a placeholder. |
| 6 | draw, TV | The "Waiting for" names and prop cards are too small at 3 m, and the screen is mostly empty. | Larger chips. |
| 7 | cook, TV | It's unclear that each player has a different order, and the "Done" pills are small. | Per-player order chips and larger done markers. |
| 8 | reveal, phone | "Look at the screen." sits above empty space with an unexplained countdown. | Add "Your dish is next", or show the player's own placement. |
| 9 | reveal, TV | At 1920×1080 and 1366×657 only "The ranking is in" shows (possibly a capture mid-transition), and scoring isn't explained on screen. | Show the dish card at once, with a large placement and points. |
| 10 | results | Every score is +0, an autopilot artifact. The TV rows and footer buttons are small. | Check with real scores, and enlarge the footer buttons. |

**Worth keeping:** the one-line lobby pitch, the prompt shown on both devices, "Pantry 1 of 2" progress, the big countdown ring, the sticker-style props, "Look at the screen.", and Rules numbers that match the code.
