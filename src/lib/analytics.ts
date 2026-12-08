// Gramwell's own funnel analytics: which short link brought someone in, and how far they got
// (onboarding steps, sign-up, paywall, purchase). Feeds the private dashboard at gramwell.app/admin.
//
// Privacy: no third-party trackers, no ad ids, no cookies. A random install id lives on the device; events carry
// small details only (never body stats, food logs or anything typed). See privacy.html#analytics.
import { Capacitor } from '@capacitor/core'
import { SUPABASE_ANON_KEY, SUPABASE_URL } from './config'
import { getSupabase } from './sync'

export type EventName =
  | 'first_open'
  | 'app_open'
  | 'onboarding_step'
  | 'sign_up'
  | 'sign_in'
  | 'paywall_view'
  | 'plan_select'
  | 'purchase_start'
  | 'purchase_success'
  | 'purchase_cancel'
  | 'purchase_error'
  | 'paywall_no_plans'
  | 'paywall_plans_error'
  | 'restore'
  | 'play_redirect'
  | 'manage_subscription'
  | 'cancel_survey_view'
  | 'cancel_survey_submit'
  | 'save_offer_accept'
  | 'source_answer'

export interface Attribution {
  link?: string
  utm_source?: string
  utm_medium?: string
  utm_campaign?: string
  firstSeen?: number
}

const ANON_KEY = 'gw_anon'
const ATTR_KEY = 'gw_attr'
const QUEUE_KEY = 'gw_queue'
const SLUG = /^[a-z0-9][a-z0-9-]{0,39}$/
const ENDPOINT = `${SUPABASE_URL}/functions/v1/track`

const store = {
  get<T>(k: string): T | null {
    try {
      const v = localStorage.getItem(k)
      return v ? (JSON.parse(v) as T) : null
    } catch {
      return null
    }
  },
  set(k: string, v: unknown) {
    try {
      localStorage.setItem(k, JSON.stringify(v))
    } catch {
      // storage full or blocked: analytics just skips
    }
  },
}

function randomId(): string {
  const b = new Uint8Array(16)
  crypto.getRandomValues(b)
  return Array.from(b, (x) => x.toString(36).padStart(2, '0')).join('').slice(0, 24)
}

let anon = store.get<string>(ANON_KEY)
const isNew = !anon
if (!anon) {
  anon = randomId()
  store.set(ANON_KEY, anon)
}
const session = randomId()

export const anonId = () => anon!
export const getAttribution = (): Attribution => store.get<Attribution>(ATTR_KEY) ?? {}

/** Saves where they came from. First touch wins, but a link beats "no link" until they have an account. */
function remember(next: Attribution) {
  const cur = store.get<Attribution>(ATTR_KEY)
  if (cur && (cur.link || cur.utm_source || !(next.link || next.utm_source))) return
  store.set(ATTR_KEY, { ...next, firstSeen: cur?.firstSeen ?? Date.now() })
}

function fromParams(p: URLSearchParams): Attribution {
  const gw = (p.get('gw') ?? '').toLowerCase()
  const s = (k: string) => p.get(k)?.slice(0, 80) || undefined
  return { link: SLUG.test(gw) ? gw : undefined, utm_source: s('utm_source'), utm_medium: s('utm_medium'), utm_campaign: s('utm_campaign') }
}

/** Web: ?gw=<link>&utm_… on the landing URL. Android: the Google Play install referrer (first launch only). */
async function captureAttribution() {
  if (!Capacitor.isNativePlatform()) {
    const url = new URL(window.location.href)
    const a = fromParams(url.searchParams)
    remember(a)
    // Tidy the address bar so a shared or bookmarked URL doesn't carry the tag.
    if (['gw', 'utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term'].some((k) => url.searchParams.has(k))) {
      ;['gw', 'utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term'].forEach((k) => url.searchParams.delete(k))
      history.replaceState(history.state, '', url.pathname + (url.search || '') + url.hash)
    }
    return
  }
  if (!isNew || Capacitor.getPlatform() !== 'android') return remember({})
  try {
    const { InstallReferrer } = await import('@capgo/capacitor-install-referrer')
    const r = await Promise.race([InstallReferrer.getReferrer(), new Promise<null>((ok) => setTimeout(() => ok(null), 2500))])
    const a = r?.referrer ? fromParams(new URLSearchParams(r.referrer)) : {}
    // Play fills in "google-play / organic" for store searches: keep it, it's useful.
    remember(a)
  } catch {
    remember({})
  }
}

/* ---------- Sending ---------- */

interface Queued {
  name: EventName
  at: number
  props?: Record<string, string | number | boolean>
}
let queue: Queued[] = store.get<Queued[]>(QUEUE_KEY) ?? []
let timer: ReturnType<typeof setTimeout> | undefined
let ready: Promise<void> | null = null

export function track(name: EventName, props?: Queued['props']) {
  queue.push({ name, at: Date.now(), props })
  if (queue.length > 200) queue = queue.slice(-200)
  store.set(QUEUE_KEY, queue)
  clearTimeout(timer)
  timer = setTimeout(() => void flush(), name === 'purchase_success' || name === 'sign_up' ? 0 : 1500)
}

let flushing = false
export async function flush(leaving = false) {
  if (flushing || !queue.length || !SUPABASE_URL) return
  flushing = true
  await ready
  const batch = queue.slice(0, 50)
  const body = JSON.stringify({ anon, session, platform: Capacitor.getPlatform(), attribution: getAttribution(), events: batch })
  try {
    let auth: string | undefined
    if (!leaving) {
      const sb = await getSupabase()
      auth = sb ? (await sb.auth.getSession()).data.session?.access_token : undefined
    }
    const res = await fetch(ENDPOINT, {
      method: 'POST',
      keepalive: true,
      headers: { 'Content-Type': 'application/json', apikey: SUPABASE_ANON_KEY, ...(auth ? { Authorization: `Bearer ${auth}` } : {}) },
      body,
    })
    if (res.ok || res.status === 400) {
      queue = queue.slice(batch.length)
      store.set(QUEUE_KEY, queue)
    }
  } catch {
    // Offline: the queue is kept and sent next time.
  } finally {
    flushing = false
  }
  if (queue.length && !leaving) timer = setTimeout(() => void flush(), 5000)
}

/** Call once at startup. */
export function startAnalytics() {
  ready = captureAttribution()
  if (isNew) track('first_open')
  track('app_open')
  let hiddenAt = 0
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
      hiddenAt = Date.now()
      void flush(true)
    } else if (hiddenAt && Date.now() - hiddenAt > 30 * 60e3) {
      // back after half an hour or more counts as another visit
      track('app_open')
    }
  })
}
