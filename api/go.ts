// gramwell.app/go/<slug>: the short-link redirect (vercel.json rewrites /go/<slug> here).
// Records the click in Supabase (country, device, in-app browser and a daily one-way visitor hash, never the IP),
// then sends the person on. Links to gramwell.app carry ?gw=<slug> so the visit, sign-up, trial and payment
// are credited to the link. Links to Google Play carry it in the install referrer, which the Android app reads.
// A gramwell.app destination with ?android=play is a split link: Android phones go straight to the Google Play
// listing (credited through the install referrer), everyone else to that gramwell.app page.

const SUPABASE_URL = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || 'https://fsqjsjowifgstdvwxdfh.supabase.co'
const SUPABASE_KEY = process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY || 'sb_publishable_GlmxRKGnoOOdhqK42aqGKg_2EKLK74f'
const HOME = 'https://gramwell.app/'
const PLAY = 'https://play.google.com/store/apps/details?id=app.gramwell'

declare const process: { env: Record<string, string | undefined> }

export function withAttribution(destination: string, slug: string): string {
  let url: URL
  try {
    url = new URL(destination)
  } catch {
    return HOME
  }
  const host = url.hostname.replace(/^www\./, '')
  if (host === 'gramwell.app' || host.endsWith('.gramwell.app')) {
    url.searchParams.set('gw', slug)
  } else if (host === 'play.google.com' && url.pathname.startsWith('/store/apps/details')) {
    const ref = new URLSearchParams(url.searchParams.get('referrer') ?? '')
    ref.set('gw', slug)
    if (!ref.has('utm_source')) ref.set('utm_source', 'gramwell-link')
    url.searchParams.set('referrer', ref.toString())
  }
  return url.toString()
}

/** Resolves a split link (?android=play on a gramwell.app address) for this visitor's device. */
export function forDevice(destination: string, userAgent: string): string {
  let url: URL
  try {
    url = new URL(destination)
  } catch {
    return destination
  }
  const host = url.hostname.replace(/^www\./, '')
  if (!(host === 'gramwell.app' || host.endsWith('.gramwell.app')) || url.searchParams.get('android') !== 'play') return destination
  if (/Android/i.test(userAgent)) return PLAY
  url.searchParams.delete('android')
  return url.toString()
}

function redirect(to: string) {
  return new Response(null, { status: 302, headers: { Location: to, 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' } })
}

export async function GET(request: Request): Promise<Response> {
  const url = new URL(request.url)
  const slug = (url.searchParams.get('slug') ?? url.pathname.split('/').filter(Boolean).pop() ?? '').toLowerCase()
  if (!/^[a-z0-9][a-z0-9-]{0,39}$/.test(slug)) return redirect(HOME)
  const h = request.headers
  const ip = h.get('x-real-ip') || (h.get('x-forwarded-for') ?? '').split(',')[0].trim()
  try {
    const res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/record_link_click`, {
      method: 'POST',
      headers: { apikey: SUPABASE_KEY, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        p_slug: slug,
        p_ip: ip,
        p_ua: h.get('user-agent') ?? '',
        p_country: h.get('x-vercel-ip-country') ?? '',
        p_referrer: h.get('referer') ?? '',
      }),
      signal: AbortSignal.timeout(2500),
    })
    if (!res.ok) throw new Error(`record_link_click ${res.status}`)
    const out = (await res.json()) as { destination?: string } | null
    // Unknown or archived link: just the home page.
    return redirect(out?.destination ? withAttribution(forDevice(out.destination, h.get('user-agent') ?? ''), slug) : HOME)
  } catch (e) {
    console.error(e)
    // Never strand someone because the database was slow: send them to the app, still credited to the link.
    return redirect(withAttribution(/Android/i.test(h.get('user-agent') ?? '') ? PLAY : HOME, slug))
  }
}
