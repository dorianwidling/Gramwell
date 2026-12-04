# Gramwell

**Hit your protein on plants, every day.** A macro tracker for vegans and vegetarians, on Android and the web.

Gramwell is its own app, separate from Tare: its own repository, package name (`app.gramwell`), Supabase project, website and Play Store listing.

## What it does

- **Log by weight** from a plant-only food database (TVP, seitan, tofu, tempeh, pea and soy protein, legumes, grains and more), your own foods, Open Food Facts or a barcode.
- **Protein score** on every food: grams of protein per 100 kcal.
- **32 Gramwell recipes**, quick ones and nicer meals, each tagged "+X g protein" and logged in one tap.
- **Protein gap closer** (Pro): the plant foods and recipes that close today's gap for the fewest calories.
- **Complete-protein check** (Pro): lysine and methionine for the day against the WHO pattern, with what to add.
- **Coach** (Pro): ask what to eat, what to limit and how to hit your targets. It sees your targets, today's log and food preferences. General information, not dietary or medical advice.
- **AI tools** (Pro): meal photo estimates, nutrition label scanning, recipe import from any site.

## Free and Pro

| Free | Pro |
|---|---|
| Logging, search, barcode scan, presets, Trends | Everything in Free |
| Plant food database and protein score | Protein gap closer |
| 11 starter recipes and your own recipes | All 32 Gramwell recipes |
| Recipe import from sites with structured recipe data | Complete-protein check |
| | Coach (10 questions a day) |
| | Meal photos, label scans, AI recipe import |

AI features are checked on the server (`supabase/functions/_shared/pro.ts`). The gap closer, amino check and recipe library run on the device and are gated in the app.

## Stack

React + Vite PWA, Dexie (offline-first), Supabase (auth, sync, Edge Functions), Capacitor for Android, RevenueCat for Google Play billing. Claude is called only from the `import-recipe` Edge Function; the Anthropic key is a Supabase function secret.

## Develop

```sh
npm install
npm run dev
```

The Supabase URL and publishable key for Gramwell's project are in `src/lib/config.ts` (they are public by design; row-level security protects the data). `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` override them.

## Set up Gramwell's backend and website (one time)

1. **Supabase:** create a new project at https://supabase.com/dashboard named Gramwell. From Project settings → API, copy the project URL, the publishable key and the project ref.
2. **GitHub repository variables** (Settings → Secrets and variables → Actions → Variables): `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_PROJECT_REF`, and `APP_URL` (`https://gramwell.app`).
3. **GitHub secrets:** `SUPABASE_ACCESS_TOKEN` (Supabase → Account → Access tokens), `SUPABASE_DB_PASSWORD`, `ANTHROPIC_API_KEY`.
4. Run the **Deploy Supabase** workflow. It applies the migrations and deploys the functions.
5. **Website:** import this repository in Vercel (preset Vite), add the environment variables `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` for Production (as plain variables, not the "Secret" type, which Vercel leaves out of the build), and attach the domain `gramwell.app`.
6. In Supabase → Authentication → URL configuration, set the site URL to `https://gramwell.app`.

Android and Play Store steps are in [ANDROID.md](ANDROID.md).
