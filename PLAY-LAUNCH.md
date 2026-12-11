# Gramwell Google Play launch, in order

The step-by-step order for going live on Google Play once testing is done. LAUNCH.md and ANDROID.md hold the deeper how-to for many steps.

**[Dorian]** needs Dorian's own accounts or clicks. **[Claude]** is done in a Claude thread. **[Together]** means Dorian clicks while Claude says what to enter.

Slowest parts: Play account verification, RevenueCat's Google credentials (up to 36 hours), the 14-day closed test, and Google's production review (usually up to 7 days). Expect 3 to 4 weeks from a verified account to a public listing.

## Phase 1: Accounts and getting paid
- [x] [Dorian] Finish Play developer account verification. Done: verified as an **organization** account, so the 12-tester closed test (Phase 6) isn't required.
- [x] [Dorian] Play Console → Settings → Payments profile: legal name/business, address, bank account (confirm the test deposit). Done: bank verified with the test deposit.
- [ ] [Dorian] Enrol in the 15% service fee tier (in progress).
- [x] [Dorian] Payments profile → Tax info: W-8BEN (individual) or W-8BEN-E (company); GST/HST number if registered.
- [x] [Dorian] Developer account contact details: support@gramwell.app and `https://gramwell.app`.
- [x] [Dorian] Pick the public support email: support@gramwell.app (forwards to Dorian).
- [x] [Claude] Set `supportEmail` in `brand.config.json` to support@gramwell.app.

## Phase 2: Create the app, sign it, upload the first build
- [x] [Dorian] Play Console → Create app: Gramwell, **Free** (subscriptions are in-app), package `app.gramwell` (permanent).
- [x] [Dorian] Make the upload key (ANDROID.md step 3). Store `upload.jks` and passwords in two safe places.
- [x] [Dorian] GitHub secrets `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD`.
- [x] [Claude] Run Android build on main; confirm `play-store-bundle` (.aab).
- [x] [Dorian] Internal testing → Create release: accept Play App Signing, upload the .aab, add yourself, roll out. Done: builds 33 and 36.
- [x] [Together] Google Cloud → Credentials: Android OAuth clients for the Play App Signing SHA-1 (App integrity page) and the upload key SHA-1 (build run summary).
- [x] [Dorian] Install from Internal testing; Continue with Google works (`[28444]` = missing SHA-1).

## Phase 3: Subscriptions, RevenueCat and the webhook
Subscriptions (Monetize with Play → Products → Subscriptions):
- [x] [Together] `pro_monthly`: monthly auto-renewing base plan, $7.99 USD; check the converted CAD price.
- [x] [Together] `pro_annual`: yearly base plan $49.99 USD + 7-day free trial offer for new customers (offer `trial7`).
- [x] [Dorian] Activate both base plans and the offer.
- [x] [Dorian] Grace period (7 days) and account hold on.
- [ ] [Claude] If prices change, update `displayPrices` in `brand.config.json` (web paywall; Android shows Play's local price).

Service account ([RevenueCat checklist](https://www.revenuecat.com/docs/google-play-checklists)):
- [x] [Together] Google Cloud: enable Google Play Android Developer API, Google Play Developer Reporting API, Pub/Sub API.
- [x] [Together] Service account with Pub/Sub Editor + Monitoring Viewer; download a JSON key.
- [x] [Dorian] Play Console → Users and permissions: invite it with app info/bulk reports, financial data, manage orders and subscriptions, manage store presence.

RevenueCat:
- [x] [Dorian] Project + Google Play app `app.gramwell`; upload the JSON key.
- [x] [Together] Entitlement `pro`; both products attached; default offering with Monthly and Annual packages.
- [x] [Dorian] GitHub variable `REVENUECAT_ANDROID_KEY`; secrets `REVENUECAT_SECRET_KEY`, `REVENUECAT_WEBHOOK_AUTH`.
- [x] [Dorian] Webhook URL `https://<project ref>.supabase.co/functions/v1/revenuecat-webhook`, same Authorization value.
- [ ] [Claude] Deploy Supabase + Preflight check.
- [x] [Dorian] Send test event → 200.
- [ ] [Together] After 36 hours: real-time developer notifications (RevenueCat Connect to Google → topic ID into Play Console → Monetization setup → Send test notification).

Test purchase:
- [x] [Dorian] License testing: add your accounts.
- [x] [Dorian] First test purchase (build 36): went through RevenueCat, Supabase, the admin dashboard and GoHighLevel.
- [x] [Dorian] Fresh account from Internal testing: onboarding → sign-up → yearly trial → Pro unlocks. Done on a new tester account (test trials last about 3 minutes). Needs a new Gmail that is a license tester and internal tester (your own account already bought once, so it isn't trial-eligible).
- [ ] [Dorian] Cancel: survey shows; Pro lapses at period end.
- [x] [Dorian] Reinstall → Restore purchases.
- [ ] [Claude] Admin dashboard (Test purchases filter) and GoHighLevel status tags follow the trial and cancel.

## Phase 4: Production settings for sign-in and the backend
- [x] [Dorian] Google Auth Platform → Branding: name, support email, home/privacy/terms links, authorized domain `gramwell.app`. Logo left off on purpose.
- [x] [Dorian] Audience → **Publish app** (web Google sign-in only works for test users until then).
- [x] [Dorian] Verification Center → brand verification. Not needed: with no logo, publishing needs no verification.
- [x] [Dorian] Supabase → Email provider: **Confirm email** off (or custom SMTP if kept on).
- [ ] [Dorian] Supabase → URL Configuration: Site URL `https://gramwell.app`; Redirect URLs `https://gramwell.app/**` and `https://www.gramwell.app/**` if www is used.
- [ ] [Claude] Check whether www.gramwell.app is set up/redirects.
- [x] [Dorian] Supabase paid plan + backups. Done: org on Pro (daily backups included), Gramwell compute upgraded.
- [ ] [Dorian] Anthropic monthly limit + alerts.
- [x] [Dorian] `ADMIN_EMAILS`, `GHL_API_TOKEN`, `GHL_LOCATION_ID` set.
- [ ] [Claude] Preflight check all green.

Test in-app bug reports and feature requests (before the closed test, so testers can use it):
- [x] [Dorian] Merge PR 15 (in-app bug reports and feature requests).
- [ ] [Dorian] Amazon SES email per LAUNCH.md section 8: `gramwell-reports` IAM user, secrets `AWS_SES_ACCESS_KEY_ID` and `AWS_SES_SECRET_ACCESS_KEY`, variables `AWS_SES_REGION` and `SES_FROM_EMAIL`, then Deploy Supabase. Preflight shows "Amazon SES keys are deployed".
- [ ] [Dorian] Send a real bug report and a real feature request, each with a screenshot, from all three entry points: Settings → Help & feedback, Report a problem on the paywall, Trouble signing in? Tell us on the sign-in screen. At least one while signed out or without a subscription.
- [ ] [Together] gramwell.app/admin → Feedback: each report has device info and its screenshot, the email arrived, status changes (In progress, Done) stick, and Reply works.

## Phase 5: Store listing and App content
- [x] [Claude] Short (80) and full (4,000) descriptions; no invented user counts or medical claims.
- [x] [Claude] Feature graphic 1024×500 and 4–8 phone screenshots with captions. Text, images and paste steps: Claude Doc "Gramwell Play Store listing" (https://claude.ai/artifact/38sxamPDwYoApnMGeuaFVT); images in project files `gramwell-store-listing/`.
- [ ] [Dorian] Upload icon (512×512), graphics, text; category Health & Fitness.
- [ ] [Dorian] Privacy policy `https://gramwell.app/privacy.html`.
- [x] [Together] App access: reviewer login with a `comp` Pro row (hard paywall). Account created, comp Pro verified, App access text written.
  - Account `play-review@gramwell.app` (email/password, auto-confirmed in Supabase; password is only in Play Console and the project thread, never in this repo).
  - Free Pro: one row in `public.subscriptions` with `source = 'comp'` and `expires_at = null`. Store events never shorten a `comp` row. Keep it after launch: Google re-reviews every update.
  - Reviewer path: first screen → "I already have an account" → sign in → Today screen (no questions, no paywall).
- [ ] [Dorian] Paste the reviewer login into Play Console → app Dashboard → "Sign in details" (formerly App access) → Yes → Add details → the email, password and a note to sign in with email, not Google.
- [ ] [Dorian] Ads: No. Content rating questionnaire. Target audience 18+. Health apps declaration (not a medical device). Account deletion `https://gramwell.app/delete-account.html`. Financial/government/news: No.

Data safety (encrypted in transit, deletion available, nothing sold; Anthropic, Supabase, RevenueCat, GoHighLevel are service providers, not "sharing"):

| Data type | Collected | Shared | Purposes |
| --- | --- | --- | --- |
| Email address | Yes | No | Account management, App functionality, Developer communications |
| Name (Google sign-in) | Yes | No | Account management |
| Other personal info (age, sex) | Yes | No | App functionality, Personalization |
| Health info, Fitness info | Yes | No | App functionality, Personalization |
| Photos | Yes (optional: a screenshot attached to a bug report; meal and label photos are processed only) | No | App functionality |
| App interactions | Yes | No | Analytics |
| Other user-generated content | Yes (includes bug reports and feature requests) | No | App functionality |
| Purchase history | Yes | No | App functionality, Analytics |
| Device or other IDs | Yes | No | Analytics |
| App info and performance → Diagnostics | Yes (optional: app version, phone model and OS sent with a bug report) | No | App functionality |

- [ ] [Claude] Re-check this table against the code and privacy policy before submitting.

## Phase 6: Closed test (12 testers × 14 days)
**Not required for Gramwell** (organization account); an optional short closed test is still a good idea. Personal accounts only ([Google's rules](https://support.google.com/googleplay/android-developer/answer/14151465?hl=en)). Recruit 15–20.
- [ ] [Dorian] Tester list with Gmail addresses.
- [ ] [Dorian] Closed testing track: add testers, promote the build, roll out.
- [ ] [Dorian] Add testers to License testing.
- [ ] [Claude] Tester invite message.
- [ ] [Dorian] Send invites; 12+ opted in.
- [ ] [Claude] Feedback form (built in: Settings → Help & feedback, see LAUNCH.md section 8); fix bugs; ship at least one update.
- [ ] [Claude] Draft the Apply for production answers.
- [ ] [Dorian] Apply for production (review up to ~7 days).

## Phase 7: Production release
- [ ] [Claude] Final Preflight check.
- [x] [Dorian] Countries: Canada and US to start.
- [x] [Dorian] Promote build to Production with release notes; staged or full rollout.
- [x] [Dorian] Send for review (Managed publishing optional). Sent December 8 (build 40); approved December 11, 2026.
- [ ] [Dorian] Real purchase from a non-tester phone; refund in Order management if wanted.

After Google approves (decided: add the UK, Ireland, Australia and New Zealand). Approved December 11, 2026.
- [ ] [Together] First, fix the two awkward yearly prices. Play already filled in prices for every country when the base plans were made, so only these change: Monetize with Play → Products → Subscriptions → Gramwell Pro Yearly → yearly → View base plan → Price and availability → hover the country's price → pencil → type the price → Save → **Save changes** (bottom right). Prices include VAT/GST.

| Country | `pro_monthly` | `pro_annual` | Annual saving |
| --- | --- | --- | --- |
| United Kingdom | £7.49 (keep) | £45.99 (keep) | 49% |
| Ireland | €8.99 (keep) | €54.99 (keep) | 49% |
| Australia | A$12.99 (keep) | A$82.99 → **A$79.99** | 49% |
| New Zealand | NZ$16.99 (keep) | NZ$104.99 → **NZ$99.99** | 51% |

- [x] [Claude] Confirm the `trial7` offer is available in the new countries. Checked December 11, 2026: base plan and offer are both on 175 of 175 countries/regions.
- [x] [Claude] Privacy policy and terms cover UK GDPR, Ireland (EU GDPR), the Australian Privacy Act and APPs, NZ Privacy Act 2020, the Australian Consumer Law and NZ consumer guarantees (PR for this step).
- [ ] [Dorian] Merge the privacy policy PR first, then Play Console → Production → Countries/regions → Add countries/regions: United Kingdom, Ireland, Australia, New Zealand. Do this after the prices above so nobody sees the auto-converted ones. The change may go through a short review.
- [ ] [Dorian] After the countries are live: test the listing from a UK or Australian Play account if you have one (or check the price shown on the web listing with a VPN).
- [ ] [Dorian] Instagram bio `gramwell.app/go/bio`; `/go/play` points to the listing.

## Phase 8: First week after launch
- [ ] [Claude] Day 1: admin dashboard counts real installs, quiz, sign-ups, paywall, trials, with /go/ attribution.
- [ ] [Claude] Day 1: GoHighLevel tags correct; `gramwell marketing-ok` only for opt-ins.
- [ ] [Dorian] GoHighLevel: CASL business address, Smart List on `gramwell marketing-ok`, welcome workflow on `gramwell status: trial`.
- [ ] [Claude] Day 7–8: first trial conversions recorded; `gramwell status: subscriber` tags.
- [ ] [Claude] Review cancellation survey answers.
- [ ] [Dorian] Android vitals and reviews.
- [ ] [Dorian] Anthropic spend vs limit.
- [ ] [Dorian] Optional: delete your own `comp` row in `subscriptions`. Keep the reviewer account's.
- [ ] [Dorian] Remove stray copies of `upload.jks`.

## Later
**Oura (optional):** built but hidden (`ouraEnabled: false`). See ANDROID.md → Oura; get Oura's approval first, then update the privacy policy and Data safety.

**iOS (App Store):** Apple Developer Program ($99/yr), Capacitor iOS project, Sign in with Apple, App Store Connect agreements/banking/tax, subscriptions `pro_monthly` and `pro_annual` with a 7-day intro trial, RevenueCat App Store app on the same `pro` entitlement, screenshots, App Privacy labels, reviewer account, TestFlight, App Review.
