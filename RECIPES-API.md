# Gramwell recipes API

Puts recipes on **gramwell.app/recipes/&lt;slug&gt;**: mobile-first pages with the protein, calories and macros per
serving, Google "Recipe" rich-result data, and Google Play buttons that go through a short link made for each recipe
(`gramwell.app/go/r-<slug>`), so the dashboard at gramwell.app/admin shows the clicks, installs, trials and payments
each recipe brings. iPhone visitors are offered the web app instead of Google Play. New and changed recipes are live
within about a minute; no deploy needed.

**In the app too:** the same published recipes appear in the Gramwell app for subscribers, under Recipes → Latest
recipes, in search and in "Close the gap". The app checks when it opens, when it comes back to the front and when the
Recipes tab opens, so there's no app update or Play review per recipe. Set a recipe to `draft` or delete it and it
leaves the app the same way. Recipes marked `vegetarian` show only to people who chose Vegetarian.

There are three ways to publish, all using the same API:

1. **Ask Claude** in the Gramwell project: "Publish a recipe for high-protein chickpea curry". Claude writes it and
   runs the **Publish a recipe** GitHub Action.
2. **Run it yourself:** GitHub → Actions → **Publish a recipe** → Run workflow → paste the recipe JSON.
3. **Your Reels app** calls the API directly (below).

## Turn it on (once)

1. Make a key: on your Mac, open Terminal and run `openssl rand -hex 32`, then copy what it prints.
2. GitHub → this repo → **Settings → Secrets and variables → Actions → New repository secret**: name
   `RECIPES_API_KEYS`, value = that key. (To swap keys without downtime: new and old, comma-separated, then remove the old one.)
3. **Actions → Deploy Supabase → Run workflow.**
4. Put the same key in your Reels app's settings or the macOS Keychain, not in its code.

To switch it off, set `RECIPES_API_KEYS` to `off` and run Deploy Supabase again.

## For the Reels app (paste this into its Claude session)

**Endpoint:** `https://fsqjsjowifgstdvwxdfh.supabase.co/functions/v1/recipes`
**Auth header:** `x-api-key: <key>` (or `Authorization: Bearer <key>`). Wrong or missing key → `401`.

| Call | What it does |
|---|---|
| `POST /recipes` with a JSON body | Creates the recipe, or updates the one with the same `slug`. When updating, send only what changes. |
| `GET /recipes` | Lists every recipe, drafts too: slug, status, title, dates, url. |
| `GET /recipes?slug=<slug>` | One recipe as stored. |
| `DELETE /recipes?slug=<slug>` | Removes it for good. To hide it instead, POST `{"slug": "...", "status": "draft"}`. |
| `GET /recipes/foods` | Gramwell's food list with numbers per 100 g. |
| `POST /recipes/nutrition` | Works out a recipe's numbers without saving anything (see "Checking the numbers"). |

**Recipe JSON** (full example: `recipes/tempeh-lentil-power-bowl.json`):

| Field | Required | Notes |
|---|---|---|
| `title` | yes | 3 to 90 characters. |
| `description` | yes | The hook, 1 or 2 sentences (10 to 300 characters). Also the Google snippet. |
| `servings` | yes | 1 to 24. |
| `nutrition` | yes | **Per serving**: `{ "calories": 605, "protein": 46, "carbs": 54, "fat": 27, "fiber": 17 }` (grams; fibre optional). |
| `ingredients` | yes | List of `{ "amount": "100 g", "name": "tempeh", "note": "cut into strips", "group": "Sticky tempeh" }`, or plain strings. `group` makes sub-headings. |
| `steps` | yes | List of strings, one per step, no numbers needed. |
| `slug` | no | Lowercase letters, numbers, dashes. Default: made from the title. Send it to update a recipe. |
| `diet` | no | `"vegan"` (default) or `"vegetarian"`. |
| `status` | no | `"published"` (default) or `"draft"`. |
| `prepMinutes`, `cookMinutes` | no | Whole minutes. |
| `tips` | no | List of strings. |
| `tags` | no | List of short words, used for Google keywords. |
| `image` | no | `https://` link to a JPEG, PNG or WebP. Portrait 4:5 looks best. Website only: the app shows photos from Gramwell's own storage, so prefer `imageBase64`. |
| `imageBase64` | no | Or send the picture itself: base64 or a `data:image/jpeg;base64,...` URL, up to 8 MB (about 1600 px wide is plenty). Stored in Supabase. |
| `imageAlt` | no | Describes the photo for screen readers. |
| `reelUrl` | no | `https://` link to the Instagram Reel. Shows a "Watch the reel" button (in the app, only for instagram.com links). |
| `reel` | no | A short name for the Reel, e.g. `"tofu-curry"`. Also creates the Reel's two DM short links (below) and returns them as `reelLinks`. |

Without a picture, the page draws a protein ring with the protein number, so a recipe can go out before it has a photo.

**Rules the API enforces** (it answers `422` with a `problems` list and publishes nothing):
- No meat, poultry, fish or seafood, ever.
- Vegan recipes: no eggs, dairy or honey. Name the plant version ("vegan butter", "oat milk") or set `diet` to `"vegetarian"`.
- If calories and protein/carbs/fat disagree by more than 20%, it still publishes but returns a `warnings` entry.

**Example:**

```bash
curl -X POST https://fsqjsjowifgstdvwxdfh.supabase.co/functions/v1/recipes \
  -H "x-api-key: $GRAMWELL_RECIPES_KEY" -H "Content-Type: application/json" \
  --data-binary @recipes/tempeh-lentil-power-bowl.json
```

```json
{
  "ok": true,
  "action": "created",
  "status": "published",
  "slug": "tempeh-lentil-power-bowl",
  "url": "https://gramwell.app/recipes/tempeh-lentil-power-bowl",
  "link": "https://gramwell.app/go/r-tempeh-lentil-power-bowl",
  "image": null,
  "note": "Live within about a minute.",
  "warnings": []
}
```

**Reel DM links (`reel`):** sending `"reel": "tofu-curry"` creates, or reuses, two short links and returns them:

- `reelLinks.recipeDm` = `gramwell.app/go/ig-tofu-curry` → the recipe page. Use it on the recipe button in the GoHighLevel DM.
  The Reel keeps the credit: the recipe page passes it on to its Google Play buttons (install referrer) and to the web app.
- `reelLinks.gramwellDm` = `gramwell.app/go/ig-tofu-curry-dm` → Google Play on Android, the web app everywhere else.
  Use it on the "Try Gramwell free" button in the Gramwell DM and the check-in DM.

Both show up in the dashboard (Links & QR) under the same campaign. If a link with that name already goes somewhere else,
the API answers `409` and publishes nothing, so pick another reel name.

**Checking the numbers:** `POST /recipes/nutrition` uses the app's own food list and maths, so the answer is what
Gramwell shows for that recipe. Send:

```json
{
  "name": "Chocolate oats", "servings": 2,
  "ingredients": [
    { "name": "oats", "amount": "1 cup", "grams": 80, "food": "Rolled oats, dry" },
    { "name": "mystery syrup", "grams": 10, "per100": { "kcal": 300, "protein": 0, "carbs": 75, "fat": 0 } }
  ]
}
```

`food` is an exact name from `GET /recipes/foods`; without it, the name is matched only when it's clearly the same food.
`per100` is for foods Gramwell doesn't have. The answer has `perServing`, each ingredient, `warnings`, and `link`, which
opens the recipe in the app, unsaved. `ok` is `false` when someone should look first: an ingredient has no numbers, more
than 10% of the calories or protein is estimated, or an amount like "1 cup" doesn't fit its grams.

**Tip for Reels:** put the recipe `url` in the caption or the comment-to-DM reply. If you'd rather credit the Reel
itself, make a short link in the dashboard (Links & QR) whose destination is the recipe page; the page carries that
link through to Google Play, so the install counts for the Reel.

## How it's built

- Table `public.site_recipes` and public bucket `recipe-images` (migration `20261221120000_site_recipes.sql`).
- The app reads published rows with the public key (`src/lib/recipeFeed.ts`) and keeps a copy for offline use. It treats
  them as data only: every field is type-checked and cut to size, shown as plain text, photos load only from the
  `recipe-images` bucket, links only go to instagram.com, and no account details are sent with the request.
- Only a holder of a `RECIPES_API_KEYS` key can publish. If a key may have leaked, swap it (above).
- Edge Function `supabase/functions/recipes` (checks and saves; rules in `validate.ts`, tested by `npm test`).
- The number check is `src/lib/recipeCheck.ts`. The function uses copies of it and the food list in
  `supabase/functions/_shared`; after changing one, copy it over (`npm test` fails if they differ).
- Vercel function `api/recipes.ts` renders `/recipes`, `/recipes/<slug>` and `/recipes/sitemap.xml`, styled by `public/recipes.css`.
