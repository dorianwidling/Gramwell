// RevenueCat calls this whenever a subscription starts, renews, changes or ends.
// It keeps the `subscriptions` table current, which is what the AI functions check.
// Set up in RevenueCat: Integrations → Webhooks, URL .../functions/v1/revenuecat-webhook,
// Authorization header = the REVENUECAT_WEBHOOK_AUTH secret.
import { ENTITLEMENT, refreshFromRevenueCat, storeEntitlement } from '../_shared/pro.ts'
import { setSubscriptionStatus, type SubStatus } from '../_shared/contacts.ts'
import { recordBillingEvent, type RCEvent } from '../_shared/billing.ts'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

Deno.serve(async (req) => {
  const expected = Deno.env.get('REVENUECAT_WEBHOOK_AUTH')
  if (!expected || req.headers.get('Authorization') !== expected) return new Response('unauthorized', { status: 401 })

  const { event } = (await req.json()) as {
    event?: RCEvent & {
      type: string
      app_user_id?: string
      original_app_user_id?: string
      aliases?: string[]
      transferred_to?: string[]
      entitlement_ids?: string[] | null
      product_id?: string
      expiration_at_ms?: number | null
      period_type?: string
    }
  }
  if (!event) return new Response('no event', { status: 400 })
  if (event.type === 'TEST') return new Response('ok')

  // Only our Supabase user ids are real people; ignore RevenueCat's anonymous ids.
  const ids = new Set([event.app_user_id, event.original_app_user_id, ...(event.aliases ?? []), ...(event.transferred_to ?? [])].filter((x): x is string => !!x && UUID.test(x)))

  const status = statusFor(event.type, event.period_type)
  try {
    // Keep a copy for the analytics dashboard (revenue, MRR, trial conversion, churn). One row per event.
    await recordBillingEvent([...ids][0] ?? null, event)
    for (const id of ids) {
      // Tell the email list (GoHighLevel) about trials, renewals, cancellations and expiries.
      if (status) await setSubscriptionStatus(id, status)
      // Ask RevenueCat for the full picture when we can; it handles every event type correctly.
      if (await refreshFromRevenueCat(id)) continue
      if (Deno.env.get('REVENUECAT_SECRET_KEY')) {
        // RevenueCat says no active Pro: record it as ended.
        await storeEntitlement(id, new Date(), event.product_id)
        continue
      }
      // Fallback without an API key: trust the event itself.
      if (event.entitlement_ids && !event.entitlement_ids.includes(ENTITLEMENT)) continue
      const expires = event.expiration_at_ms ? new Date(event.expiration_at_ms) : null
      await storeEntitlement(id, event.type === 'EXPIRATION' ? new Date() : expires, event.product_id)
    }
    return new Response('ok')
  } catch (e) {
    console.error(e)
    return new Response('error', { status: 500 }) // RevenueCat retries
  }
})

/** The email-list status for a RevenueCat event, or null when the event doesn't change it. */
function statusFor(type: string, period?: string): SubStatus | null {
  switch (type) {
    case 'INITIAL_PURCHASE':
    case 'RENEWAL':
    case 'PRODUCT_CHANGE':
    case 'UNCANCELLATION':
      return period === 'TRIAL' ? 'trial' : 'subscriber'
    case 'CANCELLATION':
      return 'cancelled'
    case 'BILLING_ISSUE':
      return 'billing-issue'
    case 'EXPIRATION':
      return 'expired'
    default:
      return null
  }
}
