// Free vs Pro.
// - In the Android app, purchases go through Google Play via RevenueCat, keyed to your Supabase user id.
// - The server is the real gate: the AI function checks your subscription before every call.
// - On the web, Pro bought in the app works too, because it's tied to the same account.
import { useEffect, useState } from 'react'
import { Capacitor } from '@capacitor/core'
import { Purchases, type CustomerInfo, type PurchasesPackage } from '@revenuecat/purchases-capacitor'
import { getSupabase } from './sync'
import { getKV, setKV } from './db'
import brand from '../../brand.config.json'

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
  /** Google Play's own page for managing the subscription */
  manageUrl?: string | null
}

let state: ProState = { loading: true, signedIn: false, pro: false }
const listeners = new Set<(s: ProState) => void>()
function set(s: Partial<ProState>) {
  state = { ...state, ...s }
  listeners.forEach((fn) => fn(state))
  if (!state.loading) void setKV('proCache', { pro: state.pro, source: state.source, expires: state.expires })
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
  if (ent) set({ pro: true, source: state.source === 'comp' ? 'comp' : 'store', expires: ent.expirationDate, manageUrl: info.managementURL })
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

export const manageSubscriptionUrl = () => state.manageUrl || `https://play.google.com/store/account/subscriptions?package=${brand.appId}`

/* ---------- Server (source of truth) ---------- */

export async function refreshPro(): Promise<ProState> {
  const sb = await getSupabase()
  const session = sb ? (await sb.auth.getSession()).data.session : null
  if (!sb || !session) {
    set({ loading: false, signedIn: false, pro: false, source: undefined, expires: undefined })
    return state
  }
  let pro = false
  let source: ProState['source']
  let expires: string | null | undefined
  const { data, error } = await sb.from('subscriptions').select('source, expires_at').eq('user_id', session.user.id).maybeSingle()
  if (error) {
    // Offline: keep what we knew last time.
    const cached = await getKV<Pick<ProState, 'pro' | 'source' | 'expires'>>('proCache')
    if (cached) ({ pro, source, expires } = cached)
  } else if (data && (!data.expires_at || new Date(data.expires_at) > new Date())) {
    pro = true
    source = data.source === 'comp' ? 'comp' : 'store'
    expires = data.expires_at
  }
  if (!pro && rcUser) {
    // Just bought, and the store's webhook hasn't reached the server yet.
    const info = await Purchases.getCustomerInfo().then((r) => r.customerInfo, () => null)
    const ent = info && storeEntitlement(info)
    if (ent) {
      pro = true
      source = 'store'
      expires = ent.expirationDate
    }
  }
  set({ loading: false, signedIn: true, pro, source, expires })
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
