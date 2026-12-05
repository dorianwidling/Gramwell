import { useMemo, useState } from 'react'
import type { Report } from './api'
import { Bars, TimeChart, fmt, ratio } from './charts'
import { Card, PageHead, Stat, when } from './parts'
import { CANCEL_REASONS, reasonLabel } from '../lib/cancelReasons'

const STORE_REASON: Record<string, string> = {
  UNSUBSCRIBE: 'Turned off renewal themselves',
  COMMITMENT_UNSUBSCRIBE: 'Turned off renewal (commitment plan)',
  BILLING_ERROR: 'Payment failed',
  DEVELOPER_INITIATED: 'Cancelled by you',
  PRICE_INCREASE: "Didn't accept a price increase",
  CUSTOMER_SUPPORT: 'Refunded by Google',
  UNKNOWN: 'Unknown',
}
const SOURCE: Record<string, string> = { manage: 'before cancelling', cancelled: 'after cancelling', lapsed: 'after it ended' }

export function ChurnPage({ r }: { r: Report }) {
  const k = r.kpis
  const p = r.previous
  const [reason, setReason] = useState<string>('')
  const [plan, setPlan] = useState<string>('')
  const [more, setMore] = useState(false)
  const churn = ratio(k.churned, k.subscribersAtStart)
  const totalAnswers = r.reasons.reduce((a, x) => a + x.n, 0)
  const saved = r.reasons.reduce((a, x) => a + x.saved, 0)
  const list = useMemo(() => r.surveyList.filter((s) => (!reason || s.reason === reason) && (!plan || s.plan === plan)), [r.surveyList, reason, plan])

  return (
    <>
      <PageHead title="Churn" sub="Who leaves, when, and in their own words. Answers come from the in-app survey; Google Play's own reasons are below." />
      <div className="a-stats hero-row">
        <Stat hero label="Churn rate" value={fmt.pct(churn)} now={churn} before={ratio(p.churned, p.subscribersAtStart)} upIsGood={false} sub={`${fmt.full(k.churned)} paying subscriptions ended`} />
        <Stat hero label="Turned off renewal" value={fmt.n(k.paidCancels)} now={k.paidCancels} before={p.paidCancels} upIsGood={false} sub="still have access until their period ends" />
        <Stat hero label="Cancelled in trial" value={fmt.n(k.trialCancels)} now={k.trialCancels} before={p.trialCancels} upIsGood={false} sub={`${fmt.pct(ratio(k.trialCancels, k.trials))} of trials started`} />
        <Stat hero label="Kept after the survey" value={fmt.n(saved)} sub={`of ${fmt.full(totalAnswers)} who answered`} hint="Tapped “Keep my subscription” on the survey that opens from Manage subscription." />
      </div>

      <div className="a-grid-2">
        <Card title="Why they cancel" sub={`${fmt.full(totalAnswers)} answers. Tap a reason to read what people wrote.`}>
          <Bars
            rows={r.reasons.map((x) => ({
              key: x.k,
              label: reasonLabel(x.k),
              value: x.n,
              note: `${fmt.pct(ratio(x.n, totalAnswers), 0)} · ${fmt.full(x.monthly)} monthly, ${fmt.full(x.yearly)} yearly`,
            }))}
            onPick={(k) => setReason(reason === k ? '' : k)}
            empty="No answers yet. The survey shows when someone taps Manage subscription, right after they cancel, and on the paywall once it has ended."
          />
        </Card>
        <div className="col gap">
          <Card title="When they cancel">
            <Bars rows={r.cancelTiming.map((x) => ({ key: x.k, label: x.k, value: x.n }))} empty="No cancellations in this period." />
          </Card>
          <Card title="Google Play's reason">
            <Bars rows={r.storeReasons.map((x) => ({ key: x.k, label: STORE_REASON[x.k] ?? x.k, value: x.n }))} empty="No cancellations in this period." />
          </Card>
        </div>
      </div>

      <Card title="Subscriptions ended" sub={`Per ${r.bucket}`}>
        <TimeChart rows={r.series} series={[{ key: 'churned', label: 'Ended' }]} kind="bar" bucket={r.bucket} height={180} />
      </Card>

      <Card
        title="In their words"
        sub={`${fmt.full(list.length)} answers${reason ? ` for “${reasonLabel(reason)}”` : ''}`}
        action={
          <div className="row gap-s">
            <select className="a-input sm" value={reason} onChange={(e) => setReason(e.target.value)} aria-label="Reason">
              <option value="">Every reason</option>
              {CANCEL_REASONS.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.label}
                </option>
              ))}
            </select>
            <select className="a-input sm" value={plan} onChange={(e) => setPlan(e.target.value)} aria-label="Plan">
              <option value="">Both plans</option>
              <option value="Monthly">Monthly</option>
              <option value="Yearly">Yearly</option>
            </select>
          </div>
        }
      >
        {list.length ? (
          <div className="a-quotes">
            {(more ? list : list.slice(0, 18)).map((s, i) => (
              <div key={i} className="a-quote">
                <div className="a-quote-head">
                  <b>{reasonLabel(s.reason)}</b>
                  {!s.cancelled && <span className="a-badge good">kept subscription</span>}
                  <span className="faint small">
                    {when(s.at)} · {SOURCE[s.source ?? ''] ?? ''}
                    {s.plan ? ` · ${s.plan}` : ''}
                    {s.days !== null ? ` · ${s.days} days after trial start` : ''}
                    {s.link ? ` · via /go/${s.link}` : ''}
                  </span>
                </div>
                {s.details && <p>“{s.details}”</p>}
                {s.comeback && (
                  <p className="muted">
                    <span className="faint">What would bring them back:</span> “{s.comeback}”
                  </p>
                )}
                {!s.details && !s.comeback && <p className="faint small">No comment.</p>}
              </div>
            ))}
          </div>
        ) : (
          <div className="empty">No answers match.</div>
        )}
        {list.length > 18 && !more && (
          <button className="a-btn sm mt" onClick={() => setMore(true)}>
            Show all {fmt.full(list.length)}
          </button>
        )}
      </Card>
    </>
  )
}
