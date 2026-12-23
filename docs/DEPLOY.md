# Deploying

Free Party Games runs on the Cloudflare Workers **free plan**: one Worker serves the static site and the API, and each room is one SQLite-backed Durable Object. No paid service is needed.

## First deploy (from your machine)

```sh
npm i
npx wrangler login      # opens a browser; free Cloudflare account
npm run deploy          # vite build && wrangler deploy
```

Wrangler prints a `https://free-party-games.<your-subdomain>.workers.dev` URL. Open it, host a room, and text the link to friends.

The first deploy applies the `v1` migration in `wrangler.jsonc`, which creates the `RoomDO` class with SQLite storage. Keep that migration as it is; add new migrations below it if the class ever changes.

## Link previews (set the site address)

Room links are texted around, so the home page carries Open Graph and Twitter tags and a 1200x630 preview image of the royal letter (`public/og-image.png`). Most chat apps only accept an **absolute** image address, and the hostname isn't known until the first deploy. Once you have it, build with:

```sh
VITE_SITE_URL=https://free-party-games.<your-subdomain>.workers.dev npm run deploy
```

(no trailing slash). Vite substitutes it into `index.html` for `og:image` and `twitter:image`; `vite.config.ts` defaults it to empty, and no `.env` file is needed (`.env` is git-ignored). Left unset, the tags use the relative path `/og-image.png`, which works locally but not for most scrapers. Every room link shows the same preview: per-room previews would need Worker routing and are not built.

The preview image and the app icons (`favicon.png`, `apple-touch-icon.png`, `icon-192.png`, `icon-512.png`) are generated and committed. Re-render them with `npm run brand` after changing the palette in `tokens.css` or the letter's look (it uses Playwright's Chromium and renders the real letter from `src/client/styles`; `public/favicon.svg` is the hand-drawn source of the icons). The web app manifest is `public/manifest.webmanifest`.

## Deploying from GitHub

`.github/workflows/deploy.yml` deploys every merge into `master`: it runs the typecheck and tests, then `npm run deploy`. Deploys run one at a time, in merge order. It needs one repo secret (and, for link previews, one optional repo variable `SITE_URL`, the site address from the section above):

1. In Cloudflare, create an API token from the **Edit Cloudflare Workers** template.
2. In GitHub, add it under **Settings → Secrets and variables → Actions** as `CLOUDFLARE_API_TOKEN`.

You can also start it by hand (**Actions → Deploy → Run workflow**) to redeploy, or give a commit SHA, branch or tag as `ref` to put that version live.

CI (`.github/workflows/ci.yml`) runs once on each pull request (a newer push cancels the older run) and by hand, and never deploys. A merge to master is checked by the Deploy workflow's typecheck and tests instead. This keeps Actions use inside a private repo's free minutes:

- **check:** typecheck, unit tests and build.
- **smoke:** `npm run smoke`, every game played end to end on the real server over real WebSockets.
- **sim:** `npm run sim:quick`, the lobby in headless Chromium on TV and phone sizes. Its screenshots and report are the `sim-quick` artifact on the run.

`.github/workflows/sim.yml` runs the full browser sim (every game, plus the chaos checks) weekly (Mondays) and by hand, saved as the `sim-full` artifact. Smoke and sim failures are also written as GitHub annotations (`scripts/lib/annotate.ts`), so they show on the pull request's checks and agents can read them through the API without the job log.

## Staging

A second, free Worker, `free-party-games-staging`, for trying changes before they go live. It has its own rooms and usage data, and bots are on (`env.staging` in `wrangler.jsonc`).

- **The rule:** any change players can see or hear (game rules, screens, audio, art, the lobby or shell) is tried on staging before its pull request merges. CI, docs, tests and tooling alone can skip it.
- **Update it:** staging is shared between sessions, so add to what is there and never force-push over it. Merge your branch into a throwaway branch made from `origin/staging`, and push that:

  ```sh
  git fetch origin
  git switch -c staging-my-branch origin/staging
  git merge my-branch
  git push origin HEAD:staging   # rejected? git fetch origin && git merge origin/staging, then push again
  git switch my-branch && git branch -d staging-my-branch
  ```

  Don't merge `staging` into your PR branch, which would pull others' unmerged work into your pull request. Force-push only when the owner asks for staging to be reset.
- **By hand:** run **Actions → Deploy staging** with any branch, tag or commit as `ref`, or `npm run deploy:staging` from your machine. Both deploy exactly the ref or checkout you give them, so it must already contain `origin/staging`, or others' work drops off the staging site.
- **Its address:** `https://free-party-games-staging.<your-subdomain>.workers.dev`. For link previews, add it as the optional repo variable `STAGING_SITE_URL`.
- It uses the same `CLOUDFLARE_API_TOKEN` secret, and counts toward the same free daily limits, though only while someone is playing on it.

## Rolling back

- **Fastest (seconds):** Cloudflare keeps every version it deployed. In the dashboard, open **Workers & Pages → free-party-games → Deployments** and roll back to an earlier one, or run `npx wrangler rollback` (it offers the previous version; pass a version ID for an older one).
- **From GitHub:** run **Actions → Deploy** by hand with the old commit's SHA as `ref`.
- **For good:** revert the bad pull request on GitHub (its **Revert** button opens a pull request); merging that deploys the fix. A Cloudflare rollback alone is undone by the next merge, because every merge deploys `master`.
- A rollback can't go back past a Durable Object migration (`wrangler.jsonc` → `migrations`). There is only `v1` today.

## Settings

- **`DEV_BOTS`** (in `wrangler.jsonc` → `vars`) is `"0"`, so production has no **Add bots** button and hides the dev-only Tap Duel game. Set it to `"1"` and redeploy to turn bots on. `npm run worker` and `npm run smoke` already turn it on locally.
- **Rooms clean themselves up**: a room with no connected devices for 2 hours deletes its storage.

## Caching

`public/_headers` lets browsers keep the hashed audio, fonts and images under `/assets/` for a week (`max-age=604800`, not `immutable`). Everything else, including `index.html` and the unhashed files in `public/`, is checked again on each visit.

**Never add `.js`, `.css` or a bare `/assets/*` rule.** A file that doesn't exist (mid-deploy, or an old tab) is answered with `index.html` and status 200, and the rule applies to that answer too, so a browser would keep HTML as a script for a week. A missing sound or picture can be cached the same way, which silences or blanks that one file for that browser but leaves the app working. That is why it is a week and not a year: the browser asks again within a week, so the file heals by itself. The Worker can't catch this today: with `run_worker_first` set, a missing file never reaches it.

## Free-plan limits worth knowing

- Durable Objects: 100,000 requests per day, and SQLite writes are capped per day. A room writes seats, scores and phase changes immediately and batches other game changes to at most one write per second, so a night of games stays far below the limits.
- If you ever exceed a daily limit, requests fail until the next UTC day; nothing is billed on the free plan.
- The limits are per Cloudflare account, so every Worker on it shares them: the live site, staging and any other sites you host. A Worker nobody visits uses none.

## Running locally

```sh
npm run build && npm run worker   # http://localhost:8787, with dev bots
npm run build && npm run worker:lan  # the same, reachable from phones on your Wi-Fi
npm run dev                       # Vite only, proxies /api and /ws to :8787
npm run smoke                     # plays every game over real WebSockets
```

With `worker:lan`, open `http://<your computer's local IP>:8787` on the TV and the phones (on a Mac, `ipconfig getifaddr en0` prints it; on Windows, `ipconfig`). They must be on the same Wi-Fi, and your firewall may ask to allow incoming connections the first time.
