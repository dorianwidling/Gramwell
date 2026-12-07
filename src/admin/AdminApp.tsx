import { useCallback, useEffect, useState } from 'react'
import { BarChart3, DollarSign, Filter, Link2, LogOut, MessageSquare, RefreshCw, Sparkles, UserX, Users } from 'lucide-react'
import { api, DEMO, sb, type Filters, type Report } from './api'
import { Overview } from './Overview'
import { FunnelPage } from './FunnelPage'
import { LinksPage } from './LinksPage'
import { RevenuePage } from './RevenuePage'
import { ChurnPage } from './ChurnPage'
import { PeoplePage } from './PeoplePage'
import { CostsPage } from './CostsPage'
import { FeedbackPage } from './FeedbackPage'

const TABS = [
  { id: 'overview', label: 'Overview', icon: BarChart3 },
  { id: 'funnel', label: 'Funnel', icon: Filter },
  { id: 'links', label: 'Links & QR', icon: Link2 },
  { id: 'revenue', label: 'Revenue', icon: DollarSign },
  { id: 'churn', label: 'Churn', icon: UserX },
  { id: 'costs', label: 'AI costs', icon: Sparkles },
  { id: 'people', label: 'People', icon: Users },
  { id: 'feedback', label: 'Feedback', icon: MessageSquare },
] as const
export type Tab = (typeof TABS)[number]['id']

const RANGES = [
  { id: '7d', label: '7 days', days: 7 },
  { id: '30d', label: '30 days', days: 30 },
  { id: '90d', label: '90 days', days: 90 },
  { id: '12m', label: '12 months', days: 365 },
] as const

function readTab(): Tab {
  const h = window.location.hash.slice(1)
  return (TABS.find((t) => t.id === h)?.id ?? 'overview') as Tab
}

export default function AdminApp() {
  const [auth, setAuth] = useState<'loading' | 'out' | 'denied' | 'ok'>(DEMO ? 'ok' : 'loading')
  const [email, setEmail] = useState<string>()
  const [denied, setDenied] = useState<string>()

  const check = useCallback(async () => {
    if (DEMO) return
    const { data } = await sb.auth.getSession()
    if (!data.session) return setAuth('out')
    setEmail(data.session.user.email)
    try {
      await api.whoami()
      setAuth('ok')
    } catch (e) {
      setDenied((e as Error).message)
      setAuth('denied')
    }
  }, [])
  useEffect(() => {
    void check()
    const { data } = sb.auth.onAuthStateChange((ev) => (ev === 'SIGNED_IN' || ev === 'SIGNED_OUT') && void check())
    return () => data.subscription.unsubscribe()
  }, [check])

  if (auth === 'loading') return <div className="a-center"><span className="a-spinner" /></div>
  if (auth === 'out') return <SignIn />
  if (auth === 'denied')
    return (
      <div className="a-center">
        <div className="a-card a-signin">
          <img src="/logo.svg" width={40} height={40} alt="" />
          <h1>Not an admin</h1>
          <p className="muted">{denied}</p>
          <button className="a-btn" onClick={() => void sb.auth.signOut()}>
            Use another account
          </button>
        </div>
      </div>
    )
  return <Dashboard email={email} />
}

function SignIn() {
  const [form, setForm] = useState({ email: '', password: '' })
  const [msg, setMsg] = useState<string>()
  const [busy, setBusy] = useState(false)
  return (
    <div className="a-center">
      <form
        className="a-card a-signin"
        onSubmit={async (e) => {
          e.preventDefault()
          setBusy(true)
          const { error } = await sb.auth.signInWithPassword({ email: form.email.trim(), password: form.password })
          setBusy(false)
          if (error) setMsg(error.message)
        }}
      >
        <img src="/logo.svg" width={40} height={40} alt="" />
        <h1>Gramwell Analytics</h1>
        <p className="muted">Private. Sign in with your admin account.</p>
        <button
          type="button"
          className="a-btn a-btn-primary"
          onClick={() => void sb.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: `${window.location.origin}/admin` } })}
        >
          Continue with Google
        </button>
        <div className="a-or">or</div>
        <input className="a-input" type="email" autoComplete="email" placeholder="Email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
        <input className="a-input" type="password" autoComplete="current-password" placeholder="Password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} />
        {msg && <div className="a-error">{msg}</div>}
        <button className="a-btn" disabled={busy || !form.email || !form.password}>
          Sign in
        </button>
      </form>
    </div>
  )
}

function Dashboard({ email }: { email?: string }) {
  const [tab, setTab] = useState<Tab>(readTab)
  const [range, setRange] = useState<string>('30d')
  const [custom, setCustom] = useState({ from: '', to: '' })
  const [link, setLink] = useState('')
  const [platform, setPlatform] = useState('')
  const [sandbox, setSandbox] = useState(false)
  const [report, setReport] = useState<Report>()
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string>()
  const [nonce, setNonce] = useState(0)

  useEffect(() => {
    const on = () => setTab(readTab())
    window.addEventListener('hashchange', on)
    return () => window.removeEventListener('hashchange', on)
  }, [])

  const filters = useFilters(range, custom, link, platform, sandbox)
  const key = JSON.stringify({ ...filters, nonce })
  useEffect(() => {
    let live = true
    setLoading(true)
    setError(undefined)
    api.report(filters).then(
      (r) => live && (setReport(r), setLoading(false)),
      (e) => live && (setError((e as Error).message), setLoading(false)),
    )
    return () => {
      live = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])

  const go = (t: Tab) => {
    window.location.hash = t
    window.scrollTo({ top: 0 })
  }
  const drillLink = (slug: string) => {
    setLink(slug)
    go('funnel')
  }

  return (
    <div className="a-shell">
      <nav className="a-side">
        <div className="a-brand">
          <img src="/logo.svg" width={28} height={28} alt="" />
          <div>
            Gramwell<span>Analytics</span>
          </div>
        </div>
        {TABS.map((t) => (
          <button key={t.id} className="a-nav" aria-current={tab === t.id ? 'page' : undefined} onClick={() => go(t.id)}>
            <t.icon size={17} /> {t.label}
            {t.id === 'feedback' && !!report?.feedbackNew && <span className="a-count" title="New reports">{report.feedbackNew}</span>}
          </button>
        ))}
        <div className="grow" />
        <div className="a-who">
          <div className="ellipsis faint">{DEMO ? 'Sample data' : email}</div>
          {!DEMO && (
            <button className="a-icon" title="Sign out" onClick={() => void sb.auth.signOut()}>
              <LogOut size={15} />
            </button>
          )}
        </div>
      </nav>

      <main className="a-main">
        {DEMO && <div className="a-demo">Sample data. These numbers are made up to preview the dashboard. Remove ?demo from the address to see real numbers.</div>}
        {tab === 'feedback' ? (
          <FeedbackPage onChanged={() => setNonce((n) => n + 1)} />
        ) : (
          <>
            <div className="a-filters">
              <div className="a-seg" role="group" aria-label="Date range">
                {RANGES.map((r) => (
                  <button key={r.id} aria-pressed={range === r.id} onClick={() => setRange(r.id)}>
                    {r.label}
                  </button>
                ))}
                <button aria-pressed={range === 'custom'} onClick={() => setRange('custom')}>
                  Custom
                </button>
              </div>
              {range === 'custom' && (
                <div className="a-dates">
                  <input type="date" className="a-input sm" value={custom.from} onChange={(e) => setCustom({ ...custom, from: e.target.value })} aria-label="From" />
                  <span className="faint">to</span>
                  <input type="date" className="a-input sm" value={custom.to} onChange={(e) => setCustom({ ...custom, to: e.target.value })} aria-label="To" />
                </div>
              )}
              <select className="a-input sm" value={link} onChange={(e) => setLink(e.target.value)} aria-label="Short link">
                <option value="">All traffic</option>
                <option value="(none)">No link (direct)</option>
                {report?.links.map((l) => (
                  <option key={l.slug} value={l.slug}>
                    /go/{l.slug}
                    {l.label ? ` · ${l.label}` : ''}
                  </option>
                ))}
              </select>
              <select className="a-input sm" value={platform} onChange={(e) => setPlatform(e.target.value)} aria-label="Platform">
                <option value="">Web and Android</option>
                <option value="web">Web only</option>
                <option value="android">Android only</option>
              </select>
              <label className="a-check" title="Include Google Play test purchases (license testers)">
                <input type="checkbox" checked={sandbox} onChange={(e) => setSandbox(e.target.checked)} /> Test purchases
              </label>
              <div className="grow" />
              <button className="a-icon" title="Refresh" onClick={() => setNonce((n) => n + 1)}>
                <RefreshCw size={15} className={loading ? 'spin' : ''} />
              </button>
            </div>
            {(link || platform) && (
              <div className="a-active-filters">
                Showing {link ? (link === '(none)' ? 'traffic without a short link' : <b>/go/{link}</b>) : 'all traffic'}
                {platform ? ` on ${platform === 'web' ? 'the web' : 'Android'}` : ''}.{' '}
                <button
                  className="a-link"
                  onClick={() => {
                    setLink('')
                    setPlatform('')
                  }}
                >
                  Clear
                </button>
              </div>
            )}
            {error && <div className="a-error-box">{error}</div>}
            {!report && !error && <div className="a-center" style={{ minHeight: 300 }}><span className="a-spinner" /></div>}
            {report && (
              <div className={loading ? 'a-stale' : ''}>
                {tab === 'overview' && <Overview r={report} go={go} onLink={drillLink} />}
                {tab === 'funnel' && <FunnelPage r={report} />}
                {tab === 'links' && <LinksPage r={report} filters={filters} onChanged={() => setNonce((n) => n + 1)} onDrill={drillLink} />}
                {tab === 'revenue' && <RevenuePage r={report} />}
                {tab === 'churn' && <ChurnPage r={report} />}
                {tab === 'people' && <PeoplePage r={report} />}
                {tab === 'costs' && <CostsPage r={report} />}
              </div>
            )}
          </>
        )}
      </main>
    </div>
  )
}

function useFilters(range: string, custom: { from: string; to: string }, link: string, platform: string, sandbox: boolean): Filters {
  // Rounded to the minute so the request doesn't change on every render.
  const now = new Date(Math.ceil(Date.now() / 60000) * 60000)
  if (range === 'custom' && custom.from) {
    const from = new Date(`${custom.from}T00:00:00`)
    const to = custom.to ? new Date(new Date(`${custom.to}T00:00:00`).getTime() + 864e5) : now
    return { from, to: to > now ? now : to, link, platform, sandbox }
  }
  const days = RANGES.find((r) => r.id === range)?.days ?? 30
  // Whole days, ending today, in your time zone.
  const start = new Date()
  start.setHours(0, 0, 0, 0)
  start.setDate(start.getDate() - days + 1)
  return { from: start, to: now, link, platform, sandbox }
}
