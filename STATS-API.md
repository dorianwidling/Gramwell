# Gramwell stats API

A read-only API for your own tools, such as the Mac app that matches Reels to results. It gives the same numbers as
the dashboard at gramwell.app/admin, per short link and per day: clicks, visits, sign-ups, trials, trial cancels,
new paying subscribers, cancels, revenue and trial-to-paid rate. It never returns names, emails or anything about
one person, and it can't change anything.

## Turn it on (once)

1. Make a key, a long random string only you know. On your Mac, open Terminal and run `openssl rand -hex 32`, then copy what it prints.
2. GitHub → this repo → **Settings → Secrets and variables → Actions → New repository secret**: name `STATS_API_KEYS`, value = that key.
   To swap keys without downtime, put the new and the old one in, separated by a comma, then remove the old one later.
3. **Actions → Deploy Supabase → Run workflow.**
4. Put the key in your Mac app (in its settings or the macOS Keychain, not in its code).

To switch the API off, change the `STATS_API_KEYS` secret to `off` and run Deploy Supabase again (deleting the secret leaves the last key working).

## For the Mac app (paste this into its Claude session)

**Endpoint:** `GET https://fsqjsjowifgstdvwxdfh.supabase.co/functions/v1/stats`

**Auth header:** `x-api-key: <key>` (or `Authorization: Bearer <key>`). Wrong or missing key → `401`.

**Query parameters (all optional):**

| Name | Example | Meaning |
|---|---|---|
| `from` | `2026-12-01` | First day, included. Default: 29 days before `to`. |
| `to` | `2026-12-09` | Last day, included. Default: today in `tz`. At most 2 years per request. |
| `tz` | `America/Toronto` | Time zone for the days. Default `UTC`. |
| `link` | `reel-tofu` | Only one short link. `(none)` = people who came without a link. Default: all. |
| `format` | `csv` | `json` (default) or `csv` (the `daily` rows only). |

**How to match a Reel:** give each Reel its own short link in the dashboard (Links & QR → New short link), e.g.
`gramwell.app/go/reel-tofu`, and store that link name with the video. Then use `links[].link` / `daily[].link` to join.

**Credit:** a click counts for the link that was clicked. Everything after (visit, sign-up, trial, payment, cancel)
counts on the day it happened, for the person's *first* link. Google Play test purchases, Google's test robots,
your own accounts (see the People tab) and clicks by link-preview bots are always left out.

**Example response:**

```json
{
  "range": { "from": "2026-12-01", "to": "2026-12-09", "tz": "America/Toronto", "link": null },
  "generatedAt": "2026-12-09T19:00:00.000Z",
  "currency": "USD",
  "links": [
    {
      "link": "reel-tofu",
      "url": "https://gramwell.app/go/reel-tofu",
      "label": "Tofu reel",
      "channel": "ig-reel",
      "campaign": null,
      "destination": "https://gramwell.app/app",
      "archived": false,
      "createdAt": "2026-12-01T13:00:00+00:00",
      "totals": {
        "clicks": 3, "visitors": 1, "signups": 2, "trials": 2, "newPaid": 1,
        "trialCancels": 1, "paidCancels": 0, "revenueUsd": 49.99, "proceedsUsd": 42.49,
        "trialsStillRunning": 0, "trialsEnded": 2, "trialsConverted": 1, "trialToPaidRate": 0.5
      }
    }
  ],
  "daily": [
    {
      "date": "2026-12-01", "link": "reel-tofu",
      "clicks": 3, "uniqueClicks": 2, "visitors": 1, "signups": 2, "trials": 2, "newPaid": 0,
      "trialCancels": 0, "paidCancels": 0, "revenueUsd": 0, "proceedsUsd": 0
    }
  ]
}
```

**Fields:**

- `links`: every active short link (even with no activity yet), plus any link with activity in the range, plus `(none)`. `url`, `label`, `channel` and the rest are `null` for `(none)`.
- `clicks`: every tap on the link. `uniqueClicks` (daily only): different people that day.
- `visitors`: first app opens. `signups`: accounts made. `trials`: 7-day trials started. `newPaid`: first payments (trial conversions and direct purchases).
- `trialCancels` / `paidCancels`: people who turned off renewal (in a trial / while paying).
- `revenueUsd`: what was charged, in US dollars, after refunds. `proceedsUsd`: the same after Google's cut (15%).
- `trialsStillRunning`, `trialsEnded`, `trialsConverted`, `trialToPaidRate`: for trials that *started* in the range. The rate is `trialsConverted / trialsEnded`, or `null` until a trial has ended.
- `daily` only has rows for days and links where something happened; fill the gaps with zeros.

**Test the connection:** `GET .../functions/v1/stats/health` with the key returns `{ "ok": true }`.

**Errors** are JSON `{ "error": "..." }`: `400` bad parameter, `401` bad key, `503` API switched off, `500` try again.

**Good manners:** numbers change during the day, and trials convert 7 days later, so re-fetch the last ~10 days on each
sync rather than only new days. Once an hour is plenty.
