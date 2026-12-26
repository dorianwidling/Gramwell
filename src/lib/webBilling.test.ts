import { describe, expect, it } from 'vitest'
import type { Package } from '@revenuecat/purchases-js'
import { toWebPlan } from './webBilling'

const pkg = (unit: string, micros: number, trial?: { number: number; unit: string }) =>
  ({
    identifier: `$rc_${unit}`,
    product: {
      price: { amountMicros: micros, currency: 'USD', formattedPrice: `$${micros / 1e6}` },
      period: { number: 1, unit },
      freeTrialPhase: trial ? { period: trial } : null,
    },
  }) as unknown as Package

describe('toWebPlan', () => {
  it('reads the yearly plan with its one-week trial', () => {
    expect(toWebPlan(pkg('year', 49_990_000, { number: 1, unit: 'week' }))).toMatchObject({ kind: 'annual', price: 49.99, currency: 'USD', priceString: '$49.99', trial: 7 })
  })
  it('has no trial when the store offers none', () => {
    expect(toWebPlan(pkg('month', 7_990_000))).toMatchObject({ kind: 'monthly', price: 7.99, trial: null })
  })
  it('skips plans the paywall cannot show', () => {
    expect(toWebPlan(pkg('week', 1_990_000))).toBeNull()
  })
})
