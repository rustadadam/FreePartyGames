# Lessons learned

Concrete pitfalls hit while building and reviewing this repo, so future changes don't repeat them.

## Styling & CSS

- **Keep `theme-color` synced with `--night`.** `index.html`'s `<meta name="theme-color">` must match `--night` (`#1a1033`) in `src/client/styles/tokens.css`, not a generic `#111111`.
- **Never use `!important` in game CSS.** If a state class needs to override a contextual rule (like `.tap-call .g-call` in `src/games/_template/ui.css`), match its specificity (`.tap-call .tap-call-reveal`) instead of reaching for `!important`. The only `!important` in the repo belongs to `prefers-reduced-motion` in `src/client/styles/base.css`.
- **TV screen sizes use `--u`, never `vh`.** Inside `.view-screen` and game `*-screen` rules, compute lengths with `calc(N * var(--u))` (or `u(N)` in TSX). Mixing `vh` and `--u` (e.g. `100vh - 36 * var(--u)`) breaks proportionality on narrower-than-16:9 screens (4:3, 16:10). Only full-frame shell containers (`100vh`, `100dvh`) and overlay caps (`max-height: 80vh`) stay `vh`.
- **No stray hex literals in game CSS.** Use semantic tokens (`--bg`, `--surface`, `--accent`, `--accent-ink`, `--accent-2`, `--stage`, `--night`, `--chalk`, `--ok`, `--danger`) or CSS `white`/`black` in `color-mix()`. When a game owns physical-prop colors that aren't in the shell palette (comic paper/ink, cookbook card/plate), declare them once at the top of `ui.css` under `[data-game='<id>']` and reference those custom properties everywhere else.
- **One landscape-phone breakpoint: `520px`.** Every short-landscape phone rule across `shell.css`, `kit.css`, and game `ui.css` files uses `@media (orientation: landscape) and (max-height: 520px)`. Do not introduce `500px` or other one-off heights.
- **Don't duplicate selector blocks.** Keep consecutive rules for the same selector (such as `.is-reconnecting > .view-phone` in `src/client/styles/shell.css`) merged in one block.
- **Automated guardrail:** `tests/styles.test.ts` checks `theme-color`, `!important`, stray hexes outside `[data-game='...']`, `vh` inside `*-screen` rules, and the `520px` landscape breakpoint on every `npm test`.
