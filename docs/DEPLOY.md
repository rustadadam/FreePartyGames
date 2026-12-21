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

CI (`.github/workflows/ci.yml`) runs typecheck, tests and build on every push and pull request; it never deploys.

## Rolling back

- **Fastest (seconds):** Cloudflare keeps every version it deployed. In the dashboard, open **Workers & Pages → free-party-games → Deployments** and roll back to an earlier one, or run `npx wrangler rollback` (it offers the previous version; pass a version ID for an older one).
- **From GitHub:** run **Actions → Deploy** by hand with the old commit's SHA as `ref`.
- **For good:** revert the bad pull request on GitHub (its **Revert** button opens a pull request); merging that deploys the fix. A Cloudflare rollback alone is undone by the next merge, because every merge deploys `master`.
- A rollback can't go back past a Durable Object migration (`wrangler.jsonc` → `migrations`). There is only `v1` today.

## Settings

- **`DEV_BOTS`** (in `wrangler.jsonc` → `vars`) is `"0"`, so production has no **Add bots** button and hides the dev-only Tap Duel game. Set it to `"1"` and redeploy to turn bots on. `npm run worker` and `npm run smoke` already turn it on locally.
- **Rooms clean themselves up**: a room with no connected devices for 2 hours deletes its storage.

## Free-plan limits worth knowing

- Durable Objects: 100,000 requests per day, and SQLite writes are capped per day. A room writes seats, scores and phase changes immediately and batches other game changes to at most one write per second, so a night of games stays far below the limits.
- If you ever exceed a daily limit, requests fail until the next UTC day; nothing is billed on the free plan.

## Running locally

```sh
npm run build && npm run worker   # http://localhost:8787, with dev bots
npm run dev                       # Vite only, proxies /api and /ws to :8787
npm run smoke                     # plays every game over real WebSockets
```
