// Bug reports and feature requests from the app (Settings → Help & feedback, the paywall, the sign-in screen).
// Works with or without an account and without a subscription, so anyone stuck can still tell us.
// Saves the report (and an optional screenshot, in the private `feedback` bucket), then emails the admins through Amazon SES.
import { admin, userFromRequest } from '../_shared/pro.ts'
import { admins, parseEmails } from '../_shared/admins.ts'
import { emailConfigured, sendEmail } from '../_shared/email.ts'

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } })

const ID = /^[A-Za-z0-9_-]{8,64}$/
const EMAIL = /^[^\s@<>]{1,64}@[^\s@<>]{1,190}\.[a-z]{2,}$/i
const MAX_IMAGE = 4 * 1024 * 1024
const IMAGE_TYPES: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' }
// Per 24 hours: plenty for real reports, not enough to flood the inbox.
const PER_PERSON = 10
const PER_INSTALL_SIGNED_OUT = 5
const SIGNED_OUT_TOTAL = 100

const clip = (v: unknown, n: number) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, n) : null)

interface Body {
  kind?: string
  message?: string
  email?: string
  anon?: string
  screenshot?: string // data:image/...;base64,...
  context?: Record<string, unknown>
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS })
  if (req.method !== 'POST') return json({ error: 'Use POST' }, 405)
  const b = (await req.json().catch(() => null)) as Body | null
  if (!b) return json({ error: 'Something went wrong. Please try again.' }, 400)

  const kind = b.kind === 'feature' ? 'feature' : b.kind === 'bug' ? 'bug' : null
  const message = clip(b.message, 4000)
  if (!kind || !message || message.length < 3) return json({ error: 'Please write a few words about it.' }, 400)

  const user = req.headers.get('Authorization') ? await userFromRequest(req).catch(() => null) : null
  const anon = typeof b.anon === 'string' && ID.test(b.anon) ? b.anon : null
  const typed = clip(b.email, 254)
  if (typed && !EMAIL.test(typed)) return json({ error: "That email address doesn't look right." }, 400)
  const email = user?.email ?? typed

  // Rate limits (no IP addresses are stored or used).
  const since = new Date(Date.now() - 864e5).toISOString()
  const count = async (col: string, val: string | null) => {
    let q = admin.from('feedback_reports').select('id', { count: 'exact', head: true }).gte('at', since)
    q = val === null ? q.is(col, null) : q.eq(col, val)
    const { count } = await q
    return count ?? 0
  }
  if (user) {
    if ((await count('user_id', user.id)) >= PER_PERSON) return json({ error: "You've sent a lot of reports today. Thanks! Please try again tomorrow." }, 429)
  } else {
    if (!anon) return json({ error: 'Something went wrong. Please try again.' }, 400)
    const [mine, all] = await Promise.all([count('anon_id', anon), count('user_id', null)])
    if (mine >= PER_INSTALL_SIGNED_OUT || all >= SIGNED_OUT_TOTAL) return json({ error: 'Too many reports right now. Please try again tomorrow.' }, 429)
  }

  // Optional screenshot.
  let screenshotPath: string | null = null
  if (typeof b.screenshot === 'string' && b.screenshot) {
    const m = b.screenshot.match(/^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/)
    if (!m) return json({ error: "The screenshot couldn't be read. Try another image, or send without it." }, 400)
    let bytes: Uint8Array
    try {
      bytes = Uint8Array.from(atob(m[2]), (c) => c.charCodeAt(0))
    } catch {
      return json({ error: "The screenshot couldn't be read. Try another image, or send without it." }, 400)
    }
    if (bytes.length > MAX_IMAGE) return json({ error: 'The screenshot is too large. Try a smaller one.' }, 400)
    const path = `${new Date().toISOString().slice(0, 7)}/${crypto.randomUUID()}.${IMAGE_TYPES[m[1]]}`
    const { error } = await admin.storage.from('feedback').upload(path, bytes, { contentType: m[1], upsert: false })
    if (error) console.error('feedback screenshot upload failed', error)
    else screenshotPath = path
  }

  const c = b.context ?? {}
  let planStatus: string | null = user ? 'none' : 'signed-out'
  if (user) {
    const { data } = await admin.from('subscriber_state').select('status').eq('user_id', user.id).maybeSingle()
    if (data?.status) planStatus = data.status as string
    else {
      const { data: sub } = await admin.from('subscriptions').select('source, expires_at').eq('user_id', user.id).maybeSingle()
      if (sub && (!sub.expires_at || new Date(sub.expires_at) > new Date())) planStatus = sub.source === 'comp' ? 'comp' : 'active'
    }
  }
  const row = {
    user_id: user?.id ?? null,
    email,
    anon_id: anon,
    kind,
    message,
    screenshot_path: screenshotPath,
    app_version: clip(c.appVersion, 60),
    platform: clip(c.platform, 20),
    os: clip(c.os, 60),
    device: clip(c.device, 80),
    source: clip(c.source, 30),
    screen: clip(c.screen, 40),
    viewport: clip(c.viewport, 20),
    locale: clip(c.locale, 20),
    plan_status: planStatus,
  }
  const { data: saved, error } = await admin.from('feedback_reports').insert(row).select('id').single()
  if (error || !saved) {
    console.error('feedback insert failed', error)
    if (screenshotPath) await admin.storage.from('feedback').remove([screenshotPath])
    return json({ error: "We couldn't send that. Please try again in a minute." }, 500)
  }

  // Email the admins. The report is already saved, so a failed email never loses it (the dashboard shows it either way).
  const to = parseEmails(Deno.env.get('FEEDBACK_NOTIFY_EMAILS')).length ? parseEmails(Deno.env.get('FEEDBACK_NOTIFY_EMAILS')) : admins()
  if (to.length && emailConfigured()) {
    try {
      let shot: string | null = null
      if (screenshotPath) {
        const { data } = await admin.storage.from('feedback').createSignedUrl(screenshotPath, 7 * 24 * 3600)
        shot = data?.signedUrl ?? null
      }
      await sendEmail({ to, ...renderEmail(saved.id, row, shot), replyTo: email ?? undefined })
      await admin.from('feedback_reports').update({ emailed_at: new Date().toISOString() }).eq('id', saved.id)
    } catch (e) {
      console.error('feedback email failed', e)
      await admin
        .from('feedback_reports')
        .update({ email_error: String((e as Error).message ?? e).slice(0, 500) })
        .eq('id', saved.id)
    }
  }
  return json({ ok: true, id: saved.id })
})

const esc = (s: string) => s.replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]!)

function renderEmail(id: number, r: Record<string, string | null>, shot: string | null) {
  const label = r.kind === 'bug' ? 'Bug report' : 'Feature request'
  const first = (r.message ?? '').replace(/\s+/g, ' ')
  const subject = `[Gramwell] ${label}: ${first.length > 70 ? first.slice(0, 67) + '…' : first}`
  const dash = `${(Deno.env.get('APP_URL') || 'https://gramwell.app').replace(/\/$/, '')}/admin#feedback`
  const facts: [string, string | null][] = [
    ['From', r.email ?? (r.user_id ? 'Signed in (no email)' : 'Signed out, no email given')],
    ['Subscription', r.plan_status],
    ['App version', r.app_version],
    ['Device', [r.device, r.os].filter(Boolean).join(' · ') || null],
    ['Platform', r.platform],
    ['Sent from', [r.source, r.screen && r.screen !== r.source ? `${r.screen} tab` : null].filter(Boolean).join(', ') || null],
    ['Screen size', r.viewport],
    ['Language', r.locale],
    ['Report', `#${id}`],
  ]
  const shown = facts.filter(([, v]) => v)
  const text = [
    `${label} #${id}`,
    '',
    r.message,
    '',
    ...shown.map(([k, v]) => `${k}: ${v}`),
    shot ? `Screenshot (link works for 7 days): ${shot}` : '',
    '',
    r.email ? 'Reply to this email to answer them directly.' : '',
    `Open the dashboard: ${dash}`,
  ]
    .filter((l, i, a) => l !== '' || a[i - 1] !== '')
    .join('\n')
  const html = `<div style="font:15px/1.5 -apple-system,Segoe UI,sans-serif;color:#1a1a17;max-width:600px">
<p style="margin:0 0 4px;color:#67645c;font-size:13px">${label} #${id}</p>
<div style="white-space:pre-wrap;background:#f6f4ef;border-radius:10px;padding:14px 16px;margin:0 0 16px">${esc(r.message ?? '')}</div>
<table style="font-size:13.5px;border-collapse:collapse">${shown.map(([k, v]) => `<tr><td style="color:#67645c;padding:2px 14px 2px 0;vertical-align:top">${esc(k)}</td><td>${esc(v!)}</td></tr>`).join('')}</table>
${shot ? `<p><a href="${esc(shot)}"><img src="${esc(shot)}" alt="Screenshot" style="max-width:280px;border-radius:10px;border:1px solid #e3e0d8"></a><br><span style="color:#67645c;font-size:12px">Screenshot link works for 7 days; it's always in the dashboard.</span></p>` : ''}
<p style="font-size:13.5px">${r.email ? 'Reply to this email to answer them directly. · ' : ''}<a href="${dash}" style="color:#2f5d50">Open in the dashboard</a></p>
</div>`
  return { subject, text, html }
}
