// The private analytics dashboard's backend (gramwell.app/admin). Only the accounts listed in the
// ADMIN_EMAILS function secret (comma-separated, set from the GitHub secret of the same name) get anything back.
import { admin, userFromRequest } from '../_shared/pro.ts'
import { admins } from '../_shared/admins.ts'

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } })

const SLUG = /^[a-z0-9][a-z0-9-]{0,39}$/
const CHANNELS = new Set(['ig-bio', 'ig-story', 'ig-reel', 'ig-post', 'ig-dm', 'ig-ad', 'email', 'qr', 'other'])
const FEEDBACK_STATUS = new Set(['new', 'in_progress', 'done'])
const RESERVED = new Set(['admin', 'api', 'go', 'app', 'www', 'privacy', 'terms'])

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
      const [main, sources, ai, fb] = await Promise.all([
        admin.rpc('analytics_report', { ...r, p_link: typeof b.link === 'string' && b.link ? b.link : null, p_platform: platform, p_sandbox: b.sandbox === true }),
        // Funnel by source and AI costs cover everyone, whatever link is picked in the filters.
        admin.rpc('analytics_sources', { p_from: r.p_from, p_to: r.p_to, p_platform: platform, p_sandbox: b.sandbox === true }),
        admin.rpc('analytics_ai_costs', { ...r, p_sandbox: b.sandbox === true }),
        // New bug reports and feature requests, for the badge on the Feedback tab.
        admin.from('feedback_reports').select('id', { count: 'exact', head: true }).eq('status', 'new'),
      ])
      if (main.error) return json({ error: main.error.message }, 500)
      // If the newer reports fail (migration not applied yet), the rest of the dashboard still loads.
      if (sources.error) console.error('analytics_sources', sources.error)
      if (ai.error) console.error('analytics_ai_costs', ai.error)
      return json({ ...main.data, sources: sources.data ?? null, ai: ai.data ?? null, feedbackNew: fb.error ? null : (fb.count ?? 0) })
    }
    case 'link':
      if (typeof b.slug !== 'string') return json({ error: 'Which link?' }, 400)
      return rpc('analytics_link', { p_slug: b.slug, ...range(b) })
    case 'person':
      if (typeof b.email !== 'string' || !b.email.includes('@')) return json({ error: 'Enter an email address.' }, 400)
      return rpc('analytics_person', { p_email: b.email })
    case 'mark-internal': {
      // "One of us": leaves the account, and every device it signed in on, out of the numbers (or counts it again).
      if (typeof b.email !== 'string' || !b.email.includes('@') || typeof b.internal !== 'boolean') return json({ error: 'Which account?' }, 400)
      const { data, error } = await admin.from('contact_profiles').update({ internal: b.internal }).eq('email', b.email.trim()).select('user_id')
      if (error) return json({ error: error.message }, 500)
      return data.length ? json({ ok: true }) : json({ error: 'No account with that email.' }, 404)
    }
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
    case 'feedback': {
      // Newest first. Every status's count comes back too, for the filter tabs.
      const status = typeof b.status === 'string' && FEEDBACK_STATUS.has(b.status) ? b.status : null
      const kind = b.kind === 'bug' || b.kind === 'feature' ? b.kind : null
      let q = admin.from('feedback_reports').select('*').order('at', { ascending: false }).limit(300)
      if (status) q = q.eq('status', status)
      if (kind) q = q.eq('kind', kind)
      const [list, ...counts] = await Promise.all([
        q,
        ...[...FEEDBACK_STATUS].map((s) => {
          let c = admin.from('feedback_reports').select('id', { count: 'exact', head: true }).eq('status', s)
          if (kind) c = c.eq('kind', kind)
          return c
        }),
      ])
      if (list.error) return json({ error: list.error.message }, 500)
      const rows = (list.data ?? []) as { screenshot_path: string | null }[]
      const paths = rows.map((r) => r.screenshot_path).filter((p): p is string => !!p)
      const urls: Record<string, string> = {}
      if (paths.length) {
        const { data } = await admin.storage.from('feedback').createSignedUrls(paths, 3600)
        for (const u of data ?? []) if (u.path && u.signedUrl) urls[u.path] = u.signedUrl
      }
      return json({
        rows: rows.map((r) => ({ ...r, screenshot_url: r.screenshot_path ? (urls[r.screenshot_path] ?? null) : null })),
        counts: Object.fromEntries([...FEEDBACK_STATUS].map((s, i) => [s, counts[i].count ?? 0])),
      })
    }
    case 'feedback-update': {
      const id = Number(b.id)
      if (!Number.isInteger(id)) return json({ error: 'Which report?' }, 400)
      const patch: Record<string, unknown> = { updated_at: new Date().toISOString() }
      if (typeof b.status === 'string') {
        if (!FEEDBACK_STATUS.has(b.status)) return json({ error: 'Unknown status' }, 400)
        patch.status = b.status
      }
      if (typeof b.note === 'string') patch.note = b.note.trim().slice(0, 2000) || null
      const { error } = await admin.from('feedback_reports').update(patch).eq('id', id)
      return error ? json({ error: error.message }, 500) : json({ ok: true })
    }
    case 'feedback-delete': {
      const id = Number(b.id)
      if (!Number.isInteger(id)) return json({ error: 'Which report?' }, 400)
      const { data } = await admin.from('feedback_reports').select('screenshot_path').eq('id', id).maybeSingle()
      if (data?.screenshot_path) await admin.storage.from('feedback').remove([data.screenshot_path])
      const { error } = await admin.from('feedback_reports').delete().eq('id', id)
      return error ? json({ error: error.message }, 500) : json({ ok: true })
    }
    default:
      return json({ error: 'Unknown action' }, 400)
  }
})
