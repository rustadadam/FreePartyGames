# Usage analytics

The Worker writes two small, anonymous events to Cloudflare Analytics Engine for each game run:

| Field | Meaning |
| --- | --- |
| `blob1` | `start` or `end` |
| `blob2` | Game id |
| `double1` | Number of seated players |
| `double2` | Run duration in seconds (`0` for start events) |

No names, room codes, player ids, or IP addresses are sent. Writes are non-blocking and are not part of the WebSocket response path. The dataset is `free_party_games_usage`; Cloudflare creates it after the first production event. Analytics Engine currently retains data for three months and its free plan includes 100,000 data points per day.

## Query game starts by game

Create an API token with **Account Analytics: Read** permission and query the Workers Analytics Engine SQL endpoint:

```sh
curl "https://api.cloudflare.com/client/v4/accounts/$CLOUDFLARE_ACCOUNT_ID/analytics_engine/sql" \
  --header "Authorization: Bearer $CLOUDFLARE_API_TOKEN" \
  --data "SELECT blob2 AS game, SUM(_sample_interval) AS starts FROM free_party_games_usage WHERE timestamp > NOW() - INTERVAL '30' DAY AND blob1 = 'start' GROUP BY game ORDER BY starts DESC"
```

## Query average game duration

```sh
curl "https://api.cloudflare.com/client/v4/accounts/$CLOUDFLARE_ACCOUNT_ID/analytics_engine/sql" \
  --header "Authorization: Bearer $CLOUDFLARE_API_TOKEN" \
  --data "SELECT blob2 AS game, SUM(_sample_interval * double2) / SUM(_sample_interval) AS average_seconds, SUM(_sample_interval) AS runs FROM free_party_games_usage WHERE timestamp > NOW() - INTERVAL '30' DAY AND blob1 = 'end' GROUP BY game ORDER BY runs DESC"
```

## Visits and unique visitors

Cloudflare Workers metrics already show request volume and runtime health, but not website visitors or game-specific usage. Cloudflare Web Analytics is free and provides page views and estimated unique visitors. Enable it in the Cloudflare dashboard under **Web Analytics** for the site's hostname. If Cloudflare does not automatically inject its beacon for the deployed hostname, add the site-specific snippet it provides to `index.html`. The beacon is independent of gameplay and does not run in the animation/render loop. Web Analytics does not support custom events; the game metrics above cover those.


## Field telemetry (`/api/t`)

Proves in the field that the sync fixes work (plan/ROBUSTNESS.md step 7). It never touches gameplay or a room: the browser keeps in-memory counters (`src/client/net/telemetry.ts`) and sends **one** `navigator.sendBeacon('/api/t')` per device per game, then resets them. Nothing is sent during play.

**When a device sends.**
- When the game reaches results. This one is always sent, even when every counter is zero, so rates have a denominator: one row per device per finished game.
- On `pagehide` (reload, tab closed, navigated away), if something was counted.
- When the page is hidden between games (lobby or results), if something was counted. A phone locking mid-game sends nothing; results or `pagehide` reports it.

Each game run sends at most once. Anything counted after that run's beacon (for example a refresh on the results screen) rides along with the next game's.

**Privacy.** No names, player ids, room codes, tokens or IP addresses: only counts, a game id and coarse device classes. The Worker validates the payload with zod (`src/shared/telemetry.ts`, strict, bounded numbers, at most 1 KB, a known game id or `lobby`), writes one data point and returns `204`. Anything malformed gets `400`.

The rows share the usage dataset but use `blob1 = 'telemetry'` and the index `fpg-telemetry`, so the `start` / `end` queries above are unaffected.

| Field | Payload key | Meaning |
| --- | --- | --- |
| `blob1` | | `telemetry` |
| `blob2` | `g` | Game id, or `lobby` if no game ran on that page |
| `blob3` | `d` | Device class: `phone` or `tablet` (touch, by short side under or over 600 px), `tv` (big screen with no fine pointer), or `desktop` |
| `blob4` | `r` | `player` or `screen` |
| `blob5` | `t` | Trigger: `results`, `pagehide` or `hidden` |
| `double1` | `manual` | "Refresh my screen" taps |
| `double2` | `resume` | Resyncs on returning to the page after 2 s or more hidden |
| `double3` | `pageshow` | Resyncs on a back/forward-cache restore |
| `double4` | `online` | Resyncs when the browser came back online |
| `double5` | `silent` | Resyncs after 12 s of silence on a visible page (a half-open socket) |
| `double6` | `ackOverdue` | Resyncs after an action went unacknowledged for 2.5 s with nothing heard |
| `double7` | `staleMs` | Longest stale gap: the most time a visible page had heard nothing from the room when it decided to resync (`manual`, `silent` and `ackOverdue` only; hidden time is not stale time). Heartbeats arrive every 5 s, so a `manual` gap under about 5 s means the socket was alive and the screen looked wrong for another reason |
| `double8` | `catchUpMs` | Longest time from a resync to the room's current state being back on screen |
| `double9` | `reloads` | Mid-game reloads: the page opened straight into a saved seat while a game was running |
| `double10` | `snags` | Game UI crashes caught by the "hit a snag" boundary |
| `double11` | `timeouts` | Actions never confirmed within 20 s ("Could not confirm that action") |

### Query: problems per finished game, by game

```sh
curl "https://api.cloudflare.com/client/v4/accounts/$CLOUDFLARE_ACCOUNT_ID/analytics_engine/sql" \
  --header "Authorization: Bearer $CLOUDFLARE_API_TOKEN" \
  --data "SELECT blob2 AS game, SUM(_sample_interval * IF(blob5 = 'results', 1, 0)) AS device_games, SUM(_sample_interval * double9) AS reloads, SUM(_sample_interval * double1) AS manual_refresh, SUM(_sample_interval * double5) AS silent, SUM(_sample_interval * double6) AS ack_overdue, SUM(_sample_interval * double10) AS snags, SUM(_sample_interval * double11) AS timeouts, MAX(double7) AS worst_stale_ms, MAX(double8) AS worst_catch_up_ms FROM free_party_games_usage WHERE timestamp > NOW() - INTERVAL '7' DAY AND blob1 = 'telemetry' GROUP BY game ORDER BY device_games DESC"
```

Group by `blob3` instead of `blob2` to compare device classes (old TV browsers show up as `tv`).

### What good looks like after a game night

- **Mid-game reloads (`reloads`) and manual refreshes (`manual`) near zero** compared with `device_games`. These are people fixing the screen by hand. If they are high, the sync fix is not reaching them.
- `silent` and `ackOverdue` may be non-zero: those are the automatic fixes working. `catchUpMs` should stay around a second or two.
- `snags` and `timeouts` at zero. A snag points to a bug in a game's UI; group by game to find which one.
- `resume` counts follow phones locking, so expect some; it says nothing bad on its own.
