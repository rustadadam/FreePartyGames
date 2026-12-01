# Robustness ledger

Tracks `plan/ROBUSTNESS.md` steps 1–9 for the unattended cloud run (`plan/robustness-cloud-prompt.md`).

## Steps

| Step | Status | Evidence |
|---|---|---|
| 0. Baseline green | done | Master did not pass: `npm ci` failed (lockfile out of sync), typecheck failed (`PlayerView.tsx` orientation narrowing; `RoomDO.ts` untyped `deps()`), and `tests/forgery.test.ts` failed (word `cape` sits inside the view literal `escaped`). Fixed: `npm install`, `lock` bound before the closure, `deps(): RoomDeps`, `cape` → `cloak` (added to the guess list). After: typecheck clean; `Tests 410 passed (410)`; `✓ built in 1.58s`. |
| 1. Browser party simulator | pending | |
| 2. Sync robustness | pending | |
| 3. TV fits any screen (`--u`) | done (re-verify with sim) | `af67ca0`. Room code left–right inside ticket at every TV size (1024×768: code 91–346 inside ticket 39–405; before it ran 74 px past). No horizontal overflow at 1920×1080, 1366×657, 1024×768, 1280×800. Comic Strip vote wall with 20 strips still about 2× too tall: handed to step 4. TSX-set `vh` sizes (Avatar `size="Nvh"`, `Lobby.tsx` `wallSize`, `Results.tsx` size map) still in `vh`: they cause no overflow; left for a later pass. |
| 4. Comic Strip Club | pending | |
| 5. Cracked Cookbook name step | done (re-verify with sim) | `1ab1c7e`. Name field removed from Compose; "Serve it up" opens a name step (order + timer kept, autofocused input, `Serve "<name>"` / "Back to plating", both `data-must-see`). Fits 360×640 and 390×844 with no scroll (buttons end ≈374 px). Rules text updated. Agent run: `Tests 410 passed (410)`, `✓ built in 1.81s`. Pre-existing: at 360×640 the pinned plate covers the Size/Turn sliders until scrolled (not changed). |
| 6. Phone remote | pending | |
| 7. Field telemetry | pending | |
| 8. playtest-critic agent | pending | |
| 9. Small first-time fixes | pending | |
| Report + draft PR | pending | |

## Decisions

- **Branch.** The session's git policy allows pushing only to `claude/robustness-cloud-prompt-d7asmd`, so all work lands there instead of `play-robustness-audit`.
- **Install.** `npm ci` fails on master (lockfile out of sync), so the run uses `npm install`; the updated lockfile is committed.
- **Playwright** is pinned to `1.63.0`, the version whose Chromium is preinstalled in `/opt/pw-browsers`, so no browser download is needed.
- **Forgery word.** `cape` replaced by `cloak` so the content test holds without loosening it.

## Cuts

(none yet)

## Unverified

(none yet)
