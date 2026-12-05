// The private analytics dashboard's backend (gramwell.app/admin). Only the accounts listed in the
// ADMIN_EMAILS function secret (comma-separated, set from the GitHub secret of the same name) get anything back.
import { admin, userFromRequest } from '../_shared/pro.ts'

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } })

const SLUG = /^[a-z0-9][a-z0-9-]{0,39}$/
const CHANNELS = new Set(['ig-bio', 'ig-story', 'ig-reel', 'ig-post', 'ig-dm', 'ig-ad', 'email', 'qr', 'other'])
const RESERVED = new Set(['admin', 'api', 'go', 'app', 'www', 'privacy', 'terms'])

function admins(): string[] {
  // Commas, semicolons, spaces or line breaks between emails all work; stray quotes are ignored.
  return (Deno.env.get('ADMIN_EMAILS') ?? '')
    .replace(/^\s*ADMIN_EMAILS\s*=/i, '')
    .split(/[\s,;]+/)
    .map((s) => s.replace(/^["'<]+|["'>]+$/g, '').trim().toLowerCase())
    .filter((s) => s.includes('@'))
}

function range(b: Record<string, unknown>) {
  const to = typeof b.to === 'string' && !isNaN(Date.parse(b.to)) ? new Date(b.to) : new Date()
  const from = typeof b.from === 'string' && !isNaN(Date.parse(b.from)) ? new Date(b.from) : new Date(to.getTime() - 30 * 864e5)
  // At most two years per report.
  if (to.getTime() - from.getTime() > 731 * 864e5) from.setTime(to.getTime() - 731 * 864e5)
  let tz = typeof b.tz === 'string' ? b.tz : 'UTC'
  try {
    new Intl.DateTimeFormat('en', { timeZone: tz })
  } catch {
    tz = 'UTC'
  }
  return { p_from: from.toISOString(), p_to: to.toISOString(), p_tz: tz }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS })
  if (req.method !== 'POST') return json({ error: 'Use POST' }, 405)
  const user = await userFromRequest(req)
  if (!user) return json({ error: 'Please sign in.' }, 401)
  const list = admins()
  if (!list.length) return json({ error: 'No admins are set up yet. Add your email to the ADMIN_EMAILS GitHub secret and re-run "Deploy Supabase".' }, 403)
  if (!user.email || !list.includes(user.email.toLowerCase())) return json({ error: `${user.email ?? 'This account'} isn't an admin.` }, 403)

  const b = (await req.json().catch(() => ({}))) as Record<string, unknown>
  const rpc = async (fn: string, args: Record<string, unknown>) => {
    const { data, error } = await admin.rpc(fn, args)
    return error ? json({ error: error.message }, 500) : json(data)
  }

  switch (b.action) {
    case 'whoami':
      return json({ email: user.email })
    case 'report': {
      const r = range(b)
      const platform = typeof b.platform === 'string' && b.platform ? b.platform : null
      const [main, sources, ai] = await Promise.all([
        admin.rpc('analytics_report', { ...r, p_link: typeof b.link === 'string' && b.link ? b.link : null, p_platform: platform, p_sandbox: b.sandbox === true }),
        // Funnel by source and AI costs cover everyone, whatever link is picked in the filters.
        admin.rpc('analytics_sources', { p_from: r.p_from, p_to: r.p_to, p_platform: platform, p_sandbox: b.sandbox === true }),
        admin.rpc('analytics_ai_costs', { ...r, p_sandbox: b.sandbox === true }),
      ])
      if (main.error) return json({ error: main.error.message }, 500)
      // If the newer reports fail (migration not applied yet), the rest of the dashboard still loads.
      if (sources.error) console.error('analytics_sources', sources.error)
      if (ai.error) console.error('analytics_ai_costs', ai.error)
      return json({ ...main.data, sources: sources.data ?? null, ai: ai.data ?? null })
    }
    case 'link':
      if (typeof b.slug !== 'string') return json({ error: 'Which link?' }, 400)
      return rpc('analytics_link', { p_slug: b.slug, ...range(b) })
    case 'person':
      if (typeof b.email !== 'string' || !b.email.includes('@')) return json({ error: 'Enter an email address.' }, 400)
      return rpc('analytics_person', { p_email: b.email })
    case 'save-link': {
      const slug = String(b.slug ?? '').trim().toLowerCase()
      const destination = String(b.destination ?? '').trim()
      if (!SLUG.test(slug) || RESERVED.has(slug)) return json({ error: 'Use 1 to 40 lowercase letters, numbers or dashes.' }, 400)
      try {
        if (new URL(destination).protocol !== 'https:') throw new Error()
      } catch {
        return json({ error: 'The destination must be a full https:// address.' }, 400)
      }
      const row = {
        slug,
        destination,
        label: typeof b.label === 'string' ? b.label.trim().slice(0, 80) || null : null,
        channel: typeof b.channel === 'string' && CHANNELS.has(b.channel) ? b.channel : 'other',
        campaign: typeof b.campaign === 'string' ? b.campaign.trim().slice(0, 60) || null : null,
        archived: b.archived === true,
      }
      const q = b.create === true ? admin.from('short_links').insert(row) : admin.from('short_links').update(row).eq('slug', slug)
      const { error } = await q
      if (error) return json({ error: error.code === '23505' ? `gramwell.app/go/${slug} is taken. Pick another name.` : error.message }, 400)
      return json({ ok: true, slug })
    }
    default:
      return json({ error: 'Unknown action' }, 400)
  }
})
