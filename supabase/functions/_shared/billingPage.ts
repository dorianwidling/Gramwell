// The billing page (cancel, change card, invoices) for people who paid by card on the website.
// RevenueCat's ordinary link emails them a login link first, which strands anyone whose sign-up address has a typo
// or whose mail filter eats it. They're already signed in here, so we ask for a link that opens the page directly.

const PROJECT = 'proj1e88ccc1' // Gramwell's RevenueCat project (the id in its dashboard address)
const API = `https://api.revenuecat.com/v2/projects/${PROJECT}`

interface Sub {
  id: string
  store: string
  status: string
  gives_access: boolean
  current_period_ends_at?: number | null
}

/** The card subscription to manage: the one giving access now, else the latest that can still be charged. */
export function pickSubscription(subs: Sub[]): Sub | null {
  const cards = subs.filter((s) => s.store === 'rc_billing' && s.status !== 'expired')
  cards.sort((a, b) => Number(b.gives_access) - Number(a.gives_access) || (b.current_period_ends_at ?? 0) - (a.current_period_ends_at ?? 0))
  return cards[0] ?? null
}

/**
 * A link that opens this person's own billing page. It works once and for 5 minutes, and whoever holds it can manage
 * the subscription: only ever give it to that signed-in person, and never store or log it.
 * Null when we can't get one (no key, no card subscription, RevenueCat is down); the app then uses the emailed link.
 */
export async function billingPageUrl(userId: string, key: string | undefined, get: typeof fetch = fetch): Promise<string | null> {
  if (!key) return null
  const ask = async (path: string) => {
    const res = await get(API + path, { headers: { Authorization: `Bearer ${key}`, Accept: 'application/json' }, signal: AbortSignal.timeout(8000) })
    if (res.ok) return await res.json()
    console.error(`billing page: RevenueCat answered ${res.status}`)
    return null
  }
  const list = (await ask(`/customers/${encodeURIComponent(userId)}/subscriptions?environment=production&limit=100`)) as { items?: Sub[] } | null
  const sub = pickSubscription(list?.items ?? [])
  if (!sub) return null
  const link = (await ask(`/subscriptions/${encodeURIComponent(sub.id)}/authenticated_management_url`)) as { management_url?: string | null } | null
  return link?.management_url?.startsWith('https://') ? link.management_url : null
}
