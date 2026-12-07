// Oura Ring connection: OAuth sign-in, token refresh and daily calories burned.
// Routes: POST /oura/start, GET /oura/callback, POST /oura/sync, POST /oura/disconnect
// Deployed with --no-verify-jwt because Oura redirects the browser to /callback; the other
// routes check the user's token themselves.
import { createClient } from 'npm:@supabase/supabase-js@2'

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
}
const CLIENT_ID = Deno.env.get('OURA_CLIENT_ID') ?? ''
const CLIENT_SECRET = Deno.env.get('OURA_CLIENT_SECRET') ?? ''
const APP_URL = (Deno.env.get('APP_URL') ?? 'https://gramwell.app').replace(/\/$/, '')
const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!
const REDIRECT_URI = `${SUPABASE_URL}/functions/v1/oura/callback`
const admin = createClient(SUPABASE_URL, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } })

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } })
}

async function userFrom(req: Request): Promise<string | null> {
  const token = req.headers.get('Authorization')?.replace(/^Bearer\s+/i, '')
  if (!token) return null
  const { data } = await admin.auth.getUser(token)
  return data.user?.id ?? null
}

async function tokenRequest(params: Record<string, string>) {
  const res = await fetch('https://api.ouraring.com/oauth/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ ...params, client_id: CLIENT_ID, client_secret: CLIENT_SECRET }),
  })
  if (!res.ok) throw new Error(`Oura sign-in failed (${res.status})`)
  return (await res.json()) as { access_token: string; refresh_token?: string; expires_in?: number }
}

async function saveTokens(userId: string, t: { access_token: string; refresh_token?: string; expires_in?: number }) {
  await admin.from('wearable_connections').upsert({
    user_id: userId,
    provider: 'oura',
    access_token: t.access_token,
    refresh_token: t.refresh_token ?? null,
    expires_at: t.expires_in ? new Date(Date.now() + (t.expires_in - 60) * 1000).toISOString() : null,
  })
}

async function accessToken(userId: string): Promise<string | null> {
  const { data } = await admin.from('wearable_connections').select('*').eq('user_id', userId).eq('provider', 'oura').maybeSingle()
  if (!data) return null
  if (data.expires_at && new Date(data.expires_at).getTime() < Date.now() && data.refresh_token) {
    const t = await tokenRequest({ grant_type: 'refresh_token', refresh_token: data.refresh_token })
    await saveTokens(userId, { ...t, refresh_token: t.refresh_token ?? data.refresh_token })
    return t.access_token
  }
  return data.access_token
}

function isoDay(d: Date) {
  return d.toISOString().slice(0, 10)
}

/** Pull total calories burned per day and store them as the user's synced "energy" records. */
async function syncDays(userId: string, days: number) {
  const token = await accessToken(userId)
  if (!token) throw new Error('Oura is not connected.')
  const end = new Date(Date.now() + 86400000)
  const start = new Date(Date.now() - days * 86400000)
  const rows: { day: string; total_calories: number; active_calories: number }[] = []
  let next: string | null = null
  do {
    const url = new URL('https://api.ouraring.com/v2/usercollection/daily_activity')
    url.searchParams.set('start_date', isoDay(start))
    url.searchParams.set('end_date', isoDay(end))
    if (next) url.searchParams.set('next_token', next)
    const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` } })
    if (res.status === 401) throw new Error('Oura access expired. Please reconnect.')
    if (!res.ok) throw new Error(`Oura returned ${res.status}`)
    const body = await res.json()
    rows.push(...(body.data ?? []))
    next = body.next_token ?? null
  } while (next)

  const now = Date.now()
  const records = rows
    .filter((r) => r.total_calories > 0)
    .map((r) => ({
      user_id: userId,
      kind: 'energy',
      id: `oura-${r.day}`,
      data: { id: `oura-${r.day}`, date: r.day, kcal: Math.round(r.total_calories), active: Math.round(r.active_calories ?? 0), source: 'oura', updatedAt: now },
      updated_at: now,
      deleted: false,
    }))
  if (records.length) {
    const { error } = await admin.from('records').upsert(records, { onConflict: 'user_id,kind,id' })
    if (error) throw error
  }
  await admin.from('wearable_connections').update({ last_synced_at: new Date().toISOString() }).eq('user_id', userId).eq('provider', 'oura')
  return records.length
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS })
  const path = new URL(req.url).pathname
  try {
    if (path.endsWith('/callback')) {
      const u = new URL(req.url)
      const state = u.searchParams.get('state') ?? ''
      const code = u.searchParams.get('code')
      const back = (status: string) => Response.redirect(`${APP_URL}/app#trends?oura=${status}`, 302)
      if (!code) return back('cancelled')
      const { data: st } = await admin.from('oauth_states').delete().eq('state', state).select().maybeSingle()
      if (!st || Date.now() - new Date(st.created_at).getTime() > 15 * 60 * 1000) return back('expired')
      const t = await tokenRequest({ grant_type: 'authorization_code', code, redirect_uri: REDIRECT_URI })
      await saveTokens(st.user_id, t)
      await syncDays(st.user_id, 120).catch((e) => console.error('initial sync', e))
      return back('connected')
    }

    const userId = await userFrom(req)
    if (!userId) return json({ error: 'Please sign in first.' }, 401)

    if (path.endsWith('/start')) {
      if (!CLIENT_ID || !CLIENT_SECRET) return json({ error: 'The Oura app keys have not been added yet.' }, 500)
      const state = crypto.randomUUID()
      await admin.from('oauth_states').insert({ state, user_id: userId, provider: 'oura' })
      const url = new URL('https://cloud.ouraring.com/oauth/authorize')
      url.searchParams.set('response_type', 'code')
      url.searchParams.set('client_id', CLIENT_ID)
      url.searchParams.set('redirect_uri', REDIRECT_URI)
      url.searchParams.set('scope', 'daily')
      url.searchParams.set('state', state)
      return json({ url: url.toString() })
    }
    if (path.endsWith('/sync')) {
      const { days } = (await req.json().catch(() => ({}))) as { days?: number }
      const n = await syncDays(userId, Math.min(Math.max(days ?? 14, 1), 365))
      return json({ synced: n })
    }
    if (path.endsWith('/disconnect')) {
      await admin.from('wearable_connections').delete().eq('user_id', userId).eq('provider', 'oura')
      return json({ ok: true })
    }
    return json({ error: 'Not found' }, 404)
  } catch (e) {
    console.error(e)
    return json({ error: (e as Error).message }, 500)
  }
})
