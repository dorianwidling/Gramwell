// Receives the app's funnel events (app opened, onboarding step seen, sign-up, paywall, purchase taps) in small batches.
// No IP address, browser fingerprint or body stats are stored: just a random install id, the event, the kind of
// device (iPhone, Android, desktop) and a few details.
// Signed-in requests are tied to the account, which is how a visit links up with the trial and payment later.
import { admin, userFromRequest } from '../_shared/pro.ts'
import { deviceOf, isBotRequest, isTestRequest } from '../_shared/testDevice.ts'

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

// Only these events are kept. Anything else is dropped.
const NAMES = new Set([
  'first_open', // first time this install opened Gramwell
  'app_open', // every launch or return to the app
  'onboarding_step', // { step, index }
  'sign_up', // { method: 'google' | 'email' }
  'sign_in', // { method }
  'paywall_view', // { source: 'gate' | 'sheet', feature? }
  'plan_select', // { plan: 'annual' | 'monthly' }
  'purchase_start', // { plan }
  'purchase_success', // { plan }
  'purchase_cancel', // { plan }
  'purchase_error', // { plan, message }
  'paywall_no_plans', // Google Play returned no plans to the paywall
  'paywall_plans_error', // { detail }: why plans failed to load
  'restore', // { ok }
  'play_redirect', // web paywall: tapped "start your trial in the Android app"
  'manage_subscription', // opened Google Play's subscription page
  'cancel_survey_view', // { source }
  'cancel_survey_submit', // { reason, kept }
  'save_offer_accept', // switched to yearly instead of cancelling
  'source_answer', // { source }: the onboarding "Who sent you?" answer (never the typed name)
])
const clip = (v: unknown, n: number) => (typeof v === 'string' && v ? v.slice(0, n) : null)
const ID = /^[A-Za-z0-9_-]{8,64}$/
const SLUG = /^[a-z0-9][a-z0-9-]{0,39}$/

interface Body {
  anon?: string
  session?: string
  platform?: string
  attribution?: { link?: string; utm_source?: string; utm_medium?: string; utm_campaign?: string }
  events?: { name?: string; at?: number; props?: Record<string, unknown> }[]
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS })
  if (req.method !== 'POST') return new Response('Use POST', { status: 405, headers: CORS })
  // Google Play's test robots, link-preview bots and automated browsers: answer as usual, keep nothing.
  if (isTestRequest(req) || isBotRequest(req)) return new Response(null, { status: 204, headers: CORS })
  // sendBeacon posts text/plain, so read the body as text either way.
  const body = (await req.text().then((t) => JSON.parse(t)).catch(() => null)) as Body | null
  if (!body || typeof body.anon !== 'string' || !ID.test(body.anon) || !Array.isArray(body.events)) return new Response('bad request', { status: 400, headers: CORS })

  const user = req.headers.get('Authorization') ? await userFromRequest(req).catch(() => null) : null
  const a = body.attribution ?? {}
  const link = typeof a.link === 'string' && SLUG.test(a.link) ? a.link : null
  const now = Date.now()
  const { device, in_app } = deviceOf(req)
  const rows = body.events.slice(0, 50).flatMap((e) => {
    if (!e || typeof e.name !== 'string' || !NAMES.has(e.name)) return []
    const props: Record<string, string | number | boolean> = {}
    for (const [k, v] of Object.entries(e.props ?? {}).slice(0, 8)) {
      if (typeof v === 'string') props[k.slice(0, 30)] = v.slice(0, 120)
      else if (typeof v === 'number' || typeof v === 'boolean') props[k.slice(0, 30)] = v
    }
    // Trust the device's clock for queued events, within reason (up to a week old, never in the future).
    const at = typeof e.at === 'number' && e.at > now - 7 * 864e5 && e.at <= now + 60e3 ? e.at : now
    return [{
      at: new Date(Math.min(at, now)).toISOString(),
      anon_id: body.anon,
      session_id: typeof body.session === 'string' && ID.test(body.session) ? body.session : null,
      user_id: user?.id ?? null,
      name: e.name,
      props,
      link,
      utm_source: clip(a.utm_source, 60),
      utm_medium: clip(a.utm_medium, 60),
      utm_campaign: clip(a.utm_campaign, 80),
      platform: clip(body.platform, 20),
      device,
      in_app,
    }]
  })
  if (rows.length) {
    const { error } = await admin.from('analytics_events').insert(rows)
    if (error) {
      console.error('track insert failed', error)
      return new Response('error', { status: 500, headers: CORS })
    }
  }
  return new Response(null, { status: 204, headers: CORS })
})
