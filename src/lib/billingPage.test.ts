import { describe, expect, it, vi } from 'vitest'
import { billingPageUrl, pickSubscription } from '../../supabase/functions/_shared/billingPage'

const sub = (o: object) => ({ id: 's', store: 'rc_billing', status: 'active', gives_access: true, current_period_ends_at: 1, ...o })
const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })

describe('the link to someone’s card billing page', () => {
  it('picks the card subscription that gives access, never a store one or an expired one', () => {
    expect(pickSubscription([sub({ id: 'play', store: 'play_store' }), sub({ id: 'old', status: 'expired', gives_access: false })])).toBeNull()
    expect(pickSubscription([sub({ id: 'unpaid', status: 'in_billing_retry', gives_access: false, current_period_ends_at: 9 }), sub({ id: 'now' })])?.id).toBe('now')
  })

  it('asks RevenueCat for that person only', async () => {
    const get = vi.fn().mockResolvedValueOnce(reply({ items: [sub({ id: 'sub1' })] })).mockResolvedValueOnce(reply({ management_url: 'https://billing.example/x' }))
    expect(await billingPageUrl('user-1', 'k', get)).toBe('https://billing.example/x')
    expect(get.mock.calls[0][0]).toContain('/customers/user-1/subscriptions?')
    expect(get.mock.calls[1][0]).toContain('/subscriptions/sub1/authenticated_management_url')
  })

  it('gives null, so the app falls back to the emailed link, when there is no key, no plan or an error', async () => {
    expect(await billingPageUrl('u', undefined, vi.fn())).toBeNull()
    expect(await billingPageUrl('u', 'k', vi.fn().mockResolvedValue(reply({ items: [] })))).toBeNull()
    expect(await billingPageUrl('u', 'k', vi.fn().mockResolvedValue(reply({}, 403)))).toBeNull()
  })
})
