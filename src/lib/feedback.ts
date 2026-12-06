// In-app bug reports and feature requests. Sent to Gramwell's own `feedback` Edge Function (no third-party service),
// which saves them for the admin dashboard and emails the admins. Works without an account or subscription.
import { Capacitor } from '@capacitor/core'
import { App } from '@capacitor/app'
import { SUPABASE_ANON_KEY, SUPABASE_URL } from './config'
import { getSupabase } from './sync'
import { anonId } from './analytics'

export type FeedbackKind = 'bug' | 'feature'
/** Where the form was opened. */
export type FeedbackSource = 'settings' | 'paywall' | 'sign-in'

export interface FeedbackContext {
  appVersion: string
  platform: string
  os: string
  device: string
  source: FeedbackSource
  screen: string
  viewport: string
  locale: string
}

interface UAData {
  platform?: string
  mobile?: boolean
  getHighEntropyValues?: (hints: string[]) => Promise<{ model?: string; platformVersion?: string; platform?: string }>
}

/** App version, platform, OS and phone model: what's needed to reproduce a bug. Nothing else about the device. */
export async function feedbackContext(source: FeedbackSource): Promise<FeedbackContext> {
  const ua = navigator.userAgent
  let appVersion = `web ${__BUILD_TIME__.slice(0, 16).replace('T', ' ')}`
  if (Capacitor.isNativePlatform()) {
    try {
      const info = await App.getInfo()
      appVersion = `${info.version} (${info.build})`
    } catch {
      // keep the build time
    }
  }
  let os = ''
  let device = ''
  const android = ua.match(/Android ([\d.]+)(?:; ([^;)]+?))?(?: Build\/[^;)]*)?[;)]/)
  if (android) {
    os = `Android ${android[1]}`
    if (android[2] && android[2] !== 'K' && !/^wv$/.test(android[2])) device = android[2].trim()
  } else if (/iPhone|iPad/.test(ua)) {
    os = `iOS ${(ua.match(/OS ([\d_]+)/)?.[1] ?? '').replace(/_/g, '.')}`
    device = /iPad/.test(ua) ? 'iPad' : 'iPhone'
  } else if (/Windows/.test(ua)) os = 'Windows'
  else if (/Mac OS X/.test(ua)) os = 'macOS'
  else if (/Linux/.test(ua)) os = 'Linux'
  // Chrome and Android's WebView give the real model and OS version here (the user agent is often trimmed).
  const uad = (navigator as Navigator & { userAgentData?: UAData }).userAgentData
  if (uad?.getHighEntropyValues) {
    try {
      const h = await uad.getHighEntropyValues(['model', 'platformVersion'])
      if (h.model) device = h.model
      if (h.platform === 'Android' && h.platformVersion) os = `Android ${h.platformVersion.replace(/\.0(\.0)?$/, '')}`
    } catch {
      // fine without it
    }
  }
  const browser = /Edg\//.test(ua) ? 'Edge' : /Firefox\//.test(ua) ? 'Firefox' : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : ''
  if (!Capacitor.isNativePlatform() && browser) device = device ? `${device}, ${browser}` : browser
  return {
    appVersion,
    platform: Capacitor.isNativePlatform() ? Capacitor.getPlatform() : 'web',
    os,
    device,
    source,
    screen: window.location.hash.slice(1).split('?')[0] || (source === 'settings' ? 'settings' : source),
    viewport: `${window.innerWidth}x${window.innerHeight}`,
    locale: navigator.language || '',
  }
}

/** Shrinks a picked image to a JPEG of at most 1600 px on its long side, as a data URL. */
export async function shrinkImage(file: File): Promise<string> {
  const url = URL.createObjectURL(file)
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const i = new Image()
      i.onload = () => resolve(i)
      i.onerror = () => reject(new Error("That image couldn't be opened. Try a screenshot (PNG or JPEG)."))
      i.src = url
    })
    const scale = Math.min(1, 1600 / Math.max(img.naturalWidth, img.naturalHeight))
    const canvas = document.createElement('canvas')
    canvas.width = Math.round(img.naturalWidth * scale)
    canvas.height = Math.round(img.naturalHeight * scale)
    canvas.getContext('2d')!.drawImage(img, 0, 0, canvas.width, canvas.height)
    return canvas.toDataURL('image/jpeg', 0.82)
  } finally {
    URL.revokeObjectURL(url)
  }
}

export async function sendFeedback(r: { kind: FeedbackKind; message: string; email?: string; screenshot?: string; source: FeedbackSource }): Promise<void> {
  if (!navigator.onLine) throw new Error("You're offline. Connect to the internet and try again; what you wrote is still here.")
  const sb = await getSupabase()
  const token = sb ? (await sb.auth.getSession()).data.session?.access_token : undefined
  const res = await fetch(`${SUPABASE_URL}/functions/v1/feedback`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      apikey: SUPABASE_ANON_KEY,
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify({
      kind: r.kind,
      message: r.message,
      email: r.email,
      screenshot: r.screenshot,
      anon: anonId(),
      context: await feedbackContext(r.source),
    }),
  }).catch(() => null)
  if (!res) throw new Error("We couldn't reach Gramwell. Check your connection and try again.")
  if (!res.ok) {
    const j = (await res.json().catch(() => null)) as { error?: string } | null
    throw new Error(j?.error || 'Something went wrong. Please try again.')
  }
}
