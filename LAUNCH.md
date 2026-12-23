# Gramwell launch checklist

For the order to go live on Google Play, follow [PLAY-LAUNCH.md](PLAY-LAUNCH.md). This file is the setup reference.

Run **Actions → Preflight check → Run workflow** first. It checks everything marked 🤖 for you and shows a pass/fail table on the run page. Everything else is a quick look you do yourself.

## 1. Backend and website
- [ ] 🤖 GitHub variables `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_PROJECT_REF`, `APP_URL`
- [ ] 🤖 GitHub secrets `SUPABASE_ACCESS_TOKEN`, `SUPABASE_DB_PASSWORD`, `ANTHROPIC_API_KEY`
- [ ] 🤖 Deploy Supabase has run: tables, AI function and its Anthropic key are live
- [ ] 🤖 Supabase Auth Site URL is `https://gramwell.app`
- [ ] 🤖 gramwell.app serves the app, connected to Gramwell's Supabase
- [ ] 🤖 privacy, terms and delete-account pages are live
- [ ] 🤖 Sign-up, sync, the Pro paywall and the coach work end to end
- [ ] 🤖⚠️ Custom email sender (SMTP) in Supabase → Authentication → Emails. Supabase's built-in sender only allows a few emails an hour, which breaks sign-up confirmation at launch. Better for conversion: turn off **Confirm email** (Authentication → Sign In / Providers → Email) so new users go straight from their plan to the paywall. Resend or Postmark both have free tiers.
- [ ] Anthropic console → Limits: set a monthly spend limit you're comfortable with, and turn on usage alerts.
- [ ] Supabase project is on a paid plan (or you accept that free projects pause after a week without activity).

## 2. Try it like a user (on your phone)
- [ ] Install the latest `app-debug-apk` from Actions → Android build.
- [ ] Create an account, log a few foods, check the protein score shows.
- [ ] Open a locked recipe and Close the gap as a free user: the paywall appears.
- [ ] Give your own account Pro (ANDROID.md → "Giving someone Pro for free") and try the gap closer, amino check, coach, a meal photo and a label scan.
- [ ] Log in on gramwell.app with the same account: your log is there.
- [ ] Settings → Delete account works.

## 3. Google Play
- [ ] Play Console account, app created with package `app.gramwell` (can never change).
- [ ] 🤖 Signing secrets `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD`, then upload the `play-store-bundle` to Internal testing.
- [x] 🤖 `supportEmail` in `brand.config.json` (support@gramwell.app).
- [ ] Store listing: icon, feature graphic, at least 2 phone screenshots, short and full description.
- [ ] App content: privacy policy `https://gramwell.app/privacy.html`, account deletion `https://gramwell.app/delete-account.html`, Data safety (email: account management and marketing; health and fitness info; photos sent for processing), content rating, target audience 18+ (or 13+), no ads.
- [ ] Health apps declaration: say it's a nutrition tracker and not a medical device.
- [ ] Closed test with at least 12 testers for 14 days (new personal accounts only), then apply for production.

## 4. Payments
- [ ] Google sign-in: Google Cloud OAuth consent screen, Web + Android OAuth clients, Supabase Google provider, `googleWebClientId` in `brand.config.json` (see ANDROID.md → Google sign-in). Add the Play App Signing SHA-1 once the app is in Play Console.
- [ ] Google brand verification, so the web Google sign-in says "Continue to Gramwell" instead of showing the Supabase address. In Google Cloud → Google Auth Platform: add the Gramwell logo under **Branding**, click **Publish app** under **Audience**, then submit for verification under **Verification Center** (usually a few business days). The Android sign-in already shows Gramwell's name.
- [ ] Play Console → Monetize → Subscriptions: `pro_monthly` at $7.99 and `pro_annual` at $49.99 (with the 7-day trial). If you change them, also update `displayPrices` in `brand.config.json`.
- [ ] Payments profile and bank account set up in Play Console, and the tax forms done.
- [ ] RevenueCat: Google Play app connected with a service account, entitlement `pro`, both products in the default offering.
- [ ] 🤖 `REVENUECAT_ANDROID_KEY` variable, `REVENUECAT_SECRET_KEY` and `REVENUECAT_WEBHOOK_AUTH` secrets, then run Deploy Supabase again.
- [ ] RevenueCat → Webhooks: URL `https://<project ref>.supabase.co/functions/v1/revenuecat-webhook` with the same Authorization value. Use **Send test event**: it should show 200.
- [ ] Add yourself as a license tester, install from the Internal testing track, buy monthly, check Pro unlocks, then cancel and check it lapses at the end of the period.
- [ ] Restore purchases works after reinstalling.

## 5. Email list (GoHighLevel)
Every new account's email, quiz answers and subscription status go to GoHighLevel as tags. Until the keys below are added, sign-ups are saved in Supabase and sent automatically once you add them.
- [ ] GoHighLevel → **Settings → Private Integrations → Create new integration**. Name it `Gramwell app`, tick **View Contacts** and **Edit Contacts**, create it, and copy the token (it's only shown once).
- [ ] GoHighLevel → **Settings → Business Profile**: copy the **Location ID**.
- [ ] GitHub → this repo → **Settings → Secrets and variables → Actions → New repository secret**: add `GHL_API_TOKEN` (the token) and `GHL_LOCATION_ID`.
- [ ] **Actions → Deploy Supabase → Run workflow**. The run page shows a "GoHighLevel" line with how many sign-ups were sent.
- [ ] Test: create an account on gramwell.app with a spare email and tick the email box. In GoHighLevel → Contacts, it shows with tags starting `gramwell`.
- [ ] CASL: GoHighLevel → **Settings → Business Profile** has your business name and mailing address (it goes in every email footer), and every marketing email has the unsubscribe link.
- [ ] `companyLocation` in brand.config.json is a full mailing address (street number or PO box, and postal code). It shows under the email opt-in, on the privacy page and in the terms.
- [ ] "Finish signing up" emails (made an account, no trial yet) are marketing too: only `gramwell marketing-ok`, and stop on `gramwell status: trial` or `subscriber`. Link them to `gramwell.app/go/finish` to count clicks.
- [ ] Marketing emails (tips, offers, newsletters) only ever go to the tag `gramwell marketing-ok`. Make a Smart List filtered on it and send campaigns to that list. Account emails, like "your trial ends tomorrow", can go to everyone.

Tags each contact gets: `gramwell`, `gramwell status: signed-up | trial | subscriber | cancelled | billing-issue | expired` (only one at a time, kept current), `gramwell marketing-ok` (ticked the box), `gramwell goal: …`, `gramwell diet: …`, `gramwell avoids: …`, `gramwell struggle: …`, `gramwell wants: …`, `gramwell activity: …`, `gramwell platform: android | web`. Use "Contact Tag added" as a workflow trigger, for example `gramwell status: trial` for a welcome series.

## 6. Analytics dashboard and short links
Your private dashboard is at **gramwell.app/admin**: clicks on your Instagram links, the onboarding quiz step by step, sign-ups, the paywall, trials, paying subscribers, MRR, renewals, refunds, cancellations and why people cancel. Preview it with made-up numbers at **gramwell.app/admin?demo**.
- [ ] GitHub → this repo → **Settings → Secrets and variables → Actions → New repository secret**: `ADMIN_EMAILS` = the email you sign in to Gramwell with (several? separate them with commas). Then **Actions → Deploy Supabase → Run workflow**.
- [ ] Open gramwell.app/admin and sign in with that account (Google or email). Anyone else sees "Not an admin", and the data never leaves the server for them.
- [ ] Supabase → **Authentication → URL Configuration → Redirect URLs**: add `https://gramwell.app/**` so Google sign-in comes back to the dashboard (without it, it lands on the app; just go to /admin again, you're signed in).
- [ ] Links & QR → **New short link** for each post, story or DM campaign. It makes `gramwell.app/go/<name>` and a QR code (PNG for posts, SVG for print). Three are ready: `/go/bio`, `/go/story` and `/go/play`. Put `gramwell.app/go/bio` in your Instagram bio.
- [ ] Test: open `gramwell.app/go/bio` on your phone. Within a minute, Links & QR shows the click.
- [ ] RevenueCat webhook (section 4) on: that's where trials, renewals, revenue and cancellations come from. Google Play test purchases are hidden unless you tick **Test purchases** in the filters.
- [ ] Play Console → **App content → Data safety**: add **App activity → App interactions** (collected, not shared, for Analytics), and **Device or other IDs** (collected, not shared, for Analytics). The privacy policy already describes it.

How it's credited: whoever first came through a short link is tied to it from their first visit, through sign-up, trial and every payment. Links to gramwell.app carry `?gw=<name>`; links to Google Play pass it through the install referrer, which the app reads on first launch. The web paywall's "start your trial in the Android app" button passes it on too.

Cancellation survey: Google Play does the cancelling, so Gramwell asks why when someone taps **Manage** in Settings (then sends them to Google Play, or they can keep their plan), once in the app right after they cancel, and on the paywall after a subscription ends. Answers are in the Churn tab.

Privacy (PIPEDA): everything is first-party (no Google Analytics, Meta pixel or ad ids), click IPs are never stored, and food logs and body stats are never in the analytics. Account deletion removes the person's profile and unlinks their events.

Stats API for your own tools (e.g. a Mac app that matches Reels to results): see [STATS-API.md](STATS-API.md). Off until you add a `STATS_API_KEYS` secret.

## 7. Launch day
- [ ] Run Preflight check one last time: no ❌.
- [ ] Promote the tested build to Production.
- [ ] Link in bio and Instagram story ready to go.

## 8. Bug reports and feature requests
People send them from **Settings → Help & feedback** (Report a bug / Request a feature), from **Report a problem** on the paywall, and from **Trouble signing in? Tell us** on the sign-in screen, so it works without a subscription and without an account. They write what happened and can add a screenshot. The app version, phone model, Android version, platform, screen size, language, which screen they were on, their account email and subscription status come along automatically. Never their food log.

Each report shows in the dashboard's **Feedback** tab (gramwell.app/admin#feedback) with a status (New, In progress, Done), a private note, a Reply button that opens an email to them, and the screenshot. The tab shows how many are new. Each new report is also emailed to you through Amazon SES (reply to that email to answer the person directly).

Email setup (Amazon SES, about 10 minutes; reports are saved even before this is done):
- [ ] AWS console → **Amazon SES** → pick your region (the same one your GoHighLevel sending uses is fine, e.g. `ca-central-1`) → **Identities**: make sure `gramwell.app` (or the address you send from) is verified. If your SES account is still in the sandbox, also verify the address that receives the reports (your ADMIN_EMAILS address); the sandbox can send to verified addresses, which is all this needs.
- [ ] **IAM** → Users → Create user `gramwell-reports` (no console access) → Attach a policy that only allows sending:
  ```json
  { "Version": "2012-10-17", "Statement": [{ "Effect": "Allow", "Action": ["ses:SendEmail", "ses:SendRawEmail"], "Resource": "*" }] }
  ```
  Then **Security credentials → Create access key** (type "Application running outside AWS").
- [ ] GitHub → this repo → Settings → Secrets and variables → Actions:
  - Secrets: `AWS_SES_ACCESS_KEY_ID`, `AWS_SES_SECRET_ACCESS_KEY`.
  - Variables: `AWS_SES_REGION` (e.g. `ca-central-1`) and `SES_FROM_EMAIL` (e.g. `Gramwell <reports@gramwell.app>`).
  - Optional secret `FEEDBACK_NOTIFY_EMAILS`: who gets the emails, if not the people in `ADMIN_EMAILS`.
- [ ] **Actions → Deploy Supabase → Run workflow.** Preflight check shows ✅ "Amazon SES keys are deployed".
- [ ] Test: in the app, Settings → Report a bug → Send. Within a minute it's in the Feedback tab and your inbox. If the email doesn't arrive, the report in the dashboard says why ("Email to you failed: …").

Limits: 10 reports a day per account, 5 per install when signed out (100 a day in total for signed-out reports), so nobody can flood your inbox. Screenshots are kept in a private storage bucket and only opened through short-lived links. Deleting an account deletes that person's reports and screenshots.
