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

