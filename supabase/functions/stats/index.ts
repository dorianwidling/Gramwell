// Read-only stats API for Dorian's own tools (e.g. the Mac app that matches Reels to results).
// GET /functions/v1/stats?from=2026-12-01&to=2026-12-09&tz=America/Toronto&link=reel-tofu&format=json|csv
// Auth: "Authorization: Bearer <key>" (or "x-api-key: <key>"), where the key is one of the comma-separated
// STATS_API_KEYS function secrets (set from the GitHub secret of the same name). Numbers per short link and day
// only: no names, emails or anything about one person. See STATS-API.md.
import { admin } from '../_shared/pro.ts'

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } })

const DATE = /^\d{4}-\d{2}-\d{2}$/
const SLUG = /^[a-z0-9][a-z0-9-]{0,39}$|^\(none\)$/

export function keys(raw: string | undefined): string[] {
  return (raw ?? '')
    .split(/[\s,;]+/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 32)
}

async function sha(s: string): Promise<Uint8Array> {
  return new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)))
}

/** Compares the hashes, so the time taken doesn't give away how much of a key was right. */
export async function keyOk(given: string, allowed: string[]): Promise<boolean> {
  if (!given) return false
  const g = await sha(given)
  let ok = false
  for (const k of allowed) {
    const h = await sha(k)
    let diff = 0
    for (let i = 0; i < h.length; i++) diff |= h[i] ^ g[i]
    if (diff === 0) ok = true
  }
  return ok
}

const day = (d: Date, tz: string) => new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d)

/** Works out the date range: `from` and `to` are whole days in `tz`, both included. Default: the last 30 days. */
export function params(url: URL): { from: string; to: string; tz: string; link: string | null; format: 'json' | 'csv' } | { error: string } {
  let tz = url.searchParams.get('tz') || 'UTC'
  try {
    new Intl.DateTimeFormat('en', { timeZone: tz })
  } catch {
    return { error: `Unknown time zone "${tz}". Use one like America/Toronto.` }
  }
  const q = (k: string) => url.searchParams.get(k) ?? ''
  const to = q('to') || day(new Date(), tz)
  const from = q('from') || day(new Date(Date.parse(to + 'T12:00:00Z') - 29 * 864e5), 'UTC')
  if (!DATE.test(from) || !DATE.test(to) || isNaN(Date.parse(from)) || isNaN(Date.parse(to))) return { error: 'Dates must look like 2026-12-09.' }
  if (from > to) return { error: '"from" is after "to".' }
  if (Date.parse(to) - Date.parse(from) > 731 * 864e5) return { error: 'At most two years at a time.' }
  const link = q('link').trim().toLowerCase() || null
  if (link && !SLUG.test(link)) return { error: 'Unknown link name.' }
  const format = q('format') === 'csv' ? 'csv' : 'json'
  tz = tz.trim()
  return { from, to, tz, link, format }
}

const COLS = ['date', 'link', 'clicks', 'uniqueClicks', 'visitors', 'signups', 'trials', 'newPaid', 'trialCancels', 'paidCancels', 'revenueUsd', 'proceedsUsd'] as const

export function toCsv(daily: Record<string, unknown>[]): string {
  const cell = (v: unknown) => {
    const s = v === null || v === undefined ? '' : String(v)
    // Quote anything with a comma, quote or line break, and stop spreadsheets reading a cell as a formula.
    const safe = /^[=+\-@]/.test(s) && isNaN(Number(s)) ? `'${s}` : s
    return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe
  }
  return [COLS.join(','), ...daily.map((r) => COLS.map((c) => cell(r[c])).join(','))].join('\r\n') + '\r\n'
}

if (import.meta.main) {
  Deno.serve(async (req) => {
    if (req.method !== 'GET') return json({ error: 'Use GET' }, 405)
    const allowed = keys(Deno.env.get('STATS_API_KEYS'))
    if (!allowed.length) return json({ error: 'The stats API is off. Add a STATS_API_KEYS GitHub secret and re-run "Deploy Supabase".' }, 503)
    const given = (req.headers.get('x-api-key') ?? req.headers.get('Authorization')?.replace(/^Bearer\s+/i, '') ?? '').trim()
    if (!(await keyOk(given, allowed))) return json({ error: 'Wrong or missing API key.' }, 401)

    const url = new URL(req.url)
    if (url.pathname.endsWith('/health')) return json({ ok: true })
    const p = params(url)
    if ('error' in p) return json({ error: p.error }, 400)

    const { data, error } = await admin.rpc('stats_export', { p_from: p.from, p_to: p.to, p_tz: p.tz, p_link: p.link })
    if (error) {
      console.error('stats_export', error)
      return json({ error: 'Could not load the stats. Try again in a minute.' }, 500)
    }
    const out = data as { links: unknown[]; daily: Record<string, unknown>[] }
    if (p.format === 'csv') {
      return new Response(toCsv(out.daily), {
        headers: {
          'Content-Type': 'text/csv; charset=utf-8',
          'Content-Disposition': `attachment; filename="gramwell-stats-${p.from}-to-${p.to}.csv"`,
          'Cache-Control': 'no-store',
        },
      })
    }
    return json({
      range: { from: p.from, to: p.to, tz: p.tz, link: p.link },
      generatedAt: new Date().toISOString(),
      currency: 'USD',
      links: out.links,
      daily: out.daily,
    })
  })
}
