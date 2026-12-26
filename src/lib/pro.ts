// Free vs Pro.
// - In the Android app, purchases go through Google Play via RevenueCat, keyed to your Supabase user id.
// - The server is the real gate: the AI function checks your subscription before every call.
// - On the web, cards go through RevenueCat Billing (webBilling.ts). Either way Pro is tied to the account and works in both.
import { useEffect, useState } from 'react'
import { Capacitor } from '@capacitor/core'
import { Purchases, type CustomerInfo, type PurchasesPackage } from '@revenuecat/purchases-capacitor'
import { getSupabase } from './sync'
import { getKV, setKV } from './db'
import brand from '../../brand.config.json'
import { webBillingAvailable, webCheckout, webCustomer, webPlans, type WebPlan } from './webBilling'

export const ENTITLEMENT = 'pro'
const RC_KEY: string = import.meta.env.VITE_REVENUECAT_ANDROID_KEY ?? ''

export interface ProState {
  loading: boolean
  signedIn: boolean
  pro: boolean
  /** 'store' = bought in the app, 'comp' = given free, e.g. the owner's household */
  source?: 'store' | 'comp'
  /** ISO date when the current period ends, if it ends */
  expires?: string | null
  /** Bought with a card on the website (product ids start with web_) rather than in Google Play */
  web?: boolean
  /** The store's own page for managing the subscription */
  manageUrl?: string | null
}

let state: ProState = { loading: true, signedIn: false, pro: false }
const listeners = new Set<(s: ProState) => void>()
function set(s: Partial<ProState>) {
  state = { ...state, ...s }
  listeners.forEach((fn) => fn(state))
  if (!state.loading) void setKV('proCache', { pro: state.pro, source: state.source, expires: state.expires, web: state.web })
}
export const getProState = () => state

export function usePro(): ProState {
  const [s, setS] = useState(state)
  useEffect(() => {
    listeners.add(setS)
    setS(state)
    return () => void listeners.delete(setS)
  }, [])
  return s
}

/* ---------- Store (RevenueCat) ---------- */

const isWebProduct = (id?: string | null) => !!id?.startsWith('web_')

export const purchasesAvailable = () => Capacitor.isNativePlatform() && !!RC_KEY
let rcUser: string | null = null

async function rcFor(userId: string | null) {
  if (!purchasesAvailable()) return
  try {
    if (userId && !rcUser) {
      await Purchases.configure({ apiKey: RC_KEY, appUserID: userId })
      await Purchases.addCustomerInfoUpdateListener((info) => applyStore(info))
    } else if (userId && rcUser !== userId) {
      await Purchases.logIn({ appUserID: userId })
    } else if (!userId && rcUser) {
      await Purchases.logOut().catch(() => {})
    }
    rcUser = userId
  } catch (e) {
    console.warn('Purchases setup failed', e)
  }
}

function storeEntitlement(info: CustomerInfo) {
  return info.entitlements.active[ENTITLEMENT]
}

function applyStore(info: CustomerInfo) {
  const ent = storeEntitlement(info)
  if (ent) set({ pro: true, source: state.source === 'comp' ? 'comp' : 'store', expires: ent.expirationDate, web: isWebProduct(ent.productIdentifier), manageUrl: info.managementURL })
  else if (state.source === 'store') void refreshPro()
}

export async function getPackages(): Promise<PurchasesPackage[]> {
  if (!purchasesAvailable()) return []
  if (!rcUser) {
    // Just signed up: make sure the store knows who is buying before showing plans.
    const sb = await getSupabase()
    const uid = sb ? (await sb.auth.getSession()).data.session?.user.id : undefined
    if (uid) await rcFor(uid)
  }
  if (!rcUser) return []
  const o = await Purchases.getOfferings()
  return o.current?.availablePackages ?? []
}

/** Returns true when the purchase went through, false if you cancelled. */
export async function buy(pkg: PurchasesPackage): Promise<boolean> {
  try {
    const r = await Purchases.purchasePackage({ aPackage: pkg })
    applyStore(r.customerInfo)
    await refreshPro()
    return !!storeEntitlement(r.customerInfo)
  } catch (e) {
    if ((e as { userCancelled?: boolean }).userCancelled) return false
    throw e
  }
}

export async function restore(): Promise<boolean> {
  const r = await Purchases.restorePurchases()
  applyStore(r.customerInfo)
  await refreshPro()
  return !!storeEntitlement(r.customerInfo) || state.pro
}

export const manageSubscriptionUrl = () =>
  state.manageUrl || (state.web ? `mailto:${brand.supportEmail}?subject=Manage%20my%20subscription` : `https://play.google.com/store/account/subscriptions?package=${brand.appId}`)

/**
 * Opens the place to cancel or change the plan. For card plans that's their billing page, already signed in; if our
 * server can't get that link, RevenueCat's own page emails them one. Call it straight from a tap, before any await,
 * or the browser blocks the new tab.
 * `before` runs first (saving their answers) while the new tab waits.
 */
export async function openManage(before?: () => Promise<void>): Promise<void> {
  const native = Capacitor.isNativePlatform()
  // Card links take a moment to fetch, so the tab opens empty first. (The Android app has no tabs to block.)
  const tab = native ? null : window.open('', '_blank')
  if (tab) tab.opener = null
  await before?.()
  const url = (state.web ? await billingPage().catch(() => null) : null) ?? manageSubscriptionUrl()
  if (tab) tab.location.replace(url)
  else if (native) window.open(url, '_blank')
  else window.location.href = url // in-app browsers and blockers that refuse new tabs
}

async function billingPage(): Promise<string | null> {
  const sb = await getSupabase()
  if (!sb) return null
  const { data, error } = await sb.functions.invoke('account', { body: { action: 'billing' } })
  return error ? null : ((data as { url?: string | null } | null)?.url ?? null)
}

/* ---------- Card checkout on the web ---------- */

async function webUser(): Promise<{ id: string; email?: string } | null> {
  if (!webBillingAvailable()) return null
  const sb = await getSupabase()
  const user = sb ? (await sb.auth.getSession()).data.session?.user : undefined
  return user ? { id: user.id, email: user.email } : null
}

type WebInfo = Awaited<ReturnType<typeof webCustomer>>
function applyWeb(info: WebInfo): boolean {
  const ent = info.entitlements.active[ENTITLEMENT]
  if (!ent) return false
  set({ pro: true, source: state.source === 'comp' ? 'comp' : 'store', expires: ent.expirationDate?.toISOString() ?? null, web: isWebProduct(ent.productIdentifier), manageUrl: info.managementURL })
  return true
}

/** Plans for the web paywall. Opens the app instead if they already paid and our server hasn't heard yet. */
export async function getWebPlans(): Promise<WebPlan[]> {
  const user = await webUser()
  if (!user) return []
  if (applyWeb(await webCustomer(user.id))) return []
  return webPlans(user.id)
}

/** Returns true when the purchase went through, false if they closed the checkout. */
export async function buyOnWeb(plan: WebPlan): Promise<boolean> {
  const user = await webUser()
  if (!user) throw new Error('Please sign in again, then choose your plan.')
  const info = await webCheckout(user.id, plan, user.email)
  if (!info) return false
  if (!applyWeb(info)) throw new Error("Your payment went through, but your plan hasn't switched on yet. Tap \"I've subscribed, check again\" in a minute.")
  return true
}

/** On the web the store's manage page has to be looked up before the button is tapped. */
export async function loadManageUrl(): Promise<void> {
  const user = await webUser()
  if (!user || state.manageUrl) return
  const info = await webCustomer(user.id).catch(() => null)
  if (info?.managementURL) set({ manageUrl: info.managementURL })
}

/* ---------- Server (source of truth) ---------- */

export async function refreshPro(): Promise<ProState> {
  const sb = await getSupabase()
  const session = sb ? (await sb.auth.getSession()).data.session : null
  if (!sb || !session) {
    set({ loading: false, signedIn: false, pro: false, source: undefined, expires: undefined, web: undefined, manageUrl: undefined })
    return state
  }
  let pro = false
  let source: ProState['source']
  let expires: string | null | undefined
  let web: boolean | undefined
  const { data, error } = await sb.from('subscriptions').select('source, expires_at, product_id').eq('user_id', session.user.id).maybeSingle()
  if (error) {
    // Offline: keep what we knew last time.
    const cached = await getKV<Pick<ProState, 'pro' | 'source' | 'expires' | 'web'>>('proCache')
    if (cached) ({ pro, source, expires, web } = cached)
  } else if (data && (!data.expires_at || new Date(data.expires_at) > new Date())) {
    pro = true
    source = data.source === 'comp' ? 'comp' : 'store'
    expires = data.expires_at
    web = isWebProduct(data.product_id)
  }
  if (!pro && rcUser) {
    // Just bought, and the store's webhook hasn't reached the server yet.
    const info = await Purchases.getCustomerInfo().then((r) => r.customerInfo, () => null)
    const ent = info && storeEntitlement(info)
    if (ent) {
      pro = true
      source = 'store'
      expires = ent.expirationDate
      web = isWebProduct(ent.productIdentifier)
    }
  } else if (!pro && state.pro && webBillingAvailable()) {
    // Same on the web: they just paid by card.
    const info = await webCustomer(session.user.id).catch(() => null)
    if (info && applyWeb(info)) {
      set({ loading: false, signedIn: true })
      return state
    }
  }
  set({ loading: false, signedIn: true, pro, source, expires, web })
  return state
}

export async function startPro() {
  const cached = await getKV<Pick<ProState, 'pro' | 'source' | 'expires'>>('proCache')
  if (cached) set({ ...cached })
  const sb = await getSupabase()
  if (!sb) return set({ loading: false })
  const { data } = await sb.auth.getSession()
  await rcFor(data.session?.user.id ?? null)
  await refreshPro()
  sb.auth.onAuthStateChange((event, session) => {
    if (event !== 'SIGNED_IN' && event !== 'SIGNED_OUT' && event !== 'USER_UPDATED') return
    void rcFor(session?.user.id ?? null).then(refreshPro)
  })
  document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && void refreshPro())
}

/* ---------- Asking for Pro and AI consent before an AI feature ---------- */

export type AIFeature = 'meal' | 'suggest' | 'label' | 'recipe' | 'coach'
/** Pro features that don't use AI, so they need no consent. */
export type ProFeature = AIFeature | 'gap' | 'amino' | 'library'

type Prompt = { kind: 'paywall'; feature?: ProFeature; resolve: (ok: boolean) => void } | { kind: 'consent'; resolve: (ok: boolean) => void }
let prompt: Prompt | null = null
const promptListeners = new Set<(p: Prompt | null) => void>()
function setPrompt(p: Prompt | null) {
  prompt = p
  promptListeners.forEach((fn) => fn(p))
}
export function usePrompt(): Prompt | null {
  const [p, setP] = useState(prompt)
  useEffect(() => {
    promptListeners.add(setP)
    return () => void promptListeners.delete(setP)
  }, [])
  return p
}
export function closePrompt(ok: boolean) {
  const p = prompt
  setPrompt(null)
  p?.resolve(ok)
}

/** Shows the paywall. Resolves true if you have Pro when it closes. */
export function openPaywall(feature?: ProFeature): Promise<boolean> {
  prompt?.resolve(false)
  return new Promise((resolve) => setPrompt({ kind: 'paywall', feature, resolve }))
}

export interface AIConsent {
  at: number
  version: number
}
export const CONSENT_VERSION = 1
export async function hasAIConsent(): Promise<boolean> {
  const c = await getKV<AIConsent>('aiConsent')
  return !!c && c.version >= CONSENT_VERSION
}
export async function setAIConsent(on: boolean) {
  await setKV('aiConsent', on ? { at: Date.now(), version: CONSENT_VERSION } : null)
}

/** For Pro features without AI: shows the paywall to free users. Resolves true when it's OK to go ahead. */
export async function requirePro(feature: ProFeature): Promise<boolean> {
  if (state.loading) await refreshPro().catch(() => state)
  return state.pro || (await openPaywall(feature))
}

/**
 * Call before starting any AI feature (before opening the camera, ideally).
 * Shows the paywall to free users and, once, the consent screen. Resolves true when it's OK to go ahead.
 */
export async function ensureAI(feature: AIFeature): Promise<boolean> {
  if (state.loading) await refreshPro().catch(() => state)
  if (!state.pro) {
    const ok = await openPaywall(feature)
    if (!ok) return false
  }
  if (await hasAIConsent()) return true
  const ok = await new Promise<boolean>((resolve) => setPrompt({ kind: 'consent', resolve }))
  if (ok) await setAIConsent(true)
  return ok
}
