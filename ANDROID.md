# Gramwell for Android

The Android app is the same React app wrapped with Capacitor (`android/`). Google Play billing goes through RevenueCat. The server is what actually enforces Pro.

## How the subscription works

Gramwell has a hard paywall: new users go through onboarding, create an account, and then need a trial or subscription to use the app (`src/App.tsx`, `src/components/HardPaywall.tsx`). Yearly is $49.99 with a 7-day free trial, monthly is $7.99.

- **Server gate:** every AI feature, the coach included, goes through `supabase/functions/import-recipe`, which checks `subscriptions` before every Claude call and returns `402 pro_required` otherwise. It also enforces daily limits (`_shared/pro.ts` → `DAILY_LIMITS`), counted in `ai_usage`.
- **Where Pro comes from:** the `revenuecat-webhook` function writes `subscriptions` when someone buys, renews or lapses. If a purchase is only seconds old, the AI function asks RevenueCat directly.
- **Giving someone Pro for free:** add a row in Supabase → Table editor → `subscriptions` with `source = comp` and an empty `expires_at`.
- **AI consent:** the first time someone uses an AI feature on a device, a screen names Anthropic and lists what is sent. It can be turned off in Settings.
- **Account deletion:** Settings → Delete account (`account` function). `delete-account.html` is the web page Google Play asks for.

## Renaming the app

Edit `brand.config.json` (`name`, `proName`, `tagline`), then `npm run android:sync`. That updates the app, the web manifest, the Android app label and the policy pages.

`appId` (`app.gramwell`) is the Play Store package name and **can never change after the first upload**.

## Steps that need your accounts

1. **Google Play Console** ($25 once): https://play.google.com/console/signup. Enrol as an individual or as your company. A new personal account has to run a closed test with at least 12 testers for 14 days before going public, so start that early.
2. **Create the app** in Play Console with the package name from `appId`. Fill in Data safety (account email, health and fitness info, photos sent for processing), set the privacy policy URL to `https://<your site>/privacy.html` and the account deletion URL to `https://<your site>/delete-account.html`.
3. **Upload key.** On your Mac:
   ```
   keytool -genkey -v -keystore upload.jks -keyalg RSA -keysize 2048 -validity 10000 -alias upload
   base64 -i upload.jks | pbcopy
   ```
   Store `upload.jks` and its passwords somewhere safe. In GitHub → gramwell → Settings → Secrets and variables → Actions, add the secrets `ANDROID_KEYSTORE_BASE64` (paste), `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS` (`upload`) and `ANDROID_KEY_PASSWORD`. The **Android build** workflow then produces `play-store-bundle` (`.aab`) to upload. Turn on Play App Signing when asked.
4. **Subscriptions in Play Console** (Monetize → Subscriptions): create `pro_monthly` at $7.99 and `pro_annual` at $49.99, the annual one with a 7-day free trial offer. Products only show up after the first bundle is uploaded to a testing track.
5. **RevenueCat** (free until $2.5k a month): https://app.revenuecat.com
   - Create a project and add a Google Play app with the same package name. Follow their guide to connect a Google Cloud service account.
   - Create an entitlement called exactly `pro`, attach both products, and put them in the default offering as Monthly and Annual packages.
   - Copy the **public Android API key** (`goog_…`) into GitHub as the repository variable `REVENUECAT_ANDROID_KEY`.
   - Copy a **secret API key** (v1) into GitHub secrets as `REVENUECAT_SECRET_KEY`.
   - For card plans on the website, make a second secret key, version **V2**, with only Customer information → Subscriptions set to read and write, and save it as `REVENUECAT_V2_KEY`. It lets **Manage** open someone's billing page without an emailed login link.
   - Integrations → Webhooks: URL `https://<Gramwell's Supabase project ref>.supabase.co/functions/v1/revenuecat-webhook`. Make up a long random string for the Authorization header, and save the same string as the GitHub secret `REVENUECAT_WEBHOOK_AUTH`.
   - Re-run the **Deploy Supabase** workflow so the functions get the keys.
6. **Support email:** put one in `brand.config.json` → `supportEmail`. It's shown on the privacy and account deletion pages, which Google Play requires.
7. **License testers:** in Play Console → Setup → License testing, add your Google account so test purchases are free.

## Trying it on your phone now

Every push builds a test APK. In GitHub → Actions → **Android build** → the latest run → Artifacts → `app-debug-apk`. Unzip it on your phone and install it (Android asks you to allow installing from your browser or Files app). Purchases only work in a build installed from Play, so the debug APK shows the paywall but can't buy. To try the Pro features, give your own account Pro as described above.

## Building locally (optional)

Install Android Studio and Node 24, then `npm ci && npm run android:sync && npm run android:open`.

## Google sign-in

"Continue with Google" shows on the sign-up and sign-in screens once `googleWebClientId` is set in `brand.config.json`.

- **Android** uses Google's own account picker (Credential Manager, via `@capgo/capacitor-social-login`) and hands the ID token to Supabase (`src/lib/googleAuth.ts`). No browser opens.
- **Web** uses Supabase's Google redirect. When they come back, the plan they built is saved (`finishOnboarding` in `src/App.tsx`).

Google Cloud needs one **Web** OAuth client (its ID goes in `brand.config.json` and, with its secret, in Supabase) and one **Android** OAuth client per signing key, all with package name `app.gramwell`:

| Key | SHA-1 | Where it comes from |
|---|---|---|
| Debug (test APKs from GitHub or your machine) | `E9:04:52:F2:B0:D3:32:9F:C4:6F:B2:B3:D7:A3:30:63:4D:26:2D:15` | `android/app/gramwell-debug.keystore`, committed so the SHA-1 never changes |
| Upload key | printed in the **Android build** run summary | your `upload.jks` |
| Play App Signing | Play Console → Test and release → App integrity → App signing | Google re-signs Play Store installs with this one |

If sign-in fails with `[28444] Developer console is not set up correctly`, the SHA-1 or package name of the installed build isn't registered yet.

## Oura (hidden for now)

The Oura connection is built (`supabase/functions/oura`, Trends → Calories burned) but hidden with `"ouraEnabled": false` in `brand.config.json`. To turn it on:

1. Register an app at Oura's developer portal (cloud.ouraring.com → API applications). Redirect URI: `https://<project ref>.supabase.co/functions/v1/oura/callback`. Scope: `daily`.
2. Add the GitHub secrets `OURA_CLIENT_ID` and `OURA_CLIENT_SECRET`, then run **Deploy Supabase**.
3. Set `"ouraEnabled": true`.

New Oura apps only work for a handful of test users until Oura approves them, so apply for approval before showing it to everyone.
