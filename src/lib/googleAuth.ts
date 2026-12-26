// "Continue with Google".
// - Android: Google's own account picker (Credential Manager) via @capgo/capacitor-social-login,
//   then the ID token is handed to Supabase. No browser round trip.
// - Web: Supabase's Google OAuth redirect.
// Both need GOOGLE_WEB_CLIENT_ID in brand.config.json (the *Web* client ID from Google Cloud).
import { SocialLogin } from '@capgo/capacitor-social-login'
import { GOOGLE_WEB_CLIENT_ID, isNativeApp } from './brand'
import { getSupabase } from './sync'

/**
 * The app whose built-in browser this page is open in (Instagram, Facebook, TikTok...), or null in a normal browser.
 * Google refuses to sign people in inside those ("Error 403: disallowed_useragent"), so the button is left out there.
 */
export function inAppBrowser(ua = navigator.userAgent): string | null {
  if (isNativeApp()) return null
  if (/instagram/i.test(ua)) return 'Instagram'
  if (/barcelona/i.test(ua)) return 'Threads'
  if (/fban|fbav|fb_iab/i.test(ua)) return 'Facebook'
  if (/musical_ly|bytedancewebview|tiktok/i.test(ua)) return 'TikTok'
  if (/snapchat/i.test(ua)) return 'Snapchat'
  if (/linkedinapp/i.test(ua)) return 'LinkedIn'
  return null
}

export const googleAvailable = () => !!GOOGLE_WEB_CLIENT_ID && !inAppBrowser()

let initialized = false

async function sha256Hex(s: string) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s))
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

/**
 * Signs in with Google. Resolves true once there is a Supabase session (Android),
 * or never on the web, where the page navigates to Google and comes back signed in.
 * Resolves false if the person closed the picker.
 */
export async function signInWithGoogle(): Promise<boolean> {
  const sb = await getSupabase()
  if (!sb) throw new Error('Sign-in is not set up in this build.')

  if (!isNativeApp()) {
    const { error } = await sb.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: `${window.location.origin}/app` } })
    if (error) throw error
    return new Promise(() => {}) // the page is leaving for Google
  }

  if (!initialized) {
    await SocialLogin.initialize({ google: { webClientId: GOOGLE_WEB_CLIENT_ID } })
    initialized = true
  }
  // Google puts the hashed nonce in the token; Supabase hashes the raw one and checks they match.
  const rawNonce = crypto.randomUUID()
  let idToken: string | null = null
  try {
    const res = await SocialLogin.login({ provider: 'google', options: { nonce: await sha256Hex(rawNonce) } })
    idToken = res.result.responseType === 'online' ? res.result.idToken : null
  } catch (e) {
    const m = String((e as Error)?.message ?? e)
    if (/cancel/i.test(m)) return false
    throw new Error(`Google sign-in didn't work: ${m}`)
  }
  if (!idToken) throw new Error("Google didn't return an ID token. Please try again.")
  const { error } = await sb.auth.signInWithIdToken({ provider: 'google', token: idToken, nonce: rawNonce })
  if (error) throw error
  return true
}
