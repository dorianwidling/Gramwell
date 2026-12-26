import { useState } from 'react'
import { Search, X } from 'lucide-react'
import { api, type Person, type Report } from './api'
import { fmt } from './charts'
import { Card, GOAL_LABEL, PageHead, STEP_LABEL, StatusPill, when } from './parts'
import { reasonLabel } from '../lib/cancelReasons'

const EVENT_LABEL: Record<string, string> = {
  first_open: 'Opened Gramwell for the first time',
  app_open: 'Opened the app',
  onboarding_step: 'Quiz screen',
  sign_up: 'Created an account',
  sign_in: 'Signed in',
  paywall_view: 'Saw the paywall',
  plan_select: 'Picked a plan',
  purchase_start: 'Tapped start trial',
  purchase_success: 'Purchase went through',
  purchase_cancel: 'Backed out at Google Play',
  purchase_error: 'Purchase error',
  restore: 'Restored purchases',
  play_redirect: 'Went to Google Play from the web',
  manage_subscription: 'Opened Manage subscription',
  cancel_survey_view: 'Saw the cancel survey',
  cancel_survey_submit: 'Answered the cancel survey',
  save_offer_accept: 'Took the save offer',
}
const BILLING_LABEL: Record<string, string> = {
  INITIAL_PURCHASE: 'Started',
  RENEWAL: 'Renewed',
  CANCELLATION: 'Cancelled',
  UNCANCELLATION: 'Turned renewal back on',
  EXPIRATION: 'Ended',
  BILLING_ISSUE: 'Payment failed',
  PRODUCT_CHANGE: 'Changed plan',
  SUBSCRIPTION_EXTENDED: 'Extended',
}

export function PeoplePage({ r }: { r: Report }) {
  const [q, setQ] = useState('')
  const [person, setPerson] = useState<Person | null>()
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<string>()

  async function look(email: string) {
    setQ(email)
    setBusy(true)
    setMsg(undefined)
    try {
      const p = await api.person(email)
      setPerson(p)
      if (!p) setMsg(`No account found for ${email}.`)
    } catch (e) {
      setMsg((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <PageHead title="People" sub="New accounts in this period, and anyone's full story by email." />
      <form
        className="a-search"
        onSubmit={(e) => {
          e.preventDefault()
          if (q.includes('@')) void look(q.trim())
        }}
      >
        <Search size={16} />
        <input className="a-input" type="email" placeholder="Look up someone by email" value={q} onChange={(e) => setQ(e.target.value)} />
        <button className="a-btn a-btn-primary" disabled={busy || !q.includes('@')}>
          Look up
        </button>
      </form>
      {msg && <div className="a-error-box">{msg}</div>}
      {person && <PersonCard key={person.profile.email} p={person} onClose={() => setPerson(undefined)} />}

      <Card title="Newest accounts" sub={`${fmt.full(r.recent.length)} most recent in this period. Tap one for their story.`}>
        <div className="a-table-wrap">
          <table className="a-table">
            <thead>
              <tr>
                <th>Who</th>
                <th>Joined</th>
                <th>Came from</th>
                <th>Goal</th>
                <th>Status</th>
                <th>Plan</th>
                <th>Emails OK</th>
              </tr>
            </thead>
            <tbody>
              {r.recent.map((x) => (
                <tr key={`${x.email}${x.created_at}`} className="click" onClick={() => x.email && void look(x.email)}>
                  <td>
                    <div className="a-link-cell">
                      <b>{x.first_name || '–'}</b>
                      <span className="faint small">{x.email}</span>
                    </div>
                  </td>
                  <td>{when(x.created_at)}</td>
                  <td>{x.link ? `/go/${x.link}` : <span className="faint">direct</span>}</td>
                  <td>{x.goal ? (GOAL_LABEL[x.goal] ?? x.goal) : ''}</td>
                  <td>
                    <StatusPill s={x.status} />
                    {x.internal && <span className="faint small"> · not counted</span>}
                  </td>
                  <td>{x.plan ?? ''}</td>
                  <td>{x.marketing_consent ? 'Yes' : <span className="faint">No</span>}</td>
                </tr>
              ))}
              {!r.recent.length && (
                <tr>
                  <td colSpan={7} className="empty">
                    No new accounts in this period.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </Card>
    </>
  )
}

function PersonCard({ p, onClose }: { p: Person; onClose: () => void }) {
  const [internal, setInternal] = useState(p.profile.internal)
  const [err, setErr] = useState<string>()
  async function mark(v: boolean) {
    setInternal(v)
    setErr(undefined)
    try {
      await api.markInternal(p.profile.email, v)
    } catch (e) {
      setInternal(!v)
      setErr((e as Error).message)
    }
  }
  const s = p.subscription
  const timeline = [
    ...p.events.map((e) => ({
      at: e.at,
      title: e.name === 'onboarding_step' ? `${EVENT_LABEL[e.name]}: ${STEP_LABEL[String(e.props.step)] ?? e.props.step}` : (EVENT_LABEL[e.name] ?? e.name),
      sub: [e.platform, e.props.plan, e.props.method, e.props.reason].filter(Boolean).join(' · '),
      kind: 'event',
    })),
    ...p.billing.map((b) => ({
      at: b.at,
      title: `${BILLING_LABEL[b.type] ?? b.type}${b.period === 'TRIAL' ? ' free trial' : ''}`,
      sub: [b.product, b.price ? fmt.usd(b.price) : null, b.reason, b.environment === 'SANDBOX' ? 'test purchase' : null].filter(Boolean).join(' · '),
      kind: 'billing',
    })),
    ...p.surveys.map((x) => ({ at: x.at, title: `Cancel survey: ${reasonLabel(x.reason)}`, sub: [x.details, x.comeback && `Would come back for: ${x.comeback}`].filter(Boolean).join(' · '), kind: 'survey' })),
  ].sort((a, b) => b.at.localeCompare(a.at))

  return (
    <Card
      title={
        <>
          {p.profile.firstName || p.profile.email} <StatusPill s={s?.status ?? p.profile.status} />
        </>
      }
      sub={p.profile.email}
      action={
        <button className="a-icon" onClick={onClose} aria-label="Close">
          <X size={16} />
        </button>
      }
    >
      <div className="a-facts">
        <div>
          <span>Joined</span>
          {new Date(p.profile.createdAt).toLocaleDateString()} on {p.profile.platform ?? '?'}
        </div>
        <div>
          <span>Came from</span>
          {p.profile.link ? `/go/${p.profile.link}` : 'direct'}
          {p.profile.utm ? ` · ${p.profile.utm}` : ''}
        </div>
        <div>
          <span>Goal</span>
          {p.profile.goal ? (GOAL_LABEL[p.profile.goal] ?? p.profile.goal) : '–'} · {p.profile.diet ?? '–'}
        </div>
        <div>
          <span>Plan</span>
          {s ? `${(s.period_months ?? 1) >= 12 ? 'Yearly' : 'Monthly'}${s.price_usd ? ` · ${fmt.usd(s.price_usd)}` : ''}` : 'None'}
          {s?.expires_at ? ` · ${new Date(s.expires_at) > new Date() ? 'renews or ends' : 'ended'} ${new Date(s.expires_at).toLocaleDateString()}` : ''}
        </div>
        <div>
          <span>Struggles</span>
          {(p.profile.struggles ?? []).join('; ') || '–'}
        </div>
        <div>
          <span>Marketing emails</span>
          {p.profile.marketingConsent ? 'Opted in' : 'Not opted in'}
        </div>
      </div>
      {internal !== undefined && (
        <label className="a-check mt">
          <input type="checkbox" checked={internal} onChange={(e) => void mark(e.target.checked)} />
          <span>This is one of us. Leave this account and its devices out of the numbers (reload to see the change).</span>
        </label>
      )}
      {err && <div className="a-error-box">{err}</div>}
      <div className="a-mini-title mt">Timeline</div>
      <ol className="a-timeline">
        {timeline.map((t, i) => (
          <li key={i} className={t.kind}>
            <div>
              <b>{t.title}</b>
              {t.sub && <span className="faint small"> · {t.sub}</span>}
            </div>
            <span className="faint small">{new Date(t.at).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}</span>
          </li>
        ))}
        {!timeline.length && <li className="faint">Nothing recorded yet.</li>}
      </ol>
    </Card>
  )
}
