import { useEffect, useState } from 'react'
import { Sheet } from './ui'
import { getSupabase } from '../lib/sync'
import { getKV, setKV } from '../lib/db'
import { openManage, usePro } from '../lib/pro'
import { track } from '../lib/analytics'
import { CANCEL_REASONS } from '../lib/cancelReasons'
import { APP_NAME, DISPLAY_PRICES } from '../lib/brand'

/*
 * Why people cancel. The store (Google Play, or RevenueCat's billing page for cards) handles the cancellation itself, so we ask at three moments:
 * - 'manage': they tap Manage subscription in Settings (asked first, then on to the store),
 * - 'cancelled': the first time they open the app after cancelling (still has access until the period ends),
 * - 'lapsed': from the paywall, once the subscription has ended.
 * Answers show up in the Churn tab of the admin dashboard.
 */

export interface SubscriberState {
  status: 'trial' | 'active' | 'cancelled' | 'billing-issue' | 'expired'
  period_months: number | null
  cancelled_at: string | null
  expires_at: string | null
}

let cached: SubscriberState | null | undefined
export function useSubscriberState(): SubscriberState | null {
  const pro = usePro()
  const [s, setS] = useState<SubscriberState | null>(cached ?? null)
  useEffect(() => {
    if (!pro.signedIn) return
    let live = true
    void (async () => {
      const sb = await getSupabase()
      const uid = sb && (await sb.auth.getSession()).data.session?.user.id
      if (!sb || !uid) return
      const { data } = await sb.from('subscriber_state').select('status, period_months, cancelled_at, expires_at').eq('user_id', uid).maybeSingle()
      cached = (data as SubscriberState | null) ?? null
      if (live) setS(cached)
    })()
    return () => {
      live = false
    }
  }, [pro.signedIn, pro.pro])
  return s
}

type Source = 'manage' | 'cancelled' | 'lapsed'

export function CancelSurvey({ source, onClose }: { source: Source; onClose: () => void }) {
  const [reason, setReason] = useState<string>()
  const [details, setDetails] = useState('')
  const [comeback, setComeback] = useState('')
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<string>()
  const sub = useSubscriberState()
  const pro = usePro()
  // Shuffle once (keeping "Something else" last), so the order doesn't bias the answers.
  const [reasons] = useState(() => {
    const list = CANCEL_REASONS.filter((r) => r.id !== 'other').sort(() => Math.random() - 0.5)
    return [...list, CANCEL_REASONS.find((r) => r.id === 'other')!]
  })
  useEffect(() => track('cancel_survey_view', { source }), [source])

  const monthly = sub ? (sub.period_months ?? 1) < 12 : false
  const yearlyPerMonth = (DISPLAY_PRICES.annual / 12).toFixed(2)

  async function submit(kept: boolean) {
    if (!reason && !kept) return
    setBusy(true)
    setMsg(undefined)
    try {
      // Never let a problem saving the answers stand between someone and cancelling.
      if (source === 'manage' && !kept) await openManage(() => save(kept).catch((e) => console.error(e)))
      else await save(kept)
      onClose()
    } catch (e) {
      setMsg((e as Error).message || 'Something went wrong. Please try again.')
    } finally {
      setBusy(false)
    }
  }

  async function save(kept: boolean) {
    const sb = await getSupabase()
    if (reason && sb) {
      const { error } = await sb.from('cancellation_surveys').insert({
        reason,
        details: details.trim().slice(0, 1000) || null,
        comeback: comeback.trim().slice(0, 1000) || null,
        source,
        cancelled: !kept,
      })
      if (error) throw error
    }
    track('cancel_survey_submit', { reason: reason ?? 'none', kept, source })
    if (sub?.cancelled_at) await setKV(`cancelSurvey:${sub.cancelled_at}`, true)
    if (reason && !kept) await setKV('cancelSurveyAnsweredAt', Date.now())
  }

  const title = source === 'manage' ? 'Before you go' : source === 'cancelled' ? 'Sorry to see you go' : 'What made you leave?'
  return (
    <Sheet
      title={title}
      onClose={onClose}
      footer={
        <div className="col gap-8" style={{ width: '100%' }}>
          <button className="btn btn-accent btn-block" disabled={busy || !reason} onClick={() => void submit(false)}>
            {busy ? <span className="spinner" /> : source === 'manage' ? pro.web ? 'Continue' : 'Continue to Google Play' : 'Send'}
          </button>
          {source === 'manage' && (
            <button className="btn btn-ghost btn-sm" disabled={busy} onClick={() => void submit(true)}>
              Keep my subscription
            </button>
          )}
        </div>
      }
    >
      <div className="muted small">
        {source === 'cancelled'
          ? `You still have everything until your plan ends. One quick question: what made you cancel? It goes straight to the person who builds ${APP_NAME}.`
          : `One quick question, and it goes straight to the person who builds ${APP_NAME}: what's the main reason?`}
      </div>
      <div className="col gap-8 mt-16" role="radiogroup" aria-label="Main reason">
        {reasons.map((r) => (
          <button key={r.id} role="radio" aria-checked={reason === r.id} className="plan" style={{ padding: '11px 14px' }} aria-pressed={reason === r.id} onClick={() => setReason(r.id)}>
            <span className="grow" style={{ textAlign: 'left', fontWeight: reason === r.id ? 650 : 500 }}>
              {r.label}
            </span>
          </button>
        ))}
      </div>
      {reason === 'too-expensive' && monthly && !pro.web && source !== 'lapsed' && (
        <div className="card mt-16 small" style={{ background: 'var(--accent-soft)', boxShadow: 'none' }}>
          The yearly plan works out to ${yearlyPerMonth} a month. You can switch in Google Play → Subscriptions instead of cancelling.
        </div>
      )}
      {reason && (
        <div className="col gap-8 mt-16">
          <textarea
            className="input"
            style={{ minHeight: 84 }}
            maxLength={1000}
            placeholder={reason === 'missing-foods' ? 'Which foods? (optional)' : reason === 'other-app' ? 'Which app, and what does it do better? (optional)' : 'Tell us more (optional)'}
            value={details}
            onChange={(e) => setDetails(e.target.value)}
          />
          <textarea className="input" style={{ minHeight: 64 }} maxLength={1000} placeholder="What would bring you back? (optional)" value={comeback} onChange={(e) => setComeback(e.target.value)} />
        </div>
      )}
      {msg && (
        <div className="small mt-8" style={{ color: 'var(--danger)' }}>
          {msg}
        </div>
      )}
    </Sheet>
  )
}

/** Asks once, the first time the app opens after someone cancels (they keep access until the period ends). */
export function CancelSurveyPrompt() {
  const sub = useSubscriberState()
  const [open, setOpen] = useState(false)
  useEffect(() => {
    if (sub?.status !== 'cancelled' || !sub.cancelled_at) return
    const key = `cancelSurvey:${sub.cancelled_at}`
    const cancelledAt = Date.parse(sub.cancelled_at)
    void Promise.all([getKV<boolean>(key), getKV<number>('cancelSurveyAnsweredAt')]).then(([done, answeredAt]) => {
      // Already told us on the way to Google Play: don't ask twice.
      if (done || (answeredAt && Math.abs(cancelledAt - answeredAt) < 7 * 864e5)) return
      void setKV(key, true) // ask once, even if they close it
      setOpen(true)
    })
  }, [sub?.status, sub?.cancelled_at])
  return open ? <CancelSurvey source="cancelled" onClose={() => setOpen(false)} /> : null
}
