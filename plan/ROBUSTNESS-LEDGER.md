# Robustness ledger

Tracks `plan/ROBUSTNESS.md` steps 1–9 for the unattended cloud run (`plan/robustness-cloud-prompt.md`).

## Steps

| Step | Status | Evidence |
|---|---|---|
| 0. Baseline green | done | Master did not pass: `npm ci` failed (lockfile out of sync), typecheck failed (`PlayerView.tsx` orientation narrowing; `RoomDO.ts` untyped `deps()`), and `tests/forgery.test.ts` failed (word `cape` sits inside the view literal `escaped`). Fixed: `npm install`, `lock` bound before the closure, `deps(): RoomDeps`, `cape` → `cloak` (added to the guess list). After: typecheck clean; `Tests 410 passed (410)`; `✓ built in 1.58s`. |
| 1. Browser party simulator | done | `npm run sim` (≈4 min, lobby + all games), `sim:quick` (lobby ≈9 s; one game ≈25 s), `SIM_CHAOS_ONLY=1 npm run sim` (≈55 s). Shared `scripts/lib/wrangler.ts` used by smoke + sim. Agent run: typecheck clean; `Tests 410 passed (410)`; `✓ built in 2.24s`; no `autopilot`/`__fpg` in `dist/`; `smoke: all 8 game(s) passed`. **Baseline (pre-fix sync code):** offline 10 s → resync 0.02–0.05 s (pass); CDP freeze 20 s → 0.01 s (pass); **halfopen → 33.7–37.2 s (FAIL, 8/8 runs)**. Layout baseline on pre-step-3 CSS: lobby room code off the ticket at 1280×800, 1024×768, 1280×720 (all codes), 1920×1080 (8/9 codes), 1366×657 (3 codes); no other failures. On HEAD with step 3+5: only failure is halfopen chaos (1 failure, 244 s). |
| 2. Sync robustness | done, reviewed | Ack watchdog (2.5 s, only if nothing heard since send), resync on resume ≥2 s / `pageshow` persisted / `online`, `syncing` status + "Catching up…" banner with inert game area, `hb` every 5 s answered at the edge by `setWebSocketAutoResponse` (engine answers too), 12 s silence watchdog, clock pings 60 s, `view.gameId` + GameStage loader gate, "Refresh my screen" in RoomMenu. Orchestrator rerun: typecheck clean; `Tests 412 passed (412)`; `✓ built in 1.86s`. Agent: `smoke: all 8 game(s) passed` (each "hb ok"). **Chaos after fix:** offline 0.06–0.08 s, freeze 0.01–0.03 s, **halfopen 0.05–0.10 s in game (was 33.7–37.2 s), 1.98–1.99 s in lobby** (silence watchdog; ~1 s margin). Full sim: `sim: all checks passed in 217s`. |
| 3. TV fits any screen (`--u`) | done (re-verify with sim) | `af67ca0`. Room code left–right inside ticket at every TV size (1024×768: code 91–346 inside ticket 39–405; before it ran 74 px past). No horizontal overflow at 1920×1080, 1366×657, 1024×768, 1280×800. Comic Strip vote wall with 20 strips still about 2× too tall: handed to step 4. TSX-set `vh` sizes (Avatar `size="Nvh"`, `Lobby.tsx` `wallSize`, `Results.tsx` size map) still in `vh`: they cause no overflow; left for a later pass. |
| 4. Comic Strip Club | done (re-verify with sim) | `d29b7d8`. `STRIP_MS` 12_000, `REMIX_STRIP_MS` 11_200. Tally = ranked grid of every strip (place + vote badges, ties share a place, top highlighted); phones without a TV get the full scrollable list. 20 strips, wall/tally bottom vs stage bottom: 1920×1080 929/959 of 984; 1366×657 567/584 of 598; 1280×800 620/639 of 736; 1024×768 499/514 of 716 (wall was 1837 of 984 before). Agent run: `Tests 411 passed (411)` (added a `rankStrips` ties test; no hard-coded timings existed). |
| 5. Cracked Cookbook name step | done (re-verify with sim) | `1ab1c7e`. Name field removed from Compose; "Serve it up" opens a name step (order + timer kept, autofocused input, `Serve "<name>"` / "Back to plating", both `data-must-see`). Fits 360×640 and 390×844 with no scroll (buttons end ≈374 px). Rules text updated. Agent run: `Tests 410 passed (410)`, `✓ built in 1.81s`. Pre-existing: at 360×640 the pinned plate covers the Size/Turn sliders until scrolled (not changed). |
| 6. Phone remote | pending | |
| 7. Field telemetry | pending | |
| 8. playtest-critic agent | done | `.claude/agents/playtest-critic.md` (Sonnet; reads `sim-out/<game>/tv.png` + `phone.png` and the Rules). Ran once on `cracked-cookbook`: 10 ranked findings, in the report; not acted on. It noted the sheets miss the new name step and the vote ballot (autopilot acts instantly). |
| 9. Small first-time fixes | pending | |
| Report + draft PR | pending | |

## Decisions

- **Branch.** The session's git policy allows pushing only to `claude/robustness-cloud-prompt-d7asmd`, so all work lands there instead of `play-robustness-audit`.
- **Install.** `npm ci` fails on master (lockfile out of sync), so the run uses `npm install`; the updated lockfile is committed.
- **Playwright** is pinned to `1.63.0`, the version whose Chromium is preinstalled in `/opt/pw-browsers`, so no browser download is needed.
- **Forgery word.** `cape` replaced by `cloak` so the content test holds without loosening it.
- **Sim (step 1): dev server.** Browsers load the app from a Vite dev server (`createServer`, proxy target from `FPG_WORKER_PORT`, default 8787) in front of `wrangler dev`, so `import.meta.env.DEV` is true; the hooks live in `src/client/dev/simHooks.ts`, imported only inside `DEV` branches (checked: no `autopilot`/`__fpg` in `dist/`).
- **Sim: joining.** Pages are seeded with a `fpg:room:CODE` session (name + role, no token), so they route straight into the room and keep `?autopilot=1`; the TV joins first, so the room is in screen mode.
- **Sim: "match".** The TV is never disturbed and lobby messages are the same for every viewer, so the TV's lobby log is the server's lobby history. Sync: each page must hold the TV's lobby version (or newer) 2 s after the TV got it. Chaos: after resume a throwaway "pulse" player joins over a raw socket; the phone matches once its socket is open and it holds a lobby that includes the pulse. Lobby and view share one ordered socket and a fresh socket gets both on hello, so that also proves its view caught up.
- **Sim: third chaos mode `halfopen`.** Chromium keeps the socket through `setOffline` and CDP freeze (frames are held, then delivered), so neither reproduces the stale phone. `halfopen` routes the phone's socket through `page.routeWebSocket` and silently drops every frame both ways (no close) from t=0; after 10 s new sockets work again. This is the field bug.
- **Sim: room code.** Each room is picked from 12 new rooms by the widest code in the ticket font, so the ticket is checked near its worst case (HGGG spills where EQHQ fits).
- **Sim: must-see.** A `data-must-see` element fails if its box or text is outside the viewport, clipped by an overflow ancestor, or spills off the nearest box that paints a background (the ticket's dark code on the dark page). Only shell/kit elements carry the attribute: ticket code, Timer, Start, Play again.

- **Comic Strip columns.** `Results.columnsFor` gave too few columns for strips (20 strips overflowed), so the wall and tally share their own `wallColumns` (2/3/4/5/6 columns up to 2/6/12/20/more strips) instead.
- **Comic Strip artist names** are hidden on the TV wall and tally above 6 strips: they don't fit. Captions clamp to 2 lines (3 at ≤6 strips).

- **Step 2 `commit()` order** stays room → view: the `gameId` gate makes either order safe.
- **Step 2 tests:** one engine test (view `gameId` matches the preceding room across game switches). The `hb answered` unit test is not written; smoke checks the real edge auto-response per game.
- **RoomMenu gear** now always shows ("Refresh my screen" is for everyone), including on a non-host TV.

- **Step 2 review (reviewer agent):** fixed (1) before `welcome`, edge `hbAck` no longer counts as heard, so a join the room never answers is retried instead of hanging on "Joining…"; added the `hb` byte-match + engine-answer test (`Tests 413 passed`). Orchestrator fixed (2) `resync()` is a no-op while the first token-less join is in flight (no duplicate seat) and (3) resume/pageshow/online skip a resync when the socket is under 1 s old; ack-overdue compares `lastHeard < sentAt`. Left: (4) a link with RTT > 2.5 s and no other traffic can still reconnect once per tap (tuning); (5) a delayed old `hello` arriving after the new one could replace the new socket (very unlikely). After fixes: typecheck clean, `Tests 413 passed (413)`, build ok, `sim: chaos offline=0.11s freeze=0.03s halfopen=0.15s`, `sim: all checks passed in 27s`; reviewer's smoke `all 8 game(s) passed`.

## Cuts

(none yet)

## Unverified

(none yet)
