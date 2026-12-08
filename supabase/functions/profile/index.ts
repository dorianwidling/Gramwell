// Called once when someone creates their account at the end of onboarding (and again if it didn't get through).
// Saves their quiz answers and their email-marketing choice next to their account, then sends them to GoHighLevel.
import { admin, userFromRequest } from '../_shared/pro.ts'
import { syncContact } from '../_shared/contacts.ts'
import { isTestEmail, isTestRequest } from '../_shared/testDevice.ts'

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } })

// Only these quiz answers are kept; anything else in the request is dropped.
const KEYS = ['goal', 'diet', 'avoid', 'struggles', 'wins', 'activity', 'sex', 'age', 'heightCm', 'weightKg', 'units'] as const
// The quiz's "Who sent you?" choices. Saved in their own columns, next to the short link they came through.
const HEARD_FROM = new Set(['instagram', 'creator', 'friend', 'play-search', 'tiktok-youtube', 'other'])

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS })
  if (req.method !== 'POST') return json({ error: 'Use POST' }, 405)
  // The Deploy Supabase workflow calls this after deploying, to send anyone who isn't in GoHighLevel yet
  // (sign-ups from before the keys were added, or ones that failed). Authorised by the GHL token itself.
  const token = Deno.env.get('GHL_API_TOKEN')
  if (token && req.headers.get('x-backfill') === token) return json(await backfill())
  const user = await userFromRequest(req)
  if (!user) return json({ error: 'Please sign in again.' }, 401)
  // Google Play's test robots sign up too. Nothing about them is saved or sent to GoHighLevel.
  if (isTestRequest(req) || isTestEmail(user.email)) return json({ ok: true })

  const body = (await req.json().catch(() => ({}))) as {
    answers?: Record<string, unknown>
    marketingConsent?: boolean
    consentText?: string
    platform?: string
    // where they first came from (the short link they tapped, utm tags), for the analytics dashboard
    attribution?: { anon?: string; link?: string; utm_source?: string; utm_medium?: string; utm_campaign?: string; firstSeen?: number }
  }
  const answers = Object.fromEntries(KEYS.filter((k) => body.answers?.[k] !== undefined).map((k) => [k, body.answers![k]]))

  const { data: authUser } = await admin.auth.admin.getUserById(user.id)
  const meta = (authUser?.user?.user_metadata ?? {}) as Record<string, string | undefined>
  const firstName = (meta.given_name ?? meta.full_name ?? meta.name ?? '').split(' ')[0]?.slice(0, 60) || null

  const { data: existing } = await admin.from('contact_profiles').select('marketing_consent, anon_id, heard_from').eq('user_id', user.id).maybeSingle()
  const now = new Date().toISOString()
  const row: Record<string, unknown> = {
    user_id: user.id,
    email: user.email ?? null,
    first_name: firstName,
    platform: typeof body.platform === 'string' ? body.platform.slice(0, 20) : null,
    updated_at: now,
  }
  if (Object.keys(answers).length) row.answers = answers
  // First touch only: a later sign-in from another device doesn't change where they came from.
  const at = body.attribution
  if (at && !existing?.anon_id && typeof at.anon === 'string' && /^[A-Za-z0-9_-]{8,64}$/.test(at.anon)) {
    const str = (v: unknown, n: number) => (typeof v === 'string' && v ? v.slice(0, n) : null)
    row.anon_id = at.anon
    row.first_link = typeof at.link === 'string' && /^[a-z0-9][a-z0-9-]{0,39}$/.test(at.link) ? at.link : null
    row.utm_source = str(at.utm_source, 60)
    row.utm_medium = str(at.utm_medium, 60)
    row.utm_campaign = str(at.utm_campaign, 80)
    row.first_seen_at = typeof at.firstSeen === 'number' && at.firstSeen < Date.now() + 60e3 ? new Date(at.firstSeen).toISOString() : null
  }
  // "Who sent you?" from the quiz (only asked when they didn't come through a short link). First answer wins.
  const heard = body.answers?.heardFrom
  if (!existing?.heard_from && typeof heard === 'string' && HEARD_FROM.has(heard)) {
    row.heard_from = heard
    const detail = body.answers?.heardFromName
    row.heard_from_detail = (heard === 'creator' || heard === 'other') && typeof detail === 'string' ? detail.replace(/\s+/g, ' ').trim().slice(0, 60) || null : null
  }
  // Consent is only ever given here, never taken away: leaving the box unticked on a later sign-in
  // isn't a withdrawal. People withdraw with the unsubscribe link in every email.
  if (body.marketingConsent === true && !existing?.marketing_consent) {
    row.marketing_consent = true
    row.marketing_consent_at = now
    row.marketing_consent_text = (body.consentText ?? '').slice(0, 500) || null
  }
  const { error } = await admin.from('contact_profiles').upsert(row)
  if (error) return json({ error: error.message }, 500)

  try {
    await syncContact(user.id)
  } catch (e) {
    // Saved either way; the error is kept on the row (ghl_error) and it's retried on the next change.
    console.error('GoHighLevel sync failed', e)
  }
  return json({ ok: true })
})

async function backfill() {
  const { data, error } = await admin
    .from('contact_profiles')
    .select('user_id')
    .or('ghl_synced_at.is.null,ghl_error.not.is.null')
    .not('email', 'is', null)
    .limit(500)
  if (error) return { error: error.message }
  let sent = 0
  const failed: string[] = []
  for (const { user_id } of data ?? []) {
    try {
      await syncContact(user_id)
      sent++
    } catch (e) {
      failed.push(String((e as Error).message).slice(0, 200))
    }
  }
  return { sent, failed: failed.length, firstError: failed[0] }
}
