#!/usr/bin/env bash
# Checks that Gramwell's accounts and settings are wired up. Run by the "Preflight check" workflow.
# Reads names and values from the environment; never prints a secret.
set -uo pipefail

RESULTS=""
FAILS=0
WARNS=0
pass() { RESULTS+="| ✅ | $1 | ${2:-} |"$'\n'; }
fail() { RESULTS+="| ❌ | $1 | ${2:-} |"$'\n'; FAILS=$((FAILS + 1)); }
warn() { RESULTS+="| ⚠️ | $1 | ${2:-} |"$'\n'; WARNS=$((WARNS + 1)); }
section() { RESULTS+="| | **$1** | |"$'\n'; }
has() { [ -n "${!1:-}" ]; }
code() { curl -s -o /tmp/body -w '%{http_code}' -m 30 "$@"; }

URL="${SUPABASE_URL:-}"; URL="${URL%/}"
REF="${SUPABASE_PROJECT_REF:-}"
APP="${APP_URL:-}"; APP="${APP%/}"
MGMT="https://api.supabase.com/v1/projects/$REF"
AUTHZ=(-H "Authorization: Bearer ${SUPABASE_ACCESS_TOKEN:-}")

# ---------- 1. GitHub variables and secrets ----------
section "GitHub settings"
for v in SUPABASE_URL SUPABASE_ANON_KEY SUPABASE_PROJECT_REF APP_URL; do
  has "$v" && pass "Variable $v is set" || fail "Variable $v is missing" "Settings → Secrets and variables → Actions → Variables"
done
for s in SUPABASE_ACCESS_TOKEN SUPABASE_DB_PASSWORD ANTHROPIC_API_KEY; do
  has "$s" && pass "Secret $s is set" || fail "Secret $s is missing" "Settings → Secrets and variables → Actions → Secrets"
done
if has SUPABASE_URL && has SUPABASE_PROJECT_REF; then
  [ "$URL" = "https://$REF.supabase.co" ] && pass "SUPABASE_URL matches SUPABASE_PROJECT_REF" || fail "SUPABASE_URL and SUPABASE_PROJECT_REF don't match" "URL should be https://$REF.supabase.co"
  [ "$REF" != "kxmrltdxafvtndeglxkt" ] && pass "Uses Gramwell's own Supabase project, not Tare's" || fail "This is Tare's Supabase project" "Create a new project for Gramwell"
fi
case "${SUPABASE_ANON_KEY:-}" in
  sb_publishable_*|eyJ*) pass "SUPABASE_ANON_KEY is a public (publishable) key" ;;
  sb_secret_*) fail "SUPABASE_ANON_KEY is the SECRET key" "Use the Publishable key instead, and rotate the secret key in Supabase" ;;
  "") ;;
  *) warn "SUPABASE_ANON_KEY doesn't look like a Supabase key" "Copy the Publishable key from Project Settings → API Keys" ;;
esac
case "$APP" in https://*) pass "APP_URL is $APP" ;; "") ;; *) warn "APP_URL should start with https://" ;; esac

# ---------- 2. Anthropic ----------
section "Anthropic"
if has ANTHROPIC_API_KEY; then
  c=$(code https://api.anthropic.com/v1/models -H "x-api-key: $ANTHROPIC_API_KEY" -H "anthropic-version: 2023-06-01")
  [ "$c" = 200 ] && pass "ANTHROPIC_API_KEY works" || fail "ANTHROPIC_API_KEY was rejected (HTTP $c)" "Create a new key at console.anthropic.com and check billing"
fi

# ---------- 3. Supabase project ----------
section "Supabase"
SERVICE=""
if has SUPABASE_ACCESS_TOKEN && has SUPABASE_PROJECT_REF; then
  c=$(code "$MGMT" "${AUTHZ[@]}")
  if [ "$c" = 200 ]; then
    pass "Access token can reach the project" "$(jq -r '.name + " (" + .region + ")"' /tmp/body)"
    c=$(code "$MGMT/secrets" "${AUTHZ[@]}")
    jq -e 'map(.name) | index("ANTHROPIC_API_KEY")' /tmp/body >/dev/null 2>&1 && pass "Function secret ANTHROPIC_API_KEY is deployed" || fail "Function secret ANTHROPIC_API_KEY isn't in Supabase" "Run the Deploy Supabase workflow"
    if jq -e 'map(.name) | (index("AWS_SES_ACCESS_KEY_ID") and index("SES_FROM_EMAIL"))' /tmp/body >/dev/null 2>&1; then pass "Amazon SES keys are deployed (bug report emails)"
    else warn "Bug reports won't be emailed (no Amazon SES keys)" "They still show in the dashboard's Feedback tab. See LAUNCH.md section 8"; fi
    c=$(code "$MGMT/functions" "${AUTHZ[@]}")
    for f in import-recipe account profile revenuecat-webhook oura feedback; do
      jq -e --arg f "$f" 'map(.slug) | index($f)' /tmp/body >/dev/null 2>&1 && pass "Function $f is deployed" || fail "Function $f isn't deployed" "Run the Deploy Supabase workflow"
    done
    c=$(code "$MGMT/config/auth" "${AUTHZ[@]}")
    if [ "$c" = 200 ]; then
      site=$(jq -r '.site_url // ""' /tmp/body)
      [ "${site%/}" = "$APP" ] && pass "Auth Site URL is $site" || fail "Auth Site URL is '$site'" "Supabase → Authentication → URL Configuration → Site URL = $APP"
      gid=$(jq -r '.googleWebClientId // ""' brand.config.json)
      if [ -n "$gid" ]; then
        [ "$(jq -r '.external_google_enabled // false' /tmp/body)" = true ] && pass "Google sign-in is turned on" || fail "Google sign-in is off in Supabase" "Authentication → Sign In / Providers → Google"
        ids=$(jq -r '.external_google_client_id // ""' /tmp/body | tr -d ' ')
        # Supabase uses the FIRST client ID for the web sign-in redirect, so the Web client must come first.
        if [ "${ids%%,*}" = "$gid" ]; then pass "Supabase's Google Client IDs start with the Web client ID" "$ids"
        elif printf '%s' "$ids" | tr ',' '\n' | grep -qx "$gid"; then fail "Supabase's Google Client IDs don't start with the Web client ID" "Put $gid first in Authentication → Sign In / Providers → Google → Client IDs (now: $ids)"
        else fail "Supabase's Google Client IDs don't include $gid" "Paste the Web client ID into Authentication → Sign In / Providers → Google (now: $ids)"; fi
        [ "$(jq -r '.external_google_secret // "" | length' /tmp/body)" -gt 0 ] && pass "Google client secret is saved in Supabase" || fail "No Google client secret in Supabase" "Paste the Web client's secret into the Google provider"
        echo "Google: skip_nonce_check=$(jq -r '.external_google_skip_nonce_check' /tmp/body) site=$(jq -r '.site_url' /tmp/body) allow=$(jq -r '.uri_allow_list' /tmp/body)"
        jq -r '.uri_allow_list // ""' /tmp/body | grep -q "${APP#https://}" && pass "Redirect URLs allow $APP" || warn "Redirect URLs don't list $APP/**" "Authentication → URL Configuration → Redirect URLs"
      fi
      [ -n "$(jq -r '.smtp_host // ""' /tmp/body)" ] && pass "Custom email sender (SMTP) is set" || warn "No custom email sender yet" "Supabase's built-in email is heavily rate limited; set up SMTP (e.g. Resend) before launch"
    fi
    c=$(code "$MGMT/api-keys?reveal=true" "${AUTHZ[@]}")
    SERVICE=$(jq -r '[.[] | select(.name == "service_role" or .type == "secret") | .api_key][0] // ""' /tmp/body 2>/dev/null)
    [ -n "$SERVICE" ] && echo "::add-mask::$SERVICE"
  else
    fail "Access token can't reach project $REF (HTTP $c)" "Make a new token at supabase.com/dashboard/account/tokens"
  fi
fi

if has SUPABASE_URL && has SUPABASE_ANON_KEY; then
  ANON=(-H "apikey: $SUPABASE_ANON_KEY")
  if [ -n "$SERVICE" ]; then
    for t in records shared_records subscriptions ai_usage; do
      c=$(code "$URL/rest/v1/$t?select=*&limit=1" -H "apikey: $SERVICE" -H "Authorization: Bearer $SERVICE")
      if [ "$c" = 200 ]; then pass "Table $t exists"
      elif grep -q 'permission denied' /tmp/body; then fail "Table $t exists but the API can't use it" "Run the Deploy Supabase workflow (applies the grants migration)"
      else fail "Table $t is missing (HTTP $c)" "Run the Deploy Supabase workflow"; fi
    done
  fi
  c=$(code -X POST "$URL/functions/v1/import-recipe" "${ANON[@]}" -H "Authorization: Bearer $SUPABASE_ANON_KEY" -H 'Content-Type: application/json' -d '{}')
  if [ "$c" = 401 ]; then pass "AI function is live and asks for sign-in"
  elif grep -q 'Anthropic API key' /tmp/body; then fail "AI function has no Anthropic key" "Run the Deploy Supabase workflow"
  else fail "AI function answered HTTP $c" "$(head -c 120 /tmp/body)"; fi
fi

# ---------- 4. End-to-end: sign-up, sync, Pro gate, coach ----------
section "End-to-end test (temporary test account, deleted afterwards)"
if [ -n "$SERVICE" ] && has SUPABASE_ANON_KEY; then
  SVC=(-H "apikey: $SERVICE" -H "Authorization: Bearer $SERVICE" -H 'Content-Type: application/json')
  EMAIL="preflight-${GITHUB_RUN_ID:-local}-$RANDOM@example.com"
  PASS="Pf-$(openssl rand -hex 16)"
  c=$(code -X POST "$URL/auth/v1/admin/users" "${SVC[@]}" -d "{\"email\":\"$EMAIL\",\"password\":\"$PASS\",\"email_confirm\":true}")
  UID_=$(jq -r '.id // ""' /tmp/body)
  if [ -n "$UID_" ]; then
    trap 'curl -s -o /dev/null -X DELETE "$URL/auth/v1/admin/users/$UID_" "${SVC[@]}"' EXIT
    c=$(code -X POST "$URL/auth/v1/token?grant_type=password" -H "apikey: $SUPABASE_ANON_KEY" -H 'Content-Type: application/json' -d "{\"email\":\"$EMAIL\",\"password\":\"$PASS\"}")
    TOKEN=$(jq -r '.access_token // ""' /tmp/body)
    if [ -n "$TOKEN" ]; then
      echo "::add-mask::$TOKEN"
      pass "Sign-in with email and password works"
      USER=(-H "apikey: $SUPABASE_ANON_KEY" -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json')
      c=$(code -X POST "$URL/rest/v1/records" "${USER[@]}" -d '{"kind":"preflight","id":"1","data":{"ok":true},"updated_at":1}')
      c2=$(code "$URL/rest/v1/records?kind=eq.preflight&select=id" "${USER[@]}")
      [ "$c" = 201 ] && [ "$(jq length /tmp/body)" = 1 ] && pass "Sync: saving and reading back a record works" || fail "Sync didn't work (HTTP $c / $c2)" "$(head -c 160 /tmp/body | tr '\n|' '  ')"
      COACH='{"mode":"coach","history":[{"role":"user","content":"In one short sentence, name one high-protein vegan food."}],"context":{"targets":{"protein":140}}}'
      c=$(code -X POST "$URL/functions/v1/import-recipe" "${USER[@]}" -d "$COACH")
      [ "$c" = 402 ] && pass "Free accounts are blocked from the coach (Pro paywall works)" || fail "Free account got HTTP $c from the coach" "Expected 402 pro_required"
      code -X POST "$URL/rest/v1/subscriptions" "${SVC[@]}" -d "{\"user_id\":\"$UID_\",\"source\":\"comp\"}" >/dev/null
      c=$(code -X POST "$URL/functions/v1/import-recipe" "${USER[@]}" -d "$COACH")
      reply=$(jq -r '.reply // ""' /tmp/body 2>/dev/null | tr '\n|' '  ' | head -c 200)
      [ "$c" = 200 ] && [ -n "$reply" ] && pass "Coach answers Pro accounts" "“$reply”" || fail "Coach failed for a Pro account (HTTP $c)" "$(head -c 160 /tmp/body | tr '\n|' '  ')"
    else
      fail "Sign-in failed" "Supabase → Authentication → Sign In / Providers: Email must be enabled"
    fi
  else
    fail "Couldn't create a test account (HTTP $c)" "$(head -c 160 /tmp/body | tr '\n|' '  ')"
  fi
else
  warn "Skipped: needs a working SUPABASE_ACCESS_TOKEN"
fi

# ---------- 5. Website ----------
section "Website"
if [ -n "$APP" ]; then
  c=$(code -L "$APP/")
  if [ "$c" = 200 ] && grep -q '<title>Gramwell' /tmp/body; then
    pass "$APP serves Gramwell"
    if has SUPABASE_PROJECT_REF; then
      # The app is at /app; the homepage is the marketing site and never talks to Supabase.
      # Read the app's entry scripts and the chunks they load; the Supabase URL is baked into one of them at build time.
      # Follow redirects (-L): gramwell.app may redirect to its canonical host.
      entry=$(curl -sL -m 30 "$APP/app" | grep -o 'assets/[^"]*\.js' | sort -u)
      js=""
      for j in $entry; do js+=$(curl -sL -m 30 "$APP/$j"); done
      for j in $(printf '%s' "$js" | grep -o 'assets/[A-Za-z0-9_.-]*\.js' | sort -u); do js+=$(curl -sL -m 30 "$APP/$j"); done
      if [[ "$js" == *"$REF"* ]]; then pass "Website is connected to Gramwell's Supabase"
      else
        other=$(printf '%s' "$js" | grep -o 'https://[a-z0-9]*\.supabase\.co' | sort -u | paste -sd ' ' -)
        fail "Website isn't connected to Gramwell's Supabase" "Supabase address in the site: ${other:-none}. Vercel → Settings → Environment Variables: VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY for Production (not the Secret type), then redeploy"
      fi
    fi
  else
    hops=$(curl -sIL -m 30 "$APP/" 2>&1 | grep -i '^location:' | tr -d '\r' | sed 's/^[Ll]ocation: //' | paste -sd ' ' -)
    err=$(curl -sSL -o /dev/null -m 30 "$APP/" 2>&1 | head -c 160)
    fail "$APP doesn't serve Gramwell yet (HTTP $c)" "Redirects: ${hops:-none}. ${err:+Error: $err. }Vercel → Settings → Domains, and check the DNS records at your registrar"
  fi
  for p in privacy.html terms.html delete-account.html; do
    c=$(code -L "$APP/$p")
    [ "$c" = 200 ] && ! grep -q '%APP_NAME%' /tmp/body && pass "/$p is live" || fail "/$p isn't live (HTTP $c)" "Google Play needs this page"
  done
fi

# ---------- 6. Store and payments (needed for launch, not for testing) ----------
section "Google Play and payments (needed before launch)"
has REVENUECAT_ANDROID_KEY && pass "Variable REVENUECAT_ANDROID_KEY is set" || warn "Variable REVENUECAT_ANDROID_KEY is missing" "RevenueCat → API keys → public Android key (goog_…)"
for s in REVENUECAT_SECRET_KEY REVENUECAT_V2_KEY REVENUECAT_WEBHOOK_AUTH ANDROID_KEYSTORE_BASE64 ANDROID_KEYSTORE_PASSWORD ANDROID_KEY_ALIAS ANDROID_KEY_PASSWORD; do
  has "$s" && pass "Secret $s is set" || warn "Secret $s is missing" "See ANDROID.md"
done
if has SUPABASE_URL; then
  c=$(code -X POST "$URL/functions/v1/revenuecat-webhook" -H 'Content-Type: application/json' -d '{}')
  [ "$c" = 401 ] && pass "RevenueCat webhook is live and rejects unsigned calls" || warn "RevenueCat webhook answered HTTP $c" "Expected 401; run Deploy Supabase after adding REVENUECAT_WEBHOOK_AUTH"
fi
grep -q '"supportEmail": ""' brand.config.json && warn "No support email in brand.config.json" "Google Play requires one on the privacy and deletion pages" || pass "Support email is set"

# ---------- Report ----------
{
  echo "## Gramwell preflight: $([ $FAILS = 0 ] && echo "set up correctly ✅" || echo "$FAILS to fix ❌")$([ $WARNS = 0 ] || echo ", $WARNS to do before launch ⚠️")"
  echo
  echo "| | Check | Detail / how to fix |"
  echo "|---|---|---|"
  printf '%s' "$RESULTS"
} > /tmp/report
cat /tmp/report
[ -n "${GITHUB_STEP_SUMMARY:-}" ] && cat /tmp/report >> "$GITHUB_STEP_SUMMARY"
[ $FAILS = 0 ]
