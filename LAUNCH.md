# Gramwell launch checklist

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
- [ ] 🤖 `supportEmail` in `brand.config.json`.
- [ ] Store listing: icon, feature graphic, at least 2 phone screenshots, short and full description.
- [ ] App content: privacy policy `https://gramwell.app/privacy.html`, account deletion `https://gramwell.app/delete-account.html`, Data safety (email, health and fitness info, photos sent for processing), content rating, target audience 18+ (or 13+), no ads.
- [ ] Health apps declaration: say it's a nutrition tracker and not a medical device.
- [ ] Closed test with at least 12 testers for 14 days (new personal accounts only), then apply for production.

## 4. Payments
- [ ] Google sign-in: Google Cloud OAuth consent screen, Web + Android OAuth clients, Supabase Google provider, `googleWebClientId` in `brand.config.json` (see ANDROID.md → Google sign-in). Add the Play App Signing SHA-1 once the app is in Play Console.
- [ ] Play Console → Monetize → Subscriptions: `pro_monthly` at $7.99 and `pro_annual` at $49.99 (with the 7-day trial). If you change them, also update `displayPrices` in `brand.config.json`.
- [ ] Payments profile and bank account set up in Play Console, and the tax forms done.
- [ ] RevenueCat: Google Play app connected with a service account, entitlement `pro`, both products in the default offering.
- [ ] 🤖 `REVENUECAT_ANDROID_KEY` variable, `REVENUECAT_SECRET_KEY` and `REVENUECAT_WEBHOOK_AUTH` secrets, then run Deploy Supabase again.
- [ ] RevenueCat → Webhooks: URL `https://<project ref>.supabase.co/functions/v1/revenuecat-webhook` with the same Authorization value. Use **Send test event**: it should show 200.
- [ ] Add yourself as a license tester, install from the Internal testing track, buy monthly, check Pro unlocks, then cancel and check it lapses at the end of the period.
- [ ] Restore purchases works after reinstalling.

## 5. Launch day
- [ ] Run Preflight check one last time: no ❌.
- [ ] Promote the tested build to Production.
- [ ] Link in bio and Instagram story ready to go.
