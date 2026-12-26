// Card checkout on the website, through RevenueCat Billing (Stripe takes the payment).
// It grants the same `pro` entitlement as Google Play, keyed to the same Supabase user id, so a plan bought
// here also unlocks the Android app. The Android app itself only ever sells through Google Play.
// The SDK is large, so it loads when the paywall or the Manage button needs it, never at start-up.
import type { CustomerInfo, Package, Purchases } from '@revenuecat/purchases-js'
import { TERMS_URL, isNativeApp } from './brand'

/** The live key on gramwell.app, the sandbox key (test cards only) elsewhere, or empty. Set in vite.config.ts. */
const KEY = __RC_WEB_KEY__

export const webBillingAvailable = () => !isNativeApp() && !!KEY

let sdk: Purchases | null = null
let sdkUser: string | null = null

async function client(userId: string): Promise<Purchases> {
  const { Purchases } = await import('@revenuecat/purchases-js')
  if (!sdk) {
    // No RevenueCat analytics or campaign tags: the privacy policy promises we keep our own records only.
    sdk = Purchases.configure({ apiKey: KEY, appUserId: userId, flags: { collectAnalyticsEvents: false, autoCollectUTMAsMetadata: false } })
  } else if (sdkUser !== userId) {
    await sdk.changeUser(userId)
  }
  sdkUser = userId
  return sdk
}

export interface WebPlan {
  id: string
  kind: 'annual' | 'monthly'
  price: number
  currency: string
  priceString: string
  trial: number | null
  pkg: Package
}

const DAYS: Record<string, number> = { day: 1, week: 7, month: 30, year: 365 }

export function toWebPlan(pkg: Package): WebPlan | null {
  const { price, period, freeTrialPhase } = pkg.product
  const kind = period?.number === 1 && period.unit === 'year' ? 'annual' : period?.number === 1 && period.unit === 'month' ? 'monthly' : null
  if (!kind) return null
  const t = freeTrialPhase?.period
  return {
    id: pkg.identifier,
    kind,
    price: price.amountMicros / 1e6,
    currency: price.currency,
    priceString: price.formattedPrice,
    trial: t ? t.number * DAYS[t.unit] : null,
    pkg,
  }
}

/** The plans this person can buy, priced in their currency. The trial is left out for people who already had one. */
export async function webPlans(userId: string): Promise<WebPlan[]> {
  const offerings = await (await client(userId)).getOfferings()
  return (offerings.current?.availablePackages ?? []).map(toWebPlan).filter((p): p is WebPlan => !!p)
}

export async function webCustomer(userId: string): Promise<CustomerInfo> {
  return (await client(userId)).getCustomerInfo()
}

/** Opens the checkout over the page. Null means they closed it. */
export async function webCheckout(userId: string, plan: WebPlan, email?: string): Promise<CustomerInfo | null> {
  const purchases = await client(userId)
  const { ErrorCode, PurchasesError } = await import('@revenuecat/purchases-js')
  try {
    const r = await purchases.purchase({ rcPackage: plan.pkg, customerEmail: email, termsAndConditionsUrl: TERMS_URL, skipSuccessPage: true })
    return r.customerInfo
  } catch (e) {
    if (e instanceof PurchasesError && e.errorCode === ErrorCode.UserCancelledError) return null
    throw e
  }
}
