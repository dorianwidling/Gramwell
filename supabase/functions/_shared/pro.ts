// Who is allowed to use the AI features, and how often.
// Pro comes from the `subscriptions` table, which the RevenueCat webhook keeps current.
// If the webhook hasn't arrived yet (a purchase a few seconds ago), we ask RevenueCat directly.
import { createClient } from 'npm:@supabase/supabase-js@2'

export const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
  auth: { persistSession: false },
})

export const ENTITLEMENT = 'pro'

/** Daily limits per person. They stop a runaway or abusive account from running up the Claude bill. */
export const DAILY_LIMITS: Record<string, number> = {
  meal: 15, // meal photo estimates
  suggest: 15, // late-day macro ideas
  label: 25, // nutrition label scans
  recipe: 15, // AI recipe imports
  coach: 10, // AI coach messages
}

export async function userFromRequest(req: Request): Promise<{ id: string; email?: string } | null> {
  const token = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '')
  if (!token) return null
  const { data, error } = await admin.auth.getUser(token)
  if (error || !data.user) return null
  return { id: data.user.id, email: data.user.email ?? undefined }
}

/** Ask RevenueCat for this person's current `pro` entitlement and store it. */
export async function refreshFromRevenueCat(userId: string): Promise<boolean> {
  const key = Deno.env.get('REVENUECAT_SECRET_KEY')
  if (!key) return false
  const res = await fetch(`https://api.revenuecat.com/v1/subscribers/${encodeURIComponent(userId)}`, {
    headers: { Authorization: `Bearer ${key}`, Accept: 'application/json' },
  })
  if (!res.ok) return false
  const body = (await res.json()) as {
    subscriber?: { entitlements?: Record<string, { expires_date: string | null; product_identifier?: string }> }
  }
  const ent = body.subscriber?.entitlements?.[ENTITLEMENT]
  if (!ent) return false
  await storeEntitlement(userId, ent.expires_date ? new Date(ent.expires_date) : null, ent.product_identifier)
  return !ent.expires_date || new Date(ent.expires_date) > new Date()
}

export async function storeEntitlement(userId: string, expires: Date | null, productId?: string | null) {
  // Never shorten a hand-given (comp) Pro because of a store event.
  const { data: existing } = await admin.from('subscriptions').select('source').eq('user_id', userId).maybeSingle()
  if (existing?.source === 'comp') return
  const { error } = await admin.from('subscriptions').upsert({
    user_id: userId,
    source: 'revenuecat',
    product_id: productId ?? null,
    expires_at: expires ? expires.toISOString() : null,
    updated_at: new Date().toISOString(),
  })
  if (error) throw error
}

export async function isPro(userId: string): Promise<boolean> {
  const { data, error } = await admin.rpc('is_pro', { uid: userId })
  if (error) throw error
  if (data === true) return true
  return await refreshFromRevenueCat(userId).catch(() => false)
}

/** Counts one use and says whether it was within today's limit. */
export async function takeQuota(userId: string, feature: string): Promise<boolean> {
  const limit = DAILY_LIMITS[feature] ?? 10
  const { data, error } = await admin.rpc('bump_ai_usage', { uid: userId, feat: feature })
  if (error) throw error
  return (data as number) <= limit
}
