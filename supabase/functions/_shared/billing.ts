// Keeps a copy of every RevenueCat event for the analytics dashboard (revenue, MRR, trial conversion, churn)
// and each person's current subscription state (which the app reads to ask why someone cancelled).
// Field reference: https://www.revenuecat.com/docs/integrations/webhooks/event-types-and-fields
import { admin } from './pro.ts'

export interface RCEvent {
  id?: string
  type: string
  event_timestamp_ms?: number
  product_id?: string
  new_product_id?: string
  period_type?: string
  purchased_at_ms?: number | null
  expiration_at_ms?: number | null
  environment?: string
  store?: string
  country_code?: string
  currency?: string | null
  price?: number | null
  price_in_purchased_currency?: number | null
  takehome_percentage?: number | null
  commission_percentage?: number | null
  tax_percentage?: number | null
  is_trial_conversion?: boolean
  renewal_number?: number | null
  cancel_reason?: string | null
  expiration_reason?: string | null
  transaction_id?: string | null
}

/** 12 for yearly plans, 1 for monthly, from the product id or else the period length. */
export function periodMonths(e: RCEvent): number {
  const id = (e.product_id ?? '').toLowerCase()
  if (/(annual|year|yearly|p1y|12m)/.test(id)) return 12
  if (/(month|monthly|p1m)/.test(id)) return 1
  if (e.purchased_at_ms && e.expiration_at_ms && e.period_type !== 'TRIAL') {
    const days = (e.expiration_at_ms - e.purchased_at_ms) / 864e5
    return days > 300 ? 12 : days > 150 ? 6 : days > 80 ? 3 : 1
  }
  return 1
}

/** Share of the price kept after the store's fee and tax, 0 to 1. Google Play's subscription fee is 15%; cards on the web cost Stripe's 2.9% + 30 cents. */
function takehome(e: RCEvent): number {
  if (e.store === 'RC_BILLING' && e.price) {
    const tax = typeof e.tax_percentage === 'number' ? (e.tax_percentage > 1 ? e.tax_percentage / 100 : e.tax_percentage) : 0
    return Math.max(0, 1 - 0.029 - 0.3 / Math.abs(e.price) - tax)
  }
  const frac = (x: number | null | undefined) => (typeof x === 'number' ? (x > 1 ? x / 100 : x) : null)
  const t = frac(e.takehome_percentage)
  if (t !== null) return t
  const c = frac(e.commission_percentage)
  if (c !== null) return Math.max(0, 1 - c - (frac(e.tax_percentage) ?? 0))
  return 0.85
}

const ms = (x?: number | null) => (x ? new Date(x).toISOString() : null)

export async function recordBillingEvent(userId: string | null, e: RCEvent) {
  if (!e.id) return
  const months = periodMonths(e)
  const row = (uid: string | null) => ({
      id: e.id,
      at: ms(e.event_timestamp_ms) ?? new Date().toISOString(),
      user_id: uid,
      type: e.type,
      product_id: e.product_id ?? null,
      period_type: e.period_type ?? null,
      period_months: months,
      store: e.store ?? null,
      environment: e.environment ?? null,
      country: e.country_code ?? null,
      currency: e.currency ?? null,
      price_usd: e.price ?? null,
      price_local: e.price_in_purchased_currency ?? null,
      takehome: takehome(e),
      purchased_at: ms(e.purchased_at_ms),
      expires_at: ms(e.expiration_at_ms),
      is_trial_conversion: e.is_trial_conversion ?? null,
      renewal_number: e.renewal_number ?? null,
      cancel_reason: e.cancel_reason ?? null,
      expiration_reason: e.expiration_reason ?? null,
      transaction_id: e.transaction_id ?? null,
      raw: e,
  })
  const save = (uid: string | null) => admin.from('billing_events').upsert(row(uid), { onConflict: 'id', ignoreDuplicates: true })
  let { error } = await save(userId)
  // The account was deleted: keep the revenue, without a person.
  if (error?.code === '23503') {
    ;({ error } = await save(null))
    userId = null
  }
  if (error) throw error
  if (userId) await updateState(userId, e, months)
}

async function updateState(userId: string, e: RCEvent, months: number) {
  const { data: prev } = await admin.from('subscriber_state').select('*').eq('user_id', userId).maybeSingle()
  const at = ms(e.event_timestamp_ms) ?? new Date().toISOString()
  // Webhooks can arrive out of order; never let an older event overwrite a newer state.
  if (prev?.updated_at && Date.parse(prev.updated_at) > Date.parse(at)) return
  const paid = e.period_type !== 'TRIAL' && (e.price ?? 0) > 0
  const row: Record<string, unknown> = { user_id: userId, updated_at: at, environment: e.environment ?? prev?.environment ?? null }
  switch (e.type) {
    case 'INITIAL_PURCHASE':
    case 'RENEWAL':
    case 'UNCANCELLATION':
    case 'PRODUCT_CHANGE':
    case 'SUBSCRIPTION_EXTENDED':
      row.status = e.period_type === 'TRIAL' ? 'trial' : 'active'
      row.product_id = e.type === 'PRODUCT_CHANGE' ? (e.new_product_id ?? e.product_id) : e.product_id
      row.period_months = months
      if (e.expiration_at_ms) row.expires_at = ms(e.expiration_at_ms)
      if (paid) row.price_usd = e.price
      if (e.period_type === 'TRIAL' && !prev?.trial_started_at) row.trial_started_at = ms(e.purchased_at_ms) ?? at
      if (paid && !prev?.first_paid_at) row.first_paid_at = ms(e.purchased_at_ms) ?? at
      if (e.type !== 'PRODUCT_CHANGE') row.cancelled_at = null
      break
    case 'CANCELLATION':
      row.status = e.cancel_reason === 'BILLING_ERROR' ? 'billing-issue' : 'cancelled'
      row.cancelled_at = at
      break
    case 'BILLING_ISSUE':
      row.status = 'billing-issue'
      break
    case 'EXPIRATION':
      row.status = 'expired'
      row.expires_at = ms(e.expiration_at_ms) ?? at
      break
    default:
      return
  }
  if (!prev && !row.status) return
  const { error } = await admin.from('subscriber_state').upsert({ ...(prev ?? {}), ...row })
  if (error) throw error
}
