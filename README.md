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
- **AI tools** (Pro): meal photo estimates, nutrition label scanning, recipe import from any site or a photo of a written recipe.

## Subscription (hard paywall)

Gramwell is subscription-only: $49.99 a year (with a 7-day free trial) or $7.99 a month, set in Google Play.

1. **Onboarding** (`src/screens/Onboarding.tsx`): goal, diet, struggles, wins, body and activity, then a "building your plan" moment and the plan reveal, with the gap closer working on their own numbers. Plan math is in `src/lib/plan.ts`.
2. **Account**: the plan is saved to their account (goals, diet, first weigh-in).
3. **Hard paywall** (`src/components/HardPaywall.tsx`): yearly first with per-week prices and the saving against monthly, a trial timeline, restore purchases, terms, privacy and sign out. Nothing else opens without an active trial or subscription. On the web it links to the Play Store and re-checks once they've subscribed.

The gate lives in `src/App.tsx`. The paywall's fallback prices and the welcome screen's social proof line are in `brand.config.json` (`displayPrices`, `socialProof`). AI features are also checked on the server (`supabase/functions/_shared/pro.ts`, coach 10 questions a day); the rest of the gate is in the app.

## Website

`gramwell.app` is the marketing site; the web app lives at **gramwell.app/app**.

- Pages: `index.html` (home), `privacy.html`, `terms.html`, `delete-account.html`, styled by `src/site/site.css`; `src/site/home.ts` carries a short link's `?gw=` on to the quiz and Google Play. Also reachable without `.html` (`/privacy`, `/terms`, `/delete-account`), but Play Console should keep the `.html` addresses.
- The app's page is `app.html`. `npm run android:sync` copies it over `dist/index.html` (`scripts/native-entry.mjs`), so the Android app never shows the website.
- Text comes from `brand.config.json`: prices, trial length, support email, `company` and `companyLocation` (shown in the policies), and `playLive`. Until `playLive` is `true` the site says "Coming soon to Google Play" and its main button opens the quiz; set it to `true` the day the listing is public.
- Old app addresses still work: sign-in returns, invite links, `#today` style links and the installed web app on `gramwell.app/` are sent on to `/app`.

## Analytics dashboard and short links

Private to the people in the `ADMIN_EMAILS` secret, at **gramwell.app/admin** (`?demo` shows made-up numbers). Setup is in LAUNCH.md section 6.

- **Short links + QR codes**: `gramwell.app/go/<name>` → `api/go.ts` (Vercel function) records the click with `record_link_click` and redirects, tagging gramwell.app links with `?gw=<name>` and Play links with an install referrer.
- **App events**: `src/lib/analytics.ts` (first open, quiz screens, sign-up, paywall, purchase taps) → `track` Edge Function → `analytics_events`. First-touch link is saved with the sign-up (`contact_profiles.first_link`).
- **Billing**: the RevenueCat webhook stores every event in `billing_events` and keeps `subscriber_state` current (`supabase/functions/_shared/billing.ts`). MRR, trial conversion, refunds and churn are worked out from these.
- **Cancellation survey**: `src/components/CancelSurvey.tsx` → `cancellation_surveys`.
- **Bug reports and feature requests**: `src/components/FeedbackSheet.tsx` (Settings, paywall, sign-in screen; no subscription needed) → `feedback` Edge Function → `feedback_reports` + private `feedback` storage bucket, emailed to the admins through Amazon SES (`supabase/functions/_shared/email.ts`). Feedback tab in the dashboard. Setup: LAUNCH.md section 8.
- **Reports**: SQL in `supabase/migrations/20261205100100_analytics_reports.sql`, served by the `admin` Edge Function to `src/admin/`.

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
